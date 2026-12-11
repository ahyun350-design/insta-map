/**
 * Shared Kakao-first + PinMap search pipeline (admin + user routes).
 * Live Kakao keyword per request (≤2 pages, 1.5s); never stored/cached.
 * On Kakao fail/timeout/quota → legacy rankMergedHits; empty Kakao success may still
 * append ≤5 our token-complete hits (no old-engine similarity fill).
 */
import fs from "node:fs";
import path from "node:path";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  QUERY_MAX_LEN,
  RPC_CANDIDATES,
  RESULT_LIMIT,
  chainAliasQuery,
  collapseSamePlaces,
  kakaoAddressDocToHit,
  kakaoDocToHit,
  looksLikeAddressQuery,
  nameQueryForRpc,
  parseRegionNameQuery,
  peelBranchPointToken,
  rankMergedHits,
  rerankPlaceHits,
  unionPlaceHits,
  type KakaoKeywordHit,
  type MapSearchAnchor,
  type MapSearchKfApiResponse,
  type OurAddressHit,
  type OurHit,
  type OurPlaceHit,
  type OurSource,
} from "@/lib/adminMapSearch";
import {
  KAKAO_KF_MAX_CALLS,
  KAKAO_KF_PAGE_SIZE,
  KAKAO_KF_TIMEOUT_MS,
  STATION_BRANCH_NEAR_M,
  classifyKakaoFailure,
  countHitsWithinAnchor,
  fallbackRankedHits,
  isChoseongOnlyQuery,
  isNonsenseRepeatQuery,
  mergeKakaoFirst,
  mergeKakaoHitsUnique,
  resolveSearchBias,
  stripBranchPointSuffixes,
  suggestChoseongExpansion,
  suggestFamousTypoCorrection,
} from "@/lib/adminMapSearchKf";
import type { SavedPlaceLite } from "@/lib/mapPlaceMatch";

const JUSO_TIMEOUT_MS = 2500;
const JUSO_COUNT = 5;
const KAKAO_ADDR_TIMEOUT_MS = 2500;
const KAKAO_ADDR_COUNT = 5;
const SOURCES: readonly OurSource[] = ["sangga", "tour", "landmark", "station", "dong", "gu", "si"];

export type RunMapSearchKfInput = {
  q: string;
  lat?: number | null;
  lng?: number | null;
  myLat?: number | null;
  myLng?: number | null;
  limit?: number;
  /** When true, do not re-search Kakao with a typo suggestion (original-query button). */
  skipTypoCorrection?: boolean;
  /** Admin-only: prefetch saved places near biasPoint in parallel with Kakao/DB. */
  parallelSavedPrefetch?: boolean;
};

type RpcRow = {
  id: string;
  name: string;
  branch: string | null;
  category: string | null;
  address: string | null;
  floor: string | null;
  lat: number;
  lng: number;
  dist_m: number | null;
  score: number;
  source: string;
};

type StationLines = { lines: string[]; colour: string | null };
let stationLinesCache: Map<number, StationLines> | null = null;

function stationLines(): Map<number, StationLines> {
  if (stationLinesCache) return stationLinesCache;
  const out = new Map<number, StationLines>();
  try {
    const file = path.join(process.cwd(), "public", "map", "korea-station-labels.geojson");
    const data = JSON.parse(fs.readFileSync(file, "utf8")) as {
      features?: Array<{ properties?: { refs?: unknown; colour?: unknown } }>;
    };
    (data.features ?? []).forEach((f, i) => {
      const refs = Array.isArray(f.properties?.refs) ? f.properties!.refs.map(String) : [];
      const colour = typeof f.properties?.colour === "string" ? f.properties.colour : null;
      out.set(i, { lines: refs, colour });
    });
  } catch {
    /* cosmetic */
  }
  stationLinesCache = out;
  return out;
}

