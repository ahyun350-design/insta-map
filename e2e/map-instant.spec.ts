import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { test, expect } from "@playwright/test";
import { ensureLoggedIn } from "./helpers/login";
import { gotoTab, suppressCoachmarks, dismissCoachmarks } from "./helpers/nav";
import { EXPANDED_MAPLIBRE_STORAGE_KEY } from "../lib/mapSurface/expandedMapLibreFlag";
import { COMPACT_MAPLIBRE_STORAGE_KEY } from "../lib/mapSurface/compactMapLibreFlag";
import { computeMapPreviewE2eToken } from "./helpers/mapPreviewE2e";

const ARTIFACT_DIR = path.join(process.cwd(), "e2e", "artifacts", "map-instant");
const GANGNAM = { lat: 37.4979, lng: 127.0276 };

/**
 * Verify a screenshot's map region is NOT a solid/blank color
 * (requires >= 15 distinct quantized RGB buckets & std-dev > 6 across the map area).
 */
async function assertMapRegionNotSolid(pngBuf: Buffer, label: string): Promise<{ distinctColors: number; stdDev: number }> {
  const meta = await sharp(pngBuf).metadata();
  const w = meta.width ?? 390;
  const h = meta.height ?? 844;
  const left = Math.round(w * 0.08);
  const top = Math.round(h * 0.22);
  const width = Math.round(w * 0.84);
  const height = Math.round(h * 0.5);
  const { data } = await sharp(pngBuf)
    .extract({ left, top, width, height })
    .resize(120, 120)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const buckets = new Set<number>();
  let sum = 0;
  let sumSq = 0;
  const n = data.length / 3;
  for (let i = 0; i < data.length; i += 3) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    buckets.add(key);
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    sum += luma;
    sumSq += luma * luma;
  }
  const mean = sum / n;
  const variance = Math.max(0, sumSq / n - mean * mean);
  const stdDev = Math.sqrt(variance);
  expect(
    buckets.size,
    `${label}: map region looks blank/solid (distinctColors=${buckets.size}, stdDev=${stdDev.toFixed(1)})`,
  ).toBeGreaterThanOrEqual(15);
  expect(
    stdDev,
    `${label}: map region contrast too flat (stdDev=${stdDev.toFixed(1)})`,
  ).toBeGreaterThan(6);
  return { distinctColors: buckets.size, stdDev: Number(stdDev.toFixed(1)) };
}

