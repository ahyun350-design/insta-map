import assert from "node:assert/strict";
import { test } from "node:test";
import { computeSearchKfMetrics, emptySearchKfMetrics } from "./_searchKfMetrics";

test("computeSearchKfMetrics: empty", () => {
  assert.deepEqual(computeSearchKfMetrics([]), emptySearchKfMetrics());
});

test("computeSearchKfMetrics: fallback rate", () => {
  const m = computeSearchKfMetrics([
    { event: "admin_map_search", meta: { fallback: 0 } },
    { event: "admin_map_search", meta: { fallback: 1 } },
    { event: "admin_map_search", meta: { fallback: true } },
    { event: "other", meta: { fallback: 1 } },
  ]);
  assert.equal(m.total7d, 3);
  assert.equal(m.fallback7d, 2);
  assert.equal(m.fallbackRate7d, 66.7);
});
