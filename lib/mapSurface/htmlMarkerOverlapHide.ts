/**
 * Hide general basemap labels (shops, apts, bus stops, named buildings) whose
 * projected screen box overlaps any visible HTML marker (.maplibregl-marker,
 * e.g. saved-place photo/badge pins). Uses layerFilterParts so it composes
 * cleanly with shopZoomCap / labelDupHide / sanggaShopDedupe.
 */

import type { Map as MaplibreMap } from "maplibre-gl";
import { clearLayerFilterOwner, setLayerFilterPart } from "./layerFilterParts";

export type ScreenRect = { l: number; t: number; r: number; b: number };

const OWNER = "htmlMarkerOverlap";
const MARKER_PAD_PX = 4;

const NAME_EXPR: unknown = [
  "to-string",
  ["coalesce", ["get", "name:ko"], ["get", "name"], ""],
];

const HIDEABLE_BASEMAP_LAYER =
  /^(shop_poi_label_|sangga_shop_label_|apt_complex_label|bus_stop_|named_building_label)/;

/** True if this basemap symbol layer should yield to HTML markers. */
export function isHideableBasemapLayer(layerId: string): boolean {
  return HIDEABLE_BASEMAP_LAYER.test(layerId);
}

/** True if two screen rects overlap (with optional padding). */
export function rectsOverlap(a: ScreenRect, b: ScreenRect, pad = 0): boolean {
  return a.l - pad < b.r && a.r + pad > b.l && a.t - pad < b.b && a.b + pad > b.t;
}

/** Estimate a basemap label's screen box around its projected anchor. */
export function estimateLabelRect(x: number, y: number, name: string): ScreenRect {
  const len = Math.max(2, Math.min(12, [...name].length));
  const w = len * 9;
  const h = 16;
  return { l: x - w / 2, t: y - h / 2, r: x + w / 2, b: y + h / 2 };
}

export function installHtmlMarkerOverlapHide(map: MaplibreMap): {
  refresh: () => void;
  dispose: () => void;
} {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const touched = new Set<string>();

  const reconcile = () => {
    const container = map.getContainer?.();
    const canvas = map.getCanvas?.();
    if (!container || !canvas) return;
    const cRect = canvas.getBoundingClientRect();
    const markerRects: ScreenRect[] = [];
    container.querySelectorAll(".maplibregl-marker").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      markerRects.push({
        l: r.left - cRect.left,
        t: r.top - cRect.top,
        r: r.right - cRect.left,
        b: r.bottom - cRect.top,
      });
    });

    if (!markerRects.length) {
      if (touched.size) {
        clearLayerFilterOwner(map, OWNER);
        touched.clear();
      }
      return;
    }

    const layers = (map.getStyle?.()?.layers ?? [])
      .filter((l) => l.type === "symbol" && isHideableBasemapLayer(l.id))
      .map((l) => l.id)
      .filter((id) => {
        try {
          return map.getLayer(id) && map.getLayoutProperty(id, "visibility") !== "none";
        } catch {
          return false;
        }
      });

    const nextHidden = new Map<string, Set<string>>();
    if (layers.length) {
      let feats: ReturnType<MaplibreMap["queryRenderedFeatures"]> = [];
      try {
        feats = map.queryRenderedFeatures({ layers });
      } catch {
        feats = [];
      }
      for (const f of feats) {
        const lid = f.layer?.id;
        if (!lid || !f.geometry || f.geometry.type !== "Point") continue;
        const p = f.properties as Record<string, unknown> | undefined;
        const raw = String(p?.["name:ko"] || p?.name || "").trim();
        if (!raw) continue;
        let pt: { x: number; y: number };
        try {
          pt = map.project(f.geometry.coordinates as [number, number]);
        } catch {
          continue;
        }
        const box = estimateLabelRect(pt.x, pt.y, raw);
        if (markerRects.some((m) => rectsOverlap(box, m, MARKER_PAD_PX))) {
          let set = nextHidden.get(lid);
          if (!set) {
            set = new Set();
            nextHidden.set(lid, set);
          }
          set.add(raw);
        }
      }
    }

    for (const lid of new Set([...touched, ...nextHidden.keys()])) {
      const names = [...(nextHidden.get(lid) ?? [])];
      if (names.length) {
        setLayerFilterPart(map, lid, OWNER, ["!", ["in", NAME_EXPR, ["literal", names]]]);
        touched.add(lid);
      } else {
        setLayerFilterPart(map, lid, OWNER, null);
        touched.delete(lid);
      }
    }
  };

  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      try {
        reconcile();
      } catch {
        /* soft */
      }
    }, 80);
  };

  map.on("idle", schedule);
  map.on("moveend", schedule);

  return {
    refresh: schedule,
    dispose: () => {
      if (timer) clearTimeout(timer);
      map.off("idle", schedule);
      map.off("moveend", schedule);
      clearLayerFilterOwner(map, OWNER);
      touched.clear();
    },
  };
}
