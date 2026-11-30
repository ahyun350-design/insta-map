/**
 * Kakao-first search screenshots (390×844) + result→card→back restore.
 * Writes e2e/artifacts/search-kakao-first/{query}-after.png (+ before if CAPTURE_BEFORE=1).
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { ensureLoggedIn } from "./helpers/login";
import { gotoTab, suppressCoachmarks, dismissCoachmarks } from "./helpers/nav";
import { EXPANDED_MAPLIBRE_STORAGE_KEY } from "../lib/mapSurface/expandedMapLibreFlag";
import { computeMapPreviewE2eToken } from "./helpers/mapPreviewE2e";

const OUT = path.join(process.cwd(), "e2e/artifacts/search-kakao-first");
const HONGDAE = { lat: 37.5563, lng: 126.9236 };
const CAPTURE_BEFORE = process.env.CAPTURE_BEFORE === "1";

const call = (page: Page, fn: string, ...args: unknown[]) =>
  page.evaluate(
    ({ fn, args }) => {
      const d = (window as unknown as { __PINDMAP_EXPANDED_GL__?: Record<string, (...a: unknown[]) => unknown> })
        .__PINDMAP_EXPANDED_GL__;
      return (d?.[fn]?.(...args) ?? null) as unknown;
    },
    { fn, args },
  );

const QUERIES = ["홍대 베이커리", "스타벅스 강남역점", "대부도 석화구이 소머리국밥"] as const;

test("kakao-first search screenshots + list restore", async ({ browser }) => {
  fs.mkdirSync(OUT, { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: "ko-KR",
    geolocation: { latitude: HONGDAE.lat, longitude: HONGDAE.lng },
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
    ({ k }) => {
      const w = window as unknown as Record<string, unknown>;
      w.__PINDMAP_E2E_FORCE_MAPLIBRE__ = true;
      w.__PINDMAP_E2E_MAP_GL_REMOTE__ = true;
      window.localStorage.setItem(k, "1");
    },
    { k: EXPANDED_MAPLIBRE_STORAGE_KEY },
  );

  await ensureLoggedIn(page);
  await dismissCoachmarks(page);
  await gotoTab(page, "map");
  await expect(page.locator(".kakaoMap.mapCompactMap")).toBeVisible({ timeout: 45_000 });
  await page.waitForTimeout(1500);
  await page.locator(".mapCompactTapLayer").click({ force: true });
  const dialog = page.locator('[aria-label="전체 지도"]');
  await expect(dialog.locator(".is-maplibre-expanded")).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => call(page, "searchPinState"), { timeout: 60_000 }).not.toBeNull();
  await call(page, "jumpToZoom", HONGDAE.lat, HONGDAE.lng, 14);
  await page.waitForTimeout(2000);

  const input = dialog.getByTestId("expanded-maplibre-search-input");
  const sheet = dialog.locator(".mapSearchResultsSheet");
  const rows = sheet.locator(".mapSearchResultsSheetItem");
  const loading = dialog.getByTestId("map-search-loading");
  const card = page.locator('[data-testid="expanded-place-detail-sheet"]');

  for (const q of QUERIES) {
    const slug = q.replace(/\s+/g, "_");
    if (await card.isVisible().catch(() => false)) {
      await card.getByRole("button", { name: "닫기" }).click();
      await expect(card).toBeHidden({ timeout: 10_000 });
    }
    await input.click();
    await input.fill(q);
    await input.press("Enter");
    await expect(sheet).toBeVisible({ timeout: 5_000 });
    await expect(loading).toHaveCount(0, { timeout: 15_000 });
    await expect(rows.first()).toBeVisible({ timeout: 10_000 });
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.waitForTimeout(800);
    const label = CAPTURE_BEFORE ? "before" : "after";
    await page.screenshot({ path: path.join(OUT, `${slug}-${label}.png`) });
  }

  // result → card → back restores list
  await input.click();
  await input.fill("홍대 베이커리");
  await input.press("Enter");
  await expect(sheet).toBeVisible({ timeout: 5_000 });
  await expect(loading).toHaveCount(0, { timeout: 15_000 });
  await expect(rows.first()).toBeVisible();
  const nBefore = await rows.count();
  await rows.nth(Math.min(2, nBefore - 1)).click();
  await expect(card).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, `back-card-${CAPTURE_BEFORE ? "before" : "after"}.png`) });
  await card.getByRole("button", { name: "닫기" }).click();
  await expect(card).toBeHidden({ timeout: 10_000 });
  await expect(sheet).toBeVisible({ timeout: 10_000 });
  await expect(rows.first()).toBeVisible({ timeout: 10_000 });
  expect(await rows.count()).toBeGreaterThan(0);
  await page.screenshot({ path: path.join(OUT, `back-list-${CAPTURE_BEFORE ? "before" : "after"}.png`) });

  await context.close();
});
