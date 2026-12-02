import assert from "node:assert/strict";
import { test } from "node:test";
import type { KakaoKeywordHit, OurPlaceHit } from "@/lib/adminMapSearch";
import {
  EXACT_NAME_BIAS_RADIUS_M,
  MY_BIAS_MAX_M,
  PINMAP_APPEND_MAX,
  appendOurOnlyHits,
  classifyKakaoFailure,
  hangulChoseong,
  hitContainsAllTokens,
  isChoseongOnlyQuery,
  isExactDbNameMatch,
  isNonsenseRepeatQuery,
  isShortKeywordQuery,
  isRegionBranchQuery,
  mergeKakaoFirst,
  pickExactNearOrigin,
  queryTokens,
  reorderKakaoByDistance,
  STATION_BRANCH_NEAR_M,
  isStationBranchPointQuery,
  reorderKakaoByBranchAnchor,
  resolveSearchBias,
  stripBranchPointSuffixes,
  suggestChoseongExpansion,
  suggestFamousTypoCorrection,
} from "@/lib/adminMapSearchKf";
import { parseRegionNameQuery, peelBranchPointToken } from "@/lib/adminMapSearch";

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

test("isExactDbNameMatch: chain alias + peeled region; no typo boost", () => {
  assert.equal(
    isExactDbNameMatch("마포구", place({ id: "1", name: "마포구", source: "gu" })),
    true,
  );
  assert.equal(
    isExactDbNameMatch(
      "메가커피 성수",
      place({ id: "2", name: "메가엠지씨커피", branch: "성수역점", address: "서울 성동구" }),
    ),
    true,
  );
  assert.equal(
    isExactDbNameMatch("이디야 강남", place({ id: "3", name: "이디야커피", branch: "강남역점" })),
    true,
  );
  assert.equal(
    isExactDbNameMatch("빽다방", place({ id: "b", name: "빽다방홍대 입구점" })),
    true,
  );
  // Sangga shop that reuses a landmark name + branch must NOT count as exact.
  assert.equal(
    isExactDbNameMatch("경복궁", place({ id: "fake", name: "경복궁", branch: "서교점" })),
    false,
  );
  assert.equal(
    isExactDbNameMatch("경복궁", place({ id: "real", name: "경복궁", source: "tour" })),
    true,
  );
  // Typo / similarity must not count as exact.
  assert.equal(isExactDbNameMatch("스타벅수", place({ id: "4", name: "스타벅스" })), false);
  assert.equal(isExactDbNameMatch("경복구", place({ id: "5", name: "경복궁", source: "tour" })), false);
});

test("mergeKakaoFirst: station exact wins over Kakao name-containment near miss", () => {
  const origin = { lat: 37.5572, lng: 126.9245 };
  const ours = [
    place({
      id: "st",
      name: "홍대입구역",
      source: "station",
      lat: 37.5572,
      lng: 126.9245,
    }),
  ];
  const k = [
    kakao({
      id: "shop",
      name: "벌툰 봉화당 홍대입구역점",
      lat: 37.5573,
      lng: 126.9246,
    }),
  ];
  const out = mergeKakaoFirst(k, ours, "홍대입구역", [], 15, origin);
  assert.equal(out[0]?.kind, "place");
  assert.equal((out[0] as OurPlaceHit).id, "st");
});

test("pickExactNearOrigin: within 2km only; closest wins", () => {
  const origin = { lat: 37.4979, lng: 127.0276 }; // 강남
  const near = place({
    id: "near",
    name: "이디야커피",
    branch: "강남역점",
    lat: 37.498,
    lng: 127.028,
    address: "서울 강남구",
  });
  const far = place({
    id: "far",
    name: "이디야커피",
    branch: "홍대점",
    lat: 37.5563,
    lng: 126.9236,
    address: "서울 마포구",
  });
  assert.equal(pickExactNearOrigin([far, near], "이디야 강남", origin)?.id, "near");
  assert.equal(pickExactNearOrigin([far], "이디야 강남", origin), null);
  assert.ok(EXACT_NAME_BIAS_RADIUS_M === 2000);
});

