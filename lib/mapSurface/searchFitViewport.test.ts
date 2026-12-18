import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  pinTipInViewport,
  pointsFitInViewport,
  searchFitPinEdgePadPx,
  trimFitPointsToViewport,
} from "./searchFitViewport";

describe("searchFitViewport", () => {
  it("pin edge pad covers selected icon half + 16px", () => {
    assert.deepEqual(searchFitPinEdgePadPx(), { side: 37, top: 68 });
  });

  it("trims farthest outliers until the cluster fits at maxZoom", () => {
    const top = { lat: 37.5563, lng: 126.9236 };
    const near = { lat: 37.557, lng: 126.924 };
    const far = { lat: 37.57, lng: 126.95 }; // ~2km+ — won't fit with a tight usable box
    const usable = { widthPx: 200, heightPx: 200 };
    const trimmed = trimFitPointsToViewport([top, near, far], usable, 16);
    assert.ok(trimmed.length >= 1);
    assert.ok(trimmed.some((p) => p.lat === top.lat && p.lng === top.lng));
    assert.ok(!trimmed.some((p) => p.lat === far.lat && p.lng === far.lng));
    assert.equal(pointsFitInViewport(trimmed, usable, 16), true);
  });

  it("pinTipInViewport requires icon clearance inside insets", () => {
    const vp = { width: 390, height: 600 };
    const inset = { top: 108, right: 28, bottom: 280, left: 28 };
    assert.equal(pinTipInViewport({ x: 200, y: 300 }, vp, inset), true);
    assert.equal(pinTipInViewport({ x: 10, y: 300 }, vp, inset), false);
    assert.equal(pinTipInViewport({ x: 380, y: 300 }, vp, inset), false);
  });
});
