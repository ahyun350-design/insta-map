import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  MAP_CORNER_ATTRIBUTION,
  MAP_CORNER_ATTRIBUTION_SELF,
} from "./mapAttribution";

describe("mapAttribution", () => {
  it("keeps license strings for corner credit (collapsible UI still uses these)", () => {
    assert.match(MAP_CORNER_ATTRIBUTION, /OpenMapTiles/);
    assert.match(MAP_CORNER_ATTRIBUTION, /OpenStreetMap/);
    assert.match(MAP_CORNER_ATTRIBUTION_SELF, /소상공인시장진흥공단/);
    assert.match(MAP_CORNER_ATTRIBUTION_SELF, /한국관광공사/);
    assert.match(MAP_CORNER_ATTRIBUTION_SELF, /행정안전부/);
  });
});
