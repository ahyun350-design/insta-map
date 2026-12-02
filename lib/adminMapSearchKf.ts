/**
 * Kakao-first admin MapLibre search merge (pure helpers).
 * Kakao order preserved; PinMap badge + our-only append; never stores Kakao rows.
 * Exact DB name (normalized + chain aliases) within 2km of search origin → force #1.
 */

import {
  CHAIN_ALIASES,
  RESULT_LIMIT,
  canonicalPlaceName,
  chainAliasQuery,
  chainAwareNamesMatch,
  nameQueryForRpc,
  parseRegionNameQuery,
  peelBranchPointToken,
  placeDisplayName,
  rankMergedHits,
  type KakaoKeywordHit,
  type OurHit,
  type OurPlaceHit,
} from "@/lib/adminMapSearch";
import { koreaFamousLandmarkNames } from "@/lib/koreaMajorLabels";
import {
  countSavedUsers,
  distanceMeters,
  editDistanceAtMost1,
  normalizePlaceName,
  placeNamesMatch,
  type SavedPlaceLite,
} from "@/lib/mapPlaceMatch";

export const KAKAO_KF_TIMEOUT_MS = 1500;
export const KAKAO_KF_PAGE_SIZE = 15;
export const KAKAO_KF_MAX_CALLS = 2;
export const PINMAP_APPEND_MAX = 5;
export const PINMAP_MATCH_RADIUS_M = 100;
/** Exact DB name match within this of search origin (region anchor ?? bias) → force #1. */
export const EXACT_NAME_BIAS_RADIUS_M = 2000;
/** Use my location as bias when within this of the map center. */
export const MY_BIAS_MAX_M = 1000;

/** Major stations used for typo suggestion (edit-distance 1). */
const FAMOUS_STATIONS = [
  "홍대입구역",
  "홍대입구",
  "망원역",
  "합정역",
  "강남역",
  "성수역",
  "서울역",
  "시청역",
  "을지로입구역",
  "종로3가역",
  "동대문역",
  "건대입구역",
  "잠실역",
  "여의도역",
  "이태원역",
  "한강진역",
  "경복궁역",
  "안국역",
  "명동역",
  "신촌역",
  "이대역",
  "공덕역",
  "디지털미디어시티역",
  "김포공항역",
  "고속터미널역",
  "교대역",
  "선릉역",
  "역삼역",
  "삼성역",
  "종합운동장역",
  "왕십리역",
  "성신여대입구역",
] as const;

type FamousCandidate = { key: string; display: string; rank: number };

let famousCandidateCache: FamousCandidate[] | null = null;

function preferChainDisplay(a: string, b: string): string {
  // Prefer the longer Korean spelling for Kakao keyword (스벅 → 스타벅스).
  return [...b].length >= [...a].length ? b : a;
}

function buildFamousCandidates(): FamousCandidate[] {
  if (famousCandidateCache) return famousCandidateCache;
  const byKey = new Map<string, FamousCandidate>();
  const add = (display: string, rank: number) => {
    const d = display.trim();
    if (d.length < 2) return;
    const key = normalizePlaceName(d);
    if (key.length < 2) return;
    const prev = byKey.get(key);
    if (!prev || rank < prev.rank || (rank === prev.rank && d.length > prev.display.length)) {
      byKey.set(key, { key, display: d, rank });
    }
  };
  for (const name of koreaFamousLandmarkNames()) add(name, 1);
  for (const name of FAMOUS_STATIONS) add(name, 1);
  for (const [k, v] of Object.entries(CHAIN_ALIASES)) {
    const display = preferChainDisplay(k, v);
    add(display, 2);
    add(k, 2);
    add(v, 2);
  }
  // Common full chain spellings used in Kakao / 상가.
  for (const extra of [
    "스타벅스",
    "이디야커피",
    "메가엠지씨커피",
    "투썸플레이스",
    "컴포즈커피",
    "빽다방",
    "맥도날드",
    "블루보틀",
    "배스킨라빈스",
    "파리바게뜨",
    "올리브영",
  ]) {
    add(extra, 2);
  }
  // Neighbourhood nicknames for choseong expand (ㅎㄷ→홍대, ㄱㄴ→강남…).
  for (const nick of [
    "홍대",
    "건대",
    "이대",
    "성수",
    "합정",
    "망원",
    "연남",
    "잠실",
    "여의도",
    "강남",
    "신촌",
    "이태원",
    "한남",
    "명동",
    "을지로",
  ]) {
    add(nick, 3);
  }
  famousCandidateCache = [...byKey.values()];
  return famousCandidateCache;
}

