/**
 * MapLibre symbol-sort-key ladder (lower places first → higher collision priority).
 * Used by basemap style + admin overlay layers.
 */
export const LABEL_SORT = {
  /** Selected focus pin uses ignore-placement; reserved band. */
  selected: -5000,
  /** Search result labels: base + rank (0 = top hit). */
  searchBase: -4000,
  /** PinMap saved / discover place names. */
  saved: -3000,
  /** Subway / transit station names + badges. */
  subway: -2000,
  /** Landmark / tour anchors (style also subtracts rank). */
  landmarkAnchor: -500,
  /** Parks / secondary place names (style adds rank). */
  parkBase: 180,
  /** OMT / 상가 shop food tier floor (higher = lower priority). */
  shopFood: 700,
  /** Lowest-priority street services. */
  shopHidden: 2000,
} as const;

/** Search result sort-key expression: searchBase + rank. */
export function searchLabelSortKeyExpr(): unknown {
  return ["+", LABEL_SORT.searchBase, ["to-number", ["coalesce", ["get", "rank"], 99]]];
}

/** Subway station sort-key: subway − merged (transfer hubs slightly ahead). */
export function subwayLabelSortKeyExpr(): unknown {
  return [
    "-",
    LABEL_SORT.subway,
    ["to-number", ["coalesce", ["get", "merged"], 1]],
  ];
}
