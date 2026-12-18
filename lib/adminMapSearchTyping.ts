/**
 * Admin MapLibre expanded search typing helpers.
 * Numbers only — never query text. Used to keep keystrokes off page.tsx.
 */

/** Idle debounce before one autocomplete fetch (composition-aware via timer reset). */
export const SUGGEST_IDLE_MS = 150;

/** Target: key → input paint on mid-tier devices. */
export const TYPING_PAINT_BUDGET_MS = 16;

/** Target: idle end → suggest list visible. */
export const SUGGEST_VISIBLE_BUDGET_MS = 300;

export type TypingTimingNumbers = {
  /** key / compositionupdate → next paint (ms) */
  ms: number;
  /** query length (chars only) */
  q_len: number;
  /** 1 during IME composition */
  composing: 0 | 1;
};

export function measureTypingPaintMs(tInput: number, tPaint: number): number {
  return Math.max(0, Math.round(Number(tPaint) - Number(tInput) || 0));
}

export function buildTypingTimingMeta(args: {
  tInput: number;
  tPaint: number;
  qLen: number;
  composing: boolean;
}): TypingTimingNumbers {
  return {
    ms: measureTypingPaintMs(args.tInput, args.tPaint),
    q_len: Math.max(0, Math.round(Number(args.qLen) || 0)),
    composing: args.composing ? 1 : 0,
  };
}

/** Suggest fetch only when focused and query long enough; recent list otherwise. */
export function shouldFetchSuggest(active: boolean, trimmedLen: number): boolean {
  return active && trimmedLen >= 2;
}