/**
 * When Kakao returned 0 hits: suggest a famous chain / landmark / station name
 * within edit distance 1 of the query (normalized). Uses catalog hits when present.
 * Returns null when no safe suggestion (never fuzzy beyond edit-1).
 */
export function suggestFamousTypoCorrection(
  query: string,
  ours: OurPlaceHit[] = [],
): string | null {
  const q = query.trim();
  if (q.length < 2 || /\s/.test(q)) return null; // single-token typos only
  const qKey = normalizePlaceName(q);
  if (qKey.length < 2) return null;

  const pool = [...buildFamousCandidates()];
  for (const p of ours) {
    if (p.source !== "tour" && p.source !== "landmark" && p.source !== "station") continue;
    const display = placeDisplayName(p).trim() || p.name;
    const key = normalizePlaceName(display);
    if (key.length < 2) continue;
    pool.push({ key, display: p.name.trim() || display, rank: 0 });
  }

  let best: FamousCandidate | null = null;
  for (const c of pool) {
    if (c.key === qKey) continue; // already exact — no "correction"
    if (!editDistanceAtMost1(qKey, c.key)) continue;
    if (
      !best ||
      c.rank < best.rank ||
      (c.rank === best.rank && c.display.length > best.display.length)
    ) {
      best = c;
    }
  }
  return best?.display ?? null;
}

export type SearchBias = { lat: number; lng: number; source: "my" | "map" | "none" };

export function resolveSearchBias(
  mapCenter: { lat: number; lng: number } | null,
  myLocation: { lat: number; lng: number } | null,
): SearchBias {
  const mapOk =
    mapCenter && Number.isFinite(mapCenter.lat) && Number.isFinite(mapCenter.lng) ? mapCenter : null;
  const myOk =
    myLocation && Number.isFinite(myLocation.lat) && Number.isFinite(myLocation.lng) ? myLocation : null;
  if (myOk && mapOk && distanceMeters(myOk.lat, myOk.lng, mapOk.lat, mapOk.lng) <= MY_BIAS_MAX_M) {
    return { lat: myOk.lat, lng: myOk.lng, source: "my" };
  }
  if (mapOk) return { lat: mapOk.lat, lng: mapOk.lng, source: "map" };
  if (myOk) return { lat: myOk.lat, lng: myOk.lng, source: "my" };
  return { lat: NaN, lng: NaN, source: "none" };
}

/** Split query into meaningful tokens (≥1 char after trim). */
export function queryTokens(q: string): string[] {
  return q
    .trim()
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 1);
}

/** 1–2 character keyword queries (after trim); address path uses its own gates. */
export function isShortKeywordQuery(q: string): boolean {
  const t = q.trim();
  return t.length >= 1 && t.length <= 2;
}

const CHOSEONG = [
  "ㄱ",
  "ㄲ",
  "ㄴ",
  "ㄷ",
  "ㄸ",
  "ㄹ",
  "ㅁ",
  "ㅂ",
  "ㅃ",
  "ㅅ",
  "ㅆ",
  "ㅇ",
  "ㅈ",
  "ㅉ",
  "ㅊ",
  "ㅋ",
  "ㅌ",
  "ㅍ",
  "ㅎ",
] as const;

/** Hangul syllable → leading choseong only; bare choseong kept; other scripts skipped. */
export function hangulChoseong(s: string): string {
  let out = "";
  for (const ch of s) {
    const code = ch.charCodeAt(0);
    if (code >= 0xac00 && code <= 0xd7a3) {
      out += CHOSEONG[Math.floor((code - 0xac00) / 588)] ?? "";
    } else if (code >= 0x3131 && code <= 0x314e) {
      out += ch;
    }
  }
  return out;
}

/** True when the whole query is 2+ Hangul choseong jamo (no syllables / latin). */
export function isChoseongOnlyQuery(q: string): boolean {
  const t = q.trim().replace(/\s+/g, "");
  if (t.length < 2) return false;
  return /^[ㄱ-ㅎ]+$/.test(t);
}

