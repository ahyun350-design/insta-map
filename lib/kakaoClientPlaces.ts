"use client";

/**
 * Direct client-side Kakao keyword search via official Kakao Maps JS SDK
 * (`window.kakao.maps.services.Places`). Uses the domain-restricted JS key
 * already loaded on the page — never exposes REST keys, never stores/caches
 * Kakao results (display-only).
 */

import type { OurHit } from "@/lib/adminMapSearch";

type KakaoPlaceDoc = {
  id?: string;
  place_name?: string;
  category_name?: string;
  category_group_code?: string;
  address_name?: string;
  road_address_name?: string;
  phone?: string;
  x?: string;
  y?: string;
  place_url?: string;
  distance?: string;
};

type KakaoPlacesService = {
  keywordSearch: (
    keyword: string,
    callback: (data: KakaoPlaceDoc[], status: string) => void,
    options?: { x?: number; y?: number; size?: number; page?: number },
  ) => void;
};

type KakaoWindow = {
  kakao?: {
    maps?: {
      services?: {
        Places?: new () => KakaoPlacesService;
        Status?: { OK?: string; ZERO_RESULT?: string; ERROR?: string };
      };
    };
  };
};

export function isKakaoClientPlacesAvailable(): boolean {
  if (typeof window === "undefined") return false;
  const kw = window as unknown as KakaoWindow;
  return typeof kw.kakao?.maps?.services?.Places === "function";
}

function normKey(s: string): string {
  return s.toLowerCase().replace(/[\s·\-_/()]+/g, "");
}

function hitName(h: OurHit): string {
  return "name" in h && typeof h.name === "string" ? h.name : "";
}

/**
 * Road addresses ("망원로4길 3", "세종대로 175") and bare administrative units
 * ("마포구", "연남동") are resolved far more accurately by our server (Juso/DB);
 * skip raw client Kakao preview for these so #1 never flashes an unrelated shop.
 */
export function shouldSkipClientKakaoFirst(query: string): boolean {
  const q = query.trim();
  if (!q) return true;
  if (/(대로|로\d*길|로|길)\s*\d+(-\d+)?$/.test(q)) return true;
  if (/^[가-힣]{2,6}(구|동|읍|면|시)$/.test(q)) return true;
  return false;
}

/**
 * Apply the same #1 exact-destination pin rule client-side before server
 * enrichment arrives so the top result doesn't jump when server merges in.
 */
export function applyClientTopPinRule(query: string, hits: OurHit[]): OurHit[] {
  if (hits.length <= 1) return hits;
  const qNorm = normKey(query.trim());
  if (qNorm.length < 2) return hits;
  const firstNorm = normKey(hitName(hits[0]!));
  if (firstNorm === qNorm || firstNorm === `${qNorm}역`) return hits;
  let exactIdx = hits.findIndex((h) => normKey(hitName(h)) === qNorm);
  if (exactIdx < 0) {
    exactIdx = hits.findIndex((h) => normKey(hitName(h)) === `${qNorm}역`);
  }
  if (exactIdx <= 0) return hits;
  const next = hits.slice();
  const [picked] = next.splice(exactIdx, 1);
  next.unshift(picked!);
  return next;
}

/**
 * Confidence gate for instant client-side Kakao display:
 * Only show client Kakao #1 immediately when:
 *  1) normalized name === normalized query (exact match), OR
 *  2) station match (name === query+"역" or starts with query+"역"), OR
 *  3) multi-token query (e.g. chain + branch/area) where every token (>= 2 chars)
 *     appears in the normalized place name.
 * Otherwise keep skeleton visible until server results arrive (0 wrong-first flashes).
 */
export function isConfidentClientTopHit(
  query: string,
  topHit: OurHit | undefined,
): boolean {
  if (!topHit || shouldSkipClientKakaoFirst(query)) return false;
  const qRaw = query.trim();
  const qNorm = normKey(qRaw);
  const nameNorm = normKey(hitName(topHit));
  if (qNorm.length < 2 || !nameNorm) return false;

  // 1) Exact match
  if (nameNorm === qNorm) return true;

  // 2) Station match
  if (!qNorm.endsWith("역") && (nameNorm === `${qNorm}역` || nameNorm.startsWith(`${qNorm}역`))) {
    return true;
  }
  if (qNorm.endsWith("역") && nameNorm.startsWith(qNorm)) {
    return true;
  }

  // 3) Chain + branch/region multi-token: all tokens present in name
  const tokens = qRaw
    .split(/\s+/)
    .map((t) => normKey(t))
    .filter((t) => t.length >= 2);
  if (tokens.length >= 2 && tokens.every((t) => nameNorm.includes(t))) {
    return true;
  }

  return false;
}

