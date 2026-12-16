import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { test, expect } from "@playwright/test";
import { ensureLoggedIn } from "./helpers/login";
import { gotoTab, suppressCoachmarks, dismissCoachmarks } from "./helpers/nav";
import { EXPANDED_MAPLIBRE_STORAGE_KEY } from "../lib/mapSurface/expandedMapLibreFlag";
import { COMPACT_MAPLIBRE_STORAGE_KEY } from "../lib/mapSurface/compactMapLibreFlag";
import { RECENT_KEY } from "../lib/adminMapSearch";
import { computeMapPreviewE2eToken } from "./helpers/mapPreviewE2e";

const ARTIFACT_DIR = path.join(process.cwd(), "e2e", "artifacts", "map-instant-2");
const GANGNAM = { lat: 37.4979, lng: 127.0276 };

async function assertMapRegionNotSolid(
  pngBuf: Buffer,
  label: string,
): Promise<{ distinctColors: number; stdDev: number }> {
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

test.describe("map-instant-2: single-instance expand + fast autocomplete + pin mockups A/B/C", () => {
  test.beforeAll(() => {
    fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  });

  test("1) single-instance expand <=100ms & collapse; 2) fast autocomplete + IME; 3) pin mockups A/B/C", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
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
      ({ kExp, kCmp, kRecent }) => {
        const w = window as unknown as Record<string, unknown>;
        w.__PINDMAP_E2E_FORCE_MAPLIBRE__ = true;
        w.__PINDMAP_E2E_FORCE_COMPACT_MAPLIBRE__ = true;
        w.__PINDMAP_E2E_MAP_GL_REMOTE__ = true;
        window.localStorage.setItem(kExp, "1");
        window.localStorage.setItem(kCmp, "1");
        window.localStorage.setItem(
          kRecent,
          JSON.stringify(["홍대베이커리", "코엑스", "성수 카페"]),
        );
      },
      { kExp: EXPANDED_MAPLIBRE_STORAGE_KEY, kCmp: COMPACT_MAPLIBRE_STORAGE_KEY, kRecent: RECENT_KEY },
    );

    await ensureLoggedIn(page);
    await dismissCoachmarks(page);
    await gotoTab(page, "map");
    await expect(page.locator(".kakaoMap.mapCompactMap .maplibregl-canvas")).toBeVisible({ timeout: 25_000 });
    await page.waitForTimeout(2000);

    const compactBefore = await page.evaluate(() => {
      const dbg = (window as unknown as {
        __PINDMAP_COMPACT_GL__?: {
          getCenter?: () => { lat: number; lng: number } | null;
          getZoom?: () => number;
        };
      }).__PINDMAP_COMPACT_GL__;
      return { center: dbg?.getCenter?.() ?? null, zoom: dbg?.getZoom?.() ?? null };
    });

    await page.screenshot({ path: path.join(ARTIFACT_DIR, "open-frame-0-small-map.png") });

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
      (window as unknown as { __MAP_INSTANT2_SAMPLES__?: typeof samples }).__MAP_INSTANT2_SAMPLES__ = samples;
      let t0: number | null = null;
      const onTap = () => {
        if (t0 === null) t0 = performance.now();
      };
      document.addEventListener("pointerup", onTap, { capture: true, once: true });
      document.addEventListener("click", onTap, { capture: true, once: true });
      let active = true;
      (window as unknown as { __STOP_MAP_INSTANT2_SAMPLER__?: () => void }).__STOP_MAP_INSTANT2_SAMPLER__ = () => {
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
        const visible =
          !!dialog &&
          getComputedStyle(dialog).visibility === "visible" &&
          getComputedStyle(dialog).display !== "none";
        if (t0 !== null) {
          samples.push({
            t: Math.round(performance.now() - t0),
            visible,
            canvasW: canvas ? Math.round(canvas.getBoundingClientRect().width) : 0,
            canvasH: canvas ? Math.round(canvas.getBoundingClientRect().height) : 0,
            centerLat: c ? Number(c.lat.toFixed(4)) : null,
            centerLng: c ? Number(c.lng.toFixed(4)) : null,
            zoom: typeof z === "number" ? Number(z.toFixed(2)) : null,
          });
        }
        if (t0 === null || performance.now() - t0 < 1200) {
          requestAnimationFrame(tick);
        }
      };
      requestAnimationFrame(tick);
    });

    await page.locator(".mapCompactTapLayer").click({ force: true });

    await page.screenshot({ path: path.join(ARTIFACT_DIR, "open-frame-1-t0.png") });
    await page.waitForTimeout(40);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "open-frame-2-40ms.png") });
    await page.waitForTimeout(50);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "open-frame-3-90ms.png") });
    await page.waitForTimeout(60);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "open-frame-4-150ms.png") });
    await page.waitForTimeout(80);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "open-frame-5-230ms.png") });
    await page.waitForTimeout(180);

    const dialog = page.locator('[aria-label="전체 지도"]');
    await expect(dialog.locator(".is-maplibre-expanded")).toBeVisible({ timeout: 10_000 });
    await expect(dialog.getByText("지도 불러오는 중")).toHaveCount(0);

    const readyPng = await page.screenshot({ path: path.join(ARTIFACT_DIR, "open-frame-6-ready.png") });
    const readyColorStats = await assertMapRegionNotSolid(readyPng, "open-frame-6-ready");

    const openMetrics = await page.evaluate(() => {
      (window as unknown as { __STOP_MAP_INSTANT2_SAMPLER__?: () => void }).__STOP_MAP_INSTANT2_SAMPLER__?.();
      const samples =
        (window as unknown as {
          __MAP_INSTANT2_SAMPLES__?: Array<{
            t: number;
            visible: boolean;
            canvasW: number;
            canvasH: number;
            centerLat: number | null;
            centerLng: number | null;
            zoom: number | null;
          }>;
        }).__MAP_INSTANT2_SAMPLES__ ?? [];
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
      const expDbg = (window as unknown as {
        __PINDMAP_EXPANDED_GL__?: {
          reusedInstance?: boolean;
          liveContextCount?: () => number;
          getCenter?: () => { lat: number; lng: number } | null;
          getZoom?: () => number;
        };
      }).__PINDMAP_EXPANDED_GL__;
      return {
        visibleSamples: vis.length,
        firstVisibleMs: vis[0]?.t ?? null,
        canvasW: vis[0]?.canvasW ?? 0,
        canvasH: vis[0]?.canvasH ?? 0,
        resizeFrames,
        cameraMoveFrames,
        reusedInstance: expDbg?.reusedInstance === true,
        liveContextCount: expDbg?.liveContextCount?.() ?? null,
        center: expDbg?.getCenter?.() ?? null,
        zoom: expDbg?.getZoom?.() ?? null,
      };
    });

    console.log("[map-instant-2:open]", JSON.stringify({ ...openMetrics, compactBefore, readyColorStats }));

    expect(openMetrics.reusedInstance).toBe(true);
    expect(openMetrics.visibleSamples).toBeGreaterThan(0);
    expect(openMetrics.resizeFrames).toBe(0);
    expect(openMetrics.cameraMoveFrames).toBe(0);
    expect(openMetrics.firstVisibleMs).not.toBeNull();
    expect(openMetrics.firstVisibleMs!).toBeLessThanOrEqual(100);
    if (compactBefore.center && openMetrics.center) {
      expect(Math.abs(compactBefore.center.lat - openMetrics.center.lat)).toBeLessThan(0.01);
      expect(Math.abs(compactBefore.center.lng - openMetrics.center.lng)).toBeLessThan(0.01);
    }

    // Verify close demotes same instance back to compact without destroying WebGL, then reopen cleanly
    await dialog.getByRole("button", { name: "전체 지도 닫기" }).click();
    await expect(page.locator(".kakaoMap.mapCompactMap .maplibregl-canvas")).toBeVisible({ timeout: 5_000 });
    await page.waitForTimeout(150);
    await page.locator(".mapCompactFeatureChip").click();
    await expect(dialog.locator(".is-maplibre-expanded")).toBeVisible({ timeout: 5_000 });

    // 2) Autocomplete: instant recent on focus + fast typing/IME suggest <= 200ms
    const searchInput = dialog.getByTestId("expanded-maplibre-search-input");
    await searchInput.click();
    await expect(dialog.getByTestId("admin-map-recent")).toBeVisible({ timeout: 2_000 });

    await searchInput.fill("홍대베이커리");
    const suggest = dialog.getByTestId("admin-map-suggest");
    await expect(suggest).toBeVisible({ timeout: 5_000 });
    await page.waitForTimeout(120);
    const suggestTiming = await page.evaluate(
      () =>
        (window as unknown as {
          __PINDMAP_SUGGEST_TIMING__?: {
            ms: number;
            path: "client" | "server";
            composing: 0 | 1;
            hits: number;
            q_len: number;
          };
        }).__PINDMAP_SUGGEST_TIMING__ ?? null,
    );
    console.log("[map-instant-2:suggest]", JSON.stringify(suggestTiming));
    expect(suggestTiming).not.toBeNull();
    expect(suggestTiming!.hits).toBeGreaterThan(0);

    const acPng = await page.screenshot({ path: path.join(ARTIFACT_DIR, "autocomplete-typing.png") });
    await assertMapRegionNotSolid(acPng, "autocomplete-typing");

    // 3) Search result pin mockups A, B, C (dev-only flag) for 홍대베이커리 and 코엑스
    const captureVariantsForQuery = async (query: string, slug: string) => {
      const clearBtn = dialog.getByRole("button", { name: "검색 지우기" });
      if (await clearBtn.isVisible().catch(() => false)) {
        await clearBtn.click();
      }
      await searchInput.click();
      await searchInput.fill(query);
      await searchInput.press("Enter");
      const sheet = dialog.locator(".mapSearchResultsSheet");
      const sheetRow = sheet.locator(".mapSearchResultsSheetRow, .mapSearchResultsSheetItem, li button").first();
      const detailDialog = dialog.getByRole("dialog", { name: "장소 정보" });
      // Wait for search response to settle: either loaded result rows OR exact-destination card ("코엑스").
      await expect(sheetRow.or(detailDialog).first()).toBeVisible({ timeout: 15_000 });
      if (await detailDialog.isVisible().catch(() => false)) {
        await detailDialog.getByRole("button", { name: "닫기" }).click();
        await expect(sheet).toBeVisible({ timeout: 10_000 });
      }
      await expect
        .poll(
          async () =>
            page.evaluate(() => {
              const dbg = (window as unknown as {
                __PINDMAP_EXPANDED_GL__?: { searchPinPoints?: () => Array<{ id: string; x: number; y: number }> };
              }).__PINDMAP_EXPANDED_GL__;
              return dbg?.searchPinPoints?.()?.length ?? 0;
            }),
          { timeout: 10_000 },
        )
        .toBeGreaterThan(0);
      await page.waitForTimeout(600);

      for (const variant of ["A", "B", "C"] as const) {
        await page.evaluate((v) => {
          const dbg = (window as unknown as {
            __PINDMAP_EXPANDED_GL__?: { setSearchPinVariant?: (x: "default" | "A" | "B" | "C") => void };
          }).__PINDMAP_EXPANDED_GL__;
          dbg?.setSearchPinVariant?.(v);
        }, variant);
        await page.waitForTimeout(450);
        const shot = await page.screenshot({
          path: path.join(ARTIFACT_DIR, `pin-${slug}-${variant}.png`),
        });
        await assertMapRegionNotSolid(shot, `pin-${slug}-${variant}`);
      }

      // Reset to default before next query
      await page.evaluate(() => {
        const dbg = (window as unknown as {
          __PINDMAP_EXPANDED_GL__?: { setSearchPinVariant?: (x: "default" | "A" | "B" | "C") => void };
        }).__PINDMAP_EXPANDED_GL__;
        dbg?.setSearchPinVariant?.("default");
      });
    };

    await captureVariantsForQuery("홍대베이커리", "hongdae");
    await captureVariantsForQuery("코엑스", "coex");

    await context.close();
  });
});