/**
 * Common choseong typings that don't equal hangulChoseong(display)
 * (e.g. 맥도날드 → users type ㅁㅋㄷㄴㄷ from "Mc", not ㅁㄷㄴㄷ).
 */
const CHOSEONG_QUERY_ALIASES: Readonly<Record<string, string>> = {
  // "Mc" → ㅋ; hangulChoseong("맥도날드") is ㅁㄷㄴㄷ, not what users type.
  ㅁㅋㄷㄴㄷ: "맥도날드",
};

/**
 * Expand pure-choseong query to a famous chain / landmark / station / saved name.
 * Exact choseong match only (no fuzzy), plus a tiny alias table for known typings.
 * Prefer longer display among same rank.
 */
export function suggestChoseongExpansion(
  query: string,
  extraNames: string[] = [],
): string | null {
  if (!isChoseongOnlyQuery(query)) return null;
  const qCho = hangulChoseong(query.trim().replace(/\s+/g, ""));
  if (qCho.length < 2) return null;

  const aliased = CHOSEONG_QUERY_ALIASES[qCho];
  if (aliased) return aliased;

  type Cand = { display: string; rank: number; len: number };
  const pool: Cand[] = [];
  for (const c of buildFamousCandidates()) {
    pool.push({ display: c.display, rank: c.rank, len: c.display.length });
  }
  for (const raw of extraNames) {
    const d = raw.trim();
    if (d.length < 2) continue;
    pool.push({ display: d, rank: 3, len: d.length });
  }

  let best: Cand | null = null;
  for (const c of pool) {
    if (hangulChoseong(c.display) !== qCho) continue;
    if (
      !best ||
      c.rank < best.rank ||
      (c.rank === best.rank && c.len > best.len)
    ) {
      best = c;
    }
  }
  return best?.display ?? null;
}

/**
 * Nonsense / keyboard-mash repeats that should return 0 hits (no Kakao).
 * - Same 1–3 char chunk repeated ≥3 times covering most of the string
 * - Alternating 2-char pattern (xyxyxy…) covering most of the string
 */
export function isNonsenseRepeatQuery(q: string): boolean {
  const t = q.trim().replace(/\s+/g, "");
  if (t.length < 6) return false;
  // chunk repeat: "없음없음없음", "가가가가가가"
  for (let n = 1; n <= 3; n++) {
    if (t.length < n * 3) continue;
    const chunk = t.slice(0, n);
    if (!chunk) continue;
    let i = 0;
    while (i + n <= t.length && t.slice(i, i + n) === chunk) i += n;
    if (i >= t.length * 0.8 && i / n >= 3) return true;
  }
  // 2-char alternating: xyxyxy…
  if (t.length >= 6) {
    const a = t[0]!;
    const b = t[1]!;
    if (a !== b) {
      let ok = true;
      for (let i = 0; i < t.length; i++) {
        if (t[i] !== (i % 2 === 0 ? a : b)) {
          ok = false;
          break;
        }
      }
      if (ok) return true;
    }
  }
  return false;
}

/** Name+region (with or without trailing 점 on the region token). */
export function isRegionBranchQuery(query: string): boolean {
  const { regionTokens, nameTokens } = parseRegionNameQuery(query);
  return regionTokens.length > 0 && nameTokens.length > 0;
}

/** Reorder Kakao hits by distance to origin (stable). Used for short keyword queries. */
export function reorderKakaoByDistance(
  kakao: KakaoKeywordHit[],
  origin: { lat: number; lng: number } | null,
): KakaoKeywordHit[] {
  if (!kakao.length || !origin || !Number.isFinite(origin.lat) || !Number.isFinite(origin.lng)) {
    return kakao;
  }
  return [...kakao]
    .map((k, i) => ({ k, i, d: distanceMeters(origin.lat, origin.lng, k.lat, k.lng) }))
    .sort((a, b) => a.d - b.d || a.i - b.i)
    .map((x) => x.k);
}

function haystack(hit: OurPlaceHit | KakaoKeywordHit): string {
  if (hit.kind === "kakao") {
    return [hit.name, hit.category ?? "", hit.address ?? ""].join(" ");
  }
  return [placeDisplayName(hit), hit.category ?? "", hit.address ?? "", hit.source].join(" ");
}

