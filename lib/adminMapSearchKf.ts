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
  placeDisplayName,
  rankMergedHits,
  type KakaoKeywordHit,
  type OurHit,
  type OurPlaceHit,
} from "@/lib/adminMapSearch";
import { countSavedUsers, distanceMeters, placeNamesMatch, type SavedPlaceLite } from "@/lib/mapPlaceMatch";

export const KAKAO_KF_TIMEOUT_MS = 1500;
export const KAKAO_KF_PAGE_SIZE = 15;
export const KAKAO_KF_MAX_CALLS = 2;
export const PINMAP_APPEND_MAX = 5;
export const PINMAP_MATCH_RADIUS_M = 100;
/** Exact DB name match within this of search origin (region anchor ?? bias) → force #1. */
export const EXACT_NAME_BIAS_RADIUS_M = 2000;
/** Use my location as bias when within this of the map center. */
export const MY_BIAS_MAX_M = 1000;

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
  const exact = pickExactNearOrigin(ours, query, origin, saved);
  const { kakao: orderedKakao, pinnedOur } = pinExactDbFirst(kakao, exact);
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
