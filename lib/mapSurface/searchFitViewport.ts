/**
 * Trim search-fit points so every fit target's pin icon fits in the viewport
 * at maxZoom with a fixed edge margin (icon half-size + pad).
 */

export const SEARCH_FIT_ICON_HALF_W = 21; // selected Design A pin
export const SEARCH_FIT_ICON_H = 52;
export const SEARCH_FIT_EDGE_MARGIN_PX = 16;

export type FitLatLng = { lat: number; lng: number };

/** Mercator meters-per-pixel at zoom z / latitude (WebMercator). */
export function metersPerPixel(lat: number, zoom: number): number {
  const rad = (lat * Math.PI) / 180;
  return (156543.03392 * Math.cos(rad)) / Math.pow(2, zoom);
}

/**
 * True when the geographic span of `points` fits inside the usable pixel box
 * at `maxZoom` (padding already subtracted from width/height).
 */
export function pointsFitInViewport(
  points: readonly FitLatLng[],
  usable: { widthPx: number; heightPx: number },
  maxZoom: number,
): boolean {
  if (points.length <= 1) return true;
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  let latSum = 0;
  for (const p of points) {
    w = Math.min(w, p.lng);
    e = Math.max(e, p.lng);
    s = Math.min(s, p.lat);
    n = Math.max(n, p.lat);
    latSum += p.lat;
  }
  const midLat = latSum / points.length;
  const mpp = metersPerPixel(midLat, maxZoom);
  if (!(mpp > 0) || !(usable.widthPx > 0) || !(usable.heightPx > 0)) return true;
  // deg → meters (approx)
  const mPerDegLat = 111_320;
  const mPerDegLng = 111_320 * Math.cos((midLat * Math.PI) / 180);
  const spanX = (e - w) * mPerDegLng;
  const spanY = (n - s) * mPerDegLat;
  return spanX <= usable.widthPx * mpp && spanY <= usable.heightPx * mpp;
}

function dist2(a: FitLatLng, b: FitLatLng): number {
  const dy = a.lat - b.lat;
  const dx = a.lng - b.lng;
  return dx * dx + dy * dy;
}

/**
 * Keep #1, drop farthest outliers until the set fits at maxZoom in the usable box.
 * Order of remaining points follows the input (rank) order.
 */
export function trimFitPointsToViewport(
  ranked: readonly FitLatLng[],
  usable: { widthPx: number; heightPx: number },
  maxZoom = 16,
): FitLatLng[] {
  if (ranked.length <= 1) return [...ranked];
  const top = ranked[0]!;
  let kept = [...ranked];
  while (kept.length > 1 && !pointsFitInViewport(kept, usable, maxZoom)) {
    let farIdx = 1;
    let farD = -1;
    for (let i = 1; i < kept.length; i++) {
      const d = dist2(top, kept[i]!);
      if (d > farD) {
        farD = d;
        farIdx = i;
      }
    }
    kept.splice(farIdx, 1);
  }
  return kept;
}

/** Side/top pad so the full pin icon clears the edge by EDGE_MARGIN. */
export function searchFitPinEdgePadPx(): { side: number; top: number } {
  return {
    side: SEARCH_FIT_ICON_HALF_W + SEARCH_FIT_EDGE_MARGIN_PX,
    top: SEARCH_FIT_ICON_H + SEARCH_FIT_EDGE_MARGIN_PX,
  };
}

/** Screen-space test: pin tip must leave room for the full icon + margin. */
export function pinTipInViewport(
  tip: { x: number; y: number },
  viewport: { width: number; height: number },
  inset: { top: number; right: number; bottom: number; left: number },
): boolean {
  const { side, top: pinTop } = searchFitPinEdgePadPx();
  const left = Math.max(inset.left, side);
  const right = viewport.width - Math.max(inset.right, side);
  const top = Math.max(inset.top, pinTop);
  const bottom = viewport.height - Math.max(inset.bottom, SEARCH_FIT_EDGE_MARGIN_PX);
  return tip.x >= left && tip.x <= right && tip.y >= top && tip.y <= bottom;
}