function toPlaceHit(r: RpcRow): OurPlaceHit | null {
  const source = SOURCES.find((s) => s === r.source);
  if (!source || !Number.isFinite(r.lat) || !Number.isFinite(r.lng)) return null;
  const hit: OurPlaceHit = {
    kind: "place",
    id: r.id,
    source,
    name: r.name,
    branch: r.branch || null,
    category: r.category || null,
    address: r.address || null,
    floor: r.floor || null,
    lat: r.lat,
    lng: r.lng,
    distM: Number.isFinite(r.dist_m) ? Math.round(r.dist_m as number) : null,
    score: Math.round(r.score * 10) / 10,
  };
  if (source === "station") {
    const idx = Number(r.id.split(":")[1]);
    const line = stationLines().get(idx);
    if (line) {
      hit.lines = line.lines;
      hit.lineColour = line.colour;
    }
  }
  return hit;
}

function jusoKeyword(q: string): string {
  return q
    .replace(/[%=><[\]]/g, " ")
    .replace(/\b(OR|SELECT|INSERT|DELETE|UPDATE|CREATE|DROP|EXEC|UNION|FETCH|DECLARE|TRUNCATE)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function jusoSearch(q: string): Promise<{ hits: OurAddressHit[]; error: string | null }> {
  const key = process.env.JUSO_API_KEY?.trim();
  if (!key) return { hits: [], error: "no_key" };
  const keyword = jusoKeyword(q);
  if (keyword.length < 2) return { hits: [], error: null };
  const url = new URL("https://business.juso.go.kr/addrlink/addrLinkApi.do");
  url.searchParams.set("confmKey", key);
  url.searchParams.set("currentPage", "1");
  url.searchParams.set("countPerPage", String(JUSO_COUNT));
  url.searchParams.set("keyword", keyword);
  url.searchParams.set("resultType", "json");
  try {
    const res = await fetch(url.toString(), { cache: "no-store", signal: AbortSignal.timeout(JUSO_TIMEOUT_MS) });
    if (!res.ok) return { hits: [], error: `http_${res.status}` };
    const data = (await res.json()) as {
      results?: {
        common?: { errorCode?: string };
        juso?: Array<{ roadAddrPart1?: string; jibunAddr?: string; bdNm?: string; bdMgtSn?: string }> | null;
      };
    };
    const code = data.results?.common?.errorCode ?? "";
    if (code !== "0") return { hits: [], error: `juso_${code || "unknown"}` };
    const hits = (data.results?.juso ?? [])
      .filter((j) => j.roadAddrPart1)
      .map((j, i) => ({
        kind: "address" as const,
        id: `juso:${j.bdMgtSn || i}`,
        roadAddr: j.roadAddrPart1!,
        jibunAddr: j.jibunAddr || null,
        buildingName: j.bdNm || null,
      }));
    return { hits, error: null };
  } catch {
    return { hits: [], error: "fetch_failed" };
  }
}

async function kakaoAddressSearch(q: string): Promise<{ hits: OurAddressHit[]; error: string | null }> {
  const restKey = process.env.KAKAO_REST_API_KEY?.trim();
  if (!restKey) return { hits: [], error: "no_key" };
  const keyword = q.trim();
  if (keyword.length < 2) return { hits: [], error: null };
  const url = new URL("https://dapi.kakao.com/v2/local/search/address.json");
  url.searchParams.set("query", keyword);
  url.searchParams.set("size", String(KAKAO_ADDR_COUNT));
  try {
    const res = await fetch(url.toString(), {
      headers: { Authorization: `KakaoAK ${restKey}` },
      cache: "no-store",
      signal: AbortSignal.timeout(KAKAO_ADDR_TIMEOUT_MS),
    });
    if (!res.ok) return { hits: [], error: `http_${res.status}` };
    const data = (await res.json()) as {
      documents?: Array<{
        address_name?: string;
        address?: { address_name?: string } | null;
        road_address?: { address_name?: string; building_name?: string } | null;
        x?: string;
        y?: string;
      }>;
    };
    const hits = (data.documents ?? [])
      .map((d, i) => kakaoAddressDocToHit(d, i))
      .filter((h): h is OurAddressHit => h != null);
    return { hits, error: null };
  } catch {
    return { hits: [], error: "fetch_failed" };
  }
}

type CatalogRow = { name_norm: string; lat: number; lng: number; source: string };

async function stationCatalogAnchor(
  admin: ReturnType<typeof getSupabaseAdmin>,
  stationTok: string,
  center: { lat: number; lng: number } | null,
): Promise<MapSearchAnchor | null> {
  const tok = stationTok.toLowerCase().replace(/[\s·.,'"\-_/()]+/g, "");
  if (tok.length < 2 || /[%_\\]/.test(tok)) return null;
  // Catalog name_norm is often without 접미 "역" (강남역 → 강남).
  const bare = /역$/.test(tok) && tok.length > 2 ? tok.slice(0, -1) : tok;
  const variants = tok === bare ? [tok] : [tok, bare];
  let best: CatalogRow | null = null;
  let bestScore = -Infinity;
  const near = (r: CatalogRow) =>
    center ? Math.abs(r.lat - center.lat) + Math.abs(r.lng - center.lng) : 0;
  for (const v of variants) {
    const { data, error } = await admin
      .from("map_search_catalog")
      .select("name_norm, lat, lng, source")
      .eq("source", "station")
      .like("name_norm", `${v}%`)
      .limit(20);
    if (error || !data?.length) continue;
    const rows = (data as CatalogRow[]).filter((r) => r.name_norm.length <= v.length + 2);
    for (const r of rows) {
      const score =
        (r.name_norm === tok || r.name_norm === bare ? 1000 : 0) +
        (r.name_norm === v ? 100 : 0) +
        (r.name_norm.startsWith(bare) ? 10 : 0) -
        near(r);
      if (score > bestScore) {
        bestScore = score;
        best = r;
      }
    }
  }
  if (!best || !Number.isFinite(best.lat) || !Number.isFinite(best.lng)) return null;
  return { lat: best.lat, lng: best.lng, token: tok, source: "station" };
}

async function catalogAnchor(
  admin: ReturnType<typeof getSupabaseAdmin>,
  tok: string,
  center: { lat: number; lng: number } | null,
  includeTour = false,
): Promise<MapSearchAnchor | null> {
  const sources = includeTour
    ? (["station", "dong", "gu", "si", "tour", "landmark"] as const)
    : (["station", "dong", "gu", "si"] as const);
  const { data, error } = await admin
    .from("map_search_catalog")
    .select("name_norm, lat, lng, source")
    .in("source", [...sources])
    .like("name_norm", `${tok}%`)
    .limit(20);
  if (error || !data?.length) return null;
  const rows = (data as CatalogRow[]).filter(
    (r) =>
      r.name_norm.length <= tok.length + 2 ||
      (includeTour && (r.source === "tour" || r.source === "landmark")),
  );
  if (!rows.length) return null;
  const near = (r: CatalogRow) =>
    center ? Math.abs(r.lat - center.lat) + Math.abs(r.lng - center.lng) : 0;
  const adminSrc = (s: string) =>
    s === "station" ? 0 : s === "dong" || s === "gu" || s === "si" ? 1 : 2;
  rows.sort(
    (a, b) =>
      Number(b.name_norm === tok) - Number(a.name_norm === tok) ||
      Number(b.name_norm === `${tok}동`) - Number(a.name_norm === `${tok}동`) ||
      adminSrc(a.source) - adminSrc(b.source) ||
      near(a) - near(b),
  );
  const top = rows[0];
  if (!top || !Number.isFinite(top.lat) || !Number.isFinite(top.lng)) return null;
  return { lat: top.lat, lng: top.lng, token: tok, source: top.source };
}

async function areaAnchor(
  admin: ReturnType<typeof getSupabaseAdmin>,
  q: string,
  center: { lat: number; lng: number } | null,
): Promise<MapSearchAnchor | null> {
  const parsed = parseRegionNameQuery(q);
  const words = q.split(" ");
  const knownRegions = parsed.regionTokens.length > 0;
  const candidates = knownRegions
    ? parsed.regionTokens
    : words.length >= 2
      ? [words[words.length - 1]!].map((w) => peelBranchPointToken(w) ?? w)
      : [];
  if (!candidates.length) return null;
  for (let i = candidates.length - 1; i >= 0; i--) {
    let tok = candidates[i]!.toLowerCase().replace(/[\s·.,'"\-_/()]+/g, "");
    if (tok.length < 2 || /[%_\\]/.test(tok)) continue;

    // "…역" / peeled "…역점": station catalog only — never strip 역 into 구·동 (강남→강남구).
    if (/역$/.test(tok) && tok.length >= 3) {
      const st = await stationCatalogAnchor(admin, tok, center);
      if (st) return st;
      continue;
    }

    const fromCatalog = await catalogAnchor(admin, tok, center, knownRegions);
    if (fromCatalog) return fromCatalog;
  }
  return null;
}

async function fetchOurPlaces(
  admin: ReturnType<typeof getSupabaseAdmin>,
  q: string,
  rpcCenter: { lat: number; lng: number } | null,
): Promise<{ places: OurPlaceHit[]; dbMs: number; dbError: string | null }> {
  const rpc = (p_q: string) => {
    const start = Date.now();
    return admin
      .rpc("search_map_admin", {
        p_q,
        p_lat: rpcCenter ? rpcCenter.lat : null,
        p_lng: rpcCenter ? rpcCenter.lng : null,
        p_limit: RPC_CANDIDATES,
      })
      .then((r) => ({ ...r, ms: Date.now() - start }));
  };
  const nameQ = nameQueryForRpc(q) ?? q;
  const aliasQ = chainAliasQuery(nameQ);
  const [db, dbAlias] = await Promise.all([
    rpc(nameQ),
    aliasQ ? rpc(aliasQ) : Promise.resolve(null),
  ]);
  const toHits = (r: { data: unknown; error: unknown } | null) =>
    !r || r.error
      ? []
      : ((r.data ?? []) as RpcRow[]).map(toPlaceHit).filter((h): h is OurPlaceHit => h != null);
  const places = collapseSamePlaces(rerankPlaceHits(unionPlaceHits(toHits(db), toHits(dbAlias)), q));
  return {
    places,
    dbMs: Math.max(db.ms, dbAlias?.ms ?? 0),
    dbError: db.error ? "rpc_failed" : null,
  };
}

type KakaoPage = {
  hits: KakaoKeywordHit[];
  isEnd: boolean;
  error: string | null;
  ms: number;
};

async function kakaoKeywordPage(
  q: string,
  bias: { lat: number; lng: number } | null,
  page: number,
  signal: AbortSignal,
): Promise<KakaoPage> {
  const key = process.env.KAKAO_REST_API_KEY?.trim();
  if (!key) return { hits: [], isEnd: true, error: "no_key", ms: 0 };
  const url = new URL("https://dapi.kakao.com/v2/local/search/keyword.json");
  url.searchParams.set("query", q);
  url.searchParams.set("size", String(KAKAO_KF_PAGE_SIZE));
  url.searchParams.set("page", String(page));
  url.searchParams.set("sort", "accuracy");
  if (bias && Number.isFinite(bias.lat) && Number.isFinite(bias.lng)) {
    url.searchParams.set("x", String(bias.lng));
    url.searchParams.set("y", String(bias.lat));
  }
  const t0 = Date.now();
  try {
    const res = await fetch(url.toString(), {
      headers: { Authorization: `KakaoAK ${key}` },
      cache: "no-store",
      signal,
    });
    const ms = Date.now() - t0;
    if (!res.ok) return { hits: [], isEnd: true, error: `http_${res.status}`, ms };
    const data = (await res.json()) as {
      documents?: Parameters<typeof kakaoDocToHit>[0][];
      meta?: { is_end?: boolean };
    };
    const hits = (data.documents ?? []).map(kakaoDocToHit).filter((h): h is KakaoKeywordHit => h != null);
    const isEnd = data.meta?.is_end ?? hits.length < KAKAO_KF_PAGE_SIZE;
    return { hits, isEnd, error: null, ms };
  } catch (e) {
    const ms = Date.now() - t0;
    const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    return { hits: [], isEnd: true, error: timedOut ? "timeout" : "fetch_failed", ms };
  }
}

/** Keyword pages within one shared deadline; `maxCalls` caps HTTP calls (≤ KAKAO_KF_MAX_CALLS). */
async function kakaoKeywordSearch(
  q: string,
  bias: { lat: number; lng: number } | null,
  maxCalls: number = KAKAO_KF_MAX_CALLS,
  needCount: number = KAKAO_KF_PAGE_SIZE,
): Promise<{
  hits: KakaoKeywordHit[];
  calls: number;
  error: string | null;
  ms: number;
  kakao1Ms: number;
  kakao2Ms: number | null;
  timedOut: boolean;
}> {
  const budget = Math.max(0, Math.min(KAKAO_KF_MAX_CALLS, Math.floor(maxCalls)));
  if (budget <= 0) {
    return { hits: [], calls: 0, error: null, ms: 0, kakao1Ms: 0, kakao2Ms: null, timedOut: false };
  }
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), KAKAO_KF_TIMEOUT_MS);
  const t0 = Date.now();
  try {
    const page1 = await kakaoKeywordPage(q, bias, 1, ac.signal);
    let hits = page1.hits;
    let calls = 1;
    let error = page1.error;
    let kakao2Ms: number | null = null;
    // Only fetch page 2 when page 1 did not already satisfy the first-screen need.
    if (
      !error &&
      !page1.isEnd &&
      page1.hits.length >= KAKAO_KF_PAGE_SIZE &&
      page1.hits.length < needCount &&
      calls < budget
    ) {
      const page2 = await kakaoKeywordPage(q, bias, 2, ac.signal);
      kakao2Ms = page2.ms;
      calls += 1;
      if (!page2.error) hits = [...hits, ...page2.hits];
      else if (!hits.length) error = page2.error;
    }
    const ms = Date.now() - t0;
    const timedOut = error === "timeout" || ms >= KAKAO_KF_TIMEOUT_MS;
    return { hits, calls, error, ms, kakao1Ms: page1.ms, kakao2Ms, timedOut };
  } finally {
    clearTimeout(timer);
  }
}

const SAVED_PREFETCH_PAD_DEG = 0.03;

type SavedPrefetchBox = {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
};

async function fetchSavedNearBox(
  admin: ReturnType<typeof getSupabaseAdmin>,
  box: SavedPrefetchBox,
): Promise<SavedPlaceLite[]> {
  const { data, error } = await admin
    .from("places")
    .select("user_id,name,lat,lng")
    .gte("lat", box.minLat)
    .lte("lat", box.maxLat)
    .gte("lng", box.minLng)
    .lte("lng", box.maxLng)
    .limit(800);
  if (error || !data) return [];
  return data as SavedPlaceLite[];
}

function pointsInsideBox(
  points: Array<{ lat: number; lng: number }>,
  box: SavedPrefetchBox,
): boolean {
  if (!points.length) return true;
  const pad = 100 / 111320;
  for (const p of points) {
    if (
      p.lat - pad < box.minLat ||
      p.lat + pad > box.maxLat ||
      p.lng - pad < box.minLng ||
      p.lng + pad > box.maxLng
    ) {
      return false;
    }
  }
  return true;
}

async function fetchSavedNear(
  admin: ReturnType<typeof getSupabaseAdmin>,
  points: Array<{ lat: number; lng: number }>,
): Promise<SavedPlaceLite[]> {
  if (!points.length) return [];
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const p of points) {
    minLat = Math.min(minLat, p.lat);
    maxLat = Math.max(maxLat, p.lat);
    minLng = Math.min(minLng, p.lng);
    maxLng = Math.max(maxLng, p.lng);
  }
  const pad = 100 / 111320;
  const lngPad = 100 / (111320 * Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180));
  return fetchSavedNearBox(admin, {
    minLat: minLat - pad,
    maxLat: maxLat + pad,
    minLng: minLng - lngPad,
    maxLng: maxLng + lngPad,
  });
}

export type RunMapSearchKfResult =
  | { ok: true; data: MapSearchKfApiResponse }
  | { ok: false; error: "bad_input" };

/**
 * Run the shared Kakao-first pipeline. Caller owns auth / rate limits / response shaping.
 */
export async function runMapSearchKf(input: RunMapSearchKfInput): Promise<RunMapSearchKfResult> {
  const q = typeof input.q === "string" ? input.q.replace(/\s+/g, " ").trim().slice(0, QUERY_MAX_LEN) : "";
  const lat = Number(input.lat);
  const lng = Number(input.lng);
  const myLat = Number(input.myLat);
  const myLng = Number(input.myLng);
  const limit = Math.max(1, Math.min(30, Number(input.limit) || RESULT_LIMIT));
  const skipTypoCorrection = input.skipTypoCorrection === true;
  if (q.length < 1) {
    return { ok: false, error: "bad_input" };
  }

  const t0 = Date.now();
  const admin = getSupabaseAdmin();
  const mapCenter = Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  const myLocation = Number.isFinite(myLat) && Number.isFinite(myLng) ? { lat: myLat, lng: myLng } : null;
  const bias = resolveSearchBias(mapCenter, myLocation);
  const biasPoint = bias.source === "none" ? null : { lat: bias.lat, lng: bias.lng };

  // —— Nonsense / repeated mash → 0 hits (no Kakao) ——
  if (isNonsenseRepeatQuery(q)) {
    return {
      ok: true,
      data: {
        hits: [],
        diag: {
          ms: Date.now() - t0,
          dbMs: 0,
          kakaoMs: null,
          kakaoCalls: 0,
          dbError: null,
          kakaoError: null,
          fallback: false,
          fallbackReason: null,
          anchor: null,
          typoCorrection: null,
        },
      },
    };
  }

  // —— Address path: same as /map-search (juso → Kakao address, our places) ——
  if (looksLikeAddressQuery(q)) {
    const anchor = await areaAnchor(admin, q, mapCenter);
    const rpcCenter = anchor ?? biasPoint ?? mapCenter;
    const jusoStart = Date.now();
    const [ours, juso] = await Promise.all([
      fetchOurPlaces(admin, q, rpcCenter),
      jusoSearch(q).then((r) => ({ ...r, ms: Date.now() - jusoStart })),
    ]);
    let addresses = juso.hits;
    let jusoError = juso.error;
    if (addresses.length === 0) {
      const kakao = await kakaoAddressSearch(q);
      addresses = kakao.hits;
      if (kakao.error) jusoError = jusoError ? `${jusoError}|kakao_${kakao.error}` : `kakao_${kakao.error}`;
    }
    // Same ranking as legacy /map-search client merge (exact address alone when matched).
    const hits = rankMergedHits([...addresses, ...ours.places], [], q, anchor ?? biasPoint, limit);
    return {
      ok: true,
      data: {
        hits,
        diag: {
          ms: Date.now() - t0,
          dbMs: ours.dbMs,
          kakaoMs: null,
          kakaoCalls: 0,
          dbError: ours.dbError,
          kakaoError: jusoError,
          fallback: false,
          fallbackReason: null,
          anchor,
        },
      },
    };
  }

  // —— Keyword: Kakao + our DB ——
  const branchPoint = q
    .trim()
    .split(/\s+/)
    .some((w) => peelBranchPointToken(w) != null);
  // Region+name without 점: areaAnchor still runs for merge origin / reorder;
  // Kakao x/y stays on map bias (oracle-comparable). "…점" keeps anchor bias + refill.
  // Reserve 1 Kakao call for branch refill ("…점" → stripped) when <3 within 1km.
  const firstKakaoBudget = branchPoint ? 1 : KAKAO_KF_MAX_CALLS;

  // Choseong-only: expand to a catalog/chain name before Kakao (counts as the search query).
  let searchQ = q;
  let typoCorrection: { original: string; corrected: string } | null = null;
  let choseongExpanded: string | null = null;
  if (!skipTypoCorrection && isChoseongOnlyQuery(q)) {
    const expanded = suggestChoseongExpansion(q);
    if (expanded && expanded !== q) {
      searchQ = expanded;
      choseongExpanded = expanded;
    }
  }

  const parallelSavedPrefetch = input.parallelSavedPrefetch === true;
  const savedPrefetchBox: SavedPrefetchBox | null =
    parallelSavedPrefetch && biasPoint
      ? {
          minLat: biasPoint.lat - SAVED_PREFETCH_PAD_DEG,
          maxLat: biasPoint.lat + SAVED_PREFETCH_PAD_DEG,
          minLng: biasPoint.lng - SAVED_PREFETCH_PAD_DEG,
          maxLng: biasPoint.lng + SAVED_PREFETCH_PAD_DEG,
        }
      : null;
  const savedPrefetchP = savedPrefetchBox ? fetchSavedNearBox(admin, savedPrefetchBox) : null;

  const anchorP = areaAnchor(admin, searchQ, mapCenter);
  // "…점": anchor-first Kakao bias + refill. Plain region+name keeps map bias
  // (oracle-stable) while running anchor + Kakao + DB enrichment in parallel.
  const firstScreenNeed = Math.min(limit, KAKAO_KF_PAGE_SIZE);
  let anchorResolved: MapSearchAnchor | null = null;
  let kakaoBias = biasPoint;
  let kakao0: Awaited<ReturnType<typeof kakaoKeywordSearch>>;
  let ours: Awaited<ReturnType<typeof fetchOurPlaces>>;
  if (branchPoint) {
    if (parallelSavedPrefetch) {
      const oursP = fetchOurPlaces(admin, searchQ, biasPoint ?? mapCenter);
      anchorResolved = await anchorP;
      kakaoBias = anchorResolved ? { lat: anchorResolved.lat, lng: anchorResolved.lng } : biasPoint;
      [kakao0, ours] = await Promise.all([
        kakaoKeywordSearch(searchQ, kakaoBias, firstKakaoBudget, firstScreenNeed),
        oursP,
      ]);
    } else {
      anchorResolved = await anchorP;
      kakaoBias = anchorResolved ? { lat: anchorResolved.lat, lng: anchorResolved.lng } : biasPoint;
      const rpcCenter = anchorResolved ?? biasPoint ?? mapCenter;
      [kakao0, ours] = await Promise.all([
        kakaoKeywordSearch(searchQ, kakaoBias, firstKakaoBudget, firstScreenNeed),
        fetchOurPlaces(admin, searchQ, rpcCenter),
      ]);
    }
  } else {
    const rpcCenterInitial = biasPoint ?? mapCenter;
    [anchorResolved, kakao0, ours] = await Promise.all([
      anchorP,
      kakaoKeywordSearch(searchQ, kakaoBias, firstKakaoBudget, firstScreenNeed),
      fetchOurPlaces(admin, searchQ, rpcCenterInitial),
    ]);
  }

  let kakao = kakao0;

  const failReason = classifyKakaoFailure(kakao.error, kakao.timedOut || kakao.ms > KAKAO_KF_TIMEOUT_MS);
  if (failReason) {
    const origin = anchorResolved ?? biasPoint;
    const hits = fallbackRankedHits(ours.places, searchQ, origin, limit);
    return {
      ok: true,
      data: {
        hits,
        diag: {
          ms: Date.now() - t0,
          dbMs: ours.dbMs,
          kakaoMs: kakao.ms,
          kakaoCalls: kakao.calls,
          dbError: ours.dbError,
          kakaoError: kakao.error,
          fallback: true,
          fallbackReason: failReason,
          anchor: anchorResolved,
          typoCorrection: null,
        },
      },
    };
  }

  // Choseong expand succeeded with Kakao hits → reuse typo banner.
  if (choseongExpanded && kakao.hits.length > 0) {
    typoCorrection = { original: q, corrected: choseongExpanded };
  }

  // Kakao success with 0 hits → optional famous-name typo re-search (remaining call budget).
  // Skip when choseong already consumed the primary query (avoid double reinterpret).
  if (!skipTypoCorrection && !choseongExpanded && kakao.hits.length === 0) {
    const remaining = KAKAO_KF_MAX_CALLS - kakao.calls;
    const suggestion = remaining > 0 ? suggestFamousTypoCorrection(searchQ, ours.places) : null;
    if (suggestion && suggestion !== searchQ) {
      const retry = await kakaoKeywordSearch(suggestion, kakaoBias ?? biasPoint, remaining, firstScreenNeed);
      kakao = {
        hits: retry.hits,
        calls: kakao.calls + retry.calls,
        error: retry.error,
        ms: kakao.ms + retry.ms,
        kakao1Ms: kakao.kakao1Ms,
        kakao2Ms: retry.kakao1Ms,
        timedOut: kakao.timedOut || retry.timedOut,
      };
      if (retry.hits.length > 0) {
        searchQ = suggestion;
        typoCorrection = { original: q, corrected: suggestion };
      }
    }
  }

  // Branch "…점": if <3 Kakao hits within 1km of anchor, one refill without 점
  // (e.g. 스타벅스 강남역점 → 스타벅스 강남역). Keeps total Kakao calls ≤ 2.
  if (branchPoint && anchorResolved && kakao.hits.length > 0) {
    const nearN = countHitsWithinAnchor(kakao.hits, anchorResolved, STATION_BRANCH_NEAR_M);
    const remaining = KAKAO_KF_MAX_CALLS - kakao.calls;
    const stripped = stripBranchPointSuffixes(searchQ);
    if (nearN < 3 && remaining > 0 && stripped && stripped !== searchQ) {
      const refillBias = { lat: anchorResolved.lat, lng: anchorResolved.lng };
      const refill = await kakaoKeywordSearch(stripped, refillBias, remaining, firstScreenNeed);
      if (!refill.error && refill.hits.length) {
        kakao = {
          hits: mergeKakaoHitsUnique(kakao.hits, refill.hits),
          calls: kakao.calls + refill.calls,
          error: null,
          ms: kakao.ms + refill.ms,
          kakao1Ms: kakao.kakao1Ms,
          kakao2Ms: refill.kakao1Ms,
          timedOut: kakao.timedOut || refill.timedOut,
        };
      } else {
        kakao = {
          ...kakao,
          calls: kakao.calls + refill.calls,
          ms: kakao.ms + refill.ms,
          kakao2Ms: refill.kakao1Ms,
          timedOut: kakao.timedOut || refill.timedOut,
        };
      }
    }
  }

  const points = [
    ...kakao.hits.map((h) => ({ lat: h.lat, lng: h.lng })),
    ...ours.places.map((h) => ({ lat: h.lat, lng: h.lng })),
  ].slice(0, limit);
  const savedT0 = Date.now();
  const saved =
    savedPrefetchP && savedPrefetchBox && pointsInsideBox(points, savedPrefetchBox)
      ? await savedPrefetchP
      : await fetchSavedNear(admin, points);
  const savedMs = Date.now() - savedT0;
  // Exact-name #1 uses region/station anchor when present, else map/my bias.
  const origin = anchorResolved ?? biasPoint;
  const mergeT0 = Date.now();
  const hits = mergeKakaoFirst(kakao.hits, ours.places, searchQ, saved, limit, origin);
  const mergeMs = Date.now() - mergeT0;

  return {
    ok: true,
    data: {
      hits,
      diag: {
        ms: Date.now() - t0,
        dbMs: ours.dbMs,
        kakaoMs: kakao.ms,
        kakaoCalls: kakao.calls,
        dbError: ours.dbError,
        kakaoError: null,
        fallback: false,
        fallbackReason: null,
        anchor: anchorResolved,
        typoCorrection,
        ...( { kakao1Ms: kakao.kakao1Ms, kakao2Ms: kakao.kakao2Ms, savedMs, mergeMs } as Record<string, unknown> ),
      },
    },
  };
}