/** True when every query token appears in the hit's name/category/address (case-insensitive). */
export function hitContainsAllTokens(hit: OurPlaceHit | KakaoKeywordHit, tokens: string[]): boolean {
  if (!tokens.length) return false;
  const hay = haystack(hit).toLowerCase().replace(/\s+/g, "");
  return tokens.every((t) => hay.includes(t.toLowerCase().replace(/\s+/g, "")));
}

export function isSamePinPlace(
  a: { name: string; lat: number; lng: number },
  b: { name: string; lat: number; lng: number },
  radiusM = PINMAP_MATCH_RADIUS_M,
): boolean {
  if (!placeNamesMatch(a.name, b.name) && !chainAwareNamesMatch(a.name, b.name)) return false;
  return distanceMeters(a.lat, a.lng, b.lat, b.lng) <= radiusM;
}

/** Prefer PinMap-saved (saveCount>0) and poi-like catalog sources for append ordering. */
function appendPriority(h: OurPlaceHit): number {
  const saves = h.pinSaveCount ?? 0;
  if (saves > 0) return 0;
  if (h.source === "tour" || h.source === "landmark") return 1;
  if (h.source === "station") return 2;
  if (h.source === "sangga") return 3;
  return 4;
}

/**
 * Enrich Kakao hits with pinSaveCount from nearby saved places / our rows.
 * Preserves Kakao order exactly.
 */
export function enrichKakaoWithPinmap(
  kakao: KakaoKeywordHit[],
  ours: OurPlaceHit[],
  saved: SavedPlaceLite[],
): KakaoKeywordHit[] {
  return kakao.map((k) => {
    let pinSaveCount = countSavedUsers(k.name, k.lat, k.lng, saved, PINMAP_MATCH_RADIUS_M);
    if (pinSaveCount === 0) {
      const match = ours.find((p) =>
        isSamePinPlace(
          { name: placeDisplayName(p), lat: p.lat, lng: p.lng },
          { name: k.name, lat: k.lat, lng: k.lng },
        ),
      );
      if (match?.pinSaveCount) pinSaveCount = match.pinSaveCount;
      else if (match) {
        // Matched our catalog/sangga row — still show badge when any savers exist under that name.
        pinSaveCount = countSavedUsers(
          placeDisplayName(match),
          match.lat,
          match.lng,
          saved,
          PINMAP_MATCH_RADIUS_M,
        );
      }
    }
    return pinSaveCount > 0 ? { ...k, pinSaveCount } : { ...k, pinSaveCount: pinSaveCount || null };
  });
}

/**
 * Our places not already represented in Kakao, requiring all query tokens.
 * Max PINMAP_APPEND_MAX; PinMap-saved / poi preferred. Also runs when Kakao is empty.
 */
export function appendOurOnlyHits(
  kakao: KakaoKeywordHit[],
  ours: OurPlaceHit[],
  query: string,
  limit: number = PINMAP_APPEND_MAX,
): OurPlaceHit[] {
  // Short queries: Kakao-as-is only — never pad with our prefix-like hits.
  if (isShortKeywordQuery(query)) return [];
  const tokens = queryTokens(query);
  if (!tokens.length || limit <= 0) return [];
  const candidates = ours
    .filter((p) => hitContainsAllTokens(p, tokens))
    .filter(
      (p) =>
        !kakao.some((k) =>
          isSamePinPlace(
            { name: placeDisplayName(p), lat: p.lat, lng: p.lng },
            { name: k.name, lat: k.lat, lng: k.lng },
          ),
        ),
    )
    .map((p, i) => ({ p, i, pri: appendPriority(p) }))
    .sort((a, b) => a.pri - b.pri || a.i - b.i)
    .map((x) => x.p);
  return candidates.slice(0, limit);
}

/** True when `canon` is a known chain root (alias table), not a random POI name. */
function isKnownChainRoot(canon: string): boolean {
  if (!canon || canon.length < 2) return false;
  for (const [k, v] of Object.entries(CHAIN_ALIASES)) {
    if (canonicalPlaceName(k) === canon || canonicalPlaceName(v) === canon) return true;
  }
  return Boolean(chainAliasQuery(canon));
}

/**
 * Exact name only (normalized + chain aliases). No typo / containment / similarity.
 * - Full display or bare name equals the query, or
 * - Peeled brand (region removed) equals place name, or
 * - Known chain brand is the exact leading root of the place name (branch suffix OK).
 */
