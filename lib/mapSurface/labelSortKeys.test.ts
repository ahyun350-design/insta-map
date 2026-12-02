import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LABEL_SORT,
  searchLabelSortKeyExpr,
  subwayLabelSortKeyExpr,
} from "./labelSortKeys";

describe("labelSortKeys", () => {
  it("keeps Naver-like priority: search < saved < subway < park < shop", () => {
    assert.ok(LABEL_SORT.searchBase < LABEL_SORT.saved);
    assert.ok(LABEL_SORT.saved < LABEL_SORT.subway);
    assert.ok(LABEL_SORT.subway < LABEL_SORT.landmarkAnchor);
    assert.ok(LABEL_SORT.landmarkAnchor < LABEL_SORT.parkBase);
    assert.ok(LABEL_SORT.parkBase < LABEL_SORT.shopFood);
  });

  it("subway base beats shop food tier", () => {
    const subway = LABEL_SORT.subway - 1; // merged=1
    assert.ok(subway < LABEL_SORT.shopFood);
  });

  it("exports MapLibre expressions", () => {
    const search = searchLabelSortKeyExpr() as unknown[];
    assert.equal(search[0], "+");
    assert.equal(search[1], LABEL_SORT.searchBase);
    const subway = subwayLabelSortKeyExpr() as unknown[];
    assert.equal(subway[0], "-");
    assert.equal(subway[1], LABEL_SORT.subway);
  });
});
