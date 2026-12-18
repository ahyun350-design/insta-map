import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  estimateSearchLabelWidthPx,
  resolveSearchPinLabelLayout,
  searchLabelFitPadPx,
  searchLabelRect,
} from "./searchPinLabelLayout";

describe("searchPinLabelLayout", () => {
  it("estimates width from CJK length capped by max line", () => {
    const short = estimateSearchLabelWidthPx("수상한베이글");
    const long = estimateSearchLabelWidthPx("메이비 케이크 홍대본점");
    assert.ok(short > 40);
    assert.ok(long >= short);
    assert.equal(searchLabelFitPadPx(["수상한베이글", "메이비 케이크 홍대본점"]), long);
    assert.equal(searchLabelFitPadPx([]), 0);
  });

  it("flips label inward when centered box would clip left/right", () => {
    const vw = { width: 390, height: 500 };
    const r = resolveSearchPinLabelLayout(
      [
        { id: "L", rank: 1, x: 12, y: 200, label: "메이비 케이크 홍대본점", pinAllowsLabel: true },
        { id: "R", rank: 2, x: 378, y: 200, label: "수상한베이글", pinAllowsLabel: true },
        { id: "1", rank: 0, x: 200, y: 200, label: "가운데", pinAllowsLabel: true },
      ],
      null,
      vw,
    );
    assert.equal(r.find((x) => x.id === "L")!.anchor, "left");
    assert.equal(r.find((x) => x.id === "R")!.anchor, "right");
    assert.equal(r.find((x) => x.id === "1")!.anchor, "top");
    assert.equal(r.find((x) => x.id === "1")!.showLabel, true);
  });

  it("hides lower-rank label overlapping another label; keeps selected and #1", () => {
    const vw = { width: 390, height: 500 };
    // Two pins almost on top of each other (like 바이어리셔 · 수상한베이글).
    const r = resolveSearchPinLabelLayout(
      [
        { id: "1", rank: 0, x: 180, y: 220, label: "바이어리셔", pinAllowsLabel: true },
        { id: "2", rank: 1, x: 188, y: 224, label: "수상한베이글", pinAllowsLabel: true },
        { id: "3", rank: 2, x: 300, y: 300, label: "멀리", pinAllowsLabel: true },
      ],
      null,
      vw,
    );
    assert.equal(r.find((x) => x.id === "1")!.showLabel, true);
    assert.equal(r.find((x) => x.id === "2")!.showLabel, false);
    assert.equal(r.find((x) => x.id === "3")!.showLabel, true);
  });

  it("selected label always shows even when overlapping #1", () => {
    const vw = { width: 390, height: 500 };
    const r = resolveSearchPinLabelLayout(
      [
        { id: "1", rank: 0, x: 180, y: 220, label: "바이어리셔", pinAllowsLabel: true },
        { id: "2", rank: 1, x: 184, y: 222, label: "수상한베이글", pinAllowsLabel: true },
      ],
      "2",
      vw,
    );
    assert.equal(r.find((x) => x.id === "2")!.showLabel, true);
    assert.equal(r.find((x) => x.id === "1")!.showLabel, true);
  });

  it("label↔pin overlap hides lower-rank label", () => {
    // #2's below-tip label overlaps #1's pin body (tip lower on screen).
    const upper = { x: 200, y: 200 };
    const lower = { x: 200, y: 230 };
    const labelOfUpper = searchLabelRect(upper.x, upper.y, "테스트가게이름", "top");
    assert.ok(labelOfUpper.t < lower.y && labelOfUpper.b > lower.y - 40);
    const r = resolveSearchPinLabelLayout(
      [
        { id: "1", rank: 0, x: lower.x, y: lower.y, label: "아래핀", pinAllowsLabel: true },
        { id: "2", rank: 1, x: upper.x, y: upper.y, label: "테스트가게이름", pinAllowsLabel: true },
      ],
      null,
      { width: 390, height: 500 },
    );
    assert.equal(r.find((x) => x.id === "1")!.showLabel, true);
    assert.equal(r.find((x) => x.id === "2")!.showLabel, false);
  });
});
