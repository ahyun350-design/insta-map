import assert from "node:assert/strict";
import { test } from "node:test";
import {
  USER_SEARCH_KF_PER_HOUR,
  USER_SEARCH_KF_PER_MIN,
  consumeUserSearchQuota,
  resetUserSearchRateLimitForTests,
} from "./userSearchRateLimit";

test("consumeUserSearchQuota: allows under per-minute cap", () => {
  resetUserSearchRateLimitForTests();
  const t0 = 1_000_000;
  for (let i = 0; i < USER_SEARCH_KF_PER_MIN; i++) {
    assert.equal(consumeUserSearchQuota("u1", t0 + i).ok, true);
  }
  const blocked = consumeUserSearchQuota("u1", t0 + USER_SEARCH_KF_PER_MIN);
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.ok(blocked.retryAfterSec >= 1);
});

test("consumeUserSearchQuota: separate users do not share buckets", () => {
  resetUserSearchRateLimitForTests();
  const t0 = 2_000_000;
  for (let i = 0; i < USER_SEARCH_KF_PER_MIN; i++) {
    assert.equal(consumeUserSearchQuota("a", t0 + i).ok, true);
  }
  assert.equal(consumeUserSearchQuota("b", t0).ok, true);
});

test("consumeUserSearchQuota: hour cap blocks after many spaced requests", () => {
  resetUserSearchRateLimitForTests();
  const t0 = 3_000_000;
  // Stay under per-minute: 1 req / 12s ≈ 5/min. Keep all 300 inside the same hour window.
  for (let i = 0; i < USER_SEARCH_KF_PER_HOUR; i++) {
    const r = consumeUserSearchQuota("hour-user", t0 + i * 12_000);
    assert.equal(r.ok, true, `i=${i}`);
  }
  // Still within the hour of the first stamp (do not advance a full hour).
  const blocked = consumeUserSearchQuota(
    "hour-user",
    t0 + (USER_SEARCH_KF_PER_HOUR - 1) * 12_000 + 1,
  );
  assert.equal(blocked.ok, false);
});
