import assert from "node:assert/strict";
import { test } from "node:test";
import type { KakaoKeywordHit, OurPlaceHit } from "@/lib/adminMapSearch";
import {
  MY_BIAS_MAX_M,
  PINMAP_APPEND_MAX,
  appendOurOnlyHits,
  classifyKakaoFailure,
  hitContainsAllTokens,
  mergeKakaoFirst,
  queryTokens,
  resolveSearchBias,
} from "@/lib/adminMapSearchKf";

const place = (over: Partial<OurPlaceHit> & { id: string; name: string }): OurPlaceHit => ({
  kind: "place",
  source: "sangga",
  branch: null,
  category: "cafe",
  address: "서울 마포구 망원동",
  floor: null,
  lat: 37.5563,
  lng: 126.9236,
  distM: 100,
  score: 200,
  ...over,
});

const kakao = (over: Partial<KakaoKeywordHit> & { id: string; name: string }): KakaoKeywordHit => ({
  kind: "kakao",
  category: "음식점 > 카페",
  address: "서울 마포구",
  phone: null,
  placeUrl: null,
  lat: 37.5563,
  lng: 126.9236,
  ...over,
});

test("resolveSearchBias: my within 1km wins", () => {
  const map = { lat: 37.5563, lng: 126.9236 };
  const my = { lat: 37.5563 + 0.002, lng: 126.9236 }; // ~222m
  const b = resolveSearchBias(map, my);
  assert.equal(b.source, "my");
  assert.equal(b.lat, my.lat);
});

test("resolveSearchBias: my farther than 1km → map center", () => {
  const map = { lat: 37.5563, lng: 126.9236 };
  const my = { lat: 37.5563 + 0.02, lng: 126.9236 }; // ~2.2km
  assert.ok(MY_BIAS_MAX_M < 2200);
  const b = resolveSearchBias(map, my);
  assert.equal(b.source, "map");
  assert.equal(b.lat, map.lat);
});

test("queryTokens / hitContainsAllTokens", () => {
  assert.deepEqual(queryTokens("  홍대  베이커리 "), ["홍대", "베이커리"]);
  const p = place({ id: "1", name: "홍대 베이커리 상점", address: "마포" });
  assert.equal(hitContainsAllTokens(p, ["홍대", "베이커리"]), true);
  assert.equal(hitContainsAllTokens(p, ["홍대", "횟집"]), false);
});

test("mergeKakaoFirst: preserves Kakao order and badges", () => {
  const k = [
    kakao({ id: "a", name: "A카페", lat: 37.55, lng: 126.91 }),
    kakao({ id: "b", name: "B카페", lat: 37.56, lng: 126.92 }),
  ];
  const ours = [
    place({ id: "a", name: "A카페", lat: 37.55, lng: 126.91, pinSaveCount: 3 }),
  ];
  const saved = [{ user_id: "u1", name: "A카페", lat: 37.55, lng: 126.91 }];
  const out = mergeKakaoFirst(k, ours, "카페", saved, 15);
  assert.equal(out[0]?.kind, "kakao");
  assert.equal((out[0] as KakaoKeywordHit).id, "a");
  assert.equal((out[0] as KakaoKeywordHit).pinSaveCount, 1);
  assert.equal((out[1] as KakaoKeywordHit).id, "b");
});

test("mergeKakaoFirst: Kakao empty still appends our token-complete hits (max 5)", () => {
  const ours = Array.from({ length: 8 }, (_, i) =>
    place({
      id: String(i),
      name: `홍대베이커리${i}`,
      address: "마포 홍대",
      lat: 37.55 + i * 0.001,
      lng: 126.92,
      source: i === 0 ? "tour" : "sangga",
    }),
  );
  const out = mergeKakaoFirst([], ours, "홍대 베이커리", [], 15);
  assert.equal(out.length, PINMAP_APPEND_MAX);
  assert.ok(out.every((h) => h.kind === "place"));
  // tour preferred over sangga
  assert.equal((out[0] as OurPlaceHit).source, "tour");
});

test("appendOurOnlyHits: skips places already in Kakao", () => {
  const k = [kakao({ id: "k", name: "지구샵", lat: 37.556, lng: 126.907 })];
  const ours = [
    place({ id: "1", name: "지구샵", lat: 37.556, lng: 126.907 }),
    place({ id: "2", name: "지구샵 망원", lat: 37.557, lng: 126.91, address: "망원 지구샵" }),
  ];
  const extra = appendOurOnlyHits(k, ours, "지구샵");
  assert.ok(!extra.some((p) => p.id === "1"));
});

test("classifyKakaoFailure", () => {
  assert.equal(classifyKakaoFailure(null, true), "timeout");
  assert.equal(classifyKakaoFailure("http_429", false), "quota");
  assert.equal(classifyKakaoFailure("http_500", false), "http_error");
  assert.equal(classifyKakaoFailure(null, false), null);
});
