import test from "node:test";
import assert from "node:assert/strict";
import {
  applyClientTopPinRule,
  isKakaoClientPlacesAvailable,
  mergeServerRowsSmoothly,
  shouldSkipClientKakaoFirst,
} from "./kakaoClientPlaces";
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

test("shouldSkipClientKakaoFirst skips road addresses and bare dong/gu", () => {
  assert.equal(shouldSkipClientKakaoFirst("망원로4길 3"), true);
  assert.equal(shouldSkipClientKakaoFirst("세종대로 175"), true);
  assert.equal(shouldSkipClientKakaoFirst("연남동"), true);
  assert.equal(shouldSkipClientKakaoFirst("마포구"), true);
  assert.equal(shouldSkipClientKakaoFirst("스타벅스 홍대"), false);
  assert.equal(shouldSkipClientKakaoFirst("한강진"), false);
});

test("mergeServerRowsSmoothly keeps displayed #1 if present in server rows", () => {
  const displayed = [{ id: "k1", place_name: "투썸플레이스 홍대CGV점" }];
  const server = [
    { id: "s1", place_name: "투썸플레이스 홍대입구역점" },
    { id: "s2", place_name: "투썸플레이스 홍대CGV점" },
  ];
  const merged = mergeServerRowsSmoothly(displayed, server);
  assert.equal(merged[0]?.id, "s2");
  assert.equal(merged[1]?.id, "s1");
});
