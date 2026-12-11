/**
 * Admin expanded MapLibre search: camera after a search and the "이 지역에서 재검색" rule.
 * Pure — shared by the page and unit tests.
 */
type LatLng = { lat: number; lng: number };

/** Results within this distance of the search point count as "nearby". */
export const SEARCH_NEAR_M = 2000;
/** Fit at most this many nearest results. */
export const SEARCH_FIT_MAX = 10;
/** 재검색: map moved this far from the search point, or the zoom changed by a level. */
export const RESEARCH_MOVE_M = 300;
export const RESEARCH_LEVEL_DELTA = 1;

function distanceM(a: LatLng, b: LatLng): number {
  const r = 6371000;
  const toR = (d: number) => (d * Math.PI) / 180;
  const dLat = toR(b.lat - a.lat);
  const dLng = toR(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(h)));
}

export type SearchCameraPlan =
  | { kind: "fit"; points: LatLng[] }
  | { kind: "goto"; point: LatLng }
  | { kind: "none" };

/**
 * Never fly to #1 by default: when results lie near the search point, only fit the nearest
 * (≤10) of them; jump to #1 only when nothing is nearby.
 */
export function planSearchCamera(rankedPoints: LatLng[], origin: LatLng | null): SearchCameraPlan {
  const pts = rankedPoints.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  if (!pts.length) return { kind: "none" };
  if (!origin) return { kind: "goto", point: pts[0]! };
  const near = pts
    .map((p) => ({ p, d: distanceM(origin, p) }))
    .filter((x) => x.d <= SEARCH_NEAR_M)
    .sort((a, b) => a.d - b.d)
    .slice(0, SEARCH_FIT_MAX)
    .map((x) => x.p);
  if (!near.length) return { kind: "goto", point: pts[0]! };
  return { kind: "fit", points: near };
}

export type ResearchView = { center: LatLng; level: number };

/**
 * Show "이 지역에서 재검색" only while there are results and the map has moved ≥300m from the
 * search view or changed zoom by ≥1 level. Tapping it hides it (the caller re-searches).
 */
export function shouldShowResearch(input: {
  hasResults: boolean;
  searchView: ResearchView | null;
  now: ResearchView;
}): boolean {
  if (!input.hasResults || !input.searchView) return false;
  const moved = distanceM(input.searchView.center, input.now.center) >= RESEARCH_MOVE_M;
  const zoomed = Math.abs(input.now.level - input.searchView.level) >= RESEARCH_LEVEL_DELTA;
  return moved || zoomed;
}

/**
 * After every camera stop: a move the app made (search fit, result / pin pick, card open, resize)
 * becomes the new reference and hides the button; only the user's own drag / pinch can show it.
 */
export function researchOnIdle(input: {
  hasResults: boolean;
  searchView: ResearchView | null;
  now: ResearchView;
  byUser: boolean;
  pendingSearchSync: boolean;
}): { show: boolean; rebase: boolean } {
  if (!input.searchView) return { show: false, rebase: false };
  if (input.pendingSearchSync || !input.byUser) return { show: false, rebase: true };
  if (!input.hasResults) return { show: false, rebase: false };
  return { show: shouldShowResearch(input), rebase: false };
}

const EXACT_DEST_NORM_RE = /[\s()[\]·.,'"\-_/]/g;
const COMMERCIAL_CAT_RE =
  /음식점|카페|커피|베이커리|제과|빵집|식당|주점|술집|편의점|대형마트|마트|슈퍼|쇼핑|백화점|아울렛|미용|네일|숙박|호텔|모텔|펜션|게스트하우스|부동산|중개업소|은행|약국|의원|치과|한의원|학원|헬스|피트니스|주유소|주차장/;
const DESTINATION_CAT_RE =
  /관광|명소|유적|문화재|궁궐|박물관|미술관|전시관|기념관|전망대|테마파크|놀이공원|동물원|식물원|수족관|아쿠아리움|성당|사찰|한옥마을|지하철|전철|기차역|철도역|터미널|공항|항구|선착장|공원|해수욕장|해변|비치|오름|폭포|계곡|호수|수목원|자연휴양림|생태공원|관공서|지방행정기관|시청|구청|군청|도청|주민센터|행정복지센터|법원|경찰서|소방서|우체국|도서관|대학교|대학|종합병원|대학병원|경기장|스타디움|체육관|컨벤션|타워|광장|대교/;
const DESTINATION_SOURCES = new Set(["tour", "landmark", "station"]);

/**
 * Naver-style exact destination auto-open:
 * Open the #1 place card directly (instead of the results sheet) only when
 * #1's normalized name exactly equals the normalized query AND it is a
 * destination-type place (tourist spot, station, park, beach, civic building, landmark).
 * Shops, chains, and generic category queries stay on the results list.
 */
export function shouldAutoOpenExactDestination(
  query: string,
  topHit: {
    kind?: string;
    name?: string | null;
    source?: string | null;
    category?: string | null;
  } | null,
): boolean {
  if (!topHit || topHit.kind === "address") return false;
  const nq = query.toLowerCase().replace(EXACT_DEST_NORM_RE, "");
  const nn = (topHit.name || "").toLowerCase().replace(EXACT_DEST_NORM_RE, "");
  if (!nq || !nn || nq !== nn) return false;
  const cat = topHit.category || "";
  if (cat && COMMERCIAL_CAT_RE.test(cat)) return false;
  if (topHit.source && DESTINATION_SOURCES.has(topHit.source)) return true;
  return Boolean(cat && DESTINATION_CAT_RE.test(cat));
}
