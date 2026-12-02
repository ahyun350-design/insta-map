import assert from "node:assert/strict";
import { test } from "node:test";
import {
  planExpandedHardFailure,
  planExpandedHiddenContextLost,
  planExpandedVisibleContextLost,
} from "./expandedMapFallbackPlan";

test("hidden contextlost waits until visible — no tear-down plan", () => {
  const p = planExpandedHiddenContextLost();
  assert.equal(p.ignoreUntilVisible, true);
});

test("visible contextlost remounts MapLibre while budget remains", () => {
  const p = planExpandedVisibleContextLost({ canRemountMapLibre: true });
  assert.equal(p.remountMapLibre, true);
  assert.equal(p.remountKakaoNow, false);
  assert.equal(p.deferSkipMapLibre, false);
});

test("visible contextlost exhausted → Kakao remount now (no blank defer)", () => {
  const p = planExpandedVisibleContextLost({ canRemountMapLibre: false });
  assert.equal(p.remountMapLibre, false);
  assert.equal(p.remountKakaoNow, true);
  assert.equal(p.deferSkipMapLibre, true);
  assert.equal(p.sessionForceKakao, true);
  assert.equal(p.showToast, true);
});

test("hard failure while expanded live remounts Kakao immediately", () => {
  for (const reason of [
    "style_timeout",
    "tile_timeout",
    "webgl_unsupported",
    "error",
    "init_failed",
  ] as const) {
    const p = planExpandedHardFailure({ mapExpandedLive: true, reason });
    assert.equal(p.remountKakaoNow, true, reason);
    assert.equal(p.deferSkipMapLibre, true, reason);
    assert.equal(p.keepMapLibre, false, reason);
  }
});

test("self_tiles_error keeps MapLibre (OFM soft path)", () => {
  const p = planExpandedHardFailure({
    mapExpandedLive: true,
    reason: "self_tiles_error",
  });
  assert.equal(p.keepMapLibre, true);
  assert.equal(p.remountKakaoNow, false);
});