export function isExactDbNameMatch(query: string, place: OurPlaceHit): boolean {
  const qFull = canonicalPlaceName(query.trim());
  if (!qFull) return false;
  const peeled = nameQueryForRpc(query);
  const qBrand = canonicalPlaceName((peeled ?? query).trim());
  const display = canonicalPlaceName(placeDisplayName(place));
  const name = canonicalPlaceName(place.name);

  if (display === qFull || name === qFull) {
    // Reject sangga "경복궁 서교점" style: bare name equals query but display adds non-chain branch.
    if (display === qFull) return true;
    if (display === name) return true;
    if (place.source !== "sangga") return true;
    if (place.branch && isKnownChainRoot(name)) return true;
    return false;
  }

  if (peeled && (name === qBrand || display === qBrand)) return true;

  // Chain brand exact as leading root: "빽다방홍대입구점" / "메가엠지씨커피성수역점".
  if (isKnownChainRoot(qBrand) && (name.startsWith(qBrand) || display.startsWith(qBrand))) {
    return true;
  }
  return false;
}

/** Catalog / station twins may sit slightly farther than shop pin-radius. */
export const EXACT_TWIN_CATALOG_RADIUS_M = 500;

/** Same place for exact-#1 Kakao twin: distance + prefix/equality — not loose containment. */
export function isExactPlaceTwin(
  a: { name: string; lat: number; lng: number },
  b: { name: string; lat: number; lng: number },
  radiusM = PINMAP_MATCH_RADIUS_M,
): boolean {
  if (distanceMeters(a.lat, a.lng, b.lat, b.lng) > radiusM) return false;
  const ca = canonicalPlaceName(a.name);
  const cb = canonicalPlaceName(b.name);
  if (!ca || !cb) return false;
  if (ca === cb) return true;
  return ca.startsWith(cb) || cb.startsWith(ca);
}

function twinRadiusFor(exact: OurPlaceHit): number {
  if (
    exact.source === "station" ||
    exact.source === "tour" ||
    exact.source === "landmark" ||
    exact.source === "dong" ||
    exact.source === "gu" ||
    exact.source === "si"
  ) {
    return EXACT_TWIN_CATALOG_RADIUS_M;
  }
  return PINMAP_MATCH_RADIUS_M;
}

function savedAsPlaceHits(saved: SavedPlaceLite[]): OurPlaceHit[] {
  const out: OurPlaceHit[] = [];
  for (let i = 0; i < saved.length; i++) {
    const s = saved[i]!;
    if (!s.name || !Number.isFinite(s.lat) || !Number.isFinite(s.lng)) continue;
    out.push({
      kind: "place",
      id: `places:${s.user_id ?? i}:${s.name}`,
      source: "sangga",
      name: s.name,
      branch: null,
      category: null,
      address: null,
      floor: null,
      lat: s.lat as number,
      lng: s.lng as number,
      distM: null,
      score: 300,
    });
  }
  return out;
}

/**
 * Closest our/places row whose name is exact (normalized + chain aliases) within
 * `radiusM` of `origin`. No typo / similarity boost.
 */
export function pickExactNearOrigin(
  ours: OurPlaceHit[],
  query: string,
  origin: { lat: number; lng: number } | null,
  saved: SavedPlaceLite[] = [],
  radiusM: number = EXACT_NAME_BIAS_RADIUS_M,
): OurPlaceHit | null {
  if (!origin || !Number.isFinite(origin.lat) || !Number.isFinite(origin.lng)) return null;
  const pool = [...ours, ...savedAsPlaceHits(saved)];
  let best: OurPlaceHit | null = null;
  let bestD = Infinity;
  for (const p of pool) {
    if (!isExactDbNameMatch(query, p)) continue;
    const d = distanceMeters(origin.lat, origin.lng, p.lat, p.lng);
    if (d > radiusM) continue;
    if (d < bestD) {
      best = p;
      bestD = d;
    }
  }
  return best;
}

/** Chain+station branch: keep hits within this of the station above farther ones. */
export const STATION_BRANCH_NEAR_M = 1000;

/** True when query has a "…역점" (or peeled …역) branch-point token. */
export function isStationBranchPointQuery(query: string): boolean {
  return query
    .trim()
    .split(/\s+/)
    .some((w) => {
      const peeled = peelBranchPointToken(w);
      return peeled != null && /역$/.test(peeled);
    });
}

