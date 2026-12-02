import assert from "node:assert/strict";
import { test } from "node:test";
import type { MapSearchKfApiResponse, OurHit } from "./adminMapSearch";
import {
  nextKakaoDayCounter,
  parseUserSearchKfEnabled,
  serializeUserSearchKfResponse,
  toUserSearchKfResponse,
  userHitToNativeKakaoPlace,
  userHitsToKakaoPlaces,
} from "./userSearchKf";

const sampleFull = (): MapSearchKfApiResponse => ({
  hits: [
    {
      kind: "place",
      id: "p1",
      source: "tour",
      name: "경복궁",
      branch: null,
      category: "명소",
      address: "서울",
      floor: null,
      lat: 37.58,
      lng: 126.98,
      distM: 12,
      score: 99.5,
      pinSaveCount: 3,
    },
    {
      kind: "kakao",
      id: "k1",
      name: "스타벅스 강남역점",
      category: "음식점 > 카페",
      address: "서울 강남",
      phone: null,
      placeUrl: null,
      lat: 37.5,
      lng: 127.0,
      pinSaveCount: 1,
    },
  ],
  diag: {
    ms: 40,
    dbMs: 10,
    kakaoMs: 20,
    kakaoCalls: 1,
    dbError: null,
    kakaoError: "secret",
    fallback: true,
    fallbackReason: "timeout",
    anchor: { lat: 37.5, lng: 127.0, token: "강남", source: "station" },
    typoCorrection: { original: "스타벅수", corrected: "스타벅스" },
  },
});

test("parseUserSearchKfEnabled: default false", () => {
  assert.equal(parseUserSearchKfEnabled(undefined), false);
  assert.equal(parseUserSearchKfEnabled(null), false);
  assert.equal(parseUserSearchKfEnabled({}), false);
  assert.equal(parseUserSearchKfEnabled("false"), false);
  assert.equal(parseUserSearchKfEnabled(true), true);
  assert.equal(parseUserSearchKfEnabled("true"), true);
});

test("toUserSearchKfResponse / serialize: no diag or scores", () => {
  const safe = toUserSearchKfResponse(sampleFull());
  assert.equal(safe.typoCorrection?.corrected, "스타벅스");
  assert.deepEqual(safe.anchor, { lat: 37.5, lng: 127.0 });
  const body = serializeUserSearchKfResponse(safe);
  assert.equal("diag" in body, false);
  const place = (body.hits as OurHit[])[0] as Record<string, unknown>;
  assert.equal("score" in place, false);
  assert.equal("distM" in place, false);
  assert.equal(place.name, "경복궁");
  assert.equal(place.pinSaveCount, 3);
});

test("userHitsToKakaoPlaces: keeps pinSaveCount and coords", () => {
  const rows = userHitsToKakaoPlaces(sampleFull().hits);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]!.place_name, "경복궁");
  assert.equal(rows[0]!.pinSaveCount, 3);
  assert.ok(rows[0]!._pindHit);
  assert.equal(rows[1]!.place_name, "스타벅스 강남역점");
});

test("userHitToNativeKakaoPlace: Kakao Places field shape", () => {
  const place = userHitToNativeKakaoPlace(sampleFull().hits[1]!, 0);
  assert.ok(place);
  assert.equal(place!.place_name, "스타벅스 강남역점");
  assert.equal(typeof place!.y, "string");
  assert.equal(typeof place!.x, "string");
  assert.equal(place!.road_address_name, "서울 강남");
});

test("nextKakaoDayCounter: rolls date and accumulates", () => {
  const t = Date.parse("2026-12-02T12:00:00.000Z");
  const a = nextKakaoDayCounter(null, 2, t);
  assert.deepEqual(a, { date: "2026-12-02", calls: 2 });
  const b = nextKakaoDayCounter(a, 3, t);
  assert.deepEqual(b, { date: "2026-12-02", calls: 5 });
  const nextDay = Date.parse("2026-12-03T01:00:00.000Z");
  const c = nextKakaoDayCounter(b, 1, nextDay);
  assert.deepEqual(c, { date: "2026-12-03", calls: 1 });
});
