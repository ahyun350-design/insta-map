import assert from "node:assert/strict";
import { test } from "node:test";
import {
  hasMapSurfaceEntry,
  markMapSurfaceEntry,
  msSinceMapSurfaceEntry,
  resetMapSurfaceEntryForTests,
} from "./mapGlEntryTiming";

test("msSinceMapSurfaceEntry is 0 before mark", () => {
  resetMapSurfaceEntryForTests();
  assert.equal(hasMapSurfaceEntry(), false);
  assert.equal(msSinceMapSurfaceEntry(), 0);
});

test("msSinceMapSurfaceEntry measures from map entry, not an absolute app clock", async () => {
  resetMapSurfaceEntryForTests();
  markMapSurfaceEntry();
  assert.equal(hasMapSurfaceEntry(), true);
  const a = msSinceMapSurfaceEntry();
  await new Promise((r) => setTimeout(r, 25));
  const b = msSinceMapSurfaceEntry();
  assert.ok(b >= a, `expected ${b} >= ${a}`);
  assert.ok(b < 5_000, `entry-relative ms should stay small, got ${b}`);
});

test("markMapSurfaceEntry resets the epoch", async () => {
  resetMapSurfaceEntryForTests();
  markMapSurfaceEntry();
  await new Promise((r) => setTimeout(r, 30));
  const before = msSinceMapSurfaceEntry();
  markMapSurfaceEntry();
  const after = msSinceMapSurfaceEntry();
  assert.ok(after <= before, `re-mark should restart clock (${after} <= ${before})`);
});
