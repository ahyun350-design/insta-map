import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { adminSearchPinSvg, searchResultPinSvg } from "./mapPinImages";
import { SUGGEST_DEBOUNCE_MS } from "./adminMapSearch";
import { resolveSearchPinOverlap } from "./mapSurface/searchPinOverlap";

describe("search-pin-final unit checks", () => {
  it("SUGGEST_DEBOUNCE_MS is <= 100ms for instant autocomplete", () => {
    assert.ok(SUGGEST_DEBOUNCE_MS <= 100, `expected <= 100, got ${SUGGEST_DEBOUNCE_MS}`);
  });

  it("focus/card navy searchResultPinSvg stays distinct from red admin pins", () => {
    const svg = searchResultPinSvg('<svg viewBox="0 0 24 24"></svg>', "#1a2a7a");
    assert.ok(svg.includes("#1a2a7a"));
    assert.ok(!adminSearchPinSvg("rest").svg.includes("#1a2a7a"));
  });

  it("Design A admin pins: red classic drop, no icon, #1 larger + halo, selected deeper", () => {
    const top = adminSearchPinSvg("top");
    const rest = adminSearchPinSvg("rest");
    const selected = adminSearchPinSvg("selected");
    assert.ok(top.width > rest.width);
    assert.ok(top.height > rest.height);
    assert.ok(selected.width >= top.width);
    assert.ok(top.svg.includes("#FF3B30"));
    assert.ok(selected.svg.includes("#C62828"));
    assert.ok(top.svg.includes('opacity="0.2"'));
    assert.ok(!top.svg.includes("<text"));
    assert.ok(!rest.svg.includes("<text"));
  });

  it("overlap: lower ranks compact/hide; selected and #1 always visible on top sortKey", () => {
    const pins = [
      { id: "a", rank: 0, x: 100, y: 100 },
      { id: "b", rank: 1, x: 105, y: 102 },
      { id: "c", rank: 2, x: 106, y: 103 },
      { id: "d", rank: 3, x: 200, y: 200 },
    ];
    const r = resolveSearchPinOverlap(pins, "b");
    const byId = Object.fromEntries(r.map((x) => [x.id, x]));
    assert.equal(byId.a.role, "top");
    assert.equal(byId.b.role, "selected");
    assert.ok(byId.a.visible);
    assert.ok(byId.b.visible);
    assert.ok(byId.b.sortKey < byId.a.sortKey);
    assert.ok(byId.c.role === "compact" || byId.c.role === "hidden");
    assert.equal(byId.d.role, "rest");
  });
});
