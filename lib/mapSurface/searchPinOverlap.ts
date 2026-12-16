/**
 * Screen-space overlap for admin search pins.
 * Higher priority (selected → rank #1 → lower ranks) stays full size;
 * collisions shrink to compact, then hide. Selected and #1 are never hidden.
 */

import { LABEL_SORT } from "./labelSortKeys";
import type { AdminSearchPinRole } from "@/lib/mapPinImages";

export type SearchPinOverlapInput = {
  id: string;
  rank: number;
  x: number;
  y: number;
};

export type SearchPinOverlapResult = {
  id: string;
  rank: number;
  role: AdminSearchPinRole | "hidden";
  sortKey: number;
  visible: boolean;
};

/** Tip-to-tip distance (px) under which a lower-rank pin yields. */
export const SEARCH_PIN_OVERLAP_PX = 36;

function priority(pin: SearchPinOverlapInput, selectedId: string | null): number {
  if (selectedId && pin.id === selectedId) return -1_000_000;
  return pin.rank;
}

function sortKeyFor(pin: SearchPinOverlapInput, selectedId: string | null): number {
  if (selectedId && pin.id === selectedId) return LABEL_SORT.selected;
  return LABEL_SORT.searchBase + pin.rank;
}

/**
 * Resolve display roles for search pins given projected tip positions.
 * `selectedId` and rank 0 always remain visible (at least compact for non-selected collisions
 * is not applied to rank 0 / selected — they keep top/selected size).
 */
export function resolveSearchPinOverlap(
  pins: readonly SearchPinOverlapInput[],
  selectedId: string | null,
  overlapPx: number = SEARCH_PIN_OVERLAP_PX,
): SearchPinOverlapResult[] {
  const ordered = [...pins].sort((a, b) => priority(a, selectedId) - priority(b, selectedId));
  const placed: SearchPinOverlapInput[] = [];
  const out = new Map<string, SearchPinOverlapResult>();

  for (const pin of ordered) {
    const isSelected = selectedId != null && pin.id === selectedId;
    const isTop = pin.rank === 0;
    const hits = placed.filter((p) => {
      const dx = p.x - pin.x;
      const dy = p.y - pin.y;
      return dx * dx + dy * dy < overlapPx * overlapPx;
    }).length;

    let role: AdminSearchPinRole | "hidden";
    if (isSelected) role = "selected";
    else if (isTop) role = "top";
    else if (hits === 0) role = "rest";
    else if (hits === 1) role = "compact";
    else role = "hidden";

    // Selected / #1 never hide — at worst they stay full (already set above).
    if ((isSelected || isTop) && role === "hidden") {
      role = isSelected ? "selected" : "top";
    }

    out.set(pin.id, {
      id: pin.id,
      rank: pin.rank,
      role,
      sortKey: sortKeyFor(pin, selectedId),
      visible: role !== "hidden",
    });
    if (role !== "hidden") placed.push(pin);
  }

  return pins.map(
    (p) =>
      out.get(p.id) ?? {
        id: p.id,
        rank: p.rank,
        role: "rest" as const,
        sortKey: sortKeyFor(p, selectedId),
        visible: true,
      },
  );
}
