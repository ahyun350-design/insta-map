/**
 * Admin paper self-tiles: Kakao/Naver-like building mass paint.
 * Light gray fill + thin darker outline so blocks read against paper land
 * and white roads. Archive maxzoom stays 16 (MapLibre overzooms).
 */

export const KOREA_BUILDING_LAYER_MINZOOM = 14;
export const KOREA_BUILDING_LAYER_MAXZOOM = 22;

/** Default mass — darker than paper land `#F2F2F0`, not road white. */
export const KOREA_BUILDING_FILL_BASE = "#E8E8E6";
export const KOREA_BUILDING_OUTLINE_BASE = "#B8B8B6";

/** Soft shop / apt tints (large footprints only). */
export const KOREA_BUILDING_FILL_SHOP = "#F3E6D8";
export const KOREA_BUILDING_OUTLINE_SHOP = "#DCC8B4";
export const KOREA_BUILDING_FILL_APT = "#E4EAF0";
export const KOREA_BUILDING_OUTLINE_APT = "#C5CED6";

const isShopFill: unknown = [
  "all",
  ["==", ["coalesce", ["get", "use"], ""], "shop"],
  [">=", ["to-number", ["coalesce", ["get", "shop_n"], 0]], 2],
];

export function koreaBuildingFillColor(): unknown {
  return [
    "case",
    isShopFill,
    KOREA_BUILDING_FILL_SHOP,
    ["==", ["coalesce", ["get", "use"], ""], "apt"],
    KOREA_BUILDING_FILL_APT,
    KOREA_BUILDING_FILL_BASE,
  ];
}

export function koreaBuildingOutlineColor(): unknown {
  return [
    "case",
    isShopFill,
    KOREA_BUILDING_OUTLINE_SHOP,
    ["==", ["coalesce", ["get", "use"], ""], "apt"],
    KOREA_BUILDING_OUTLINE_APT,
    KOREA_BUILDING_OUTLINE_BASE,
  ];
}

/** Visible from z14; solid by street zoom. */
export function koreaBuildingFillOpacity(): unknown {
  return [
    "interpolate",
    ["linear"],
    ["zoom"],
    13.99,
    0,
    14,
    0.88,
    15,
    0.92,
    16,
    0.96,
    17,
    1,
    18,
    1,
  ];
}

/** Clearer outline from z16+ (Naver/Kakao-like thin edge). */
export function koreaBuildingLineWidth(): unknown {
  return [
    "interpolate",
    ["linear"],
    ["zoom"],
    14,
    0.45,
    16,
    0.85,
    17,
    1.05,
    19,
    1.25,
  ];
}

export function koreaBuildingLineOpacity(): unknown {
  return [
    "interpolate",
    ["linear"],
    ["zoom"],
    13.99,
    0,
    14,
    0.7,
    15,
    0.82,
    16,
    0.92,
    17,
    0.98,
  ];
}
