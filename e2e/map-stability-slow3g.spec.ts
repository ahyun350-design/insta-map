/**
 * Slow 3G: within 10s of expanded open, placeholder or map pixels must show.
 * Also records Fast 4G / Slow 3G first-visible ms (map entry → paint).
 */
import { test, expect, type Page, type CDPSession } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { ensureLoggedIn } from "./helpers/login";
import { gotoTab, suppressCoachmarks, dismissCoachmarks } from "./helpers/nav";
import { EXPANDED_MAPLIBRE_STORAGE_KEY } from "../lib/mapSurface/expandedMapLibreFlag";
import { computeMapPreviewE2eToken } from "./helpers/mapPreviewE2e";

const OUT = path.join(process.cwd(), "e2e/artifacts/map-stability-slow3g");

async function applyNet(
  cdp: CDPSession,
  profile: "slow3g" | "fast4g" | "offline_clear",
) {
  if (profile === "offline_clear") {
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      downloadThroughput: -1,
      uploadThroughput: -1,
      latency: 0,
    });
    return;
  }
  if (profile === "slow3g") {
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 400,
      downloadThroughput: (500 * 1024) / 8,
      uploadThroughput: (500 * 1024) / 8,
      connectionType: "cellular3g",
    });
    return;
  }
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (0.75 * 1024 * 1024) / 8,
    connectionType: "cellular4g",
  });
}

async function prepare(page: Page) {
  await page.addInitScript(({ k }) => {
    const w = window as unknown as {
      __PINDMAP_E2E_FORCE_MAPLIBRE__?: boolean;
      __PINDMAP_E2E_MAP_GL_REMOTE__?: boolean;
    };
    w.__PINDMAP_E2E_FORCE_MAPLIBRE__ = true;
    w.__PINDMAP_E2E_MAP_GL_REMOTE__ = true;
    window.localStorage.setItem(k, "1");
  }, { k: EXPANDED_MAPLIBRE_STORAGE_KEY });
  await ensureLoggedIn(page);
  await dismissCoachmarks(page);
  await gotoTab(page, "map");
  await expect(page.locator(".kakaoMap.mapCompactMap")).toBeVisible({ timeout: 45_000 });
  await page.waitForTimeout(800);
}

async function measureExpandedFirstVisible(page: Page): Promise<number> {
  const t0 = Date.now();
  await page.locator(".mapCompactTapLayer").click({ force: true });
  const dialog = page.locator('[aria-label="전체 지도"]');
  await expect
    .poll(
      async () => {
        const placeholder = await dialog
          .getByTestId("expanded-map-boot-placeholder")
          .isVisible()
          .catch(() => false);
        const canvas = await dialog
          .locator(".is-maplibre-expanded canvas, canvas.maplibregl-canvas, .kakaoMap canvas")
          .first()
          .isVisible()
          .catch(() => false);
        const kids = await dialog.locator(".kakaoMap").evaluate((el) => el.childElementCount).catch(() => 0);
        return placeholder || canvas || kids > 0;
      },
      { timeout: 10_000, intervals: [100, 200, 300] },
    )
    .toBe(true);
  return Date.now() - t0;
}

test("Slow 3G expanded: something visible within 10s + 4G/3G timings", async ({
  browser,
}) => {
  fs.mkdirSync(OUT, { recursive: true });
  const results: Record<string, number> = {};

  for (const profile of ["fast4g", "slow3g"] as const) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      locale: "ko-KR",
    });
    await suppressCoachmarks(context);
    const page = await context.newPage();
    const token = computeMapPreviewE2eToken();
    await page.route("**/api/admin/map-place", (route) =>
      route.continue({ headers: { ...route.request().headers(), "x-pindmap-e2e": token } }),
    );
    await prepare(page);
    const cdp = await page.context().newCDPSession(page);
    await applyNet(cdp, profile);
    const ms = await measureExpandedFirstVisible(page);
    results[profile] = ms;
    await page.screenshot({ path: path.join(OUT, `${profile}.png`), fullPage: false });
    if (profile === "slow3g") {
      expect(ms, "Slow 3G first visible from map expand").toBeLessThanOrEqual(10_000);
    }
    await context.close();
  }

  fs.writeFileSync(
    path.join(OUT, "first_visible.json"),
    JSON.stringify(
      {
        note: "ms from expanded open (map entry) to placeholder/canvas/tiles",
        after: results,
      },
      null,
      2,
    ),
  );
  console.log("[map-stability-slow3g]", results);
});
