/**
 * User-facing Kakao-first search helpers (flag, safe response, kakao-day counter key).
 * Does not call Kakao or store search queries.
 */

import {
  placeDisplayName,
  toSearchRow,
  type KakaoKeywordHit,
  type MapSearchKfApiResponse,
  type OurHit,
  type OurPlaceHit,
} from "@/lib/adminMapSearch";

export const USER_SEARCH_KF_CONFIG_KEY = "user_search_kf_enabled";
/** Anonymous daily Kakao REST call total (no user id / query text). */
export const USER_SEARCH_KF_KAKAO_DAY_KEY = "user_search_kf_kakao_day";

/** Client abort for user KF fetch; on timeout fall back to legacy Places. */
export const USER_SEARCH_KF_CLIENT_TIMEOUT_MS = 4000;

export type UserSearchKfApiResponse = {
  hits: OurHit[];
  typoCorrection?: { original: string; corrected: string } | null;
  anchor?: { lat: number; lng: number } | null;
};

/** Kakao Places-shaped row for existing user sheet / pins / native searchPinPlaceById. */
export type UserSearchKakaoPlace = {
  id: string;
  place_name: string;
  category_name?: string;
  road_address_name?: string;
  address_name?: string;
  phone?: string;
  place_url?: string;
  y?: string;
  x?: string;
  pinSaveCount?: number | null;
  _pindHit?: OurPlaceHit | { kind: "address"; id: string; roadAddr: string; jibunAddr: string | null; buildingName: string | null };
};

export function parseUserSearchKfEnabled(raw: unknown): boolean {
  if (raw === true) return true;
  if (raw === false) return false;
  if (typeof raw === "number") return raw !== 0;
  if (typeof raw === "string") {
    const s = raw.trim().toLowerCase();
    if (s === "true" || s === "1") return true;
    if (s === "false" || s === "0") return false;
  }
  if (raw && typeof raw === "object") {
    const o = raw as { enabled?: unknown; value?: unknown };
    if (typeof o.enabled === "boolean") return o.enabled;
    if (typeof o.value === "boolean") return o.value;
  }
  // Missing / unparsable → off (safe default).
  return false;
}

/** Strip diag, internal scores, admin-only fields from KF response. */
export function toUserSearchKfResponse(full: MapSearchKfApiResponse): UserSearchKfApiResponse {
  const hits = full.hits.map((h): OurHit => {
    if (h.kind === "place") {
      const { score: _score, distM: _distM, ...rest } = h;
      return { ...rest, distM: null, score: 0 } as OurPlaceHit;
    }
    return h;
  });
  const tip = full.diag.typoCorrection;
  const anchor = full.diag.anchor;
  return {
    hits,
    typoCorrection:
      tip && tip.original && tip.corrected
        ? { original: tip.original, corrected: tip.corrected }
        : null,
    anchor:
      anchor && Number.isFinite(anchor.lat) && Number.isFinite(anchor.lng)
        ? { lat: anchor.lat, lng: anchor.lng }
        : null,
  };
}

/** JSON body without score/dist internals (zeroed already) — drop score key for wire. */
export function serializeUserSearchKfResponse(res: UserSearchKfApiResponse): Record<string, unknown> {
  return {
    hits: res.hits.map((h) => {
      if (h.kind === "place") {
        const { score: _s, distM: _d, ...rest } = h;
        return rest;
      }
      return h;
    }),
    typoCorrection: res.typoCorrection ?? null,
    anchor: res.anchor ?? null,
  };
}

/** Hits → existing Kakao-shaped rows (coords required for pins). */
export function userHitsToKakaoPlaces(hits: OurHit[]): UserSearchKakaoPlace[] {
  const out: UserSearchKakaoPlace[] = [];
  for (const hit of hits) {
    const row = toSearchRow(hit);
    const lat = parseFloat(String(row.y ?? ""));
    const lng = parseFloat(String(row.x ?? ""));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    out.push({
      id: row.id,
      place_name: row.place_name,
      category_name: row.category_name,
      road_address_name: row.road_address_name,
      address_name: row.address_name,
      phone: row.phone,
      place_url: row.place_url,
      y: String(lat),
      x: String(lng),
      pinSaveCount: row.pinSaveCount ?? null,
      ...(row._pindHit ? { _pindHit: row._pindHit } : {}),
    });
  }
  return out;
}

/**
 * Native fullscreen searchPinPlaceById payload — same fields as Kakao Places docs
 * (`place_name`, `road_address_name`, `address_name`, `y`, `x`, `category_name`).
 */
export function userHitToNativeKakaoPlace(hit: OurHit, index: number): Record<string, unknown> | null {
  if (hit.kind === "address") return null;
  const name = hit.kind === "place" ? placeDisplayName(hit) : hit.name;
  const lat = hit.lat;
  const lng = hit.lng;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const address =
    hit.kind === "kakao"
      ? hit.address ?? ""
      : hit.address ?? "";
  const category =
    hit.kind === "kakao"
      ? hit.category ?? ""
      : hit.category ?? "";
  const id =
    hit.kind === "kakao"
      ? String(hit.id)
      : `pind-${hit.id}`;
  const place: Record<string, unknown> = {
    id,
    place_name: name,
    category_name: category,
    road_address_name: address,
    address_name: "",
    phone: hit.kind === "kakao" ? hit.phone ?? "" : "",
    place_url: hit.kind === "kakao" ? hit.placeUrl ?? "" : "",
    y: String(lat),
    x: String(lng),
  };
  // Preserve index key used by native marker id `search-${index}` consumers.
  void index;
  return place;
}

export type KakaoDayCounter = { date: string; calls: number };

export function todayUtcDateString(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function parseKakaoDayCounter(raw: unknown, today: string): KakaoDayCounter {
  if (raw && typeof raw === "object") {
    const o = raw as { date?: unknown; calls?: unknown };
    const date = typeof o.date === "string" ? o.date : "";
    const calls = Number(o.calls);
    if (date === today && Number.isFinite(calls) && calls >= 0) {
      return { date, calls: Math.floor(calls) };
    }
  }
  return { date: today, calls: 0 };
}

export function nextKakaoDayCounter(
  raw: unknown,
  addCalls: number,
  nowMs: number = Date.now(),
): KakaoDayCounter {
  const today = todayUtcDateString(nowMs);
  const cur = parseKakaoDayCounter(raw, today);
  const n = Math.max(0, Math.floor(addCalls));
  return { date: today, calls: cur.calls + n };
}

/** Top-1 name for measurement (prefer display name). */
export function topHitName(hit: OurHit | null | undefined): string | null {
  if (!hit) return null;
  if (hit.kind === "address") return hit.buildingName || hit.roadAddr;
  if (hit.kind === "place") return placeDisplayName(hit);
  return (hit as KakaoKeywordHit).name;
}
