import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolveSearchPinOverlap } from "./searchPinOverlap";
import { LABEL_SORT } from "./labelSortKeys";

describe("resolveSearchPinOverlap", () => {
  it("keeps distant pins as rest and never hides #1", () => {
    const r = resolveSearchPinOverlap(
      [
        { id: "1", rank: 0, x: 0, y: 0 },
        { id: "2", rank: 1, x: 100, y: 100 },
      ],
      null,
    );
    assert.equal(r[0]!.role, "top");
    assert.equal(r[1]!.role, "rest");
    assert.equal(r[0]!.sortKey, LABEL_SORT.searchBase);
  });

  it("selected sortKey beats #1", () => {
    const r = resolveSearchPinOverlap(
      [
        { id: "1", rank: 0, x: 0, y: 0 },
        { id: "2", rank: 1, x: 50, y: 50 },
      ],
      "2",
    );
    assert.equal(r.find((x) => x.id === "2")!.role, "selected");
    assert.equal(r.find((x) => x.id === "2")!.sortKey, LABEL_SORT.selected);
  });
});
