import { test } from "node:test";
import assert from "node:assert/strict";
import {
  planSearchCamera,
  researchOnIdle,
  shouldAutoOpenExactDestination,
  shouldShowResearch,
} from "./adminMapSearchView";
import { resultCameraPadding } from "./mapSurface/cameraPadding";

const MANGWON = { lat: 37.556, lng: 126.9101 };
const near = (dLat: number) => ({ lat: MANGWON.lat + dLat, lng: MANGWON.lng });
const MYEONGDONG = { lat: 37.5636, lng: 126.9827 };

test("camera: results near the search point → fit the nearest ≤10, never fly to a far #1", () => {
  const ranked = [MYEONGDONG, near(0.002), near(-0.004), ...Array.from({ length: 12 }, (_, i) => near(0.0001 * (i + 1)))];
  const plan = planSearchCamera(ranked, MANGWON);
  assert.equal(plan.kind, "fit");
  if (plan.kind !== "fit") return;
  assert.equal(plan.points.length, 10);
  assert.ok(!plan.points.includes(MYEONGDONG));
});

test("camera: nothing near the search point → go to #1; no results → none", () => {
  assert.deepEqual(planSearchCamera([MYEONGDONG, { lat: 35.1, lng: 129.0 }], MANGWON), { kind: "goto", point: MYEONGDONG });
  assert.deepEqual(planSearchCamera([], MANGWON), { kind: "none" });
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
  // The app flew to a picked result ~1km away: no button, that view becomes the reference.
  assert.deepEqual(researchOnIdle({ hasResults: true, searchView, now: far, byUser: false, pendingSearchSync: false }), { show: false, rebase: true });
  // The search's own fit settling: same.
  assert.deepEqual(researchOnIdle({ hasResults: true, searchView, now: far, byUser: true, pendingSearchSync: true }), { show: false, rebase: true });
  // The user dragged ≥300m / zoomed a level: shown.
  assert.deepEqual(researchOnIdle({ hasResults: true, searchView, now: far, byUser: true, pendingSearchSync: false }), { show: true, rebase: false });
  assert.deepEqual(researchOnIdle({ hasResults: true, searchView, now: { center: near(0.001), level: 4 }, byUser: true, pendingSearchSync: false }), { show: false, rebase: false });
  // No results: nothing to re-search.
  assert.deepEqual(researchOnIdle({ hasResults: false, searchView, now: far, byUser: true, pendingSearchSync: false }), { show: false, rebase: false });
  // Programmatic fit before results ref sync: still re-bases and hides button.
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
  // Commercial / shop / chain / generic queries stay on results list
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
