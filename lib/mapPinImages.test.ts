import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { searchResultPinMockupSvg, searchResultPinSvg } from "./mapPinImages";
import { SUGGEST_DEBOUNCE_MS } from "./adminMapSearch";

describe("map-instant-2 unit checks", () => {
  it("SUGGEST_DEBOUNCE_MS is <= 100ms for instant autocomplete", () => {
    assert.ok(SUGGEST_DEBOUNCE_MS <= 100, `expected <= 100, got ${SUGGEST_DEBOUNCE_MS}`);
  });

  it("default searchResultPinSvg remains untouched navy drop pin", () => {
    const svg = searchResultPinSvg('<svg viewBox="0 0 24 24"></svg>', "#1a2a7a");
    assert.ok(svg.includes("#1a2a7a"));
  });

  it("Variant A: red classic drop pin without icon, rank #1 emphasized", () => {
    const top = searchResultPinMockupSvg("A", { rank: 0 });
    const rest = searchResultPinMockupSvg("A", { rank: 2 });
    assert.ok(top.width > rest.width);
    assert.ok(top.height > rest.height);
    assert.ok(top.svg.includes("#FF3B30"));
    assert.ok(!top.svg.includes("<text"));
  });

  it("Variant B: category-colored circular pin without navy border", () => {
    const badge = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#d97706"/></svg>';
    const top = searchResultPinMockupSvg("B", { rank: 0, badgeSvg: badge });
    const rest = searchResultPinMockupSvg("B", { rank: 1, badgeSvg: badge });
    assert.equal(top.width, top.height);
    assert.ok(top.width > rest.width);
    assert.ok(!top.svg.toLowerCase().includes("#1a2a7a"));
    assert.ok(top.svg.includes("#d97706"));
  });

  it("Variant C: numbered pin 1, 2, 3 matching list order", () => {
    const p1 = searchResultPinMockupSvg("C", { rank: 0 });
    const p2 = searchResultPinMockupSvg("C", { rank: 1 });
    const p3 = searchResultPinMockupSvg("C", { rank: 2 });
    assert.ok(p1.svg.includes(">1</text>"));
    assert.ok(p2.svg.includes(">2</text>"));
    assert.ok(p3.svg.includes(">3</text>"));
    assert.ok(p1.width > p2.width);
  });
});
