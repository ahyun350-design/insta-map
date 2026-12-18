import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isSearchPinHideableBasemapLayer,
  searchPinIconRect,
} from "./searchPinBasemapHide";

describe("searchPinBasemapHide", () => {
  it("marks shop/road/park/building-adjacent layers as hideable under pins", () => {
    assert.equal(isSearchPinHideableBasemapLayer("shop_poi_label_z15"), true);
    assert.equal(isSearchPinHideableBasemapLayer("sangga_shop_label_z16"), true);
    assert.equal(isSearchPinHideableBasemapLayer("road_name_major"), true);
    assert.equal(isSearchPinHideableBasemapLayer("park_name_label_z14"), true);
    assert.equal(isSearchPinHideableBasemapLayer("named_building_label"), true);
    assert.equal(isSearchPinHideableBasemapLayer("building_kr_fill"), false);
  });

  it("pin icon rect covers the Design A drop above the tip", () => {
    const r = searchPinIconRect(100, 200);
    assert.ok(r.t < 200 - 40);
    assert.ok(r.b >= 200);
    assert.ok(r.l < 100);
    assert.ok(r.r > 100);
  });
});