/** "스타벅스 강남역점" → "스타벅스 강남역" (strip trailing 점 from branch tokens only). */
export function stripBranchPointSuffixes(query: string): string {
  return query
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => peelBranchPointToken(w) ?? w)
    .join(" ");
}

export function countHitsWithinAnchor(
  hits: Array<{ lat: number; lng: number }>,
  anchor: { lat: number; lng: number } | null,
  radiusM: number,
): number {
  if (!anchor || !Number.isFinite(anchor.lat) || !Number.isFinite(anchor.lng)) return 0;
  return hits.filter((h) => distanceMeters(anchor.lat, anchor.lng, h.lat, h.lng) <= radiusM).length;
}

/**
 * Chain + region branch (with or without trailing 점): reorder Kakao by anchor.
 * Exact full-name match wins #1. Prefer names/addresses carrying a region token,
 * then hits within STATION_BRANCH_NEAR_M, then distance.
 */
export function reorderKakaoByBranchAnchor(
  kakao: KakaoKeywordHit[],
  query: string,
  anchor: { lat: number; lng: number } | null,
): KakaoKeywordHit[] {
  if (!kakao.length || !anchor || !Number.isFinite(anchor.lat) || !Number.isFinite(anchor.lng)) {
    return kakao;
  }
  const { regionTokens, nameTokens } = parseRegionNameQuery(query);
  if (!regionTokens.length || !nameTokens.length) return kakao;

  const hasBranchPoint = query
    .trim()
    .split(/\s+/)
    .some((w) => peelBranchPointToken(w) != null);

  const regionKeys = regionTokens
    .map((t) => canonicalPlaceName(t))
    .filter((t) => t.length >= 2);
  const hitHasRegion = (k: KakaoKeywordHit): boolean => {
    if (!regionKeys.length) return false;
    const hay = canonicalPlaceName(`${k.name} ${k.address ?? ""}`);
    return regionKeys.some((r) => hay.includes(r));
  };

  // Plain "체인 동네" (no 점): keep Kakao accuracy order (oracle-stable).
  // "…점" continues below with near-anchor reorder.
  if (!hasBranchPoint) return kakao;

  const qCanon = canonicalPlaceName(query.trim());
  const scored = kakao.map((k, i) => ({
    k,
    i,
    exact: qCanon.length > 0 && canonicalPlaceName(k.name) === qCanon,
    regionHit: hitHasRegion(k),
    d: distanceMeters(anchor.lat, anchor.lng, k.lat, k.lng),
  }));
  scored.sort((a, b) => {
    if (a.exact !== b.exact) return Number(b.exact) - Number(a.exact);
    // Prefer region token in name/address (avoids "7번출구" beating "강남역점").
    if (a.regionHit !== b.regionHit) return Number(b.regionHit) - Number(a.regionHit);
    const aNear = a.d <= STATION_BRANCH_NEAR_M;
    const bNear = b.d <= STATION_BRANCH_NEAR_M;
    if (aNear !== bNear) return Number(bNear) - Number(aNear);
    return a.d - b.d || a.i - b.i;
  });
  return scored.map((x) => x.k);
}

/** Merge Kakao pages / refill without duplicate ids (first wins). */
export function mergeKakaoHitsUnique(
  primary: KakaoKeywordHit[],
  extra: KakaoKeywordHit[],
): KakaoKeywordHit[] {
  const seen = new Set(primary.map((h) => h.id));
  const out = [...primary];
  for (const h of extra) {
    if (seen.has(h.id)) continue;
    seen.add(h.id);
    out.push(h);
  }
  return out;
}

/**
 * Force exact DB match to #1. If Kakao already has the same place, promote that Kakao
 * row (no duplicate). Otherwise insert our row ahead of Kakao.
 */
export function pinExactDbFirst(
  kakao: KakaoKeywordHit[],
  exact: OurPlaceHit | null,
): { kakao: KakaoKeywordHit[]; pinnedOur: OurPlaceHit | null } {
  if (!exact) return { kakao, pinnedOur: null };
  const twinR = twinRadiusFor(exact);
  const twinIdx = kakao.findIndex((k) =>
    isExactPlaceTwin(
      { name: placeDisplayName(exact), lat: exact.lat, lng: exact.lng },
      { name: k.name, lat: k.lat, lng: k.lng },
      twinR,
    ),
  );
  if (twinIdx >= 0) {
    const twin = kakao[twinIdx]!;
    const rest = kakao.filter((_, i) => i !== twinIdx);
    return { kakao: [twin, ...rest], pinnedOur: null };
  }
  return { kakao, pinnedOur: exact };
}