test.describe("map-instant: zero-jank open + instant search + NCP tiles", () => {
  test.beforeAll(() => {
    fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  });

  test("A: small->big open (0 resize, 0 camera move, real MapLibre tiles); B: autocomplete + instant Enter", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      locale: "ko-KR",
      geolocation: { latitude: GANGNAM.lat, longitude: GANGNAM.lng },
      permissions: ["geolocation"],
    });
    await suppressCoachmarks(context);
    const page = await context.newPage();

    const ncpRequests: string[] = [];
    const supabaseTileRequests: string[] = [];
    page.on("request", (req) => {
      const u = req.url();
      if (u.includes("kr.object.ncloudstorage.com/pindmap-tiles-kr/")) {
        ncpRequests.push(u);
      } else if (u.includes("/storage/v1/object/public/map-tiles/")) {
        supabaseTileRequests.push(u);
      }
    });

    const token = computeMapPreviewE2eToken();
    for (const p of [
      "**/api/admin/map-place",
      "**/api/admin/map-search",
      "**/api/admin/map-search-kf",
      "**/api/admin/map-geocode",
      "**/api/admin/map-kakao-search",
    ]) {
      await page.route(p, (route) =>
        route.continue({ headers: { ...route.request().headers(), "x-pindmap-e2e": token } }),
      );
    }

    await page.addInitScript(
      ({ kExp, kCmp }) => {
        const w = window as unknown as Record<string, unknown>;
        w.__PINDMAP_E2E_FORCE_MAPLIBRE__ = true;
        w.__PINDMAP_E2E_FORCE_COMPACT_MAPLIBRE__ = true;
        w.__PINDMAP_E2E_MAP_GL_REMOTE__ = true;
        window.localStorage.setItem(kExp, "1");
        window.localStorage.setItem(kCmp, "1");
      },
      { kExp: EXPANDED_MAPLIBRE_STORAGE_KEY, kCmp: COMPACT_MAPLIBRE_STORAGE_KEY },
    );

    page.on("console", (msg) => {
      if (msg.type() === "error" || /maplibre|compact|fallback|webgl/i.test(msg.text())) {
        console.log(`[browser:${msg.type()}]`, msg.text());
      }
    });
    page.on("pageerror", (err) => console.log("[browser:pageerror]", err.message));

    await ensureLoggedIn(page);
    await dismissCoachmarks(page);
    await gotoTab(page, "map");
    await expect(page.locator(".kakaoMap.mapCompactMap")).toBeVisible({ timeout: 25_000 });
    await page.waitForTimeout(2000);
    const cmpDiag = await page.evaluate(() => {
      const el = document.querySelector(".kakaoMap.mapCompactMap");
      const w = window as unknown as Record<string, unknown>;
      return {
        forceCmp: w.__PINDMAP_E2E_FORCE_COMPACT_MAPLIBRE__,
        forceExp: w.__PINDMAP_E2E_FORCE_MAPLIBRE__,
        remote: w.__PINDMAP_E2E_MAP_GL_REMOTE__,
        className: el?.className,
        childCount: el?.childElementCount,
        hasCanvas: !!el?.querySelector("canvas"),
        compactGl: !!w.__PINDMAP_COMPACT_GL__,
        expandedGl: !!w.__PINDMAP_EXPANDED_GL__,
      };
    });
    console.log("[cmp-diag]", JSON.stringify(cmpDiag));
    await expect(page.locator(".kakaoMap.mapCompactMap .maplibregl-canvas")).toBeVisible({ timeout: 25_000 });

    // Wait for compact MapLibre + idle prewarm of hidden full-size expanded MapLibre
    await page.waitForTimeout(3500);

    // Record compact map center & zoom before tap
    const compactBefore = await page.evaluate(() => {
      const dbg = (window as unknown as {
        __PINDMAP_COMPACT_GL__?: {
          getCenter?: () => { lat: number; lng: number } | null;
          getZoom?: () => number;
        };
      }).__PINDMAP_COMPACT_GL__;
      return {
        center: dbg?.getCenter?.() ?? null,
        zoom: dbg?.getZoom?.() ?? null,
      };
    });

    // Frame 0: admin compact MapLibre small map before tap
    const f0 = await page.screenshot({ path: path.join(ARTIFACT_DIR, "open-frame-0-small-map.png") });

    // Start 16ms rAF sampler right before tapping small map
    await page.evaluate(() => {
      const samples: Array<{
        t: number;
        visible: boolean;
        canvasW: number;
        canvasH: number;
        centerLat: number | null;
        centerLng: number | null;
        zoom: number | null;
      }> = [];
      (window as unknown as { __MAP_INSTANT_SAMPLES__?: typeof samples }).__MAP_INSTANT_SAMPLES__ = samples;
      const t0 = performance.now();
      let active = true;
      (window as unknown as { __STOP_MAP_INSTANT_SAMPLER__?: () => void }).__STOP_MAP_INSTANT_SAMPLER__ = () => {
        active = false;
      };
      const tick = () => {
        if (!active) return;
        const dialog = document.querySelector<HTMLElement>('[aria-label="전체 지도"]');
        const canvas = dialog?.querySelector<HTMLCanvasElement>(".maplibregl-canvas");
        const dbg = (window as unknown as {
          __PINDMAP_EXPANDED_GL__?: {
            getCenter?: () => { lat: number; lng: number } | null;
            getZoom?: () => number;
          };
        }).__PINDMAP_EXPANDED_GL__;
        const c = dbg?.getCenter?.() ?? null;
        const z = dbg?.getZoom?.() ?? null;
        const visible = !!dialog && getComputedStyle(dialog).visibility === "visible" && getComputedStyle(dialog).display !== "none";
        samples.push({
          t: Math.round(performance.now() - t0),
          visible,
          canvasW: canvas ? Math.round(canvas.getBoundingClientRect().width) : 0,
          canvasH: canvas ? Math.round(canvas.getBoundingClientRect().height) : 0,
          centerLat: c ? Number(c.lat.toFixed(4)) : null,
          centerLng: c ? Number(c.lng.toFixed(4)) : null,
          zoom: typeof z === "number" ? Number(z.toFixed(2)) : null,
        });
        if (performance.now() - t0 < 1200) {
          requestAnimationFrame(tick);
        }
      };
      requestAnimationFrame(tick);
    });

    // Tap small map to open expanded MapLibre
    const tapAt = Date.now();
    await page.locator(".mapCompactTapLayer").click({ force: true });

    // Capture 6 sequential transition frames (small -> expanding -> completed)
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "open-frame-1-t0.png") });
    await page.waitForTimeout(40);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "open-frame-2-40ms.png") });
    await page.waitForTimeout(50);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "open-frame-3-90ms.png") });
    await page.waitForTimeout(60);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "open-frame-4-150ms.png") });
    await page.waitForTimeout(80);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "open-frame-5-230ms.png") });
    await page.waitForTimeout(150);

    // Mandatory precondition assertions: admin MapLibre UI visible + no loading overlay + non-solid canvas
    const dialog = page.locator('[aria-label="전체 지도"]');
    await expect(dialog.locator(".is-maplibre-expanded")).toBeVisible({ timeout: 30_000 });
    const searchInput = dialog.getByTestId("expanded-maplibre-search-input");
    await expect(searchInput).toBeVisible({ timeout: 10_000 });
    await expect(dialog.getByText("지도 불러오는 중")).toHaveCount(0);

    // Wait briefly for tiles if cold, then capture final ready frame & verify non-solid pixels
    await page.waitForTimeout(400);
    const readyPng = await page.screenshot({ path: path.join(ARTIFACT_DIR, "open-frame-6-ready.png") });
    const readyColorStats = await assertMapRegionNotSolid(readyPng, "open-frame-6-ready");

    const metrics = await page.evaluate(() => {
      (window as unknown as { __STOP_MAP_INSTANT_SAMPLER__?: () => void }).__STOP_MAP_INSTANT_SAMPLER__?.();
      const samples =
        (window as unknown as {
          __MAP_INSTANT_SAMPLES__?: Array<{
            t: number;
            visible: boolean;
            canvasW: number;
            canvasH: number;
            centerLat: number | null;
            centerLng: number | null;
            zoom: number | null;
          }>;
        }).__MAP_INSTANT_SAMPLES__ ?? [];
      const vis = samples.filter((s) => s.visible && s.canvasW > 0);
      let resizeFrames = 0;
      let cameraMoveFrames = 0;
      for (let i = 1; i < vis.length; i++) {
        if (vis[i]!.canvasW !== vis[i - 1]!.canvasW || vis[i]!.canvasH !== vis[i - 1]!.canvasH) {
          resizeFrames += 1;
        }
        if (
          vis[i]!.centerLat !== vis[i - 1]!.centerLat ||
          vis[i]!.centerLng !== vis[i - 1]!.centerLng ||
          vis[i]!.zoom !== vis[i - 1]!.zoom
        ) {
          cameraMoveFrames += 1;
        }
      }
      return {
        totalSamples: samples.length,
        visibleSamples: vis.length,
        firstVisibleMs: vis[0]?.t ?? null,
        canvasW: vis[0]?.canvasW ?? 0,
        canvasH: vis[0]?.canvasH ?? 0,
        resizeFrames,
        cameraMoveFrames,
      };
    });

    const expandedAfter = await page.evaluate(() => {
      const dbg = (window as unknown as {
        __PINDMAP_EXPANDED_GL__?: {
          getCenter?: () => { lat: number; lng: number } | null;
          getZoom?: () => number;
        };
      }).__PINDMAP_EXPANDED_GL__;
      return {
        center: dbg?.getCenter?.() ?? null,
        zoom: dbg?.getZoom?.() ?? null,
      };
    });

    console.log(
      "[map-instant:open]",
      JSON.stringify({
        ...metrics,
        compactBefore,
        expandedAfter,
        readyColorStats,
        wallMs: Date.now() - tapAt,
        ncpRequests: ncpRequests.length,
        supabaseTileRequests: supabaseTileRequests.length,
        smallMapBytes: f0.byteLength,
      }),
    );

    // Must have actually captured visible MapLibre frames + compact→expanded camera match
    expect(metrics.visibleSamples).toBeGreaterThan(0);
    expect(metrics.resizeFrames).toBe(0);
    expect(metrics.cameraMoveFrames).toBe(0);
    if (compactBefore.center && expandedAfter.center) {
      expect(Math.abs(compactBefore.center.lat - expandedAfter.center.lat)).toBeLessThan(0.01);
      expect(Math.abs(compactBefore.center.lng - expandedAfter.center.lng)).toBeLessThan(0.01);
    }
    if (typeof compactBefore.zoom === "number" && typeof expandedAfter.zoom === "number") {
      expect(Math.abs(compactBefore.zoom - expandedAfter.zoom)).toBeLessThan(0.5);
    }

    // B: Typing autocomplete (250ms debounce) + Enter result list + camera zoom>=14 & #1 pin in viewport
    await searchInput.click();
    await searchInput.fill("홍대베이커리");
    const suggest = dialog.getByTestId("admin-map-suggest");
    await expect(suggest).toBeVisible({ timeout: 10_000 });
    const acPng = await page.screenshot({ path: path.join(ARTIFACT_DIR, "typing-autocomplete.png") });
    await assertMapRegionNotSolid(acPng, "typing-autocomplete");

    const enterT0 = Date.now();
    await searchInput.press("Enter");
    const sheet = dialog.locator(".mapSearchResultsSheet");
    await expect(sheet).toBeVisible({ timeout: 10_000 });
    await expect(sheet.locator("li, button").first()).toBeVisible({ timeout: 10_000 });
    const enterToSheetMs = Date.now() - enterT0;

    // Wait for search camera fit to complete (zoom >= 14 and #1 pin inside visible map above sheet)
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const dbg = (window as unknown as {
              __PINDMAP_EXPANDED_GL__?: {
                getZoom?: () => number;
                searchPinPoints?: () => Array<{ id: string; x: number; y: number }>;
              };
            }).__PINDMAP_EXPANDED_GL__;
            return dbg?.getZoom?.() ?? 0;
          }),
        { timeout: 10_000 },
      )
      .toBeGreaterThanOrEqual(14);

    const searchCam = await page.evaluate(() => {
      const dbg = (window as unknown as {
        __PINDMAP_EXPANDED_GL__?: {
          getZoom?: () => number;
          searchPinPoints?: () => Array<{ id: string; x: number; y: number }>;
        };
      }).__PINDMAP_EXPANDED_GL__;
      const pins = dbg?.searchPinPoints?.() ?? [];
      return { zoom: dbg?.getZoom?.() ?? 0, pinCount: pins.length, firstPin: pins[0] ?? null };
    });
    expect(searchCam.zoom).toBeGreaterThanOrEqual(14);
    expect(searchCam.firstPin).not.toBeNull();
    expect(searchCam.firstPin!.x).toBeGreaterThanOrEqual(0);
    expect(searchCam.firstPin!.x).toBeLessThanOrEqual(390);
    expect(searchCam.firstPin!.y).toBeGreaterThanOrEqual(40);
    expect(searchCam.firstPin!.y).toBeLessThanOrEqual(660);

    const enterPng = await page.screenshot({ path: path.join(ARTIFACT_DIR, "enter-result.png") });
    await assertMapRegionNotSolid(enterPng, "enter-result");

    await page.waitForTimeout(400);
    const searchTiming = await page.evaluate(
      () => (window as unknown as { __PINDMAP_SEARCH_TIMING__?: Record<string, unknown> }).__PINDMAP_SEARCH_TIMING__ ?? null,
    );
    console.log("[map-instant:search]", JSON.stringify({ enterToSheetMs, searchCam, searchTiming }));

    await context.close();
  });
});