test("mergeKakaoFirst: exact DB within 2km pins Kakao twin as #1 (no dup)", () => {
  const origin = { lat: 37.5638, lng: 126.9084 }; // 마포구
  const ours = [place({ id: "gu", name: "마포구", source: "gu", lat: 37.5638, lng: 126.9084 })];
  const k = [
    kakao({ id: "k1", name: "홍대걷고싶은거리", lat: 37.556, lng: 126.923 }),
    kakao({ id: "k2", name: "마포구", lat: 37.5638, lng: 126.9084 }),
  ];
  const out = mergeKakaoFirst(k, ours, "마포구", [], 15, origin);
  assert.equal(out[0]?.kind, "kakao");
  assert.equal((out[0] as KakaoKeywordHit).id, "k2");
  assert.equal(out.filter((h) => h.kind === "kakao" && (h as KakaoKeywordHit).id === "k2").length, 1);
});

test("mergeKakaoFirst: region+name pins when Kakao #1 lacks region token", () => {
  const origin = { lat: 37.5446, lng: 127.056 }; // 성수
  const ours = [
    place({
      id: "mega",
      name: "메가엠지씨커피",
      branch: "성수역점",
      lat: 37.5446,
      lng: 127.056,
      address: "서울 성동구 성수동",
    }),
  ];
  const k = [
    kakao({ id: "wrong", name: "메가MGC커피 서울숲공원점", lat: 37.544, lng: 127.04 }),
  ];
  const out = mergeKakaoFirst(k, ours, "메가커피 성수", [], 15, origin);
  assert.equal(out[0]?.kind, "place");
  assert.equal((out[0] as OurPlaceHit).id, "mega");
});

test("mergeKakaoFirst: region+name keeps Kakao #1 when it has region token", () => {
  const origin = { lat: 37.556, lng: 126.91 };
  const ours = [
    place({
      id: "mega",
      name: "메가엠지씨커피",
      branch: "망원점",
      lat: 37.5565,
      lng: 126.908,
      address: "서울 마포구 망원동",
    }),
  ];
  const k = [
    kakao({
      id: "k1",
      name: "메가MGC커피 망원우체국사거리점",
      lat: 37.5564,
      lng: 126.9085,
      address: "서울 마포구 망원동",
    }),
    kakao({ id: "k2", name: "메가MGC커피 홍대입구역점", lat: 37.557, lng: 126.925 }),
  ];
  const out = mergeKakaoFirst(k, ours, "메가커피 망원", [], 15, origin);
  assert.equal(out[0]?.kind, "kakao");
  assert.equal((out[0] as KakaoKeywordHit).id, "k1");
});

test("mergeKakaoFirst: exact our-only pins for single-token brand", () => {
  const origin = { lat: 37.5446, lng: 127.056 };
  const ours = [
    place({
      id: "mega",
      name: "메가엠지씨커피",
      branch: "성수역점",
      lat: 37.5446,
      lng: 127.056,
      address: "서울 성동구 성수동",
    }),
  ];
  const k = [
    kakao({ id: "wrong", name: "메가MGC커피 서울숲공원점", lat: 37.56, lng: 126.92 }),
  ];
  const out = mergeKakaoFirst(k, ours, "메가커피", [], 15, origin);
  assert.equal(out[0]?.kind, "place");
  assert.equal((out[0] as OurPlaceHit).id, "mega");
});

test("peelBranchPointToken / parseRegionNameQuery: …점 → region anchor", () => {
  assert.equal(peelBranchPointToken("강남역점"), "강남역");
  assert.equal(peelBranchPointToken("성수점"), "성수");
  assert.equal(peelBranchPointToken("홍대입구역점"), "홍대입구역");
  assert.equal(peelBranchPointToken("명동점"), "명동");
  assert.equal(peelBranchPointToken("본점"), null);
  assert.deepEqual(parseRegionNameQuery("스타벅스 강남역점"), {
    regionTokens: ["강남역"],
    nameTokens: ["스타벅스"],
  });
  assert.deepEqual(parseRegionNameQuery("메가커피 성수역점"), {
    regionTokens: ["성수역"],
    nameTokens: ["메가커피"],
  });
});

