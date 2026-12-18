/**
 * While admin search pins are on the map, hide basemap POI text (and icons)
 * that sit under a search pin icon so red result pins are not confused with
 * the default map. Major place/road/park/station labels are kept unless they
 * overlap a pin icon — then they hide too. Building house numbers (109…) are
 * hidden for the whole search session.
 */

import type { Map as MaplibreMap } from "maplibre-gl";
import { clearLayerFilterOwner, setLayerFilterPart } from "./layerFilterParts";
import { estimateLabelRect, rectsOverlap, type ScreenRect } from "./htmlMarkerOverlapHide";
import {
  SEARCH_FIT_EDGE_MARGIN_PX,
  SEARCH_FIT_ICON_H,
  SEARCH_FIT_ICON_HALF_W,
} from "./searchFitViewport";

const OWNER = "searchPinBasemapHide";

const NAME_EXPR: unknown = [
  "to-string",
  ["coalesce", ["get", "name:ko"], ["get", "name"], ["get", "no"], ""],
];

/**
 * Shop / 상가 / tour / landmark / OMT POI / apt / named building — hide when
 * under a search pin icon.
 */
const POI_HIDEABLE =
  /^(shop_poi_label_|sangga_shop_label_|tour_poi_label_|korea_landmark_tier|label_korea_landmark_overlay|landmark_|named_building_label|apt_complex_label|poi_r\d|poi_transit)/;

/**
 * Large place names kept by default; still hide the overlapping instance.
 */
const MAJOR_HIDEABLE =
  /^(road_name_|park_name_label_|station_label|korea_station|label_korea_(dong|gu|mountain)|admin_(dong|sigungu)_label|label_(dong|suburb|village|borough))/;

/** House numbers (e.g. "109") — hide the whole layer while search pins are up. */
const BUILDING_NUMBER_LAYER = "building_kr_number";

export function isSearchPinHideableBasemapLayer(layerId: string): boolean {
  return POI_HIDEABLE.test(layerId) || MAJOR_HIDEABLE.test(layerId);
}

export function searchPinIconRect(tipX: number, tipY: number): ScreenRect {
  const pad = SEARCH_FIT_EDGE_MARGIN_PX;
  return {
    l: tipX - SEARCH_FIT_ICON_HALF_W - pad,
    t: tipY - SEARCH_FIT_ICON_H - pad,
    r: tipX + SEARCH_FIT_ICON_HALF_W + pad,
    b: tipY + pad,
  };
}

export function installSearchPinBasemapHide(map: MaplibreMap): {
  setPins: (pins: Array<{ x: number; y: number }>) => void;
  refresh: () => void;
  dispose: () => void;
} {
  let pinRects: ScreenRect[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  const touched = new Set<string>();
  let buildingNumberHidden = false;
  let buildingNumberPrev: string | null = null;

  const setBuildingNumberVisibility = (hide: boolean) => {
    if (!map.getLayer(BUILDING_NUMBER_LAYER)) return;
    try {
      if (hide && !buildingNumberHidden) {
        const prev = map.getLayoutProperty(BUILDING_NUMBER_LAYER, "visibility");
        buildingNumberPrev = typeof prev === "string" ? prev : "visible";
        map.setLayoutProperty(BUILDING_NUMBER_LAYER, "visibility", "none");
        buildingNumberHidden = true;
      } else if (!hide && buildingNumberHidden) {
        map.setLayoutProperty(
          BUILDING_NUMBER_LAYER,
          "visibility",
          buildingNumberPrev ?? "visible",
        );
        buildingNumberHidden = false;
        buildingNumberPrev = null;
      }
    } catch {
      /* style reloading */
    }
  };

  const reconcile = () => {
    if (!pinRects.length) {
      if (touched.size) {
        clearLayerFilterOwner(map, OWNER);
        touched.clear();
      }
      setBuildingNumberVisibility(false);
      return;
    }

    setBuildingNumberVisibility(true);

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
        if (!lid || !f.geometry) continue;
        const p = f.properties as Record<string, unknown> | undefined;
        const raw = String(p?.["name:ko"] || p?.name || p?.no || "").trim();
        if (!raw) continue;
        let pt: { x: number; y: number };
        try {
          const coords =
            f.geometry.type === "Point"
              ? (f.geometry.coordinates as [number, number])
              : f.geometry.type === "LineString"
                ? (f.geometry.coordinates[
                    Math.floor(f.geometry.coordinates.length / 2)
                  ] as [number, number])
                : null;
          if (!coords) continue;
          pt = map.project(coords);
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
      pinRects = pins.map((p) => searchPinIconRect(p.x, p.y));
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
      setBuildingNumberVisibility(false);
    },
  };
}
