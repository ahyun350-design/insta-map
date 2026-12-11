/**
 * MapLibre asset warm-up (memory + HTTP cache).
 * Does not persist style/tile URLs or tile bytes to disk / localStorage / IndexedDB.
 */

import { buildPindmapStyle, fetchLibertyStyle, MAP_PREVIEW_THEME_ORDER } from "@/lib/pindmapMapStyle";
import { prefetchZ14Around } from "./tilePrefetch";
import { prefetchSubwayOverlay } from "./subwayOverlay";
import {
  prefetchSelfGlyphs,
  prefetchSelfTilesZ14Around,
  readSelfTilesEnabled,
  warmSelfTilesOrBreak,
  ensureSelfTilesProtocolRegistered,
} from "./selfTiles";

let prefetchStarted = false;
const DEFAULT_SEOUL_LAT = 37.5665;
const DEFAULT_SEOUL_LNG = 126.978;

function glyphUrl(template: string, fontstack: string, range: string): string {
  return template
    .replace("{fontstack}", encodeURIComponent(fontstack))
    .replace("{range}", range);
}

function scheduleIdle(fn: () => void): void {
  if (typeof window === "undefined") return;
  const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void })
    .requestIdleCallback;
  if (typeof ric === "function") {
    ric(fn, { timeout: 1200 });
  } else {
    window.setTimeout(fn, 250);
  }
}

function prefetchSprite(sprite: string | null): void {
  if (!sprite) return;
  for (const suffix of [".json", ".png", "@2x.json", "@2x.png"]) {
    void fetch(`${sprite}${suffix}`, { mode: "cors", credentials: "omit" }).catch(() => {});
  }
}

/** Fire-and-forget idle warm-up; safe to call multiple times (session-once). */
export function prefetchAdminMapGlAssets(opts?: {
  lat?: number;
  lng?: number;
}): void {
  if (typeof window === "undefined") return;
  if (prefetchStarted) return;
  prefetchStarted = true;
  scheduleIdle(() => {
    void (async () => {
      try {
        const lat = Number.isFinite(opts?.lat) ? opts!.lat! : DEFAULT_SEOUL_LAT;
        const lng = Number.isFinite(opts?.lng) ? opts!.lng! : DEFAULT_SEOUL_LNG;
        // Always warm subway overlay & style build in parallel.
        prefetchSubwayOverlay();
        const styleP = buildPindmapStyle(MAP_PREVIEW_THEME_ORDER[0]!).catch(() => null);

        const self = readSelfTilesEnabled();
        if (self) {
          ensureSelfTilesProtocolRegistered();
          prefetchSelfGlyphs();
          const [, builtStyle] = await Promise.all([
            warmSelfTilesOrBreak(),
            styleP,
          ]);
          const sprite =
            builtStyle && typeof (builtStyle as { sprite?: unknown }).sprite === "string"
              ? (builtStyle as { sprite: string }).sprite
              : null;
          prefetchSprite(sprite);
          void prefetchSelfTilesZ14Around(lat, lng);
          return;
        }

        const style = await fetchLibertyStyle();
        const sprite = typeof style.sprite === "string" ? style.sprite : null;
        prefetchSprite(sprite);
        const glyphs = typeof style.glyphs === "string" ? style.glyphs : null;
        if (glyphs) {
          for (const stack of ["Noto Sans Regular", "Noto Sans Bold"]) {
            void fetch(glyphUrl(glyphs, stack, "0-255"), {
              mode: "cors",
              credentials: "omit",
            }).catch(() => {});
          }
        }
        void prefetchZ14Around(lat, lng);
      } catch {
        /* never block boot */
      }
    })();
  });
}

/** Test helper */
export function resetAdminMapGlPrefetchForTests(): void {
  prefetchStarted = false;
}
