import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SUGGEST_DEBOUNCE_MS } from "./adminMapSearch";
import {
  SUGGEST_IDLE_MS,
  SUGGEST_VISIBLE_BUDGET_MS,
  TYPING_PAINT_BUDGET_MS,
  buildTypingTimingMeta,
  measureTypingPaintMs,
  shouldFetchSuggest,
} from "./adminMapSearchTyping";

describe("adminMapSearchTyping", () => {
  it("idle debounce is 150ms and wired to SUGGEST_DEBOUNCE_MS", () => {
    assert.equal(SUGGEST_IDLE_MS, 150);
    assert.equal(SUGGEST_DEBOUNCE_MS, SUGGEST_IDLE_MS);
  });

  it("budgets: typing paint <=16ms, suggest visible <=300ms after idle", () => {
    assert.equal(TYPING_PAINT_BUDGET_MS, 16);
    assert.equal(SUGGEST_VISIBLE_BUDGET_MS, 300);
  });

  it("measureTypingPaintMs rounds non-negative ms only", () => {
    assert.equal(measureTypingPaintMs(100, 112.4), 12);
    assert.equal(measureTypingPaintMs(100, 90), 0);
  });

  it("buildTypingTimingMeta emits numbers only", () => {
    const meta = buildTypingTimingMeta({
      tInput: 10,
      tPaint: 22,
      qLen: 3.2,
      composing: true,
    });
    assert.deepEqual(meta, { ms: 12, q_len: 3, composing: 1 });
  });

  it("shouldFetchSuggest gates on focus + len>=2 (recent otherwise)", () => {
    assert.equal(shouldFetchSuggest(true, 2), true);
    assert.equal(shouldFetchSuggest(true, 1), false);
    assert.equal(shouldFetchSuggest(false, 5), false);
  });
});