/**
 * Smoothly merge server-enriched rows onto already-displayed client Kakao rows:
 * Only keep displayed #1 pinned when it is already confident & present in server
 * rows AND server's #1 is NOT a strictly better exact match (preserves 31/33 & 5/5).
 */
export function mergeServerRowsSmoothly<T extends { place_name?: string; id?: string }>(
  displayedRows: T[],
  serverRows: T[],
  query?: string,
): T[] {
  if (!displayedRows.length || !serverRows.length) return serverRows;
  const curTopKey = normKey(String(displayedRows[0]?.place_name || ""));
  const srvTopKey = normKey(String(serverRows[0]?.place_name || ""));
  if (!curTopKey || curTopKey === srvTopKey) return serverRows;
  // If server's #1 is an exact match for query, always adopt server's #1.
  const qNorm = query ? normKey(query.trim()) : "";
  if (qNorm && srvTopKey === qNorm) return serverRows;
  const matchIdx = serverRows.findIndex(
    (r) => normKey(String(r.place_name || "")) === curTopKey,
  );
  if (matchIdx <= 0) return serverRows;
  const merged = serverRows.slice();
  const [enrichedTop] = merged.splice(matchIdx, 1);
  merged.unshift(enrichedTop!);
  return merged;
}

function docToOurHit(d: KakaoPlaceDoc): OurHit | null {
  const name = String(d.place_name || "").trim();
  const lat = Number(d.y);
  const lng = Number(d.x);
  if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const id = String(d.id || `${lat.toFixed(5)},${lng.toFixed(5)}`);
  const catParts = String(d.category_name || "")
    .split(">")
    .map((s) => s.trim())
    .filter(Boolean);
  const category = catParts.length ? catParts[catParts.length - 1] : null;
  const distNum = Number(d.distance);
  return {
    id: `kakao:${id}`,
    kind: "place",
    source: "sangga",
    name,
    branch: null,
    category,
    address: String(d.road_address_name || d.address_name || "").trim() || null,
    floor: null,
    lat,
    lng,
    distM: Number.isFinite(distNum) && distNum > 0 ? Math.round(distNum) : null,
    score: 100,
  };
}

export function searchKakaoClientPlaces(
  query: string,
  opts: {
    lat: number;
    lng: number;
    size?: number;
    signal?: AbortSignal;
    timeoutMs?: number;
  },
): Promise<{ hits: OurHit[]; ms: number } | null> {
  if (!isKakaoClientPlacesAvailable()) return Promise.resolve(null);
  const trimmed = query.trim();
  if (!trimmed) return Promise.resolve({ hits: [], ms: 0 });
  if (opts.signal?.aborted) return Promise.resolve(null);

  const kw = window as unknown as KakaoWindow;
  const PlacesCtor = kw.kakao!.maps!.services!.Places!;
  const statusOk = kw.kakao!.maps!.services!.Status?.OK ?? "OK";
  const statusZero = kw.kakao!.maps!.services!.Status?.ZERO_RESULT ?? "ZERO_RESULT";
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();

  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: { hits: OurHit[]; ms: number } | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      resolve(val);
    };
    const onAbort = () => finish(null);
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    const timer = window.setTimeout(() => finish(null), opts.timeoutMs ?? 2500);

    try {
      const ps = new PlacesCtor();
      ps.keywordSearch(
        trimmed,
        (data, status) => {
          const ms = Math.round(
            (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0,
          );
          if (status === statusOk && Array.isArray(data)) {
            const mapped = data
              .map(docToOurHit)
              .filter((x): x is OurHit => x !== null);
            finish({ hits: applyClientTopPinRule(trimmed, mapped), ms });
          } else if (status === statusZero) {
            finish({ hits: [], ms });
          } else {
            finish(null);
          }
        },
        {
          x: opts.lng,
          y: opts.lat,
          size: opts.size ?? 15,
        },
      );
    } catch {
      finish(null);
    }
  });
}
