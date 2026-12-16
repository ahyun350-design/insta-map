import type { PoiCategoryId } from "./poiCategoryIcons";
import type { MapPoiTap } from "./mapPoiTap";
import type { SearchPinMockupVariant } from "@/lib/mapPinImages";

export type MapLatLng = { lat: number; lng: number };

export type ReparentMapCallbacks = {
  onPinClick?: (pinId: string) => void;
  onSearchPinClick?: (pinId: string) => void;
  onCourseStopClick?: (stopId: string) => void;
  onDiscoverPinClick?: (poiId: string) => void;
  onMapPoiClick?: (tap: MapPoiTap) => void;
  onMapClickEmpty?: () => void;
  isSurfaceVisible?: () => boolean;
};

export type CompactPinInput = {
  id: string;
  lat: number;
  lng: number;
  category: string;
  /** Resolved fill hex (category or list color) */
  fillColor: string;
  name?: string;
  /** First related post image — admin MapLibre photo pin (expanded z≥14) */
  photoUrl?: string | null;
  /** Related curation count — badge when > 0 */
  postCount?: number;
  /** Admin MapLibre: dim pin when poi.closed_at is set (~45% opacity) */
  closed?: boolean;
  /** Focus pin only: POI / subway badge SVG drawn in the head instead of the emoji. */
  badge?: { key: string; svg: string };
  /** Focus pin only: draw as the selected search result pin (1.2×) with this badge. */
  searchResult?: PoiCategoryId;
};

export type CompactRouteMode = "car" | "walk" | "course" | "preview";

/** Admin MapLibre transit legs (from lib/mapTransit). */
export type TransitMapSegmentInput = {
  kind: "walk" | "bus" | "subway";
  colour: string;
  path: MapLatLng[];
};

export type TransitStopMarkerInput = {
  lat: number;
  lng: number;
  colour: string;
  role?: "board" | "alight";
};

export type TransitEndpointMarkerInput = {
  lat: number;
  lng: number;
  label: "출발" | "도착";
};

export type TransitLineLabelInput = {
  lat: number;
  lng: number;
  text: string;
  colour: string;
};

export type TransitRouteDrawInput = {
  segments: TransitMapSegmentInput[];
  stops?: TransitStopMarkerInput[];
  start?: TransitEndpointMarkerInput | null;
  end?: TransitEndpointMarkerInput | null;
  /** Mid-leg line name chips ("6호선 ›"). */
  labels?: TransitLineLabelInput[];
};

/** Result pin badge: a map POI icon, or the house badge for a 도로명주소 result. */
export type SearchPinCategory = PoiCategoryId | "address";

export type SearchPinInput = {
  id: string;
  lat: number;
  lng: number;
  /** Badge inside the result pin. */
  category?: SearchPinCategory;
  /** Name under the pin — only for the top few results. */
  label?: string | null;
};

/** Admin MapLibre "발견" layer (place_popularity). */
export type DiscoverPinInput = {
  poiId: number;
  lat: number;
  lng: number;
  name: string;
  userCount: number;
  category?: string | null;
};

export type CourseStopInput = {
  id: string;
  lat: number;
  lng: number;
  name: string;
  order: number;
  category?: string;
  fillColor?: string;
};

export type SetCourseStopsOptions = {
  /** Highlight current nav step (32px); others 26px. */
  selectedOrder?: number | null;
};

/**
 * Minimal surface used by the admin compact MapLibre path.
 * Kakao remains the production default; this is not a full dual-stack adapter yet.
 */
export type CompactMapSurface = {
  readonly provider: "maplibre";
  resize: () => void;
  setCenter: (lat: number, lng: number) => void;
  setLevel: (kakaoLevel: number) => void;
  getLevel: () => number;
  getCenter: () => MapLatLng;
  fitPoints: (
    points: MapLatLng[],
    padding?: { top: number; right: number; bottom: number; left: number },
    opts?: { minZoom?: number; maxZoom?: number },
  ) => void;
  /** Id-diff pin sync (cluster off). */
  setPins: (pins: CompactPinInput[]) => void;
  setMyLocation: (lat: number, lng: number) => void;
  clearMyLocation: () => void;
  setRoute: (path: MapLatLng[], mode: CompactRouteMode) => void;
  /** Multi-colour transit path (walk dashed) + stop/endpoint markers. No theme change. */
  setTransitRoute: (input: TransitRouteDrawInput | TransitMapSegmentInput[]) => void;
  clearTransitRoute: () => void;
  /** E2E: each transit segment path start/end (board/alight check). */
  getTransitPathEnds: () => Array<{
    kind: string;
    start: MapLatLng;
    end: MapLatLng;
  }>;
  clearRoute: () => void;
  setFocusMarker: (pin: CompactPinInput) => void;
  clearFocusMarker: () => void;
  /**
   * Highlight the open place-sheet pin (~1.3×, above others).
   * No-op while clustered (MapLibre zoom &lt; 10).
   */
  setSelectedPinId: (pinId: string | null) => void;
  /** Smooth camera to lat/lng at Kakao-equivalent level (expanded locate button). */
  easeToView: (
    lat: number,
    lng: number,
    kakaoLevel: number,
    opts?: { durationMs?: number },
  ) => void;
  /**
   * Search-result camera: ≤1km → easeTo 300ms; farther → jumpTo + 200ms zoom settle.
   * No long flyTo.
   */
  goToSearchResult: (
    lat: number,
    lng: number,
    kakaoLevel?: number,
    opts?: { paddingBottom?: number; paddingTop?: number },
  ) => void;
  /** Admin minimap last-frame JPEG data URL (null if canvas unavailable). */
  captureSnapshotDataUrl: (quality?: number) => Promise<string | null>;
  /**
   * Single-instance expand/collapse: move this live MapLibre canvas into
   * `targetContainer`, switch mode ("compact" | "expanded"), rebind callbacks,
   * and run `map.resize()` once synchronously.
   */
  reparentTo: (
    targetContainer: HTMLElement,
    nextMode: "compact" | "expanded",
    callbacks?: ReparentMapCallbacks,
  ) => void;
  destroy: () => void;
};

