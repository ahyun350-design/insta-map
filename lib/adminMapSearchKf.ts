/**
 * Kakao-first admin MapLibre search merge (pure helpers).
 * Kakao order preserved; PinMap badge + our-only append; never stores Kakao rows.
 */

import {
  RESULT_LIMIT,
  chainAwareNamesMatch,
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

/**
 * Kakao-first merge: Kakao order (+ badges) then our-only appends.
 * Does **not** use rankMergedHits / old-engine similarity fill.
 */
export function mergeKakaoFirst(
  kakao: KakaoKeywordHit[],
  ours: OurPlaceHit[],
  query: string,
  saved: SavedPlaceLite[] = [],
  limit: number = RESULT_LIMIT,
): OurHit[] {
  const enriched = enrichKakaoWithPinmap(kakao, ours, saved);
  const extras = appendOurOnlyHits(enriched, ours, query, PINMAP_APPEND_MAX);
  // Attach save counts on append rows too.
  const extrasWithSaves = extras.map((p) => {
    const n = countSavedUsers(placeDisplayName(p), p.lat, p.lng, saved, PINMAP_MATCH_RADIUS_M);
    return n > 0 ? { ...p, pinSaveCount: n } : p;
  });
  return [...enriched, ...extrasWithSaves].slice(0, Math.max(limit, enriched.length + extrasWithSaves.length));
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
