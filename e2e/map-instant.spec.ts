import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { ensureLoggedIn } from "./helpers/login";
import { gotoTab, suppressCoachmarks, dismissCoachmarks } from "./helpers/nav";
import { EXPANDED_MAPLIBRE_STORAGE_KEY } from "../lib/mapSurface/expandedMapLibreFlag";

const ARTIFACT_DIR = path.join(process.cwd(), "e2e", "artifacts", "map-instant");

test.describe("map-instant: zero-jank open + instant search + NCP tiles", () => {
  test.beforeAll(() => {
    fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  });

  test("A: small->big open has 0 canvas resize & 0 camera move frames; B: autocomplete + instant Enter", async ({
    page,
  }) => {
    const ncpRequests: string[] = [];
    page.on("request", (req) => {
      if (req.url().includes("kr.object.ncloudstorage.com/pindmap-tiles-kr/")) {
        ncpRequests.push(req.url());
      }
    });

    await suppressCoachmarks(page);
    await ensureLoggedIn(page);
    await page.evaluate((k) => {
      window.localStorage.setItem(k, "1");
    }, EXPANDED_MAPLIBRE_STORAGE_KEY);
    await page.reload({ waitUntil: "domcontentloaded" });
    await dismissCoachmarks(page);
    await gotoTab(page, "map");
    await page.waitForTimeout(1800); // allow idle prewarm to mount hidden full-size expanded map

    // Start 16ms rAF sampler in-page before tapping expand button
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
        const canvas = dialog?.querySelector<HTMLCanvasElement>("canvas");
        const dbg = (window as unknown as {
          __PINDMAP_EXPANDED_GL__?: {
            getCenter?: () => { lat: number; lng: number } | null;
            getZoom?: () => number;
          };
        }).__PINDMAP_EXPANDED_GL__;
        const c = dbg?.getCenter?.() ?? null;
        const z = dbg?.getZoom?.() ?? null;
        const visible = !!dialog && getComputedStyle(dialog).visibility === "visible";
        samples.push({
          t: Math.round(performance.now() - t0),
          visible,
          canvasW: canvas ? Math.round(canvas.getBoundingClientRect().width) : 0,
          canvasH: canvas ? Math.round(canvas.getBoundingClientRect().height) : 0,
          centerLat: c ? Number(c.lat.toFixed(5)) : null,
          centerLng: c ? Number(c.lng.toFixed(5)) : null,
          zoom: typeof z === "number" ? Number(z.toFixed(2)) : null,
        });
        if (performance.now() - t0 < 800) {
          requestAnimationFrame(tick);
        }
      };
      requestAnimationFrame(tick);
    });

    // Tap small map to expand
    const expandBtn = page.locator(".mapCompactTapLayer").first();
    await expect(expandBtn).toBeVisible({ timeout: 15_000 });
    const tapAt = Date.now();
    await expandBtn.click({ force: true });

    // Capture a few transition frames
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "open-frame-1.png") });
    await page.waitForTimeout(80);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "open-frame-2.png") });
    await page.waitForTimeout(160);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "open-frame-3.png") });
    await page.waitForTimeout(250);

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
        resizeFrames,
        cameraMoveFrames,
      };
    });
    console.log("[map-instant:open]", JSON.stringify({ ...metrics, wallMs: Date.now() - tapAt, ncpRequests: ncpRequests.length }));
    expect(metrics.resizeFrames).toBe(0);
    expect(metrics.cameraMoveFrames).toBe(0);

    // B: Typing autocomplete (250ms debounce) + instant Enter
    const searchInput = page.getByTestId("expanded-maplibre-search-input");
    if (await searchInput.isVisible().catch(() => false)) {
      await searchInput.click();
      await searchInput.fill("성수 카페");
      await page.waitForTimeout(600);
      await page.screenshot({ path: path.join(ARTIFACT_DIR, "typing-autocomplete.png") });

      const enterT0 = Date.now();
      await searchInput.press("Enter");
      await page.waitForTimeout(120);
      await page.screenshot({ path: path.join(ARTIFACT_DIR, "enter-result.png") });

      await page.waitForTimeout(1200);
      const searchTiming = await page.evaluate(
        () => (window as unknown as { __PINDMAP_SEARCH_TIMING__?: Record<string, unknown> }).__PINDMAP_SEARCH_TIMING__ ?? null,
      );
      console.log("[map-instant:search]", JSON.stringify({ enterWallMs: Date.now() - enterT0, searchTiming }));
    }
  });
});
