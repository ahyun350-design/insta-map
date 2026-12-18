"use client";

import maplibregl, {
  type GeoJSONSource,
  type Map as MlMap,
  type StyleSpecification,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  MAP_FOCUS_PIN_HEIGHT,
  MAP_FOCUS_PIN_ICON_SIZE,
  MAP_FOCUS_PIN_WIDTH,
  MAP_MYLOC_ICON_SIZE,
  MAP_MYLOC_SIZE,
  MAP_PIN_HEIGHT,
  MAP_PIN_ICON_SIZE,
  MAP_PIN_WIDTH,
  MY_LOCATION_IMAGE_ID,
  SEARCH_RESULT_PIN_HEIGHT,
  SEARCH_RESULT_PIN_SELECTED_SCALE,
  SEARCH_RESULT_PIN_WIDTH,
  adminSearchPinSvg,
  clampMapPinDpr,
  focusBadgeMarkerSvg,
  focusMarkerSvg,
  loadMapImageFromSvg,
  myLocationMarkerSvg,
  pinImageKey,
  pinMarkerSvg,
  searchResultPinSvg,
  type AdminSearchPinRole,
} from "@/lib/mapPinImages";
import {
  buildPindmapStyle,
  invalidateLibertyStyleCache,
} from "@/lib/pindmapMapStyle";
import type { AdminMapLibreThemeId } from "./adminMapTheme";
import {
  horizontalSpanKmForMapLibreZoom,
  kakaoLevelToMapLibreZoom,
  mapLibreZoomToKakaoLevel,
} from "./kakaoZoom";
import { haversineMeters } from "./tilePrefetch";
import { fitSearchResultsOn, resultCameraPadding, searchFitPadding } from "./cameraPadding";
import { isValidKoreaLatLng } from "@/lib/mapTransit";
import type {
  CompactMapSurface,
  CompactPinInput,
  CompactRouteMode,
  CourseStopInput,
  DiscoverPinInput,
  ExpandedMapSurface,
  MapLatLng,
  ReparentMapCallbacks,
  TransitMapSegmentInput,
  TransitRouteDrawInput,
  SearchPinInput,
  SetCourseStopsOptions,
} from "./types";
import {
  trackMapGlFallback,
  trackMapGlReady,
  trackMapEnv,
  trackMapGlTiming,
} from "./mapGlTelemetry";
import { msSinceWebviewStart } from "@/lib/bootTiming";
import { msSinceMapSurfaceEntry } from "./mapGlEntryTiming";
import {
  claimMapGlSlot,
  noteMapGlContextCreated,
  noteMapGlContextDestroyed,
  releaseMapGlSlot,
} from "./mapGlRecovery";
import { attachSubwayOverlay, prefetchSubwayOverlay } from "./subwayOverlay";
import {
  applyOfmPlanetTilesToMap,
  breakSelfTilesToOfmSession,
  isSelfTilesBroken,
  prefetchSelfTilesZ14Around,
  SELF_TILES_MAX_TILE_CACHE_SIZE,
  readSelfTilesEnabled,
} from "./selfTiles";
import { attachEmptyBasemapWatchdog } from "./emptyBasemapWatchdog";
import {
  MAP_BRAND_NAVY,
  MAP_DIRECTIONS_LIME,
  MAP_LOCAL_IDEOGRAPH_FONT_FAMILY,
  MAP_NEON_ACCENT,
  MAP_NEON_CLUSTER_FILL,
  MAP_NEON_CORE,
} from "./mapBrand";
import {
  COMPACT_ROUTE_FIT_PADDING,
  EXPANDED_ROUTE_FIT_PADDING,
  ROUTE_LAYOUT,
  directionsRoutePaint,
  routePaintForMode,
} from "./routeStyle";
import {
  applyDirectionsBasemap,
  clearDirectionsBasemap,
} from "./directionsBasemap";
import type { DirectionsRouteThemeId } from "./directionsRouteTheme";
import { installMapLibreCornerAttribution, setCornerAttributionKakao } from "./mapAttribution";
import { installSanggaShopDedupe } from "./sanggaShopDedupe";
import {
  findRenderedMapPoi,
  pickMapPoiAt,
  type MapPoiKind,
  type MapPoiTap,
} from "./mapPoiTap";
import { installShopZoomCap } from "./shopZoomCap";
import { installLabelDupHide } from "./labelDupHide";
import { installHtmlMarkerOverlapHide } from "./htmlMarkerOverlapHide";
import { installSearchPinBasemapHide } from "./searchPinBasemapHide";
import { resolveSearchPinOverlap, SEARCH_PIN_OVERLAP_PX } from "./searchPinOverlap";
import {
  resolveSearchPinLabelLayout,
  searchLabelFitPadPx,
} from "./searchPinLabelLayout";
import {
  pinTipInViewport,
  searchFitPinEdgePadPx,
  trimFitPointsToViewport,
} from "./searchFitViewport";
import { LABEL_SORT } from "./labelSortKeys";
import {
  composeMapCanvasToJpeg,
  snapshotBackgroundCss,
} from "./mapGlSnapshot";

const PIN_SOURCE = "compact-pins";
const PIN_LAYER = "compact-pins-symbol";
const ROUTE_SOURCE = "compact-route";
const ROUTE_GLOW_OUTER_LAYER = "compact-route-glow-outer";
const ROUTE_GLOW_MID_LAYER = "compact-route-glow-mid";
const ROUTE_CASING_LAYER = "compact-route-casing";
const ROUTE_LAYER = "compact-route-line";
const ROUTE_ORIGIN_SOURCE = "compact-route-origin";
const ROUTE_ORIGIN_LAYER = "compact-route-origin-circle";
const ROUTE_DEST_SOURCE = "compact-route-dest";
const ROUTE_DEST_LAYER = "compact-route-dest-circle";
const ROUTE_DEST_HALO_LAYER = "compact-route-dest-halo";
/** Multi-colour transit legs (walk dashed / bus·subway solid). */
const TRANSIT_SOURCE = "compact-transit-route";
const TRANSIT_WALK_LAYER = "compact-transit-walk";
const TRANSIT_RIDE_LAYER = "compact-transit-ride";
const TRANSIT_STOPS_SOURCE = "compact-transit-stops";
const TRANSIT_STOPS_LAYER = "compact-transit-stops-circle";
const TRANSIT_ENDS_SOURCE = "compact-transit-ends";
const TRANSIT_ENDS_CIRCLE_LAYER = "compact-transit-ends-circle";
const TRANSIT_ENDS_LABEL_LAYER = "compact-transit-ends-label";
const TRANSIT_LINE_LABELS_SOURCE = "compact-transit-line-labels";
const TRANSIT_LINE_LABELS_LAYER = "compact-transit-line-labels";
const FOCUS_SOURCE = "compact-focus";
const FOCUS_LAYER = "compact-focus-symbol";
const MYLOC_SOURCE = "compact-myloc";
const MYLOC_LAYER = "compact-myloc-symbol";
const DISCOVER_SOURCE = "compact-discover";
const DISCOVER_CIRCLE_LAYER = "compact-discover-circles";
const DISCOVER_LABEL_HOT_LAYER = "compact-discover-labels-hot";
const DISCOVER_LABEL_REST_LAYER = "compact-discover-labels-rest";
const SEARCH_SOURCE = "compact-search";
const SEARCH_LAYER = "compact-search-symbol";
const COURSE_SOURCE = "compact-course";
const COURSE_CIRCLE_LAYER = "compact-course-circles";
const COURSE_NUMBER_LAYER = "compact-course-numbers";
const COURSE_LABEL_LAYER = "compact-course-labels";
const SEARCH_IMAGE_ID = "pindmap-search-pin";
/** Soft-dim shop/상가/tour/landmark *icons* while search results show (labels stay). */
const RESULT_DIM_LAYER =
  /^(shop_poi_label_|sangga_shop_label_|tour_poi_label_|korea_landmark_tier|label_korea_landmark_overlay|landmark_)/;
/** Soft icon fade only — overlapping POI icons hard-hidden via searchPinBasemapHide. */
const RESULT_DIM_ICON_OPACITY = 0.22;
/** Discover dots only at MapLibre zoom ≥ 11. */
const DISCOVER_MIN_ZOOM = 11;

const EDGE_PX = 24;
const HIT_PAD_PX = 14;
/** Default: fail fast to Kakao when OFM/style never paints. */
const FIRST_TILE_TIMEOUT_MS = 4000;
/** Self-tiles: PMTiles header+directory+first Range often exceeds 4s on cellular/iOS. */
const SELF_TILES_FIRST_TILE_TIMEOUT_MS = 14000;
/** After self→OFM soft switch, one more grace before Kakao. */
const OFM_AFTER_SELF_GRACE_MS = 8000;
/** Wait for webglcontextrestored before remount/Kakao (iOS often restores). */
const CONTEXT_RESTORE_WAIT_MS = 2800;
/** Clusters while zoom < 10; L9 → ML zoom 10 shows individual pins. */
const CLUSTER_MAX_ZOOM = 9;
const CLUSTER_RADIUS = 52;
const PIN_CLUSTER_LAYER = "compact-pins-clusters";
const PIN_CLUSTER_COUNT_LAYER = "compact-pins-cluster-count";
/** Photo DOM pins (expanded admin MapLibre only). */
const PHOTO_PIN_MIN_ZOOM = 14;
const PHOTO_PIN_MAX = 30;
/** Selected emphasis only when unclustered (zoom ≥ 10). */
const SELECTED_PIN_MIN_ZOOM = 10;
const SELECTED_PIN_SCALE = 1.3;

export type CreateCompactMapLibreOptions = {
  container: HTMLElement;
  center: MapLatLng;
  level: number;
  /** Basemap + route chrome theme (admin neon | paper). */
  theme?: AdminMapLibreThemeId;
  /** compact = minimap; expanded = fullscreen admin map */
  mode?: "compact" | "expanded";
  onPinClick?: (pinId: string) => void;
  onSearchPinClick?: (pinId: string) => void;
  onCourseStopClick?: (stopId: string) => void;
  /** Admin discover layer — poi id as string. */
  onDiscoverPinClick?: (poiId: string) => void;
  /** Expanded only: basemap place label tapped (no pin under the tap). */
  onMapPoiClick?: (tap: MapPoiTap) => void;
  onMapClickEmpty?: () => void;
  onReady?: () => void;
  onFallback?: (reason: string) => void;
  /**
   * webglcontextlost — page decides remount vs fallback.
   * `hidden` means tab/offscreen/covered; do not fallback, remount when visible.
   */
  onContextLost?: (info: { hidden: boolean }) => void;
  /** False while minimap is under fullscreen or tab is display:none. */
  isSurfaceVisible?: () => boolean;
  onViewIdle?: (view: { lat: number; lng: number; level: number; byUser: boolean }) => void;
  /**
   * Capacitor: corner credit opens the data-attribution modal.
   * Web: omit — OpenMapTiles / OSM names link to official pages.
   */
  onAttributionClick?: () => void;
  /** Compact timing: set by page when snapshot/paper first shown */
  timingFirstVisibleMs?: number;
  timingSnapshotUsed?: 0 | 1;
  /** After first idle (tiles drawn). Payload for device-local snapshot persist. */
  onFirstIdle?: (shot: {
    dataUrl: string | null;
    lat: number;
    lng: number;
    level: number;
  }) => void;
  /** Fired once as soon as the first basemap tile is loaded & ready to paint (before idle). */
  onFirstTile?: () => void;
};

