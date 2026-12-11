/**
 * Admin / map-preview Korea tile host: NCP Seoul (`pindmap-tiles-kr`) primary
 * with automatic fallback to Supabase Storage (`map-tiles`) on failure.
 * General users remain on Kakao (rollout.ts untouched at 0%).
 *
 * Overrides (session):
 * - URL `?tileHost=supabase` (or `default`) forces Supabase
 * - URL `?tileHost=ncp` forces NCP
 * - localStorage `pindmap_admin_tile_host=supabase|default|ncp`
 */

export const TILE_HOST_STORAGE_KEY = "pindmap_admin_tile_host";

export type TileHostId = "default" | "ncp";

/** NCP KR bucket root (same bucket as korea-buildings.pmtiles, public-read). */
export const NCP_TILES_ROOT_BASE =
  "https://kr.object.ncloudstorage.com/pindmap-tiles-kr";

/** Legacy exp prefix kept for compatibility with older scripts. */
export const NCP_TILES_EXP_BASE = `${NCP_TILES_ROOT_BASE}/exp`;

/** Production filenames on both NCP pindmap-tiles-kr root and Supabase map-tiles. */
export const TILE_HOST_EXP_FILES = {
  korea: "korea-latest.pmtiles",
  sangga: "korea-sangga-v2.pmtiles",
  tour: "korea-tour.pmtiles",
  placesExtra: "korea-places-extra.pmtiles",
} as const;

/**
 * Bump after rewriting Storage Cache-Control so CDN drops stale `no-cache`
 * Range responses (Smart CDN can keep HIT with old headers on the bare key).
 */
export const MAP_TILES_CACHE_EPOCH = "cc1";

let sessionOverride: TileHostId | null = null;
let ncpHostFailed = false;

export function setTileHostSessionOverride(host: TileHostId | null): void {
  sessionOverride = host;
}

/** Called when an NCP PMTiles request fails so subsequent reads fall back to Supabase. */
export function markNcpTileHostFailed(): void {
  ncpHostFailed = true;
}

export function isNcpTileHostFailed(): boolean {
  return ncpHostFailed;
}

export function resetNcpTileHostFailureForTest(): void {
  ncpHostFailed = false;
}

export function readTileHost(): TileHostId {
  if (ncpHostFailed) return "default";
  if (sessionOverride === "ncp" || sessionOverride === "default") {
    return sessionOverride;
  }
  if (typeof window !== "undefined") {
    try {
      const q = new URLSearchParams(window.location.search).get("tileHost");
      if (q === "ncp") return "ncp";
      if (q === "default" || q === "supabase") return "default";
    } catch {
      /* ignore */
    }
    try {
      const v = window.localStorage.getItem(TILE_HOST_STORAGE_KEY);
      if (v === "default" || v === "supabase") return "default";
      if (v === "ncp") return "ncp";
    } catch {
      /* ignore */
    }
  }
  return "ncp";
}

export function writeTileHostPreference(host: TileHostId): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(TILE_HOST_STORAGE_KEY, host);
  } catch {
    /* ignore */
  }
}

export function isNcpTileHost(): boolean {
  return readTileHost() === "ncp";
}

/** Supabase Storage fallback URL for a known archive; empty string if unavailable. */
export function resolveSupabaseArchiveUrl(
  kind: keyof typeof TILE_HOST_EXP_FILES,
): string {
  const file = TILE_HOST_EXP_FILES[kind];
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL || "")
    .trim()
    .replace(/\/$/, "");
  if (!base) return "";
  return `${base}/storage/v1/object/public/map-tiles/${file}?v=${MAP_TILES_CACHE_EPOCH}`;
}

/** PMTiles public URL for a known archive; NCP primary, Supabase fallback. */
export function resolveKoreaArchiveUrl(
  kind: keyof typeof TILE_HOST_EXP_FILES,
): string {
  if (isNcpTileHost()) {
    return `${NCP_TILES_ROOT_BASE}/${TILE_HOST_EXP_FILES[kind]}`;
  }
  return resolveSupabaseArchiveUrl(kind);
}

/**
 * Glyphs template when experimenting with NCP.
 * Pack must exist under exp/glyphs/; otherwise callers keep Railway same-origin.
 */
export function ncpGlyphsUrlTemplate(): string {
  return `${NCP_TILES_EXP_BASE}/glyphs/{fontstack}/{range}.pbf`;
}
