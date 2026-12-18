/**
 * Admin search pin labels: width estimate, edge flip (inward), and
 * label↔label / label↔pin overlap hide. Selected and rank #1 labels always show.
 */

import type { ScreenRect } from "./htmlMarkerOverlapHide";
import { rectsOverlap } from "./htmlMarkerOverlapHide";

/** MapLibre `text-size` 12 / Noto Sans Bold — approx CSS px per CJK glyph. */
export const SEARCH_LABEL_CHAR_PX = 7.2;
/** Matches layer `text-max-width: 8` (ems ≈ chars for CJK). */
export const SEARCH_LABEL_MAX_CHARS = 8;
export const SEARCH_LABEL_LINE_H = 14;
/** Gap from pin tip to label (em → px at size 12). */
export const SEARCH_LABEL_GAP_PX = 4;
/** Pin tip → head (Design A rest ≈ 36×44); used for label↔pin collision. */
export const SEARCH_PIN_BODY = { w: 28, h: 40 } as const;

export type SearchLabelAnchor = "top" | "left" | "right";

export type SearchLabelLayoutInput = {
  id: string;
  rank: number;
  x: number;
  y: number;
  label: string | null | undefined;
  /** Pin already hidden/compact → no label. */
  pinAllowsLabel: boolean;
};

export type SearchLabelLayoutResult = {
  id: string;
  showLabel: boolean;
  anchor: SearchLabelAnchor;
};

export function estimateSearchLabelWidthPx(label: string): number {
  const chars = Math.max(0, [...label].length);
  if (chars === 0) return 0;
  const lineChars = Math.min(chars, SEARCH_LABEL_MAX_CHARS);
  return Math.ceil(lineChars * SEARCH_LABEL_CHAR_PX);
}

export function estimateSearchLabelHeightPx(label: string): number {
  const chars = Math.max(0, [...label].length);
  if (chars === 0) return 0;
  const lines = Math.max(1, Math.ceil(chars / SEARCH_LABEL_MAX_CHARS));
  return lines * SEARCH_LABEL_LINE_H;
}

/** Extra fit padding so centered labels clear the viewport edges. */
export function searchLabelFitPadPx(labels: readonly string[]): number {
  const maxW = Math.max(0, ...labels.map(estimateSearchLabelWidthPx));
  if (maxW <= 0) return 0;
  // Full label width as the pad budget (user: 라벨 폭만큼).
  return maxW;
}

function pinBodyRect(x: number, y: number): ScreenRect {
  const { w, h } = SEARCH_PIN_BODY;
  return { l: x - w / 2, t: y - h, r: x + w / 2, b: y };
}

export function searchLabelRect(
  x: number,
  y: number,
  label: string,
  anchor: SearchLabelAnchor,
): ScreenRect {
  const w = estimateSearchLabelWidthPx(label);
  const h = estimateSearchLabelHeightPx(label);
  const gap = SEARCH_LABEL_GAP_PX;
  if (anchor === "left") {
    // Text extends right of the tip (inward from left edge).
    return { l: x + gap, t: y - h / 2, r: x + gap + w, b: y + h / 2 };
  }
  if (anchor === "right") {
    // Text extends left of the tip (inward from right edge).
    return { l: x - gap - w, t: y - h / 2, r: x - gap, b: y + h / 2 };
  }
  // Default: below tip (text-anchor top).
  return { l: x - w / 2, t: y + gap, r: x + w / 2, b: y + gap + h };
}

function labelPriority(pin: SearchLabelLayoutInput, selectedId: string | null): number {
  if (selectedId && pin.id === selectedId) return -1_000_000;
  return pin.rank;
}

/**
 * Pick anchor so the label stays inside the map; then hide lower-rank labels that
 * overlap another label or another pin body. Selected and #1 always keep their label.
 */
export function resolveSearchPinLabelLayout(
  pins: readonly SearchLabelLayoutInput[],
  selectedId: string | null,
  viewport: { width: number; height: number },
  opts?: { edgePadPx?: number },
): SearchLabelLayoutResult[] {
  const edge = Math.max(0, opts?.edgePadPx ?? 4);
  const vw = Math.max(1, viewport.width);
  const vh = Math.max(1, viewport.height);

  const candidates = pins.filter((p) => p.pinAllowsLabel && p.label && String(p.label).trim());
  const ordered = [...candidates].sort(
    (a, b) => labelPriority(a, selectedId) - labelPriority(b, selectedId),
  );

  type Placed = { id: string; labelRect: ScreenRect; pinRect: ScreenRect };
  const keptLabels: Placed[] = [];
  const allPinRects = pins.map((p) => ({ id: p.id, rect: pinBodyRect(p.x, p.y) }));
  const out = new Map<string, SearchLabelLayoutResult>();

  for (const pin of ordered) {
    const label = String(pin.label);
    const isSelected = selectedId != null && pin.id === selectedId;
    const isTop = pin.rank === 0;

    let anchor: SearchLabelAnchor = "top";
    let rect = searchLabelRect(pin.x, pin.y, label, anchor);
    if (rect.l < edge) {
      anchor = "left";
      rect = searchLabelRect(pin.x, pin.y, label, anchor);
    } else if (rect.r > vw - edge) {
      anchor = "right";
      rect = searchLabelRect(pin.x, pin.y, label, anchor);
    }
    // Top overflow with default-below is rare; if still above the chrome, keep below.
    if (rect.t < edge && anchor === "top") {
      // already below tip — nothing to flip vertically for our default
    }

    const pinRect = pinBodyRect(pin.x, pin.y);
    let showLabel = true;

    if (!isSelected && !isTop) {
      const hitsLabel = keptLabels.some((k) => rectsOverlap(rect, k.labelRect, 2));
      const hitsOtherPin = allPinRects.some(
        (p) => p.id !== pin.id && rectsOverlap(rect, p.rect, 2),
      );
      if (hitsLabel || hitsOtherPin) showLabel = false;
    }

    if (showLabel) {
      keptLabels.push({ id: pin.id, labelRect: rect, pinRect });
    }
    out.set(pin.id, { id: pin.id, showLabel, anchor });
  }

  return pins.map(
    (p) =>
      out.get(p.id) ?? {
        id: p.id,
        showLabel: false,
        anchor: "top" as const,
      },
  );
}