test("reorderKakaoByBranchAnchor: nearer to anchor first; exact name wins; >1km sinks", () => {
  const anchor = { lat: 37.4979, lng: 127.0276 }; // 강남역
  const far = kakao({ id: "far", name: "스타벅스 학동역점", lat: 37.514, lng: 127.032 }); // ~1.8km
  const mid = kakao({ id: "mid", name: "스타벅스 언주역점", lat: 37.507, lng: 127.033 }); // ~1.2km
  const near = kakao({ id: "near", name: "스타벅스 강남점", lat: 37.498, lng: 127.028 });
  const exact = kakao({
    id: "exact",
    name: "스타벅스 강남역점",
    lat: 37.55,
    lng: 127.05,
  }); // far but exact name
  assert.ok(isStationBranchPointQuery("스타벅스 강남역점"));
  assert.equal(stripBranchPointSuffixes("스타벅스 강남역점"), "스타벅스 강남역");
  assert.ok(STATION_BRANCH_NEAR_M === 1000);
  const out = reorderKakaoByBranchAnchor([far, mid, exact, near], "스타벅스 강남역점", anchor);
  assert.equal(out[0]?.id, "exact");
  assert.equal(out[1]?.id, "near");
  // mid/far both >1km — still after near; order among far by distance
  assert.ok(out.findIndex((h) => h.id === "near") < out.findIndex((h) => h.id === "mid"));
  assert.ok(out.findIndex((h) => h.id === "mid") < out.findIndex((h) => h.id === "far"));
});

test("suggestFamousTypoCorrection: edit-distance 1 for chain / landmark only", () => {
  assert.equal(suggestFamousTypoCorrection("스타벅수"), "스타벅스");
  assert.equal(suggestFamousTypoCorrection("경복구"), "경복궁");
  // Exact famous name → no suggestion
  assert.equal(suggestFamousTypoCorrection("스타벅스"), null);
  // Multi-token / no match → null
  assert.equal(suggestFamousTypoCorrection("스타벅수 홍대"), null);
  assert.equal(suggestFamousTypoCorrection("존재하지않는상호xyz"), null);
  // Catalog station/tour can also suggest
  assert.equal(
    suggestFamousTypoCorrection("홍대입구억", [
      place({ id: "st", name: "홍대입구역", source: "station", lat: 37.5572, lng: 126.9245 }),
    ]),
    "홍대입구역",
  );
});

test("isNonsenseRepeatQuery: repeated tokens / syllables → empty", () => {
  assert.equal(isNonsenseRepeatQuery("없음없음없음없음없음"), true);
  assert.equal(isNonsenseRepeatQuery("가가가가가가"), true);
  assert.equal(isNonsenseRepeatQuery("xyxyxyxyxyxy"), true);
  assert.equal(isNonsenseRepeatQuery("스타벅스"), false);
  assert.equal(isNonsenseRepeatQuery("메가커피 망원"), false);
  assert.equal(isNonsenseRepeatQuery("asdfghjklzxcvbnm"), false);
});

test("isChoseongOnlyQuery / hangulChoseong / suggestChoseongExpansion", () => {
  assert.equal(isChoseongOnlyQuery("ㅅㅌㅂㅅ"), true);
  assert.equal(isChoseongOnlyQuery("ㄱㅂㄱ"), true);
  assert.equal(isChoseongOnlyQuery("스타벅스"), false);
  assert.equal(isChoseongOnlyQuery("ㅅㅌㅂㅅ 강남"), false);
  assert.equal(hangulChoseong("스타벅스"), "ㅅㅌㅂㅅ");
  assert.equal(hangulChoseong("메가엠지씨커피"), "ㅁㄱㅇㅈㅆㅋㅍ");
  assert.equal(suggestChoseongExpansion("ㅅㅌㅂㅅ"), "스타벅스");
  assert.equal(suggestChoseongExpansion("ㄱㅂㄱ"), "경복궁");
  // ㅁㅋㄷㄴㄷ → 맥도날드 (chain alias display)
  assert.equal(suggestChoseongExpansion("ㅁㅋㄷㄴㄷ"), "맥도날드");
  assert.equal(suggestChoseongExpansion("스타벅스"), null);
  assert.equal(suggestChoseongExpansion("ㅋㅋㅋㅋ"), null);
});