/**
 * Kakao-first merge: Kakao order (+ badges) then our-only appends.
 * Exact DB name within 2km of `origin` is pinned #1 (Kakao twin preferred).
 * Short queries: distance-reorder only; no exact pin / our-append (no prefix overboost).
 * Does **not** use rankMergedHits / old-engine similarity / typo fill.
 */
export function mergeKakaoFirst(
  kakao: KakaoKeywordHit[],
  ours: OurPlaceHit[],
  query: string,
  saved: SavedPlaceLite[] = [],
  limit: number = RESULT_LIMIT,
  origin: { lat: number; lng: number } | null = null,
): OurHit[] {
  if (isShortKeywordQuery(query)) {
    // Keep Kakao accuracy order (bias already applied at fetch). No exact-pin /
    // our-append — those over-boost weak prefixes on 1–2 char queries.
    const enrichedShort = enrichKakaoWithPinmap(kakao, ours, saved);
    return enrichedShort.slice(0, Math.max(limit, enrichedShort.length));
  }
  const byAnchor = reorderKakaoByBranchAnchor(kakao, query, origin);
  let exact = pickExactNearOrigin(ours, query, origin, saved);
  // Region+name: if Kakao #1's *name* already carries a region token, keep it
  // (oracle-stable). Address-only 강남구 hits still allow exact pin rescue.
  if (exact && isRegionBranchQuery(query) && byAnchor[0]) {
    const { regionTokens } = parseRegionNameQuery(query);
    const hay = canonicalPlaceName(byAnchor[0].name);
    const kakaoHasRegion = regionTokens.some(
      (t) => t.length >= 2 && hay.includes(canonicalPlaceName(t)),
    );
    if (kakaoHasRegion) exact = null;
  }
  const { kakao: orderedKakao, pinnedOur } = pinExactDbFirst(byAnchor, exact);
  const enriched = enrichKakaoWithPinmap(orderedKakao, ours, saved);
  const extras = appendOurOnlyHits(enriched, ours, query, PINMAP_APPEND_MAX).filter(
    (p) =>
      !pinnedOur ||
      !isSamePinPlace(
        { name: placeDisplayName(p), lat: p.lat, lng: p.lng },
        { name: placeDisplayName(pinnedOur), lat: pinnedOur.lat, lng: pinnedOur.lng },
      ),
  );
  const extrasWithSaves = extras.map((p) => {
    const n = countSavedUsers(placeDisplayName(p), p.lat, p.lng, saved, PINMAP_MATCH_RADIUS_M);
    return n > 0 ? { ...p, pinSaveCount: n } : p;
  });
  let head: OurHit[] = enriched;
  if (pinnedOur) {
    const n = countSavedUsers(
      placeDisplayName(pinnedOur),
      pinnedOur.lat,
      pinnedOur.lng,
      saved,
      PINMAP_MATCH_RADIUS_M,
    );
    const pinned = n > 0 ? { ...pinnedOur, pinSaveCount: n } : pinnedOur;
    head = [pinned, ...enriched];
  }
  return [...head, ...extrasWithSaves].slice(0, Math.max(limit, head.length + extrasWithSaves.length));
}

/**
 * Old engine fallback when Kakao fails / times out / quota.
 * Addresses (if any) already folded into `ours` by the caller.
 */
export function fallbackRankedHits(
  ours: OurHit[],
  query: string,
  origin: { lat: number; lng: number } | null,
  limit: number = RESULT_LIMIT,
): OurHit[] {
  return rankMergedHits(ours, [], query, origin, limit);
}

export type KakaoKfFailureReason = "timeout" | "quota" | "http_error" | "fetch_failed" | "no_key" | null;

export function classifyKakaoFailure(error: string | null, timedOut: boolean): KakaoKfFailureReason {
  if (timedOut || error === "timeout") return "timeout";
  if (!error) return null;
  if (error === "no_key") return "no_key";
  if (/429|quota/i.test(error)) return "quota";
  if (/^http_/.test(error)) return "http_error";
  return "fetch_failed";
}
