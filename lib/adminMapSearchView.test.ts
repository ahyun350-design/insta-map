import { test } from "node:test";
import assert from "node:assert/strict";
import {
  planSearchCamera,
  researchOnIdle,
  SEARCH_FIT_MIN,
  shouldAutoOpenExactDestination,
  shouldShowResearch,
} from "./adminMapSearchView";
import { resultCameraPadding } from "./mapSurface/cameraPadding";

const MANGWON = { lat: 37.556, lng: 126.9101 };
const near = (dLat: number) => ({ lat: MANGWON.lat + dLat, lng: MANGWON.lng });
const MYEONGDONG = { lat: 37.5636, lng: 126.9827 };
const HONGDAE = { lat: 37.5563, lng: 126.9236 };
const hongdaeNear = (dLat: number, dLng = 0) => ({
  lat: HONGDAE.lat + dLat,
  lng: HONGDAE.lng + dLng,
});

test("camera: cluster around #1 (≥ SEARCH_FIT_MIN), not origin-gated goto", () => {
  // Search from Gangnam-ish origin while results sit in Hongdae — must still fit the cluster.
  const ranked = [
    HONGDAE,
    hongdaeNear(0.001),
    hongdaeNear(-0.0015),
    hongdaeNear(0.002, 0.001),
    hongdaeNear(0.0008, -0.001),
    hongdaeNear(-0.002),
    MYEONGDONG, // far outlier — may or may not enter fit
  ];
  const plan = planSearchCamera(ranked, MANGWON);
  assert.equal(plan.kind, "fit");
  if (plan.kind !== "fit") return;
  assert.ok(plan.points.length >= SEARCH_FIT_MIN);
  assert.ok(plan.points.includes(HONGDAE));
  assert.ok(!plan.points.includes(MYEONGDONG) || plan.points.length >= SEARCH_FIT_MIN);
});

test("camera: single result → goto #1; no results → none", () => {
  assert.deepEqual(planSearchCamera([MYEONGDONG], MANGWON), { kind: "goto", point: MYEONGDONG });
  assert.deepEqual(planSearchCamera([], MANGWON), { kind: "none" });
});

test("camera: sparse top cluster pads with next ranked to reach ≥5 when available", () => {
  const ranked = [
    HONGDAE,
    hongdaeNear(0.0005), // only 2 near #1
    near(0.01),
    near(0.012),
    near(0.014),
    near(0.016),
  ];
  const plan = planSearchCamera(ranked, null);
  assert.equal(plan.kind, "fit");
  if (plan.kind !== "fit") return;
  assert.ok(plan.points.length >= SEARCH_FIT_MIN);
});

test("재검색: hidden without results; shown after ≥300m move or ≥1 level zoom", () => {
  const searchView = { center: MANGWON, level: 4 };
  assert.equal(shouldShowResearch({ hasResults: false, searchView, now: { center: near(0.01), level: 4 } }), false);
  assert.equal(shouldShowResearch({ hasResults: true, searchView: null, now: searchView }), false);
  assert.equal(shouldShowResearch({ hasResults: true, searchView, now: { center: near(0.0025), level: 4 } }), false); // ~280m
  assert.equal(shouldShowResearch({ hasResults: true, searchView, now: { center: near(0.0028), level: 4 } }), true); // ~311m
  assert.equal(shouldShowResearch({ hasResults: true, searchView, now: { center: MANGWON, level: 5 } }), true);
  assert.equal(shouldShowResearch({ hasResults: true, searchView, now: { center: MANGWON, level: 3 } }), true);
  assert.equal(shouldShowResearch({ hasResults: true, searchView, now: searchView }), false);
});

test("재검색: app camera moves (result / pin pick, card open, search fit) re-base and never show it", () => {
  const searchView = { center: MANGWON, level: 4 };
  const far = { center: near(0.01), level: 3 };
  assert.deepEqual(researchOnIdle({ hasResults: true, searchView, now: far, byUser: false, pendingSearchSync: false }), { show: false, rebase: true });
  assert.deepEqual(researchOnIdle({ hasResults: true, searchView, now: far, byUser: true, pendingSearchSync: true }), { show: false, rebase: true });
  assert.deepEqual(researchOnIdle({ hasResults: true, searchView, now: far, byUser: true, pendingSearchSync: false }), { show: true, rebase: false });
  assert.deepEqual(researchOnIdle({ hasResults: true, searchView, now: { center: near(0.001), level: 4 }, byUser: true, pendingSearchSync: false }), { show: false, rebase: false });
  assert.deepEqual(researchOnIdle({ hasResults: false, searchView, now: far, byUser: true, pendingSearchSync: false }), { show: false, rebase: false });
  assert.deepEqual(researchOnIdle({ hasResults: false, searchView, now: far, byUser: false, pendingSearchSync: true }), { show: false, rebase: true });
});

test("exact destination auto-open (Naver style): destinations open card, shops/chains stay list", () => {
  assert.equal(
    shouldAutoOpenExactDestination("협재해수욕장", {
      kind: "place",
      name: "협재해수욕장",
      category: "여행 > 관광,명소 > 해수욕장,해변",
    }),
    true,
  );
  assert.equal(
    shouldAutoOpenExactDestination("여의도 한강공원", {
      kind: "place",
      name: "여의도한강공원",
      category: "여행 > 공원 > 도시근린공원",
    }),
    true,
  );
  assert.equal(
    shouldAutoOpenExactDestination("서울시청", {
      kind: "place",
      name: "서울시청",
      category: "사회,공공기관 > 지방행정기관 > 시청",
    }),
    true,
  );
  assert.equal(
    shouldAutoOpenExactDestination("강남역", {
      kind: "place",
      name: "강남역",
      source: "station",
      category: "교통,수송 > 지하철,전철",
    }),
    true,
  );
  assert.equal(
    shouldAutoOpenExactDestination("스타벅스 강남역점", {
      kind: "place",
      name: "스타벅스 강남역점",
      category: "음식점 > 카페 > 커피전문점",
    }),
    false,
  );
  assert.equal(
    shouldAutoOpenExactDestination("홍대 베이커리", {
      kind: "place",
      name: "홍대 베이커리",
      category: "음식점 > 카페 > 제과,베이커리",
    }),
    false,
  );
  assert.equal(
    shouldAutoOpenExactDestination("카페", {
      kind: "place",
      name: "카페 온",
      category: "음식점 > 카페",
    }),
    false,
  );
  assert.equal(
    shouldAutoOpenExactDestination("협재해수욕장", {
      kind: "address",
      name: "협재해수욕장",
      category: "관광,명소",
    }),
    false,
  );
});

test("result camera: no bottom inset → no padding key (MapLibre easeTo throws on padding: undefined)", () => {
  assert.deepEqual(resultCameraPadding(), {});
  assert.deepEqual(resultCameraPadding({ paddingBottom: 0 }), {});
  assert.ok(!("padding" in resultCameraPadding({ paddingBottom: undefined })));
  assert.deepEqual(resultCameraPadding({ paddingBottom: 300.4 }), { padding: { top: 96, right: 36, bottom: 300, left: 36 } });
  assert.deepEqual(resultCameraPadding({ paddingBottom: 200, paddingTop: 10 }), { padding: { top: 48, right: 36, bottom: 200, left: 36 } });
});