/** Fullscreen admin MapLibre surface (extends compact + search/course/camera). */
export type ExpandedMapSurface = CompactMapSurface & {
  panTo: (lat: number, lng: number) => void;
  getBounds: () => {
    getSouthWest: () => MapLatLng;
    getNorthEast: () => MapLatLng;
  } | null;
  project: (lat: number, lng: number) => { x: number; y: number } | null;
  unproject: (x: number, y: number) => MapLatLng | null;
  /** E2E / QA: screen point (map px) of a rendered place label of these kinds. */
  findRenderedMapPoi: (
    kinds: Array<"shop" | "sangga" | "tour" | "landmark" | "park" | "station" | "bus">,
  ) => { x: number; y: number; name: string; kind: string } | null;
  /** MapLibre zoom (not Kakao level). */
  getZoom: () => number;
  /** E2E / QA: exact MapLibre zoom jump (no Kakao level rounding). */
  /** `asUser`: E2E stand-in for a drag / pinch (the move counts as the user's own). */
  jumpToZoom: (lat: number, lng: number, zoom: number, opts?: { asUser?: boolean }) => void;
  /** Instant camera copy (center + zoom + bearing) with no animation. */
  jumpToCamera: (opts: { lat: number; lng: number; zoom: number; bearing?: number }) => void;
  /** Resolves once visible tiles have rendered or after `maxMs` (default 150ms). */
  waitForVisibleRender: (maxMs?: number) => Promise<void>;
  /** Map rotation (degrees, 0 = north up). */
  getBearing: () => number;
  /** Compass: ease back to north. */
  resetNorth: (durationMs?: number) => void;
  /** E2E / QA: set bearing instantly. */
  setBearing: (deg: number) => void;
  /** Subscribe to bearing changes; returns unsubscribe. */
  onBearingChange: (cb: (bearing: number) => void) => () => void;
  setSearchPins: (pins: SearchPinInput[]) => void;
  clearSearchPins: () => void;
  /** Dev-only mockup switcher (default stays production searchResultPinSvg). */
  setSearchPinVariant?: (variant: SearchPinMockupVariant) => void;
  /** E2E / QA: search result pins on the map + the focus pin's image id (null = none). */
  searchPinState: () => { search: number; focus: string | null; dimmed: boolean; onTop: boolean };
  /** Fit several search results above the given sheet inset; an earlier card's inset is cleared. */
  fitSearchResults: (points: MapLatLng[], sheetInsetPx: number) => void;
  /** E2E: each result pin's id and its anchor (pin tip) in container pixels. */
  searchPinPoints: () => Array<{ id: string; x: number; y: number }>;
  /** Corner credit " · 카카오" while Kakao search results are on screen. */
  setKakaoCredit: (on: boolean) => void;
  /** Admin discover layer (WebGL). Empty / missing data → clear. */
  setDiscoverPins: (pins: DiscoverPinInput[]) => void;
  clearDiscoverPins: () => void;
  setCourseStops: (
    stops: CourseStopInput[],
    opts?: SetCourseStopsOptions,
  ) => void;
  clearCourseStops: () => void;
  /** @deprecated prefer setRoute(mode) — kept for rare overrides */
  setRouteStyle: (opts: {
    color?: string;
    width?: number;
    dasharray?: number[];
    opacity?: number;
  }) => void;
  /**
   * Admin directions chrome: paint-only basemap, hide pins, endpoint circles,
   * distance bubble. No-op on compact.
   */
  setDirectionsChrome: (opts: {
    active: boolean;
    routeTheme?: "dark" | "paper";
    path?: MapLatLng[];
    mode?: CompactRouteMode;
    distanceKm?: number | null;
    restoreCamera?: boolean;
  }) => void;
};

/** Alias — compact MapLibre surface for admin minimap. */
export type MapSurface = CompactMapSurface;
