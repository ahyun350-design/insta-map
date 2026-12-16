/**
 * While admin search pins are on the map, hide basemap POI icons/labels
 * (shop / 상가 / tour / landmark stars·bags) that sit under a search pin tip
 * so the red result pins are not confused with the default map icons.
 */

import type { Map as MaplibreMap } from "maplibre-gl";
import { clearLayerFilterOwner, setLayerFilterPart } from "./layerFilterParts";
import { estimateLabelRect, rectsOverlap, type ScreenRect } from "./htmlMarkerOverlapHide";

const OWNER = "searchPinBasemapHide";
const PIN_PAD_PX = 28;

const NAME_EXPR: unknown = [
  "to-string",
  ["coalesce", ["get", "name:ko"], ["get", "name"], ""],
];

/** Same family as RESULT_DIM — shop/상가/tour/landmark icons & labels. */
const HIDEABLE =
  /^(shop_poi_label_|sangga_shop_label_|tour_poi_label_|korea_landmark_tier|label_korea_landmark_overlay|landmark_)/;

export function isSearchPinHideableBasemapLayer(layerId: string): boolean {
  return HIDEABLE.test(layerId);
}

export function installSearchPinBasemapHide(map: MaplibreMap): {
  setPins: (pins: Array<{ x: number; y: number }>) => void;
  refresh: () => void;
  dispose: () => void;
} {
  let pinRects: ScreenRect[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  const touched = new Set<string>();

  const reconcile = () => {
    if (!pinRects.length) {
      if (touched.size) {
        clearLayerFilterOwner(map, OWNER);
        touched.clear();
      }
      return;
    }

    const layers = (map.getStyle?.()?.layers ?? [])
      .filter((l) => l.type === "symbol" && isSearchPinHideableBasemapLayer(l.id))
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
        if (pinRects.some((m) => rectsOverlap(box, m, 0))) {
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
    setPins: (pins) => {
      pinRects = pins.map((p) => ({
        l: p.x - PIN_PAD_PX,
        t: p.y - PIN_PAD_PX * 1.4,
        r: p.x + PIN_PAD_PX,
        b: p.y + PIN_PAD_PX * 0.4,
      }));
      schedule();
    },
    refresh: schedule,
    dispose: () => {
      if (timer) clearTimeout(timer);
      map.off("idle", schedule);
      map.off("moveend", schedule);
      clearLayerFilterOwner(map, OWNER);
      touched.clear();
      pinRects = [];
    },
  };
}