function isElementVisiblyMapped(el: HTMLElement | null | undefined): boolean {
  if (!el || !el.isConnected) return false;
  let node: HTMLElement | null = el;
  while (node) {
    const style = window.getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden") return false;
    node = node.parentElement;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

/** Navy place/search dot — match native myLocationSize (~27 pt; Swift ~417–419). */
function searchPinSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="27" height="27" viewBox="0 0 27 27">
  <circle cx="13.5" cy="13.5" r="10" fill="${MAP_BRAND_NAVY}" stroke="#ffffff" stroke-width="2.5"/>
</svg>`;
}

export class MapLibreMapAdapter implements CompactMapSurface, ExpandedMapSurface {
  private theme: AdminMapLibreThemeId = "paper";
  readonly provider = "maplibre" as const;
  private map: MlMap | null = null;
  private destroyed = false;
  /** Set before map.remove() so intentional WEBGL_lose_context is not a fallback. */
  private intentionalDestroy = false;
  private pins: CompactPinInput[] = [];
  private selectedPinId: string | null = null;
  /** DOM photo / badge overlays — expanded mode, refreshed on moveend only. */
  private photoMarkers = new Map<string, maplibregl.Marker>();
  private photoFailedIds = new Set<string>();
  private htmlMarkerOverlapRefresh: (() => void) | null = null;
  private searchPinBasemapHide: ReturnType<typeof installSearchPinBasemapHide> | null = null;
  private fallbackTimer: number | null = null;
  private firstTileSeen = false;
  private styleReady = false;
  private touchCleanups: Array<() => void> = [];
  private contextLostHandler: ((ev: Event) => void) | null = null;
  private containerEl: HTMLElement | null = null;
  private hostEl: HTMLDivElement | null = null;
  /** Selected admin search pin id (list ↔ pin sync); null = none. */
  private selectedSearchPinId: string | null = null;
  private isSurfaceVisibleFn: (() => boolean) | null = null;
  private onContextLostCb: ((info: { hidden: boolean }) => void) | null = null;
  private contextRestoreTimer: number | null = null;
  private contextRestoredHandler: ((ev: Event) => void) | null = null;
  private notedGlContext = false;
  private onPinClick: ((id: string) => void) | null = null;
  private onSearchPinClick: ((id: string) => void) | null = null;
  private onCourseStopClick: ((id: string) => void) | null = null;
  private onDiscoverPinClick: ((id: string) => void) | null = null;
  private onMapPoiClick: ((tap: MapPoiTap) => void) | null = null;
  private onMapClickEmpty: (() => void) | null = null;
  private onViewIdle: ((view: { lat: number; lng: number; level: number; byUser: boolean }) => void) | null =
    null;
  private onAttributionClick: (() => void) | null = null;
  private imageDpr = 2;
  private mode: "compact" | "expanded" = "compact";
  private mountStartedAt = 0;
  private timingJsMs = 0;
  private timingCreateMs = 0;
  private timingStyleMs = 0;
  private timingIdleMs = 0;
  private timingPinsMs = 0;
  private timingIdleAt: number | null = null;
  private timingPinsAt: number | null = null;
  private timingReported = false;
  private timingFirstVisibleMs = 0;
  private timingSnapshotUsed: 0 | 1 = 0;
  private firstIdleNotified = false;
  private deferredDecorDone = false;
  private emptyBasemapWatchDispose: (() => void) | null = null;
  private lastSelfPrefetchKey = "";
  private fallbackReported = false;
  private searchPinCount = 0;
  private searchPins: SearchPinInput[] = [];
  private searchPinSeq = 0;
  /** After fit: only these pin ids render (far outliers stay off the map). */
  private searchFitIds: Set<string> | null = null;
  /** Sheet inset used for the last search fit (viewport membership). */
  private searchFitSheetInsetPx = 0;
  /** Current camera move began with a user gesture (drag / pinch / wheel / dblclick). */
  private moveByUser = false;
  private resultDimOn = false;
  private resultDimSaved = new Map<string, unknown>();
  private focusPinIcon: string | null = null;
  private courseSelectedOrder: number | null = null;
  /** Admin directions chrome (paint basemap + hide clutter pins). */
  private directionsChromeActive = false;
  private directionsRouteTheme: DirectionsRouteThemeId = "dark";
  private distanceMarker: maplibregl.Marker | null = null;
  private cameraBeforeDirections: {
    center: [number, number];
    zoom: number;
  } | null = null;
  /** Context lost while hidden — page should remount when surface is shown again. */
  pendingHiddenContextLost = false;

  static async create(
    options: CreateCompactMapLibreOptions,
  ): Promise<MapLibreMapAdapter> {
    const adapter = new MapLibreMapAdapter();
    adapter.mode = options.mode ?? "compact";
    adapter.theme = options.theme === "neon" ? "neon" : "paper";
    adapter.onPinClick = options.onPinClick ?? null;
    adapter.onSearchPinClick = options.onSearchPinClick ?? null;
    adapter.onCourseStopClick = options.onCourseStopClick ?? null;
    adapter.onDiscoverPinClick = options.onDiscoverPinClick ?? null;
    adapter.onMapPoiClick =
      adapter.mode === "expanded" ? (options.onMapPoiClick ?? null) : null;
    adapter.onMapClickEmpty = options.onMapClickEmpty ?? null;
    adapter.onViewIdle = options.onViewIdle ?? null;
    adapter.onAttributionClick = options.onAttributionClick ?? null;
    await adapter.mount(options);
    return adapter;
  }

  private reportFallback(
    options: CreateCompactMapLibreOptions,
    reason:
      | "style_timeout"
      | "style_error"
      | "tile_timeout"
      | "webgl_unsupported"
      | "error"
      | "webglcontextlost"
      | "self_tiles_error",
  ) {
    if (this.fallbackReported || this.destroyed) return;
    this.fallbackReported = true;
    trackMapGlFallback(this.mode, reason);
    options.onFallback?.(reason);
  }

  private surfaceIsVisible(): boolean {
    if (this.isSurfaceVisibleFn) {
      try {
        return this.isSurfaceVisibleFn();
      } catch {
        return false;
      }
    }
    return isElementVisiblyMapped(this.containerEl);
  }


  private flushMapGlTiming() {
    if (this.timingReported || this.destroyed) return;
    if (this.mode !== "compact" && this.mode !== "expanded") return;
    if (this.timingIdleAt == null) return;
    this.timingReported = true;
    try {
      // first_visible_ms = map-surface entry → first pixels (admin status card).
      const entryMs = msSinceMapSurfaceEntry();
      const firstVisible =
        this.timingFirstVisibleMs > 0
          ? this.timingFirstVisibleMs
          : entryMs > 0
            ? entryMs
            : msSinceWebviewStart();
      trackMapGlTiming(this.mode, {
        from_app_start_ms: msSinceWebviewStart(),
        js_ms: this.timingJsMs,
        create_ms: this.timingCreateMs,
        style_ms: this.timingStyleMs,
        idle_ms: this.timingIdleMs,
        pins_ms: this.timingPinsMs,
        first_visible_ms: firstVisible,
        snapshot_used: this.timingSnapshotUsed,
      });
    } catch {
      /* never block map */
    }
  }

  private async mount(options: CreateCompactMapLibreOptions) {
    const now = () =>
      typeof performance !== "undefined" ? performance.now() : Date.now();
    this.mountStartedAt = now();
    this.timingReported = false;
    this.timingIdleAt = null;
    this.timingPinsAt = null;
    this.firstIdleNotified = false;
    this.deferredDecorDone = false;
    this.timingFirstVisibleMs = Math.max(
      0,
      Math.round(Number(options.timingFirstVisibleMs) || 0),
    );
    this.timingSnapshotUsed = options.timingSnapshotUsed === 1 ? 1 : 0;
    this.containerEl = options.container;
    this.isSurfaceVisibleFn = options.isSurfaceVisible ?? null;
    this.onContextLostCb = options.onContextLost ?? null;
    // maplibre-gl is statically imported with this module — js already resolved.
    this.timingJsMs = 0;
    prefetchSubwayOverlay();
    const style = await buildPindmapStyle(this.theme);
    if (this.destroyed || this.intentionalDestroy) return;

    const dpr =
      typeof window !== "undefined"
        ? clampMapPinDpr(window.devicePixelRatio || 1)
        : 1;

    this.imageDpr = dpr;

    // Drop any other live MapLibre GL before creating a second context (iOS budget).
    claimMapGlSlot(this.mode, () => {
      if (!this.destroyed && !this.intentionalDestroy) this.destroy();
    });

    const createT0 = now();
    const hostEl = document.createElement("div");
    hostEl.className = "pindmap-gl-host";
    hostEl.style.width = "100%";
    hostEl.style.height = "100%";
    hostEl.style.position = "relative";
    options.container.appendChild(hostEl);
    this.hostEl = hostEl;

    const map = new maplibregl.Map({
      container: hostEl,
      style: style as StyleSpecification,
      center: [options.center.lng, options.center.lat],
      zoom: kakaoLevelToMapLibreZoom(options.level),
      attributionControl: false,
      // Expanded admin map: rotate (two-finger / right- or ctrl-drag); never tilt.
      dragRotate: this.mode === "expanded",
      pitchWithRotate: false,
      touchPitch: false,
      pitch: 0,
      maxPitch: 0,
      fadeDuration: 0,
      antialias: false,
      renderWorldCopies: false,
      pixelRatio: dpr,
      localIdeographFontFamily: MAP_LOCAL_IDEOGRAPH_FONT_FAMILY,
      ...(readSelfTilesEnabled()
        ? {
            maxTileCacheSize: SELF_TILES_MAX_TILE_CACHE_SIZE,
            maxTileCacheZoomLevels: 3,
          }
        : {}),
    });
    this.map = map;
    this.timingCreateMs = Math.round(now() - createT0);
    if (!this.notedGlContext) {
      this.notedGlContext = true;
      noteMapGlContextCreated();
    }
    // Register POI/landmark images immediately so symbol layers aren't gated on `load`.
    void (async () => {
      try {
        const { ensurePoiCategoryIcons } = await import("./poiCategoryIcons");
        const { ensureKoreaLandmarkIcon } = await import("./koreaLandmarkIcon");
        if (this.destroyed || this.map !== map) return;
        await ensurePoiCategoryIcons(map);
        await ensureKoreaLandmarkIcon(map);
      } catch {
        /* load handler retries */
      }
    })();
    if (this.mode === "expanded") map.touchZoomRotate.enableRotation();
    else map.touchZoomRotate.disableRotation();
    this.installEdgeGestureGuard(map);
    this.installAttribution(hostEl);
    const canvas = map.getCanvas();
    const clearRestoreWait = () => {
      if (this.contextRestoreTimer != null) {
        window.clearTimeout(this.contextRestoreTimer);
        this.contextRestoreTimer = null;
      }
      if (this.contextRestoredHandler) {
        try {
          canvas.removeEventListener(
            "webglcontextrestored",
            this.contextRestoredHandler,
            false,
          );
        } catch {
          /* noop */
        }
        this.contextRestoredHandler = null;
      }
    };
    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      if (this.intentionalDestroy || this.destroyed) return;
      const hidden = !this.surfaceIsVisible();
      if (hidden) {
        this.pendingHiddenContextLost = true;
        this.onContextLostCb?.({ hidden: true });
        return;
      }
      // Prefer GPU restore over immediate remount/Kakao (iOS WebKit often restores).
      clearRestoreWait();
      let restored = false;
      const onRestored = () => {
        restored = true;
        clearRestoreWait();
        try {
          this.map?.triggerRepaint();
        } catch {
          /* noop */
        }
      };
      this.contextRestoredHandler = onRestored;
      canvas.addEventListener("webglcontextrestored", onRestored, false);
      this.contextRestoreTimer = window.setTimeout(() => {
        this.contextRestoreTimer = null;
        if (this.contextRestoredHandler) {
          try {
            canvas.removeEventListener(
              "webglcontextrestored",
              this.contextRestoredHandler,
              false,
            );
          } catch {
            /* noop */
          }
          this.contextRestoredHandler = null;
        }
        if (restored || this.destroyed || this.intentionalDestroy) return;
        if (this.onContextLostCb) {
          this.onContextLostCb({ hidden: false });
          return;
        }
        this.reportFallback(options, "webglcontextlost");
      }, CONTEXT_RESTORE_WAIT_MS);
    };
    this.contextLostHandler = onContextLost;
    canvas.addEventListener("webglcontextlost", onContextLost, false);
    this.touchCleanups.push(() => {
      clearRestoreWait();
      canvas.removeEventListener("webglcontextlost", onContextLost, false);
      if (this.contextLostHandler === onContextLost) this.contextLostHandler = null;
    });
    map.on("movestart", (e: { originalEvent?: unknown }) => {
      this.moveByUser = Boolean(e.originalEvent);
    });
    map.on("move", (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) this.moveByUser = true;
    });
    map.on("moveend", () => {
      if (this.destroyed || !this.map) return;
      const c = this.map.getCenter();
      const byUser = this.moveByUser;
      this.moveByUser = false;
      this.onViewIdle?.({
        lat: c.lat,
        lng: c.lng,
        level: mapLibreZoomToKakaoLevel(this.map.getZoom()),
        byUser,
      });
      this.refreshPhotoPins();
      this.pushPinGeoJson();
      // Prefetch PMTiles around the new view (Seoul-only boot prefetch left Gangwon cold).
      if (readSelfTilesEnabled() && !isSelfTilesBroken()) {
        const key = `${c.lat.toFixed(2)},${c.lng.toFixed(2)}`;
        if (key !== this.lastSelfPrefetchKey) {
          this.lastSelfPrefetchKey = key;
          void prefetchSelfTilesZ14Around(c.lat, c.lng);
        }
      }
    });

    const selfTilesOn = readSelfTilesEnabled();
    const firstTileBudget = selfTilesOn
      ? SELF_TILES_FIRST_TILE_TIMEOUT_MS
      : FIRST_TILE_TIMEOUT_MS;
    const armFallbackTimer = (ms: number, allowSelfOfmGrace: boolean) => {
      if (this.fallbackTimer != null) {
        window.clearTimeout(this.fallbackTimer);
        this.fallbackTimer = null;
      }
      this.fallbackTimer = window.setTimeout(() => {
        if (this.destroyed || this.fallbackReported) return;
        if (this.styleReady && this.firstTileSeen) return;
        // Self-tiles slow/fail once → OFM tiles, keep this MapLibre instance (no Kakao).
        if (
          allowSelfOfmGrace &&
          readSelfTilesEnabled() &&
          !isSelfTilesBroken()
        ) {
          breakSelfTilesToOfmSession(this.mode === "expanded" ? "expanded" : "compact");
          void (async () => {
            try {
              if (this.map) await applyOfmPlanetTilesToMap(this.map);
            } catch {
              /* protocol OFM fallback still applies on next tile */
            }
          })();
          armFallbackTimer(OFM_AFTER_SELF_GRACE_MS, false);
          return;
        }
        this.reportFallback(
          options,
          !this.styleReady ? "style_timeout" : "tile_timeout",
        );
      }, ms);
    };
    armFallbackTimer(firstTileBudget, selfTilesOn);

    map.on("error", (ev) => {
      if (this.styleReady || this.destroyed || this.fallbackReported) return;
      const msg = String(
        (ev as { error?: { message?: string } })?.error?.message ?? "",
      );
      // Style validation / parse failures never fire `load` — record style_error (no message/URL in meta).
      if (
        /layers\[|unknown property|source|style|Failed to load/i.test(msg)
      ) {
        invalidateLibertyStyleCache();
        this.reportFallback(options, "style_error");
      }
    });
    let firstTileNotified = false;
    const notifyFirstTile = () => {
      if (firstTileNotified || this.destroyed) return;
      firstTileNotified = true;
      if (typeof options.onFirstTile === "function") {
        window.requestAnimationFrame(() => {
          if (this.destroyed) return;
          try {
            options.onFirstTile?.();
          } catch {
            /* never block */
          }
        });
      }
    };
    map.on("sourcedata", (e) => {
      const tileState = (e as { tile?: { state?: string } }).tile?.state;
      const isBasemapSource =
        e.sourceId !== PIN_SOURCE &&
        e.sourceId !== "korea_gu_labels" &&
        e.sourceId !== "pindmap_subway";
      if (
        e.dataType === "source" &&
        isBasemapSource &&
        (e.isSourceLoaded || tileState === "loaded")
      ) {
        if (e.isSourceLoaded) {
          this.firstTileSeen = true;
        }
        if (e.sourceId === "openmaptiles" || e.isSourceLoaded) {
          notifyFirstTile();
        }
      }
    });

    let styleLoadAt: number | null = null;
    map.once("style.load", () => {
      styleLoadAt = now();
      // Segment: map constructed → style.load
      this.timingStyleMs = Math.round(styleLoadAt - (createT0 + this.timingCreateMs));
      if (this.timingStyleMs < 0) {
        this.timingStyleMs = Math.round(styleLoadAt - createT0);
      }
      if (readSelfTilesEnabled() && !isSelfTilesBroken()) {
        this.touchCleanups.push(installSanggaShopDedupe(map));
      }
      this.touchCleanups.push(installShopZoomCap(map));
      this.touchCleanups.push(installLabelDupHide(map));
      const htmlOverlap = installHtmlMarkerOverlapHide(map);
      this.htmlMarkerOverlapRefresh = htmlOverlap.refresh;
      this.touchCleanups.push(() => {
        this.htmlMarkerOverlapRefresh = null;
        htmlOverlap.dispose();
      });
      const searchBasemapHide = installSearchPinBasemapHide(map);
      this.searchPinBasemapHide = searchBasemapHide;
      this.touchCleanups.push(() => {
        this.searchPinBasemapHide = null;
        searchBasemapHide.dispose();
      });
      const onSearchOverlapMove = () => {
        if (this.searchPins.length > 0) this.refreshSearchPinOverlap();
      };
      map.on("moveend", onSearchOverlapMove);
      this.touchCleanups.push(() => {
        try {
          map.off("moveend", onSearchOverlapMove);
        } catch {
          /* noop */
        }
      });
      // Defer landmarks + shop POI labels until first idle (faster basemap first paint).
      const styleLayers = map.getStyle()?.layers ?? [];
      for (const layer of styleLayers) {
        if (
          layer.id === "landmark_dot" ||
          layer.id === "landmark_label" ||
          layer.id.startsWith("landmark_label_") ||
          layer.id.startsWith("shop_poi_label_") ||
          layer.id.startsWith("sangga_shop_label_") ||
          layer.id.startsWith("tour_poi_label_") ||
          layer.id.startsWith("korea_landmark_tier")
        ) {
          try {
            map.setLayoutProperty(layer.id, "visibility", "none");
          } catch {
            /* ignore */
          }
        }
      }
    });
    map.once("idle", () => {
      if (this.timingIdleAt != null) return;
      this.timingIdleAt = now();
      const base = styleLoadAt ?? this.mountStartedAt + this.timingCreateMs;
      this.timingIdleMs = Math.round(this.timingIdleAt - base);
      if (this.timingFirstVisibleMs <= 0) {
        const entryMs = msSinceMapSurfaceEntry();
        this.timingFirstVisibleMs =
          entryMs > 0 ? entryMs : msSinceWebviewStart();
      }
      this.attachDeferredDecoration();
      if (!this.firstIdleNotified) {
        this.firstIdleNotified = true;
        const c = this.getCenter();
        const level = this.getLevel();
        void this.captureSnapshotDataUrl(0.72)
          .then((dataUrl) => {
            if (this.destroyed) return;
            try {
              options.onFirstIdle?.({
                dataUrl,
                lat: c.lat,
                lng: c.lng,
                level,
              });
            } catch {
              /* never block */
            }
          })
          .catch(() => {});
      }
      // Pins may already be applied before first idle — flush now if so.
      if (this.timingPinsAt != null) {
        this.flushMapGlTiming();
        return;
      }
      // Empty pin set still counts — report after short settle if pins never arrive.
      window.setTimeout(() => {
        if (this.timingPinsAt == null) {
          this.timingPinsMs = 0;
          this.flushMapGlTiming();
        }
      }, 50);
    });
    map.on("load", () => {
      void (async () => {
        try {
          if (this.destroyed || !this.map) return;
          this.styleReady = true;
          await loadMapImageFromSvg(
            this.map,
            MY_LOCATION_IMAGE_ID,
            myLocationMarkerSvg(),
            MAP_MYLOC_SIZE,
            MAP_MYLOC_SIZE,
            this.imageDpr,
          );
          await loadMapImageFromSvg(
            this.map,
            SEARCH_IMAGE_ID,
            searchPinSvg(),
            MAP_MYLOC_SIZE,
            MAP_MYLOC_SIZE,
            this.imageDpr,
          );
          const { ensurePoiCategoryIcons } = await import(
            "@/lib/mapSurface/poiCategoryIcons"
          );
          const { ensureKoreaLandmarkIcon } = await import(
            "@/lib/mapSurface/koreaLandmarkIcon"
          );
          await ensurePoiCategoryIcons(this.map);
          await ensureKoreaLandmarkIcon(this.map);
          this.addLayers(this.map);
          this.bindClicks(this.map);
          // Do NOT fake firstTileSeen — that defeated self→OFM soft-fail on blank maps.
          if (!this.emptyBasemapWatchDispose) {
            this.emptyBasemapWatchDispose = attachEmptyBasemapWatchdog(
              this.map,
              this.mode === "expanded" ? "expanded" : "compact",
            );
          }
          const ms =
            (typeof performance !== "undefined" ? performance.now() : Date.now()) -
            this.mountStartedAt;
          trackMapGlReady(this.mode, ms);
          trackMapEnv(this.mode);
          options.onReady?.();
          // Subway + landmarks: attached on first idle (attachDeferredDecoration).
        } catch {
          this.reportFallback(options, "error");
        }
      })();
    });
  }

  private attachDeferredDecoration() {
    if (this.deferredDecorDone || this.destroyed || !this.map) return;
    this.deferredDecorDone = true;
    const map = this.map;
    const theme = this.theme;
    const styleLayers = map.getStyle()?.layers ?? [];
    for (const layer of styleLayers) {
      if (
        layer.id === "landmark_dot" ||
        layer.id === "landmark_label" ||
        layer.id.startsWith("landmark_label_") ||
        layer.id.startsWith("shop_poi_label_") ||
        layer.id.startsWith("sangga_shop_label_") ||
        layer.id.startsWith("tour_poi_label_") ||
        layer.id.startsWith("korea_landmark_tier")
      ) {
        try {
          map.setLayoutProperty(layer.id, "visibility", "visible");
        } catch {
          /* ignore */
        }
      }
    }
    void attachSubwayOverlay(map, theme).catch(() => {});
    void import("@/lib/pindmapMapStyle")
      .then(({ attachDeferredHeavyOverlays }) =>
        attachDeferredHeavyOverlays(map, theme),
      )
      .catch(() => {});
  }

  /**
   * Capture after the next painted frame (render), compositing onto theme bg.
   * Never enables preserveDrawingBuffer.
   */
  captureSnapshotDataUrl(quality = 0.72): Promise<string | null> {
    const map = this.map;
    if (!map || this.destroyed) return Promise.resolve(null);
    const bg = snapshotBackgroundCss(this.theme);
    return new Promise((resolve) => {
      let settled = false;
      const finish = (url: string | null) => {
        if (settled) return;
        settled = true;
        try {
          map.off("render", onRender);
        } catch {
          /* ignore */
        }
        resolve(url);
      };
      const onRender = () => {
        if (this.destroyed || !this.map) {
          finish(null);
          return;
        }
        try {
          const canvas = this.map.getCanvas();
          finish(composeMapCanvasToJpeg(canvas, bg, quality));
        } catch {
          finish(null);
        }
      };
      try {
        map.on("render", onRender);
        map.triggerRepaint();
      } catch {
        finish(null);
        return;
      }
      window.setTimeout(() => finish(null), 800);
    });
  }

  private installAttribution(container: HTMLElement) {
    const base =
      this.mode === "expanded"
        ? "expandedMapLibreAttrib"
        : "compactMapLibreAttrib";
    const className = this.theme === "neon" ? `${base} is-neon` : base;
    const cleanup = installMapLibreCornerAttribution(container, {
      className,
      onClick: this.onAttributionClick ?? undefined,
      includeSangga: readSelfTilesEnabled() && !isSelfTilesBroken(),
      // Expanded: ⓘ toggle so the credit stays small above the results sheet.
      collapsible: this.mode === "expanded",
    });
    this.touchCleanups.push(cleanup);
  }

  private installEdgeGestureGuard(map: MlMap) {
    const canvas = map.getCanvas();
    let disabled = false;
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      if (t.clientX <= EDGE_PX) {
        if (map.dragPan.isEnabled()) {
          map.dragPan.disable();
          disabled = true;
        }
      }
    };
    const onEnd = () => {
      if (disabled) {
        map.dragPan.enable();
        disabled = false;
      }
    };
    canvas.addEventListener("touchstart", onStart, { passive: true });
    canvas.addEventListener("touchend", onEnd, { passive: true });
    canvas.addEventListener("touchcancel", onEnd, { passive: true });
    this.touchCleanups.push(() => {
      canvas.removeEventListener("touchstart", onStart);
      canvas.removeEventListener("touchend", onEnd);
      canvas.removeEventListener("touchcancel", onEnd);
    });
  }

  private addLayers(map: MlMap) {
    map.addSource(ROUTE_SOURCE, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addLayer({
      id: ROUTE_GLOW_OUTER_LAYER,
      type: "line",
      source: ROUTE_SOURCE,
      layout: { ...ROUTE_LAYOUT, visibility: "none" },
      paint: {
        "line-color": MAP_NEON_ACCENT,
        "line-width": 17,
        "line-opacity": 0.35,
        "line-blur": 12,
      },
    });
    map.addLayer({
      id: ROUTE_GLOW_MID_LAYER,
      type: "line",
      source: ROUTE_SOURCE,
      layout: { ...ROUTE_LAYOUT, visibility: "none" },
      paint: {
        "line-color": MAP_NEON_ACCENT,
        "line-width": 9,
        "line-opacity": 0.6,
        "line-blur": 4,
      },
    });
    map.addLayer({
      id: ROUTE_CASING_LAYER,
      type: "line",
      source: ROUTE_SOURCE,
      layout: { ...ROUTE_LAYOUT },
      paint: {
        "line-color": "#FFFFFF",
        "line-width": 7,
        "line-opacity": 0.95,
      },
    });
    map.addLayer({
      id: ROUTE_LAYER,
      type: "line",
      source: ROUTE_SOURCE,
      layout: { ...ROUTE_LAYOUT },
      paint: {
        "line-color": MAP_BRAND_NAVY,
        "line-width": 3,
        "line-opacity": 1,
      },
    });
    map.addSource(ROUTE_ORIGIN_SOURCE, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addLayer({
      id: "compact-route-origin-shadow",
      type: "circle",
      source: ROUTE_ORIGIN_SOURCE,
      paint: {
        "circle-radius": this.theme === "neon" ? 12 : 9,
        "circle-color": this.theme === "neon" ? MAP_NEON_ACCENT : "#000000",
        "circle-opacity": this.theme === "neon" ? 0.45 : 0.18,
        "circle-blur": this.theme === "neon" ? 0.85 : 0.55,
      },
    });
    map.addLayer({
      id: ROUTE_ORIGIN_LAYER,
      type: "circle",
      source: ROUTE_ORIGIN_SOURCE,
      paint: {
        "circle-radius": 7,
        "circle-color": this.theme === "neon" ? MAP_NEON_CLUSTER_FILL : "#FFFFFF",
        "circle-stroke-width": this.theme === "neon" ? 3.5 : 3,
        "circle-stroke-color": this.theme === "neon" ? MAP_NEON_ACCENT : MAP_BRAND_NAVY,
        "circle-opacity": 1,
      },
    });

    map.addSource(TRANSIT_SOURCE, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addLayer({
      id: TRANSIT_WALK_LAYER,
      type: "line",
      source: TRANSIT_SOURCE,
      filter: ["==", ["get", "kind"], "walk"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["get", "colour"],
        "line-width": 4,
        "line-opacity": 0.95,
        "line-dasharray": [0.4, 1.6],
      },
    });
    map.addLayer({
      id: TRANSIT_RIDE_LAYER,
      type: "line",
      source: TRANSIT_SOURCE,
      filter: ["!=", ["get", "kind"], "walk"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["get", "colour"],
        "line-width": 5,
        "line-opacity": 1,
      },
    });
    map.addSource(TRANSIT_STOPS_SOURCE, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addLayer({
      id: TRANSIT_STOPS_LAYER,
      type: "circle",
      source: TRANSIT_STOPS_SOURCE,
      paint: {
        "circle-radius": 5,
        "circle-color": ["get", "colour"],
        "circle-stroke-width": 2,
        "circle-stroke-color": "#ffffff",
        "circle-opacity": 1,
      },
    });
    map.addSource(TRANSIT_ENDS_SOURCE, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addLayer({
      id: TRANSIT_ENDS_CIRCLE_LAYER,
      type: "circle",
      source: TRANSIT_ENDS_SOURCE,
      paint: {
        "circle-radius": 7,
        "circle-color": [
          "match",
          ["get", "label"],
          "출발",
          "#111111",
          "도착",
          "#2BB24C",
          "#111111",
        ],
        "circle-stroke-width": 2.5,
        "circle-stroke-color": "#ffffff",
        "circle-opacity": 1,
      },
    });
    map.addLayer({
      id: TRANSIT_ENDS_LABEL_LAYER,
      type: "symbol",
      source: TRANSIT_ENDS_SOURCE,
      layout: {
        "text-field": ["get", "label"],
        "text-size": 13,
        "text-font": ["Noto Sans Bold"],
        // 출발 below / 도착 above — avoids overlap when endpoints are close.
        "text-offset": [
          "match",
          ["get", "label"],
          "도착",
          ["literal", [0, -1.55]],
          ["literal", [0, 1.45]],
        ],
        "text-anchor": [
          "match",
          ["get", "label"],
          "도착",
          "bottom",
          "top",
        ],
        "text-allow-overlap": true,
        "text-ignore-placement": true,
      },
      paint: {
        "text-color": "#111111",
        "text-halo-color": "#ffffff",
        "text-halo-width": 2,
      },
    });
    map.addSource(TRANSIT_LINE_LABELS_SOURCE, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addLayer({
      id: TRANSIT_LINE_LABELS_LAYER,
      type: "symbol",
      source: TRANSIT_LINE_LABELS_SOURCE,
      layout: {
        "text-field": ["get", "text"],
        "text-size": 12,
        "text-font": ["Noto Sans Bold"],
        "text-anchor": "center",
        "text-allow-overlap": true,
        "text-ignore-placement": true,
        "text-padding": 2,
      },
      paint: {
        "text-color": ["get", "colour"],
        "text-halo-color": "#ffffff",
        "text-halo-width": 2.2,
      },
    });
    map.addSource(ROUTE_DEST_SOURCE, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addLayer({
      id: ROUTE_DEST_HALO_LAYER,
      type: "circle",
      source: ROUTE_DEST_SOURCE,
      paint: {
        "circle-radius": 14,
        "circle-color": MAP_DIRECTIONS_LIME,
        "circle-opacity": 0.28,
        "circle-blur": 0.6,
      },
    });
    map.addLayer({
      id: ROUTE_DEST_LAYER,
      type: "circle",
      source: ROUTE_DEST_SOURCE,
      paint: {
        "circle-radius": 8,
        "circle-color": MAP_DIRECTIONS_LIME,
        "circle-stroke-width": 2.5,
        "circle-stroke-color": "#ffffff",
        "circle-opacity": 1,
      },
    });

    // My-location below pins — non-interactive (no click handler)
    map.addSource(MYLOC_SOURCE, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addLayer({
      id: MYLOC_LAYER,
      type: "symbol",
      source: MYLOC_SOURCE,
      layout: {
        "icon-image": MY_LOCATION_IMAGE_ID,
        "icon-size": MAP_MYLOC_ICON_SIZE,
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
    });

    // Discover (admin) — below saved pins; WebGL only
    const neon = this.theme === "neon";
    map.addSource(DISCOVER_SOURCE, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addLayer({
      id: DISCOVER_CIRCLE_LAYER,
      type: "circle",
      source: DISCOVER_SOURCE,
      minzoom: DISCOVER_MIN_ZOOM,
      paint: {
        "circle-radius": [
          "match",
          ["get", "tier"],
          1,
          4,
          2,
          5.5,
          3,
          7,
          4,
        ],
        "circle-color": "#ffffff",
        "circle-stroke-width": neon ? 2.25 : 2,
        "circle-stroke-color": neon ? MAP_NEON_ACCENT : MAP_BRAND_NAVY,
        "circle-opacity": neon ? 0.92 : 0.95,
      },
    });
    map.addLayer({
      id: DISCOVER_LABEL_HOT_LAYER,
      type: "symbol",
      source: DISCOVER_SOURCE,
      minzoom: 14,
      filter: [">=", ["get", "user_count"], 10],
      layout: {
        "text-field": ["get", "name"],
        "text-font": ["Noto Sans Bold"],
        "text-size": 11,
        "text-offset": [0, 1.1],
        "text-anchor": "top",
        "text-max-width": 8,
        "text-allow-overlap": false,
        "text-ignore-placement": false,
        "text-optional": false,
        "symbol-sort-key": LABEL_SORT.saved,
      },
      paint: {
        "text-color": neon ? "#E8ECFF" : "#1A1A1A",
        "text-halo-color": neon ? "#0E1230" : "#ffffff",
        "text-halo-width": 1.35,
      },
    });
    map.addLayer({
      id: DISCOVER_LABEL_REST_LAYER,
      type: "symbol",
      source: DISCOVER_SOURCE,
      minzoom: 15,
      filter: ["<", ["get", "user_count"], 10],
      layout: {
        "text-field": ["get", "name"],
        "text-font": ["Noto Sans Bold"],
        "text-size": 10.5,
        "text-offset": [0, 1.05],
        "text-anchor": "top",
        "text-max-width": 8,
        "text-allow-overlap": false,
        "text-ignore-placement": false,
        "text-optional": true,
        "symbol-sort-key": LABEL_SORT.saved,
      },
      paint: {
        "text-color": neon ? "#E8ECFF" : "#1A1A1A",
        "text-halo-color": neon ? "#0E1230" : "#ffffff",
        "text-halo-width": 1.25,
      },
    });

    map.addSource(PIN_SOURCE, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
      cluster: true,
      clusterMaxZoom: CLUSTER_MAX_ZOOM,
      clusterRadius: CLUSTER_RADIUS,
      promoteId: "id",
    });
    map.addLayer({
      id: PIN_CLUSTER_LAYER,
      type: "circle",
      source: PIN_SOURCE,
      filter: ["has", "point_count"],
      paint: {
        "circle-color": this.theme === "neon" ? MAP_NEON_CLUSTER_FILL : MAP_BRAND_NAVY,
        "circle-radius": ["step", ["get", "point_count"], 16, 8, 20, 25, 26],
        "circle-stroke-width": this.theme === "neon" ? 2.5 : 2,
        "circle-stroke-color": this.theme === "neon" ? MAP_NEON_ACCENT : "#ffffff",
      },
    });
    map.addLayer({
      id: PIN_CLUSTER_COUNT_LAYER,
      type: "symbol",
      source: PIN_SOURCE,
      filter: ["has", "point_count"],
      layout: {
        "text-field": ["get", "point_count_abbreviated"],
        "text-font": ["Noto Sans Bold"],
        "text-size": 12,
        "text-allow-overlap": true,
      },
      paint: { "text-color": "#ffffff" },
    });
    // NOTE: feature-state is paint-only in MapLibre — using it in layout rejects the layer
    // (pins vanish; clusters still show). Selected scale uses GeoJSON property `selected`.
    map.addLayer({
      id: PIN_LAYER,
      type: "symbol",
      source: PIN_SOURCE,
      filter: ["!", ["has", "point_count"]],
      layout: {
        "icon-image": ["get", "icon"],
        "icon-size": [
          "case",
          ["==", ["get", "selected"], 1],
          MAP_PIN_ICON_SIZE * SELECTED_PIN_SCALE,
          MAP_PIN_ICON_SIZE,
        ],
        "icon-anchor": "bottom",
        // a: pins never vanish from collisions (labels/landmarks/other pins)
        "icon-allow-overlap": true,
        // b: pins do not own collision slots — city labels (서울 etc.) can still place
        "icon-ignore-placement": true,
        "symbol-z-order": "source",
        "symbol-sort-key": [
          "case",
          ["==", ["get", "selected"], 1],
          10,
          0,
        ],
      },
      paint: {
        "icon-opacity": [
          "case",
          ["==", ["get", "closed"], 1],
          0.45,
          1,
        ],
      },
    });

    map.addSource(FOCUS_SOURCE, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addLayer({
      id: FOCUS_LAYER,
      type: "symbol",
      source: FOCUS_SOURCE,
      layout: {
        "icon-image": ["get", "icon"],
        "icon-size": MAP_FOCUS_PIN_ICON_SIZE,
        "icon-anchor": "bottom",
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
    });

    map.addSource(SEARCH_SOURCE, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addLayer({
      id: SEARCH_LAYER,
      type: "symbol",
      source: SEARCH_SOURCE,
      layout: {
        "icon-image": ["coalesce", ["get", "icon"], SEARCH_IMAGE_ID],
        "icon-size": 1,
        "icon-anchor": "bottom",
        // Overlap shrink/hide is applied in setSearchPins via searchPinOverlap (MapLibre 4.7.1
        // cannot data-drive icon-allow-overlap). Selected/#1 stay visible via keep+sortKey.
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        "symbol-z-order": "source",
        "symbol-sort-key": ["to-number", ["coalesce", ["get", "sortKey"], LABEL_SORT.searchBase]] as never,
        "text-field": ["coalesce", ["get", "label"], ""],
        "text-font": ["Noto Sans Bold"],
        "text-size": 12,
        // Edge flip: left/right = inward of the clipped edge; default below tip.
        "text-anchor": [
          "match",
          ["get", "labelAnchor"],
          "left",
          "left",
          "right",
          "right",
          "top",
        ],
        "text-offset": [
          "match",
          ["get", "labelAnchor"],
          "left",
          ["literal", [0.55, 0]],
          "right",
          ["literal", [-0.55, 0]],
          ["literal", [0, 0.15]],
        ],
        "text-max-width": 8,
        // Overlap hide is applied in writeSearchPinFeatures (omit label); keep icons.
        "text-allow-overlap": true,
        "text-ignore-placement": true,
        "text-optional": true,
      },
      paint: {
        "text-color": "#111111",
        "text-halo-color": "#ffffff",
        "text-halo-width": 1.6,
      },
      filter: ["!=", ["get", "hidden"], 1],
    });

    map.addSource(COURSE_SOURCE, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    map.addLayer({
      id: "compact-course-circle-shadow",
      type: "circle",
      source: COURSE_SOURCE,
      paint: {
        "circle-radius": [
          "case",
          ["==", ["get", "selected"], 1],
          neon ? 22 : 18,
          neon ? 17 : 15,
        ],
        "circle-color": neon ? MAP_NEON_ACCENT : "#000000",
        "circle-opacity": neon ? 0.4 : 0.16,
        "circle-blur": neon ? 0.75 : 0.45,
      },
    });
    map.addLayer({
      id: COURSE_CIRCLE_LAYER,
      type: "circle",
      source: COURSE_SOURCE,
      paint: {
        "circle-radius": [
          "case",
          ["==", ["get", "selected"], 1],
          16,
          13,
        ],
        "circle-color": neon ? MAP_NEON_CLUSTER_FILL : MAP_BRAND_NAVY,
        "circle-stroke-width": neon ? 2.5 : 2,
        "circle-stroke-color": neon ? MAP_NEON_ACCENT : "#ffffff",
        "circle-opacity": 1,
      },
    });
    map.addLayer({
      id: COURSE_NUMBER_LAYER,
      type: "symbol",
      source: COURSE_SOURCE,
      layout: {
        "text-field": ["to-string", ["get", "order"]],
        "text-font": ["Noto Sans Bold"],
        "text-size": [
          "case",
          ["==", ["get", "selected"], 1],
          14,
          12,
        ],
        "text-allow-overlap": true,
        "text-ignore-placement": true,
      },
      paint: { "text-color": neon ? MAP_NEON_CORE : "#ffffff" },
    });
    map.addLayer({
      id: COURSE_LABEL_LAYER,
      type: "symbol",
      source: COURSE_SOURCE,
      layout: {
        "text-field": ["get", "name"],
        "text-font": ["Noto Sans Regular"],
        "text-size": 11,
        "text-offset": [0, 1.7],
        "text-anchor": "top",
        "text-max-width": 9,
        "text-allow-overlap": false,
        "text-optional": true,
      },
      paint: {
        "text-color": neon ? "#C9CEF5" : "#3A4155",
        "text-halo-color": neon ? "#0E1230" : "#ffffff",
        "text-halo-width": 1.4,
      },
    });
  }

  private bindClicks(map: MlMap) {
    map.on("click", PIN_CLUSTER_LAYER, (e) => {
      const feat = e.features?.[0];
      if (!feat || feat.geometry.type !== "Point") return;
      const clusterId = feat.properties?.cluster_id as number | undefined;
      if (clusterId == null) return;
      const src = map.getSource(PIN_SOURCE) as GeoJSONSource;
      const coords = feat.geometry.coordinates as [number, number];
      void src.getClusterExpansionZoom(clusterId).then((z) => {
        map.easeTo({ center: coords, zoom: Math.min(z, 12) });
      });
    });
    map.on("click", (e) => {
      const bbox: [[number, number], [number, number]] = [
        [e.point.x - HIT_PAD_PX, e.point.y - HIT_PAD_PX],
        [e.point.x + HIT_PAD_PX, e.point.y + HIT_PAD_PX],
      ];
      const clusterHits = map.queryRenderedFeatures(bbox, {
        layers: [PIN_CLUSTER_LAYER],
      });
      if (clusterHits.length > 0) return; // cluster handler owns this
      const hitLayers = [
        PIN_LAYER,
        FOCUS_LAYER,
        SEARCH_LAYER,
        COURSE_CIRCLE_LAYER,
        DISCOVER_CIRCLE_LAYER,
      ].filter((id) => Boolean(map.getLayer(id)));
      const feats = map.queryRenderedFeatures(bbox, { layers: hitLayers });
      if (feats.length > 0) {
        const priority = new Set([
          PIN_LAYER,
          FOCUS_LAYER,
          SEARCH_LAYER,
          COURSE_CIRCLE_LAYER,
        ]);
        const preferred = feats.filter((f) => priority.has(f.layer?.id ?? ""));
        const pool = preferred.length > 0 ? preferred : feats;
        let bestId: string | null = null;
        let bestLayer: string | null = null;
        let bestD = Infinity;
        for (const f of pool) {
          const id = f.properties?.id;
          if (typeof id !== "string" && typeof id !== "number") continue;
          const idStr = String(id);
          if (f.geometry.type !== "Point") continue;
          const coords = f.geometry.coordinates as [number, number];
          const projected = map.project(coords);
          const d =
            (projected.x - e.point.x) ** 2 + (projected.y - e.point.y) ** 2;
          if (d < bestD) {
            bestD = d;
            bestId = idStr;
            bestLayer = f.layer?.id ?? null;
          }
        }
        if (bestId) {
          if (bestLayer === SEARCH_LAYER) this.onSearchPinClick?.(bestId);
          else if (bestLayer === COURSE_CIRCLE_LAYER) this.onCourseStopClick?.(bestId);
          else if (bestLayer === DISCOVER_CIRCLE_LAYER) this.onDiscoverPinClick?.(bestId);
          else this.onPinClick?.(bestId);
          return;
        }
      }
      if (this.onMapPoiClick && !this.directionsChromeActive) {
        const tap = pickMapPoiAt(map, e.point);
        if (tap) {
          this.onMapPoiClick(tap);
          return;
        }
      }
      this.onMapClickEmpty?.();
    });
    map.on("mouseenter", PIN_LAYER, () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", PIN_LAYER, () => {
      map.getCanvas().style.cursor = "";
    });
    map.on("mouseenter", DISCOVER_CIRCLE_LAYER, () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", DISCOVER_CIRCLE_LAYER, () => {
      map.getCanvas().style.cursor = "";
    });
  }

  /** Current horizontal ground span (km) for diagnostics. */
  getHorizontalSpanKm(): number | null {
    if (!this.map) return null;
    const canvas = this.map.getCanvas();
    const w = canvas.clientWidth || canvas.width;
    if (!w) return null;
    return horizontalSpanKmForMapLibreZoom(
      this.map.getZoom(),
      this.map.getCenter().lat,
      w,
    );
  }

  getZoom(): number {
    return this.map?.getZoom() ?? 0;
  }

  resize() {
    this.map?.resize();
  }

  setCenter(lat: number, lng: number) {
    this.map?.jumpTo({ center: [lng, lat] });
  }

  setLevel(kakaoLevel: number) {
    this.map?.jumpTo({ zoom: kakaoLevelToMapLibreZoom(kakaoLevel) });
  }

  getLevel() {
    if (!this.map) return 9;
    return mapLibreZoomToKakaoLevel(this.map.getZoom());
  }

  getCenter(): MapLatLng {
    if (!this.map) return { lat: 37.5665, lng: 126.978 };
    const c = this.map.getCenter();
    return { lat: c.lat, lng: c.lng };
  }

  fitPoints(
    points: MapLatLng[],
    padding?: { top: number; right: number; bottom: number; left: number },
    opts?: { minZoom?: number; maxZoom?: number },
  ) {
    const pad =
      padding ??
      (this.mode === "expanded"
        ? EXPANDED_ROUTE_FIT_PADDING
        : COMPACT_ROUTE_FIT_PADDING);
    const map = this.map;
    if (!map || points.length === 0) return;
    const maxZoom = opts?.maxZoom ?? 16;
    const minZoom = opts?.minZoom;
    if (points.length === 1) {
      map.jumpTo({
        center: [points[0]!.lng, points[0]!.lat],
        zoom: Math.max(minZoom ?? 0, kakaoLevelToMapLibreZoom(4)),
      });
      return;
    }
    const bounds = new maplibregl.LngLatBounds();
    let n = 0;
    for (const p of points) {
      // Drop 0/NaN/swapped/non-Korea so fitBounds cannot zoom to the whole country.
      if (!isValidKoreaLatLng(p.lat, p.lng)) continue;
      bounds.extend([p.lng, p.lat]);
      n += 1;
    }
    if (n === 0) return;
    if (n === 1) {
      const only = bounds.getCenter();
      map.jumpTo({
        center: [only.lng, only.lat],
        zoom: Math.max(minZoom ?? 0, kakaoLevelToMapLibreZoom(4)),
      });
      return;
    }
    const mapH = map.getContainer()?.clientHeight || 0;
    const mapW = map.getContainer()?.clientWidth || 0;
    // Keep caller padding (transit panel height). Only ensure a usable content window.
    const minContent = 120;
    const safePad = {
      top: Math.max(0, Math.min(pad.top, Math.max(0, mapH - minContent))),
      right: Math.max(0, Math.min(pad.right, Math.max(0, Math.floor(mapW * 0.4)))),
      bottom: Math.max(0, Math.min(pad.bottom, Math.max(0, mapH - minContent))),
      left: Math.max(0, Math.min(pad.left, Math.max(0, Math.floor(mapW * 0.4)))),
    };
    if (mapH > 0 && safePad.top + safePad.bottom > mapH - minContent) {
      safePad.bottom = Math.max(0, mapH - safePad.top - minContent);
    }
    try {
      // Cancel in-flight easeTo (e.g. place-card re-pad) so it cannot overwrite this fit.
      map.stop();
      // Place-card easeTo leaves persistent map padding; fitBounds would ADD our pad on top
      // and zoom pathologically far out. Clear it so only `safePad` counts (see fitSearchResultsOn).
      map.setPadding({ top: 0, right: 0, bottom: 0, left: 0 });
      // One fitBounds with search/panel padding. Do not pass minZoom: MapLibre would clamp
      // zoom up and ignore padding, pushing start/end under the search bar / panel.
      // Callers may still pass minZoom for single-point jumpTo fallbacks above.
      void minZoom;
      map.fitBounds(bounds, {
        padding: safePad,
        maxZoom,
        duration: 0,
        linear: true,
        bearing: 0,
        pitch: 0,
      });
    } catch {
      const c = bounds.getCenter();
      map.jumpTo({
        center: [c.lng, c.lat],
        zoom: Math.max(minZoom ?? 12, 12),
        bearing: 0,
        pitch: 0,
      });
    }
  }

  setPins(pins: CompactPinInput[]) {
    this.pins = pins;
    void this.applyPins(pins);
  }

  setSelectedPinId(pinId: string | null) {
    this.selectedPinId = pinId && pinId.trim() ? pinId.trim() : null;
    // Refresh GeoJSON `selected` prop (layout cannot use feature-state).
    this.pushPinGeoJson();
    this.syncPhotoMarkerSelectedStyle();
  }

  /** Update pin GeoJSON only (no image reload). */
  private pushPinGeoJson() {
    const map = this.map;
    if (!map?.getSource(PIN_SOURCE)) return;
    if (this.styleReady && this.timingPinsAt == null) {
      const now =
        typeof performance !== "undefined" ? performance.now() : Date.now();
      this.timingPinsAt = now;
      const base = this.timingIdleAt ?? now;
      this.timingPinsMs = Math.max(0, Math.round(now - base));
      this.flushMapGlTiming();
    }
    const zoomOk = map.getZoom() >= SELECTED_PIN_MIN_ZOOM;
    const src = map.getSource(PIN_SOURCE) as GeoJSONSource;
    src.setData({
      type: "FeatureCollection",
      features: this.pins.map((p) => ({
        type: "Feature" as const,
        id: p.id,
        properties: {
          id: p.id,
          icon:
            pinImageKey("pin", p.category, p.fillColor) +
            (this.theme === "neon" ? ":neon" : ""),
          name: p.name ?? "",
          closed: p.closed ? 1 : 0,
          selected:
            zoomOk && this.selectedPinId && p.id === this.selectedPinId
              ? 1
              : 0,
        },
        geometry: {
          type: "Point" as const,
          coordinates: [p.lng, p.lat],
        },
      })),
    });
  }

  private syncPhotoMarkerSelectedStyle() {
    for (const [id, marker] of this.photoMarkers) {
      const el = marker.getElement();
      if (id === this.selectedPinId && (this.map?.getZoom() ?? 0) >= SELECTED_PIN_MIN_ZOOM) {
        el.classList.add("is-selected");
        el.style.zIndex = "3";
      } else {
        el.classList.remove("is-selected");
        el.style.zIndex = "";
      }
    }
  }

  private clearPhotoPins() {
    for (const marker of this.photoMarkers.values()) {
      try {
        marker.remove();
      } catch {
        /* noop */
      }
    }
    this.photoMarkers.clear();
    this.applyPhotoHideFilter([]);
  }

  private applyPhotoHideFilter(photoIds: string[]) {
    const map = this.map;
    if (!map?.getLayer(PIN_LAYER)) return;
    if (photoIds.length === 0) {
      map.setFilter(PIN_LAYER, ["!", ["has", "point_count"]]);
      return;
    }
    map.setFilter(PIN_LAYER, [
      "all",
      ["!", ["has", "point_count"]],
      ["!", ["in", ["get", "id"], ["literal", photoIds]]],
    ]);
  }

  private formatPostCountBadge(count: number): string {
    if (count > 99) return "99+";
    return String(count);
  }

  private createPhotoMarkerEl(pin: CompactPinInput, mode: "photo" | "badge"): HTMLButtonElement {
    const el = document.createElement("button");
    el.type = "button";
    el.className = mode === "photo" ? "mlPhotoPin" : "mlPhotoPinBadgeOnly";
    if (pin.closed) el.classList.add("is-closed");
    el.setAttribute("aria-label", pin.name?.trim() || "장소");
    if (mode === "photo" && pin.photoUrl) {
      const img = document.createElement("img");
      img.alt = "";
      img.decoding = "async";
      img.loading = "lazy";
      img.draggable = false;
      img.src = pin.photoUrl;
      img.onerror = () => {
        this.photoFailedIds.add(pin.id);
        const existing = this.photoMarkers.get(pin.id);
        if (existing) {
          try {
            existing.remove();
          } catch {
            /* noop */
          }
          this.photoMarkers.delete(pin.id);
        }
        this.applyPhotoHideFilter([...this.photoMarkers.keys()].filter((id) => {
          const p = this.pins.find((x) => x.id === id);
          return Boolean(p?.photoUrl) && !this.photoFailedIds.has(id);
        }));
        // Retry as badge-only if postCount remains
        if ((pin.postCount ?? 0) > 0) {
          this.refreshPhotoPins();
        }
      };
      el.appendChild(img);
    }
    if ((pin.postCount ?? 0) > 0) {
      const badge = document.createElement("span");
      badge.className = "mlPhotoPinBadge";
      badge.textContent = this.formatPostCountBadge(pin.postCount!);
      el.appendChild(badge);
    }
    el.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.onPinClick?.(pin.id);
    });
    return el;
  }

  /** Expanded admin: photo pins at z≥14 (max 30 in view); badge when postCount>0. */
  private refreshPhotoPins() {
    const map = this.map;
    if (!map || this.destroyed) return;
    if (this.mode !== "expanded") {
      this.clearPhotoPins();
      return;
    }
    const z = map.getZoom();
    if (z < PHOTO_PIN_MIN_ZOOM) {
      this.clearPhotoPins();
      return;
    }
    const bounds = map.getBounds();
    const center = map.getCenter();
    const dist2 = (p: CompactPinInput) =>
      (p.lat - center.lat) ** 2 + (p.lng - center.lng) ** 2;

    const inView = this.pins.filter(
      (p) =>
        Number.isFinite(p.lat) &&
        Number.isFinite(p.lng) &&
        bounds.contains([p.lng, p.lat]),
    );

    const photoCandidates = inView
      .filter(
        (p) =>
          typeof p.photoUrl === "string" &&
          p.photoUrl.trim() &&
          !this.photoFailedIds.has(p.id),
      )
      .sort((a, b) => {
        if (a.id === this.selectedPinId) return -1;
        if (b.id === this.selectedPinId) return 1;
        return dist2(a) - dist2(b);
      })
      .slice(0, PHOTO_PIN_MAX);

    const photoIds = new Set(photoCandidates.map((p) => p.id));

    // Badge-only for postCount>0 pins without a photo overlay (same 30 budget leftover).
    const badgeSlots = Math.max(0, PHOTO_PIN_MAX - photoCandidates.length);
    const badgeCandidates =
      badgeSlots === 0
        ? []
        : inView
            .filter(
              (p) =>
                !photoIds.has(p.id) &&
                typeof p.postCount === "number" &&
                p.postCount > 0,
            )
            .sort((a, b) => {
              if (a.id === this.selectedPinId) return -1;
              if (b.id === this.selectedPinId) return 1;
              return dist2(a) - dist2(b);
            })
            .slice(0, badgeSlots);

    const desired = new Map<string, { pin: CompactPinInput; mode: "photo" | "badge" }>();
    for (const p of photoCandidates) desired.set(p.id, { pin: p, mode: "photo" });
    for (const p of badgeCandidates) desired.set(p.id, { pin: p, mode: "badge" });

    for (const [id, marker] of [...this.photoMarkers.entries()]) {
      if (!desired.has(id)) {
        try {
          marker.remove();
        } catch {
          /* noop */
        }
        this.photoMarkers.delete(id);
      }
    }

    for (const [id, { pin, mode }] of desired) {
      const existing = this.photoMarkers.get(id);
      if (existing) {
        existing.setLngLat([pin.lng, pin.lat]);
        const el = existing.getElement();
        const wantPhoto = mode === "photo";
        const isPhoto = el.classList.contains("mlPhotoPin");
        if (wantPhoto !== isPhoto) {
          try {
            existing.remove();
          } catch {
            /* noop */
          }
          this.photoMarkers.delete(id);
        } else {
          el.classList.toggle("is-closed", Boolean(pin.closed));
          const badgeEl = el.querySelector(".mlPhotoPinBadge");
          if ((pin.postCount ?? 0) > 0) {
            if (badgeEl) {
              badgeEl.textContent = this.formatPostCountBadge(pin.postCount!);
            } else {
              const badge = document.createElement("span");
              badge.className = "mlPhotoPinBadge";
              badge.textContent = this.formatPostCountBadge(pin.postCount!);
              el.appendChild(badge);
            }
          } else if (badgeEl) {
            badgeEl.remove();
          }
          continue;
        }
      }
      if (this.photoMarkers.has(id)) continue;
      const el = this.createPhotoMarkerEl(pin, mode);
      const marker = new maplibregl.Marker({
        element: el,
        anchor: "bottom",
      })
        .setLngLat([pin.lng, pin.lat])
        .addTo(map);
      this.photoMarkers.set(id, marker);
    }

    this.applyPhotoHideFilter([...photoIds]);
    this.syncPhotoMarkerSelectedStyle();
    this.htmlMarkerOverlapRefresh?.();
  }

  private async applyPins(pins: CompactPinInput[]) {
    const map = this.map;
    if (!map?.getSource(PIN_SOURCE)) return;
    const pinOpts =
      this.theme === "neon"
        ? { stroke: "#ffffff", strokeWidth: 1.5, glow: true }
        : undefined;
    await Promise.all(
      pins.map((p) =>
        loadMapImageFromSvg(
          map,
          pinImageKey("pin", p.category, p.fillColor) + (this.theme === "neon" ? ":neon" : ""),
          pinMarkerSvg(p.category, p.fillColor, pinOpts),
          MAP_PIN_WIDTH,
          MAP_PIN_HEIGHT,
          this.imageDpr,
        ),
      ),
    );
    if (this.destroyed || !this.map) return;
    this.pushPinGeoJson();
    this.refreshPhotoPins();
  }

  setMyLocation(lat: number, lng: number) {
    const map = this.map;
    if (!map?.getSource(MYLOC_SOURCE)) return;
    (map.getSource(MYLOC_SOURCE) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: [lng, lat] },
        },
      ],
    });
  }

  clearMyLocation() {
    const map = this.map;
    if (!map?.getSource(MYLOC_SOURCE)) return;
    (map.getSource(MYLOC_SOURCE) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: [],
    });
  }

  setRoute(path: MapLatLng[], mode: CompactRouteMode) {
    const map = this.map;
    if (!map?.getSource(ROUTE_SOURCE) || path.length < 2) return;
    this.clearTransitRoute();
    this.applyRoutePaint(mode);
    (map.getSource(ROUTE_SOURCE) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { mode },
          geometry: {
            type: "LineString",
            coordinates: path.map((p) => [p.lng, p.lat]),
          },
        },
      ],
    });
    // Origin endpoint; directions chrome uses dest circle instead of focus pin
    if (mode === "preview") {
      this.clearRouteOrigin();
      this.clearRouteDest();
    } else {
      const start = path[0]!;
      this.setRouteOrigin(start.lat, start.lng);
      if (this.directionsChromeActive) {
        const end = path[path.length - 1]!;
        this.setRouteDest(end.lat, end.lng);
        this.clearFocusMarker();
      }
    }
  }

  /** Last transit polylines (for e2e: segment ends ↔ board/alight). */
  private lastTransitSegments: TransitMapSegmentInput[] = [];

  /**
   * Multi-leg transit polyline on the normal basemap (no directions chrome / theme swap).
   * Walk = gray dashed; bus/subway = line colour solid; board/alight dots; 출발/도착 labels.
   */
  setTransitRoute(input: TransitRouteDrawInput | TransitMapSegmentInput[]) {
    const map = this.map;
    if (!map?.getSource(TRANSIT_SOURCE)) return;
    const draw: TransitRouteDrawInput = Array.isArray(input) ? { segments: input } : input;
    const segments = draw.segments ?? [];
    this.lastTransitSegments = segments.map((s) => ({
      kind: s.kind,
      colour: s.colour,
      path: s.path.map((p) => ({ lat: p.lat, lng: p.lng })),
    }));
    // Never flip to directions route theme for transit.
    if (this.directionsChromeActive) {
      this.setDirectionsChrome({ active: false, restoreCamera: false });
    }
    // Hide car/walk single-line route + default origin/dest circles (transit has its own).
    if (map.getSource(ROUTE_SOURCE)) {
      (map.getSource(ROUTE_SOURCE) as GeoJSONSource).setData({
        type: "FeatureCollection",
        features: [],
      });
    }
    this.clearRouteOrigin();
    this.clearRouteDest();
    this.clearFocusMarker();

    const features = segments
      .filter((s) => s.path.length >= 2)
      .map((s) => ({
        type: "Feature" as const,
        properties: { kind: s.kind, colour: s.colour },
        geometry: {
          type: "LineString" as const,
          coordinates: s.path.map((p) => [p.lng, p.lat]),
        },
      }));
    (map.getSource(TRANSIT_SOURCE) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features,
    });

    if (map.getSource(TRANSIT_STOPS_SOURCE)) {
      (map.getSource(TRANSIT_STOPS_SOURCE) as GeoJSONSource).setData({
        type: "FeatureCollection",
        features: (draw.stops ?? []).map((s) => ({
          type: "Feature" as const,
          properties: { colour: s.colour, role: s.role ?? "board" },
          geometry: { type: "Point" as const, coordinates: [s.lng, s.lat] },
        })),
      });
    }

    const ends = [draw.start, draw.end].filter(
      (e): e is NonNullable<typeof e> => e != null && Number.isFinite(e.lat) && Number.isFinite(e.lng),
    );
    if (map.getSource(TRANSIT_ENDS_SOURCE)) {
      (map.getSource(TRANSIT_ENDS_SOURCE) as GeoJSONSource).setData({
        type: "FeatureCollection",
        features: ends.map((e) => ({
          type: "Feature" as const,
          properties: { label: e.label },
          geometry: { type: "Point" as const, coordinates: [e.lng, e.lat] },
        })),
      });
    }

    if (map.getSource(TRANSIT_LINE_LABELS_SOURCE)) {
      (map.getSource(TRANSIT_LINE_LABELS_SOURCE) as GeoJSONSource).setData({
        type: "FeatureCollection",
        features: (draw.labels ?? [])
          .filter((l) => Number.isFinite(l.lat) && Number.isFinite(l.lng) && l.text)
          .map((l) => ({
            type: "Feature" as const,
            properties: { text: l.text, colour: l.colour || "#111111" },
            geometry: { type: "Point" as const, coordinates: [l.lng, l.lat] },
          })),
      });
    }
  }

  /** Segment path endpoints for e2e (no camera mutation). */
  getTransitPathEnds(): Array<{
    kind: string;
    start: { lat: number; lng: number };
    end: { lat: number; lng: number };
  }> {
    return this.lastTransitSegments
      .filter((s) => s.path.length >= 2)
      .map((s) => ({
        kind: s.kind,
        start: { lat: s.path[0]!.lat, lng: s.path[0]!.lng },
        end: {
          lat: s.path[s.path.length - 1]!.lat,
          lng: s.path[s.path.length - 1]!.lng,
        },
      }));
  }

  clearTransitRoute() {
    this.lastTransitSegments = [];
    const map = this.map;
    if (!map?.getSource(TRANSIT_SOURCE)) return;
    (map.getSource(TRANSIT_SOURCE) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: [],
    });
    if (map.getSource(TRANSIT_STOPS_SOURCE)) {
      (map.getSource(TRANSIT_STOPS_SOURCE) as GeoJSONSource).setData({
        type: "FeatureCollection",
        features: [],
      });
    }
    if (map.getSource(TRANSIT_ENDS_SOURCE)) {
      (map.getSource(TRANSIT_ENDS_SOURCE) as GeoJSONSource).setData({
        type: "FeatureCollection",
        features: [],
      });
    }
    if (map.getSource(TRANSIT_LINE_LABELS_SOURCE)) {
      (map.getSource(TRANSIT_LINE_LABELS_SOURCE) as GeoJSONSource).setData({
        type: "FeatureCollection",
        features: [],
      });
    }
  }

  private applyRoutePaint(mode: CompactRouteMode) {
    const map = this.map;
    if (!map) return;
    const visual =
      this.directionsChromeActive && mode !== "preview"
        ? directionsRoutePaint(mode, this.directionsRouteTheme)
        : routePaintForMode(mode, this.theme);

    const applyGlow = (
      layerId: string,
      paint: {
        color: string;
        opacity: number;
        width: unknown;
        dasharray: number[] | null;
        blur?: number;
      } | null,
    ) => {
      if (!map.getLayer(layerId)) return;
      if (!paint) {
        map.setLayoutProperty(layerId, "visibility", "none");
        return;
      }
      map.setLayoutProperty(layerId, "visibility", "visible");
      map.setPaintProperty(layerId, "line-color", paint.color);
      map.setPaintProperty(layerId, "line-opacity", paint.opacity);
      map.setPaintProperty(layerId, "line-width", paint.width);
      map.setPaintProperty(layerId, "line-blur", paint.blur ?? 0);
      try {
        map.setPaintProperty(layerId, "line-dasharray", paint.dasharray ?? [1, 0]);
      } catch {
        /* ignore */
      }
    };

    applyGlow(ROUTE_GLOW_OUTER_LAYER, visual.glowOuter);
    applyGlow(ROUTE_GLOW_MID_LAYER, visual.glowMid);

    if (map.getLayer(ROUTE_CASING_LAYER)) {
      if (visual.casing) {
        map.setLayoutProperty(ROUTE_CASING_LAYER, "visibility", "visible");
        map.setPaintProperty(ROUTE_CASING_LAYER, "line-color", visual.casing.color);
        map.setPaintProperty(ROUTE_CASING_LAYER, "line-opacity", visual.casing.opacity);
        map.setPaintProperty(ROUTE_CASING_LAYER, "line-width", visual.casing.width);
      } else {
        map.setLayoutProperty(ROUTE_CASING_LAYER, "visibility", "none");
      }
    }
    if (map.getLayer(ROUTE_LAYER)) {
      map.setPaintProperty(ROUTE_LAYER, "line-color", visual.line.color);
      map.setPaintProperty(ROUTE_LAYER, "line-opacity", visual.line.opacity);
      map.setPaintProperty(ROUTE_LAYER, "line-width", visual.line.width);
      try {
        map.setPaintProperty(ROUTE_LAYER, "line-blur", visual.line.blur ?? 0);
      } catch {
        /* ignore */
      }
      if (visual.line.dasharray) {
        map.setPaintProperty(ROUTE_LAYER, "line-dasharray", visual.line.dasharray);
      } else {
        try {
          map.setPaintProperty(ROUTE_LAYER, "line-dasharray", [1, 0]);
        } catch {
          /* ignore */
        }
      }
    }
  }

  private setRouteOrigin(lat: number, lng: number) {
    const map = this.map;
    if (!map?.getSource(ROUTE_ORIGIN_SOURCE)) return;
    (map.getSource(ROUTE_ORIGIN_SOURCE) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: [lng, lat] },
        },
      ],
    });
  }

  private clearRouteOrigin() {
    const map = this.map;
    if (!map?.getSource(ROUTE_ORIGIN_SOURCE)) return;
    (map.getSource(ROUTE_ORIGIN_SOURCE) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: [],
    });
  }

  clearRoute() {
    const map = this.map;
    if (!map?.getSource(ROUTE_SOURCE)) return;
    (map.getSource(ROUTE_SOURCE) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: [],
    });
    this.clearTransitRoute();
    this.clearRouteOrigin();
    this.clearRouteDest();
    this.clearDistanceLabel();
  }

  private setRouteDest(lat: number, lng: number) {
    const map = this.map;
    if (!map?.getSource(ROUTE_DEST_SOURCE)) return;
    (map.getSource(ROUTE_DEST_SOURCE) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: {},
          geometry: { type: "Point", coordinates: [lng, lat] },
        },
      ],
    });
  }

  private clearRouteDest() {
    const map = this.map;
    if (!map?.getSource(ROUTE_DEST_SOURCE)) return;
    (map.getSource(ROUTE_DEST_SOURCE) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: [],
    });
  }

  private setDistanceLabel(lat: number, lng: number, label: string) {
    const map = this.map;
    if (!map) return;
    this.clearDistanceLabel();
    const el = document.createElement("div");
    el.className = "mlDirectionsDistanceBubble";
    el.textContent = label;
    this.distanceMarker = new maplibregl.Marker({
      element: el,
      anchor: "bottom",
      offset: [0, -8],
    })
      .setLngLat([lng, lat])
      .addTo(map);
  }

  private clearDistanceLabel() {
    if (this.distanceMarker) {
      try {
        this.distanceMarker.remove();
      } catch {
        /* ignore */
      }
      this.distanceMarker = null;
    }
  }

  private setPinLayersVisible(visible: boolean) {
    const map = this.map;
    if (!map) return;
    const vis = visible ? "visible" : "none";
    for (const id of [
      PIN_LAYER,
      PIN_CLUSTER_LAYER,
      PIN_CLUSTER_COUNT_LAYER,
      FOCUS_LAYER,
      SEARCH_LAYER,
      DISCOVER_CIRCLE_LAYER,
      DISCOVER_LABEL_HOT_LAYER,
      DISCOVER_LABEL_REST_LAYER,
    ]) {
      if (map.getLayer(id)) {
        try {
          map.setLayoutProperty(id, "visibility", vis);
        } catch {
          /* ignore */
        }
      }
    }
    if (!visible) {
      this.clearPhotoPins();
    } else {
      this.refreshPhotoPins();
    }
  }

  private paintDirectionsEndpoints(theme: DirectionsRouteThemeId) {
    const map = this.map;
    if (!map) return;
    const lime = theme === "dark";
    const core = lime ? MAP_DIRECTIONS_LIME : MAP_BRAND_NAVY;
    const fill = lime ? "#0E1230" : "#FFFFFF";
    if (map.getLayer("compact-route-origin-shadow")) {
      map.setPaintProperty("compact-route-origin-shadow", "circle-radius", 10);
      map.setPaintProperty(
        "compact-route-origin-shadow",
        "circle-color",
        core,
      );
      map.setPaintProperty(
        "compact-route-origin-shadow",
        "circle-opacity",
        0.35,
      );
    }
    if (map.getLayer(ROUTE_ORIGIN_LAYER)) {
      map.setPaintProperty(ROUTE_ORIGIN_LAYER, "circle-radius", 6);
      map.setPaintProperty(ROUTE_ORIGIN_LAYER, "circle-color", fill);
      map.setPaintProperty(ROUTE_ORIGIN_LAYER, "circle-stroke-width", 3);
      map.setPaintProperty(ROUTE_ORIGIN_LAYER, "circle-stroke-color", core);
    }
    if (map.getLayer(ROUTE_DEST_HALO_LAYER)) {
      map.setPaintProperty(ROUTE_DEST_HALO_LAYER, "circle-radius", 14);
      map.setPaintProperty(ROUTE_DEST_HALO_LAYER, "circle-color", core);
      map.setPaintProperty(ROUTE_DEST_HALO_LAYER, "circle-opacity", 0.3);
    }
    if (map.getLayer(ROUTE_DEST_LAYER)) {
      map.setPaintProperty(ROUTE_DEST_LAYER, "circle-radius", 8);
      map.setPaintProperty(ROUTE_DEST_LAYER, "circle-color", core);
      map.setPaintProperty(ROUTE_DEST_LAYER, "circle-stroke-color", "#ffffff");
    }
  }

  /**
   * Admin expanded directions chrome. Paint-only basemap (no setStyle).
   * Hides user pins/photo/discover; keeps course stops when mode is course.
   */
  setDirectionsChrome(opts: {
    active: boolean;
    routeTheme?: DirectionsRouteThemeId;
    path?: MapLatLng[];
    mode?: CompactRouteMode;
    distanceKm?: number | null;
    restoreCamera?: boolean;
  }) {
    const map = this.map;
    if (!map || this.mode !== "expanded") return;

    if (!opts.active) {
      if (!this.directionsChromeActive) return;
      this.directionsChromeActive = false;
      clearDirectionsBasemap(map);
      this.setPinLayersVisible(true);
      this.clearRouteDest();
      this.clearDistanceLabel();
      if (opts.restoreCamera !== false && this.cameraBeforeDirections) {
        map.easeTo({
          center: this.cameraBeforeDirections.center,
          zoom: this.cameraBeforeDirections.zoom,
          duration: 520,
        });
      }
      this.cameraBeforeDirections = null;
      return;
    }

    const theme = opts.routeTheme ?? this.directionsRouteTheme;
    this.directionsRouteTheme = theme;
    if (!this.directionsChromeActive) {
      const c = map.getCenter();
      this.cameraBeforeDirections = {
        center: [c.lng, c.lat],
        zoom: map.getZoom(),
      };
    }
    this.directionsChromeActive = true;
    applyDirectionsBasemap(map, theme);
    this.setPinLayersVisible(false);
    this.clearFocusMarker();
    this.paintDirectionsEndpoints(theme);

    const path = opts.path;
    const mode = opts.mode ?? "car";
    if (path && path.length >= 2) {
      this.applyRoutePaint(mode);
      const end = path[path.length - 1]!;
      this.setRouteDest(end.lat, end.lng);
      const mid = path[Math.floor(path.length / 2)]!;
      if (opts.distanceKm != null && Number.isFinite(opts.distanceKm)) {
        const label = `${Number(opts.distanceKm).toFixed(1)} km`;
        this.setDistanceLabel(mid.lat, mid.lng, label);
      } else {
        this.clearDistanceLabel();
      }
      const pad = {
        top: 72,
        right: 28,
        bottom: 160,
        left: 28,
      };
      const bounds = new maplibregl.LngLatBounds();
      for (const p of path) bounds.extend([p.lng, p.lat]);
      map.fitBounds(bounds, { padding: pad, maxZoom: 16, duration: 650 });
    }
  }

  setFocusMarker(pin: CompactPinInput) {
    void this.applyFocusMarker(pin);
  }

  private async applyFocusMarker(pin: CompactPinInput) {
    const map = this.map;
    if (!map?.getSource(FOCUS_SOURCE)) return;
    const neon = this.theme === "neon" ? { stroke: "#ffffff", glow: true } : undefined;
    let icon: string;
    if (pin.searchResult && !pin.badge) {
      icon = `search-pin-selected:${pin.searchResult}`;
      const { poiCategoryIconSvg } = await import("./poiCategoryIcons");
      await loadMapImageFromSvg(
        map,
        icon,
        searchResultPinSvg(poiCategoryIconSvg(pin.searchResult), MAP_BRAND_NAVY, { selected: true }),
        SEARCH_RESULT_PIN_WIDTH * SEARCH_RESULT_PIN_SELECTED_SCALE,
        SEARCH_RESULT_PIN_HEIGHT * SEARCH_RESULT_PIN_SELECTED_SCALE,
        this.imageDpr,
      );
    } else {
      icon = pin.badge
        ? `focus-badge:${pin.badge.key}:${pin.fillColor.toLowerCase()}${neon ? ":neon" : ""}`
        : pinImageKey("focus", pin.category, pin.fillColor) + (neon ? ":neon" : "");
      await loadMapImageFromSvg(
        map,
        icon,
        pin.badge
          ? focusBadgeMarkerSvg(pin.badge.svg, pin.fillColor, neon)
          : focusMarkerSvg(pin.category, pin.fillColor, neon),
        MAP_FOCUS_PIN_WIDTH,
        MAP_FOCUS_PIN_HEIGHT,
        this.imageDpr,
      );
    }
    if (this.destroyed || !this.map) return;
    this.raiseResultLayers();
    (this.map.getSource(FOCUS_SOURCE) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          properties: { icon, id: pin.id },
          geometry: { type: "Point", coordinates: [pin.lng, pin.lat] },
        },
      ],
    });
    this.focusPinIcon = icon;
  }

  clearFocusMarker() {
    const map = this.map;
    if (!map?.getSource(FOCUS_SOURCE)) return;
    (map.getSource(FOCUS_SOURCE) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: [],
    });
    this.focusPinIcon = null;
  }

  panTo(lat: number, lng: number) {
    this.goToSearchResult(lat, lng, this.getLevel());
  }

  /**
   * ≤1km: easeTo 300ms. Farther: jumpTo then 200ms zoom settle. No flyTo.
   * `paddingBottom` keeps the pin in the visible band above a bottom place card.
   */
  goToSearchResult(
    lat: number,
    lng: number,
    kakaoLevel: number = 3,
    opts?: { paddingBottom?: number; paddingTop?: number },
  ) {
    const map = this.map;
    if (!map) return;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    this.moveByUser = false;
    const zoom = kakaoLevelToMapLibreZoom(kakaoLevel);
    const padding = resultCameraPadding(opts);
    const c = map.getCenter();
    const dist = haversineMeters(c.lat, c.lng, lat, lng);
    if (dist <= 1000) {
      map.easeTo({ center: [lng, lat], zoom, duration: 300, ...padding });
      return;
    }
    // Instant relocate, then short zoom settle (feels fast; no long fly)
    map.jumpTo({
      center: [lng, lat],
      zoom: Math.max(1, zoom - 1),
      ...padding,
    });
    map.easeTo({ center: [lng, lat], zoom, duration: 200, ...padding });
  }

  easeToView(
    lat: number,
    lng: number,
    kakaoLevel: number,
    opts?: { durationMs?: number },
  ) {
    const duration = Math.max(
      200,
      Math.min(800, opts?.durationMs ?? 400),
    );
    this.map?.easeTo({
      center: [lng, lat],
      zoom: kakaoLevelToMapLibreZoom(kakaoLevel),
      duration,
    });
  }

  getBounds() {
    if (!this.map) return null;
    const b = this.map.getBounds();
    const sw = b.getSouthWest();
    const ne = b.getNorthEast();
    return {
      getSouthWest: () => ({ lat: sw.lat, lng: sw.lng }),
      getNorthEast: () => ({ lat: ne.lat, lng: ne.lng }),
    };
  }

  project(lat: number, lng: number) {
    if (!this.map) return null;
    const p = this.map.project([lng, lat]);
    return { x: p.x, y: p.y };
  }

  unproject(x: number, y: number) {
    if (!this.map) return null;
    const ll = this.map.unproject([x, y]);
    return { lat: ll.lat, lng: ll.lng };
  }

  findRenderedMapPoi(kinds: MapPoiKind[]) {
    if (!this.map) return null;
    return findRenderedMapPoi(this.map, kinds);
  }

  jumpToZoom(lat: number, lng: number, zoom: number, opts?: { asUser?: boolean }) {
    this.map?.jumpTo(
      { center: [lng, lat], zoom },
      opts?.asUser ? { originalEvent: new Event("e2e-user-move") } : undefined,
    );
  }

  jumpToCamera(opts: { lat: number; lng: number; zoom: number; bearing?: number }) {
    this.map?.jumpTo({
      center: [opts.lng, opts.lat],
      zoom: opts.zoom,
      bearing: typeof opts.bearing === "number" && Number.isFinite(opts.bearing) ? opts.bearing : 0,
    });
  }

  waitForVisibleRender(maxMs = 150): Promise<void> {
    const map = this.map;
    if (!map) return Promise.resolve();
    try {
      map.triggerRepaint();
    } catch {
      /* noop */
    }
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        map.off("idle", onIdle);
        map.off("render", onRender);
        resolve();
      };
      const onIdle = () => done();
      const onRender = () => {
        try {
          if (map.areTilesLoaded()) done();
        } catch {
          /* noop */
        }
      };
      const timer = window.setTimeout(done, Math.max(0, maxMs));
      try {
        if (map.loaded() && map.areTilesLoaded()) {
          window.requestAnimationFrame(done);
          return;
        }
      } catch {
        /* noop */
      }
      map.on("idle", onIdle);
      map.on("render", onRender);
    });
  }

  getBearing(): number {
    return this.map?.getBearing() ?? 0;
  }

  /** Compass: ease back to north (keeps center / zoom). */
  resetNorth(durationMs = 300) {
    this.map?.easeTo({ bearing: 0, duration: durationMs });
  }

  /** E2E / QA: exact bearing (degrees). */
  setBearing(deg: number) {
    this.map?.jumpTo({ bearing: deg });
  }

  /** Bearing updates while rotating and after rotate / move end. */
  onBearingChange(cb: (bearing: number) => void): () => void {
    const map = this.map;
    if (!map) return () => undefined;
    const fire = () => cb(map.getBearing());
    map.on("rotate", fire);
    map.on("moveend", fire);
    return () => {
      map.off("rotate", fire);
      map.off("moveend", fire);
    };
  }

  setDiscoverPins(pins: DiscoverPinInput[]) {
    const map = this.map;
    if (!map?.getSource(DISCOVER_SOURCE)) return;
    const features = pins
      .filter(
        (p) =>
          Number.isFinite(p.lat) &&
          Number.isFinite(p.lng) &&
          Number.isFinite(p.poiId) &&
          p.userCount >= 3,
      )
      .map((p) => {
        const tier = p.userCount >= 10 ? 3 : p.userCount >= 5 ? 2 : 1;
        return {
          type: "Feature" as const,
          id: p.poiId,
          properties: {
            id: String(p.poiId),
            name: (p.name || "").trim(),
            user_count: p.userCount,
            tier,
            category: p.category ?? "",
          },
          geometry: {
            type: "Point" as const,
            coordinates: [p.lng, p.lat],
          },
        };
      });
    (map.getSource(DISCOVER_SOURCE) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features,
    });
  }

  clearDiscoverPins() {
    this.setDiscoverPins([]);
  }

  /** Select a search pin for list↔map sync (Design A selected style + z-order). */
  setSelectedSearchPin(id: string | null) {
    if (this.selectedSearchPinId === id) return;
    this.selectedSearchPinId = id;
    // List tap on a fit-excluded row: still show that one pin.
    if (id && this.searchFitIds) this.searchFitIds.add(id);
    if (this.searchPins.length > 0) this.refreshSearchPinOverlap();
  }

  getSelectedSearchPin(): string | null {
    return this.selectedSearchPinId;
  }

  setSearchPins(pins: SearchPinInput[]) {
    const map = this.map;
    if (!map?.getSource(SEARCH_SOURCE)) return;
    this.searchPinCount = pins.length;
    this.searchPins = pins;
    this.searchFitIds = null;
    this.collapseCornerAttribution();
    if (!pins.some((p) => p.id === this.selectedSearchPinId)) {
      this.selectedSearchPinId = null;
    }
    const seq = ++this.searchPinSeq;
    if (pins.length === 0) {
      this.selectedSearchPinId = null;
      this.searchFitIds = null;
      (map.getSource(SEARCH_SOURCE) as GeoJSONSource).setData({
        type: "FeatureCollection",
        features: [],
      });
      this.searchPinBasemapHide?.setPins([]);
      this.setResultDim(false);
      return;
    }

    const roles: AdminSearchPinRole[] = ["selected", "top", "rest", "compact"];
    const loads = roles.map((role) => {
      const spec = adminSearchPinSvg(role);
      return loadMapImageFromSvg(map, spec.imageId, spec.svg, spec.width, spec.height, this.imageDpr).catch(
        () => undefined,
      );
    });
    void Promise.all(loads).then(() => {
      if (this.destroyed || this.map !== map || seq !== this.searchPinSeq) return;
      this.writeSearchPinFeatures();
    });
  }

  /** Recompute overlap roles + basemap hide from current camera. */
  private refreshSearchPinOverlap() {
    if (!this.map || this.searchPins.length === 0) return;
    this.writeSearchPinFeatures();
  }

  private writeSearchPinFeatures() {
    const map = this.map;
    if (!map?.getSource(SEARCH_SOURCE) || this.searchPins.length === 0) return;
    let canvasW = 390;
    let canvasH = 600;
    try {
      const c = map.getCanvas();
      canvasW = c?.clientWidth || canvasW;
      canvasH = c?.clientHeight || canvasH;
    } catch {
      /* style reloading */
    }
    const pinPad = searchFitPinEdgePadPx();
    const fitPad = searchFitPadding(this.searchFitSheetInsetPx, {
      pinSidePadPx: pinPad.side,
      pinTopPadPx: pinPad.top,
    });
    const projected = this.searchPins.map((p, rank) => {
      let x = 0;
      let y = 0;
      try {
        const pt = map.project([p.lng, p.lat]);
        x = pt.x;
        y = pt.y;
      } catch {
        /* style reloading */
      }
      const selected = this.selectedSearchPinId != null && p.id === this.selectedSearchPinId;
      const inFitSet = !this.searchFitIds || this.searchFitIds.has(p.id) || selected;
      // Always drop tips that sit outside the usable map band (maxZoom overflow / pre-fit).
      const inView =
        selected ||
        pinTipInViewport({ x, y }, { width: canvasW, height: canvasH }, fitPad);
      return { id: p.id, rank, x, y, label: p.label, mapHidden: !inFitSet || !inView };
    });
    const overlapInputs = projected.filter((p) => !p.mapHidden);
    const resolved = resolveSearchPinOverlap(
      overlapInputs,
      this.selectedSearchPinId,
      SEARCH_PIN_OVERLAP_PX,
    );
    const byId = new Map(resolved.map((r) => [r.id, r]));
    const labelLayout = resolveSearchPinLabelLayout(
      overlapInputs.map((p) => {
        const r = byId.get(p.id);
        const role = r?.role;
        const pinAllowsLabel = role !== "hidden" && role !== "compact";
        return {
          id: p.id,
          rank: p.rank,
          x: p.x,
          y: p.y,
          label: p.label,
          pinAllowsLabel,
        };
      }),
      this.selectedSearchPinId,
      { width: canvasW, height: canvasH },
    );
    const labelById = new Map(labelLayout.map((l) => [l.id, l]));

    (map.getSource(SEARCH_SOURCE) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: this.searchPins.map((p, rank) => {
        const proj = projected[rank]!;
        if (proj.mapHidden) {
          return {
            type: "Feature" as const,
            properties: {
              id: p.id,
              rank,
              icon: adminSearchPinSvg("compact").imageId,
              sortKey: LABEL_SORT.searchBase + rank,
              keep: 0,
              hidden: 1,
              labelAnchor: "top",
            },
            geometry: { type: "Point" as const, coordinates: [p.lng, p.lat] },
          };
        }
        const r = byId.get(p.id);
        const role: AdminSearchPinRole =
          r?.role === "hidden" ? "compact" : (r?.role as AdminSearchPinRole) || (rank === 0 ? "top" : "rest");
        const keep = role === "selected" || role === "top" ? 1 : 0;
        const lab = labelById.get(p.id);
        const showLabel =
          Boolean(p.label) &&
          r?.role !== "hidden" &&
          role !== "compact" &&
          lab?.showLabel !== false;
        return {
          type: "Feature" as const,
          properties: {
            id: p.id,
            rank,
            icon: adminSearchPinSvg(role).imageId,
            sortKey: r?.sortKey ?? LABEL_SORT.searchBase + rank,
            keep,
            hidden: r?.role === "hidden" ? 1 : 0,
            labelAnchor: lab?.anchor ?? "top",
            ...(showLabel ? { label: p.label } : {}),
          },
          geometry: { type: "Point" as const, coordinates: [p.lng, p.lat] },
        };
      }),
    });
    this.searchPinBasemapHide?.setPins(
      projected
        .filter((p) => !p.mapHidden && byId.get(p.id)?.visible !== false)
        .map((p) => ({ x: p.x, y: p.y })),
    );
    this.raiseResultLayers();
    this.setResultDim(true);
  }

  /** Search results + the selected one stay above every POI / label layer. */
  private raiseResultLayers() {
    const map = this.map;
    if (!map) return;
    for (const id of [SEARCH_LAYER, FOCUS_LAYER]) {
      try {
        if (map.getLayer(id)) map.moveLayer(id);
      } catch {
        /* style reloading */
      }
    }
  }

  /**
   * While results are shown, soft-dim shop / 상가 / 관광 / landmark *icons* only.
   * Text labels (and stations / roads / buildings) stay; overlapping POI icons are
   * hard-hidden by searchPinBasemapHide.
   */
  private setResultDim(on: boolean) {
    const map = this.map;
    if (!map || on === this.resultDimOn) return;
    this.resultDimOn = on;
    const layers = map.getStyle()?.layers ?? [];
    for (const layer of layers) {
      if (!RESULT_DIM_LAYER.test(layer.id)) continue;
      const props =
        layer.type === "symbol"
          ? (["icon-opacity"] as const)
          : layer.type === "circle"
            ? (["circle-opacity", "circle-stroke-opacity"] as const)
            : null;
      if (!props) continue;
      for (const prop of props) {
        const key = `${layer.id}|${prop}`;
        try {
          if (on) {
            this.resultDimSaved.set(key, map.getPaintProperty(layer.id, prop));
            map.setPaintProperty(layer.id, prop, RESULT_DIM_ICON_OPACITY);
          } else if (this.resultDimSaved.has(key)) {
            map.setPaintProperty(layer.id, prop, this.resultDimSaved.get(key) as never);
          }
        } catch {
          /* layer gone */
        }
      }
    }
    if (!on) this.resultDimSaved.clear();
  }

  clearSearchPins() {
    this.setSearchPins([]);
  }

  fitSearchResults(points: MapLatLng[], sheetInsetPx: number) {
    const map = this.map;
    if (!map) return;
    this.moveByUser = false;
    this.searchFitSheetInsetPx = Math.max(0, Math.round(sheetInsetPx));
    const labels = this.searchPins
      .map((p) => (p.label ? String(p.label) : ""))
      .filter((s) => s.length > 0);
    const labelPadPx = searchLabelFitPadPx(labels);
    const pinPad = searchFitPinEdgePadPx();
    const padding = searchFitPadding(sheetInsetPx, {
      labelPadPx,
      pinSidePadPx: pinPad.side,
      pinTopPadPx: pinPad.top,
    });
    let canvasW = 390;
    let canvasH = 600;
    try {
      const c = map.getCanvas();
      canvasW = c?.clientWidth || canvasW;
      canvasH = c?.clientHeight || canvasH;
    } catch {
      /* style reloading */
    }
    const usable = {
      widthPx: Math.max(1, canvasW - padding.left - padding.right),
      heightPx: Math.max(1, canvasH - padding.top - padding.bottom),
    };
    const trimmed = trimFitPointsToViewport(points, usable, 16);
    fitSearchResultsOn(map, trimmed, padding);

    const ids = new Set<string>();
    if (trimmed.length) {
      let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
      for (const pt of trimmed) {
        minLat = Math.min(minLat, pt.lat);
        maxLat = Math.max(maxLat, pt.lat);
        minLng = Math.min(minLng, pt.lng);
        maxLng = Math.max(maxLng, pt.lng);
        const hit = this.searchPins.find(
          (p) => Math.abs(p.lat - pt.lat) < 1e-5 && Math.abs(p.lng - pt.lng) < 1e-5,
        );
        if (hit) ids.add(hit.id);
      }
      // Pad the geographic box slightly so float noise does not drop a fitted pin.
      const padLat = Math.max(1e-5, (maxLat - minLat) * 0.02);
      const padLng = Math.max(1e-5, (maxLng - minLng) * 0.02);
      for (const p of this.searchPins) {
        if (
          p.lat >= minLat - padLat &&
          p.lat <= maxLat + padLat &&
          p.lng >= minLng - padLng &&
          p.lng <= maxLng + padLng
        ) {
          ids.add(p.id);
        }
      }
    }
    this.searchFitIds = ids.size > 0 ? ids : null;
    this.collapseCornerAttribution();
    if (this.searchPins.length > 0) this.writeSearchPinFeatures();
  }

  /** Keep map credit as ⓘ until the user expands it. */
  private collapseCornerAttribution() {
    const host = this.hostEl;
    if (!host) return;
    const wrap = host.querySelector<HTMLElement>('[data-testid="maplibre-attrib-wrap"]');
    const toggle = host.querySelector<HTMLElement>('[data-testid="maplibre-attrib-toggle"]');
    const credit = host.querySelector<HTMLElement>('[data-testid="maplibre-corner-attribution"]');
    if (!wrap || !toggle || !credit) return;
    wrap.classList.add("is-collapsed");
    credit.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
  }

  searchPinPoints() {
    const map = this.map;
    if (!map) return [];
    const pinPad = searchFitPinEdgePadPx();
    const fitPad = searchFitPadding(this.searchFitSheetInsetPx, {
      pinSidePadPx: pinPad.side,
      pinTopPadPx: pinPad.top,
    });
    let canvasW = 390;
    let canvasH = 600;
    try {
      const c = map.getCanvas();
      canvasW = c?.clientWidth || canvasW;
      canvasH = c?.clientHeight || canvasH;
    } catch {
      /* noop */
    }
    const out: Array<{ id: string; x: number; y: number }> = [];
    for (const p of this.searchPins) {
      const selected = this.selectedSearchPinId != null && p.id === this.selectedSearchPinId;
      if (this.searchFitIds && !this.searchFitIds.has(p.id) && !selected) continue;
      const pt = map.project([p.lng, p.lat]);
      if (
        !selected &&
        !pinTipInViewport({ x: pt.x, y: pt.y }, { width: canvasW, height: canvasH }, fitPad)
      ) {
        continue;
      }
      out.push({ id: p.id, x: pt.x, y: pt.y });
    }
    return out;
  }

  searchPinState() {
    const ids = (this.map?.getStyle()?.layers ?? []).map((l) => l.id);
    const top = ids.slice(-2);
    return {
      search: this.searchPinCount,
      focus: this.focusPinIcon,
      dimmed: this.resultDimOn,
      onTop: top.includes(SEARCH_LAYER) && top.includes(FOCUS_LAYER),
    };
  }

  setKakaoCredit(on: boolean) {
    setCornerAttributionKakao(this.containerEl, on);
  }

  setCourseStops(stops: CourseStopInput[], opts?: SetCourseStopsOptions) {
    this.courseSelectedOrder =
      opts?.selectedOrder == null ? null : opts.selectedOrder;
    this.applyCourseStops(stops);
  }

  private applyCourseStops(stops: CourseStopInput[]) {
    const map = this.map;
    if (!map?.getSource(COURSE_SOURCE)) return;
    const selected = this.courseSelectedOrder;
    (map.getSource(COURSE_SOURCE) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: stops.map((s) => ({
        type: "Feature",
        properties: {
          id: s.id,
          name: s.name,
          order: s.order,
          selected: selected != null && s.order === selected ? 1 : 0,
        },
        geometry: { type: "Point", coordinates: [s.lng, s.lat] },
      })),
    });
  }

  clearCourseStops() {
    const map = this.map;
    if (!map?.getSource(COURSE_SOURCE)) return;
    this.courseSelectedOrder = null;
    (map.getSource(COURSE_SOURCE) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: [],
    });
  }

  setRouteStyle(opts: {
    color?: string;
    width?: number;
    dasharray?: number[];
    opacity?: number;
  }) {
    const map = this.map;
    if (!map?.getLayer(ROUTE_LAYER)) return;
    // Prefer setRoute(mode). This remains for rare overrides (hides casing if gray preview).
    if (opts.color) map.setPaintProperty(ROUTE_LAYER, "line-color", opts.color);
    if (opts.width != null) map.setPaintProperty(ROUTE_LAYER, "line-width", opts.width);
    if (opts.dasharray) {
      map.setPaintProperty(ROUTE_LAYER, "line-dasharray", opts.dasharray);
    }
    if (opts.opacity != null) {
      map.setPaintProperty(ROUTE_LAYER, "line-opacity", opts.opacity);
    }
    if (opts.color && opts.color.toLowerCase() === "#b5bac6") {
      if (map.getLayer(ROUTE_CASING_LAYER)) {
        map.setLayoutProperty(ROUTE_CASING_LAYER, "visibility", "none");
      }
      if (map.getLayer(ROUTE_GLOW_OUTER_LAYER)) {
        map.setLayoutProperty(ROUTE_GLOW_OUTER_LAYER, "visibility", "none");
      }
      if (map.getLayer(ROUTE_GLOW_MID_LAYER)) {
        map.setLayoutProperty(ROUTE_GLOW_MID_LAYER, "visibility", "none");
      }
      this.clearRouteOrigin();
    }
  }

  /**
   * Single-instance expand/collapse: move this live MapLibre host subtree into
   * `targetContainer`, switch mode ("compact" | "expanded"), rebind callbacks,
   * and run `map.resize()` once synchronously while keeping tiles & GPU state intact.
   */
  reparentTo(
    targetContainer: HTMLElement,
    nextMode: "compact" | "expanded",
    callbacks?: ReparentMapCallbacks,
  ) {
    const map = this.map;
    const hostEl = this.hostEl;
    if (this.destroyed || !map || !hostEl) return;

    const prevMode = this.mode;
    this.mode = nextMode;

    if (callbacks) {
      if ("onPinClick" in callbacks) this.onPinClick = callbacks.onPinClick ?? null;
      if ("onSearchPinClick" in callbacks) this.onSearchPinClick = callbacks.onSearchPinClick ?? null;
      if ("onCourseStopClick" in callbacks) this.onCourseStopClick = callbacks.onCourseStopClick ?? null;
      if ("onDiscoverPinClick" in callbacks) this.onDiscoverPinClick = callbacks.onDiscoverPinClick ?? null;
      if ("onMapPoiClick" in callbacks) {
        this.onMapPoiClick = nextMode === "expanded" ? (callbacks.onMapPoiClick ?? null) : null;
      }
      if ("onMapClickEmpty" in callbacks) this.onMapClickEmpty = callbacks.onMapClickEmpty ?? null;
      if ("isSurfaceVisible" in callbacks) this.isSurfaceVisibleFn = callbacks.isSurfaceVisible ?? null;
    }
    if (nextMode === "compact") {
      this.onMapPoiClick = null;
    }

    if (nextMode === "expanded") {
      try {
        map.dragRotate.enable();
        map.touchZoomRotate.enableRotation();
      } catch {
        /* noop */
      }
    } else {
      try {
        map.dragRotate.disable();
        map.touchZoomRotate.disableRotation();
        if (Math.abs(map.getBearing()) > 0.5) map.setBearing(0);
      } catch {
        /* noop */
      }
      // Demoting to compact: clear expanded-only overlays so minimap stays clean.
      this.clearSearchPins();
      this.clearFocusMarker();
      this.clearDiscoverPins();
      this.clearCourseStops();
      this.clearPhotoPins();
      this.setKakaoCredit(false);
      if (this.directionsChromeActive) {
        this.setDirectionsChrome({ active: false, restoreCamera: false });
      }
    }

    // Update attribution corner class inside hostEl.
    try {
      const fromCls = prevMode === "expanded" ? "expandedMapLibreAttrib" : "compactMapLibreAttrib";
      const toCls = nextMode === "expanded" ? "expandedMapLibreAttrib" : "compactMapLibreAttrib";
      if (fromCls !== toCls) {
        const attrEl = hostEl.querySelector<HTMLElement>(`.${fromCls}`);
        if (attrEl) {
          attrEl.classList.remove(fromCls);
          attrEl.classList.add(toCls);
        }
      }
    } catch {
      /* noop */
    }

    // Move the live MapLibre host subtree into targetContainer without tearing down WebGL.
    if (hostEl.parentElement !== targetContainer) {
      targetContainer.appendChild(hostEl);
    }
    this.containerEl = targetContainer;

    // Single synchronous resize before reveal (preserves center, zoom, and loaded tile cache).
    try {
      map.resize();
      map.triggerRepaint();
    } catch {
      /* noop */
    }

    if (nextMode === "expanded") {
      this.refreshPhotoPins();
    }
  }

  destroy() {
    // Mark intentional teardown BEFORE remove — MapLibre calls WEBGL_lose_context on remove.
    this.intentionalDestroy = true;
    this.destroyed = true;
    if (this.emptyBasemapWatchDispose) {
      this.emptyBasemapWatchDispose();
      this.emptyBasemapWatchDispose = null;
    }
    this.clearDistanceLabel();
    if (this.map) clearDirectionsBasemap(this.map);
    this.directionsChromeActive = false;
    this.clearPhotoPins();
    this.photoFailedIds.clear();
    this.selectedPinId = null;
    if (this.fallbackTimer != null) {
      window.clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    if (this.contextRestoreTimer != null) {
      window.clearTimeout(this.contextRestoreTimer);
      this.contextRestoreTimer = null;
    }
    // Detach contextlost listener before map.remove() so intentional loss is ignored.
    const canvas = this.map?.getCanvas?.();
    if (canvas && this.contextRestoredHandler) {
      try {
        canvas.removeEventListener(
          "webglcontextrestored",
          this.contextRestoredHandler,
          false,
        );
      } catch {
        /* noop */
      }
      this.contextRestoredHandler = null;
    }
    if (canvas && this.contextLostHandler) {
      try {
        canvas.removeEventListener("webglcontextlost", this.contextLostHandler, false);
      } catch {
        /* noop */
      }
      this.contextLostHandler = null;
    }
    for (const off of this.touchCleanups) off();
    this.touchCleanups = [];
    releaseMapGlSlot(this.mode);
    try {
      this.map?.remove();
    } catch {
      /* noop */
    }
    if (this.notedGlContext) {
      this.notedGlContext = false;
      noteMapGlContextDestroyed();
    }
    try {
      this.hostEl?.remove();
    } catch {
      /* noop */
    }
    this.hostEl = null;
    this.map = null;
    this.containerEl = null;
  }
}
