import test from "node:test";
import assert from "node:assert/strict";
import { applyClientTopPinRule, isKakaoClientPlacesAvailable } from "./kakaoClientPlaces";
import type { OurHit } from "./adminMapSearch";

function makeHit(id: string, name: string): OurHit {
  return {
    id,
    kind: "place",
    source: "sangga",
    name,
    branch: null,
    category: "카페",
    address: "서울 강남구",
    floor: null,
    lat: 37.5,
    lng: 127.0,
    distM: null,
    score: 100,
  };
}

test("applyClientTopPinRule promotes exact name match to index 0", () => {
  const hits = [
    makeHit("1", "블루보틀 성수 카페"),
    makeHit("2", "블루보틀 성수"),
    makeHit("3", "블루보틀 역삼"),
  ];
  const out = applyClientTopPinRule("블루보틀 성수", hits);
  assert.equal(out[0]?.id, "2");
  assert.equal(out[1]?.id, "1");
  assert.equal(out.length, 3);
});

test("applyClientTopPinRule preserves order when already #1 or no exact match", () => {
  const hits = [makeHit("1", "스타벅스 강남점"), makeHit("2", "스타벅스 역삼점")];
  const out = applyClientTopPinRule("스타벅스", hits);
  assert.deepEqual(
    out.map((h) => h.id),
    ["1", "2"],
  );
});

test("isKakaoClientPlacesAvailable returns false in Node (no window)", () => {
  assert.equal(isKakaoClientPlacesAvailable(), false);
});