test("isShortKeywordQuery: no our-append; merge keeps Kakao order", () => {
  assert.equal(isShortKeywordQuery("밥"), true);
  assert.equal(isShortKeywordQuery("카페"), true);
  assert.equal(isShortKeywordQuery("스타벅스"), false);
  assert.deepEqual(appendOurOnlyHits([], [place({ id: "p", name: "빵집근처" })], "빵"), []);
  const origin = { lat: 37.5563, lng: 126.9236 };
  const a = kakao({ id: "a", name: "빵A", lat: 37.58, lng: 127.0 });
  const b = kakao({ id: "b", name: "빵B", lat: 37.5564, lng: 126.9237 });
  const out = mergeKakaoFirst([a, b], [place({ id: "p", name: "빵집근처" })], "빵", [], 15, origin);
  assert.equal(out[0]?.kind, "kakao");
  assert.equal((out[0] as KakaoKeywordHit).id, "a");
  assert.equal(out.length, 2);
  const origin2 = { lat: 37.5563, lng: 126.9236 };
  assert.equal(reorderKakaoByDistance([a, b], origin2)[0]?.id, "b");
});

test("isRegionBranchQuery / reorderKakaoByBranchAnchor: dong without 점 keeps order; 점 reorders", () => {
  assert.equal(isRegionBranchQuery("메가커피 망원"), true);
  assert.equal(isRegionBranchQuery("투썸플레이스 합정"), true);
  assert.equal(isRegionBranchQuery("스타벅스 강남역점"), true);
  assert.equal(isRegionBranchQuery("스타벅스"), false);
  const anchor = { lat: 37.556, lng: 126.91 }; // 망원
  const far = kakao({
    id: "far",
    name: "메가MGC커피 홍대입구역점",
    lat: 37.557,
    lng: 126.925,
  });
  const near = kakao({
    id: "near",
    name: "메가MGC커피 망원우체국사거리점",
    lat: 37.5565,
    lng: 126.908,
  });
  // No 점 → preserve Kakao accuracy order
  const out = reorderKakaoByBranchAnchor([far, near], "메가커피 망원", anchor);
  assert.equal(out[0]?.id, "far");
  // With 점: region token in name beats bare near miss
  const named = kakao({
    id: "named",
    name: "메가MGC커피 망원중앙점",
    lat: 37.557,
    lng: 126.911,
  });
  const anon = kakao({
    id: "anon",
    name: "메가MGC커피 7번출구",
    lat: 37.5561,
    lng: 126.9105,
  });
  const out2 = reorderKakaoByBranchAnchor([anon, named], "메가커피 망원점", anchor);
  assert.equal(out2[0]?.id, "named");
});

test("mergeKakaoFirst: does not pin typo / beyond 2km", () => {
  const origin = { lat: 37.5563, lng: 126.9236 };
  const ours = [
    place({ id: "sb", name: "스타벅스", branch: "홍대점", lat: 37.556, lng: 126.924 }),
    place({ id: "gn", name: "경복궁", source: "tour", lat: 37.5796, lng: 126.977 }),
  ];
  const outTypo = mergeKakaoFirst([], ours, "스타벅수", [], 15, origin);
  assert.ok(!outTypo.some((h) => h.kind === "place" && (h as OurPlaceHit).id === "sb" && outTypo[0] === h));
  // Empty Kakao + typo: may still append token hits, but exact pin must not fire for 스타벅스.
  const exactPin = pickExactNearOrigin(ours, "스타벅수", origin);
  assert.equal(exactPin, null);

  // 경복궁 is >2km from 홍대 bias — even exact name for 경복궁 query would need origin near palace.
  const farPin = pickExactNearOrigin(ours, "경복궁", origin);
  assert.equal(farPin, null);
});
