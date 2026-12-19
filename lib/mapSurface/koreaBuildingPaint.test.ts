import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  KOREA_BUILDING_FILL_BASE,
  KOREA_BUILDING_LAYER_MAXZOOM,
  KOREA_BUILDING_LAYER_MINZOOM,
  KOREA_BUILDING_OUTLINE_BASE,
  koreaBuildingFillColor,
  koreaBuildingFillOpacity,
  koreaBuildingLineOpacity,
  koreaBuildingLineWidth,
  koreaBuildingOutlineColor,
} from "./koreaBuildingPaint";
import { KOREA_BUILDINGS_MAXZOOM } from "./koreaBuildings";

describe("koreaBuildingPaint", () => {
  it("keeps archive/source maxzoom at 16 so MapLibre overzooms past z16", () => {
    assert.equal(KOREA_BUILDINGS_MAXZOOM, 16);
  });

  it("draws building blocks from z14 through z20+", () => {
    assert.equal(KOREA_BUILDING_LAYER_MINZOOM, 14);
    assert.ok(KOREA_BUILDING_LAYER_MAXZOOM >= 20);
  });

  it("uses Kakao/Naver-like light gray fill (not road white)", () => {
    assert.notEqual(KOREA_BUILDING_FILL_BASE.toUpperCase(), "#FFFFFF");
    assert.match(KOREA_BUILDING_FILL_BASE, /^#[0-9A-Fa-f]{6}$/);
    // Must read darker than paper land #F2F2F0
    const n = parseInt(KOREA_BUILDING_FILL_BASE.slice(1), 16);
    const land = parseInt("F2F2F0", 16);
    assert.ok(n < land, "fill darker than land");
  });

  it("uses a thinner darker outline than the fill mass", () => {
    assert.notEqual(KOREA_BUILDING_OUTLINE_BASE.toUpperCase(), "#FFFFFF");
    const fill = parseInt(KOREA_BUILDING_FILL_BASE.slice(1), 16);
    const outline = parseInt(KOREA_BUILDING_OUTLINE_BASE.slice(1), 16);
    assert.ok(outline < fill, "outline darker than fill");
  });

  it("exposes fill/outline paint expressions used by style layers", () => {
    const fill = koreaBuildingFillColor();
    const outline = koreaBuildingOutlineColor();
    assert.equal(Array.isArray(fill) && fill[0], "case");
    assert.equal(Array.isArray(outline) && outline[0], "case");
    assert.ok(JSON.stringify(fill).includes(KOREA_BUILDING_FILL_BASE));
    assert.ok(JSON.stringify(outline).includes(KOREA_BUILDING_OUTLINE_BASE));

    const opacity = koreaBuildingFillOpacity();
    assert.equal(Array.isArray(opacity) && opacity[0], "interpolate");
    assert.ok(JSON.stringify(opacity).includes("14"));

    const width = koreaBuildingLineWidth();
    assert.equal(Array.isArray(width) && width[0], "interpolate");
    assert.ok(JSON.stringify(width).includes("16"));

    const lineOp = koreaBuildingLineOpacity();
    assert.equal(Array.isArray(lineOp) && lineOp[0], "interpolate");
  });
});
