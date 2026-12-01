/**
 * North reset after rotate + map↔home tab switch ×10 without timeout.
 */
import { test, expect, type Page } from "@playwright/test";
import { ensureLoggedIn } from "./helpers/login";
import { gotoTab, suppressCoachmarks, dismissCoachmarks } from "./helpers/nav";
import { EXPANDED_MAPLIBRE_STORAGE_KEY } from "../lib/mapSurface/expandedMapLibreFlag";
import { computeMapPreviewE2eToken } from "./helpers/mapPreviewE2e";

async function openExpanded(page: Page) {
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
  await page.waitForTimeout(1000);
  await page.locator(".mapCompactTapLayer").click({ force: true });
  const dialog = page.locator('[aria-label="전체 지도"]');
  await expect(dialog.locator(".is-maplibre-expanded")).toBeVisible({ timeout: 60_000 });
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          Boolean(
            (window as unknown as { __PINDMAP_EXPANDED_GL__?: { setBearing?: unknown } })
              .__PINDMAP_EXPANDED_GL__?.setBearing,
          ),
        ),
      { timeout: 60_000 },
    )
    .toBe(true);
  return dialog;
}

test("rotate then compass/resetNorth returns to north", async ({ browser }) => {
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
  const dialog = await openExpanded(page);
  await page.evaluate(() => {
    (window as unknown as { __PINDMAP_EXPANDED_GL__?: { setBearing: (d: number) => void } })
      .__PINDMAP_EXPANDED_GL__?.setBearing(90);
  });
  await page.waitForTimeout(500);
  const compass = dialog.locator('[data-testid="expanded-maplibre-compass"]');
  await expect(compass).toBeVisible({ timeout: 5_000 });
  await compass.click();
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const g = (
            window as unknown as {
              __PINDMAP_EXPANDED_GL__?: { getBearing?: () => number };
            }
          ).__PINDMAP_EXPANDED_GL__;
          return Math.abs(g?.getBearing?.() ?? 99);
        }),
      { timeout: 8_000 },
    )
    .toBeLessThan(2);
  await context.close();
});

test("tab home↔map ×10 returns to compact map", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: "ko-KR",
  });
  await suppressCoachmarks(context);
  const page = await context.newPage();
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

  for (let i = 0; i < 10; i++) {
    await gotoTab(page, i % 2 === 0 ? "home" : "map");
    await page.waitForTimeout(150);
  }
  await gotoTab(page, "map");
  await expect(page.locator(".kakaoMap.mapCompactMap")).toBeVisible({ timeout: 30_000 });
  await context.close();
});
