import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  estimateLabelRect,
  isHideableBasemapLayer,
  rectsOverlap,
} from "./htmlMarkerOverlapHide";

describe("htmlMarkerOverlapHide", () => {
  it("targets general basemap label layers only", () => {
    assert.equal(isHideableBasemapLayer("shop_poi_label_z15"), true);
    assert.equal(isHideableBasemapLayer("sangga_shop_label_z16"), true);
    assert.equal(isHideableBasemapLayer("apt_complex_label"), true);
    assert.equal(isHideableBasemapLayer("bus_stop_label"), true);
    assert.equal(isHideableBasemapLayer("named_building_label"), true);
    // High-priority layers must stay visible
    assert.equal(isHideableBasemapLayer("poi_transit"), false);
    assert.equal(isHideableBasemapLayer("compact-search-symbol"), false);
    assert.equal(isHideableBasemapLayer("korea_landmark_tier1"), false);
  });

  it("detects overlapping screen rects with padding", () => {
    const marker = { l: 100, t: 100, r: 140, b: 148 };
    const hit = estimateLabelRect(120, 120, "스타벅스");
    const miss = estimateLabelRect(300, 300, "스타벅스");
    assert.equal(rectsOverlap(hit, marker, 4), true);
    assert.equal(rectsOverlap(miss, marker, 4), false);
  });
});
