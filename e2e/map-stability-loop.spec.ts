/**
 * Admin expanded MapLibre: search → card → directions ×30 must not lose WebGL.
 */
import { test, expect, type Page } from "@playwright/test";
import { ensureLoggedIn } from "./helpers/login";
import { gotoTab, suppressCoachmarks, dismissCoachmarks } from "./helpers/nav";
import { EXPANDED_MAPLIBRE_STORAGE_KEY } from "../lib/mapSurface/expandedMapLibreFlag";
import { computeMapPreviewE2eToken } from "./helpers/mapPreviewE2e";

type GlDebug = {
  createCount: number;
  fallbackCount: number;
  alive?: () => boolean;
};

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
  await page.waitForTimeout(1200);
  await page.locator(".mapCompactTapLayer").click({ force: true });
  const dialog = page.locator('[aria-label="전체 지도"]');
  await expect(dialog.locator(".is-maplibre-expanded")).toBeVisible({ timeout: 60_000 });
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const g = (window as unknown as { __PINDMAP_EXPANDED_GL__?: GlDebug })
            .__PINDMAP_EXPANDED_GL__;
          return g?.alive?.() ?? Boolean(g);
        }),
      { timeout: 60_000 },
    )
    .toBe(true);
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          Boolean(
            (
              window as unknown as {
                __PINDMAP_E2E_SEARCH__?: { injectAndOpen?: unknown };
              }
            ).__PINDMAP_E2E_SEARCH__?.injectAndOpen,
          ),
        ),
      { timeout: 30_000 },
    )
    .toBe(true);
  return dialog;
}

async function readGl(page: Page) {
  return page.evaluate(() => {
    const g = (window as unknown as { __PINDMAP_EXPANDED_GL__?: GlDebug }).__PINDMAP_EXPANDED_GL__;
    return {
      has: Boolean(g),
      alive: g?.alive?.() ?? false,
      createCount: g?.createCount ?? -1,
      fallbackCount: g?.fallbackCount ?? -1,
    };
  });
}

test("search→card→directions ×30: WebGL alive, 0 loss", async ({ browser }) => {
  test.setTimeout(12 * 60_000);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: "ko-KR",
    geolocation: { latitude: 37.5563, longitude: 126.9236 },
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
    "**/api/admin/map-transit",
  ]) {
    await page.route(p, (route) =>
      route.continue({ headers: { ...route.request().headers(), "x-pindmap-e2e": token } }),
    );
  }
  const dialog = await openExpanded(page);
  const base = await readGl(page);
  const card = page
    .locator('[data-testid="expanded-place-detail-sheet"]')
    .or(page.locator(".placeDetailSheetEmbedded"))
    .or(page.locator('[aria-label="장소 상세"]'));

  for (let i = 0; i < 30; i++) {
    await expect(dialog, `iter ${i}: expanded still open`).toBeVisible();
    await expect(dialog.locator(".is-maplibre-expanded"), `iter ${i}: maplibre`).toBeVisible();

    if (await card.isVisible().catch(() => false)) {
      await card.getByRole("button", { name: "닫기" }).click().catch(() => {});
      await expect(card).toBeHidden({ timeout: 5_000 }).catch(() => {});
    }

    await page.evaluate((qi) => {
      (
        window as unknown as {
          __PINDMAP_E2E_SEARCH__?: { injectAndOpen: (p: unknown[]) => void };
        }
      ).__PINDMAP_E2E_SEARCH__!.injectAndOpen([
        {
          id: `e2e-loop-${qi}`,
          place_name: qi % 2 ? "스타벅스 강남역점" : "홍대 베이커리",
          category_name: "음식점 > 카페",
          address_name: "서울",
          road_address_name: "서울",
          y: qi % 2 ? "37.4979" : "37.5563",
          x: qi % 2 ? "127.0276" : "126.9236",
        },
      ]);
    }, i);
    await expect(card, `iter ${i}: card`).toBeVisible({ timeout: 20_000 });

    const dir = card.getByRole("button", { name: /대중교통|길찾기/ }).first();
    if ((await dir.count()) > 0) {
      await dir.click().catch(() => {});
      await page.waitForTimeout(250);
      const transitClose = page
        .locator(
          '[data-testid="transit-route-panel"] button[aria-label*="닫기"], .transitRoutePanel button[aria-label*="닫기"], button[aria-label="경로 닫기"]',
        )
        .first();
      if ((await transitClose.count()) > 0) await transitClose.click().catch(() => {});
    }

    const closeBtn = card.getByRole("button", { name: "닫기" }).first();
    if ((await closeBtn.count()) > 0 && (await closeBtn.isVisible().catch(() => false))) {
      await closeBtn.click().catch(() => {});
    }
    await expect(card).toBeHidden({ timeout: 10_000 }).catch(() => {});
    await expect(dialog.locator(".is-maplibre-expanded")).toBeVisible({ timeout: 5_000 });

    const gl = await readGl(page);
    expect(gl.has, `iter ${i}: debug object`).toBe(true);
    expect(gl.alive, `iter ${i}: map adapter alive`).toBe(true);
    expect(gl.fallbackCount, `iter ${i}: no fallback`).toBe(0);
  }

  const end = await readGl(page);
  expect(end.alive).toBe(true);
  expect(end.fallbackCount).toBe(0);
  expect(end.createCount).toBeLessThanOrEqual(base.createCount + 1);
  await context.close();
});
