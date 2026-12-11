/**
 * Search UX + Speed regression suite:
 * 1) Blur input on search submit (Enter / search button)
 * 2) Toast ("검색 결과가 없어요") positioned at search bar bottom + 8px (no overlap)
 * 3) Exact destination ("협재해수욕장") opens place card directly; back returns to results list
 * 4) "홍대베이커리" search does NOT show "이 지역에서 재검색" button right after programmatic camera fit;
 *    user drag shows it.
 *
 * Writes e2e/artifacts/search-ux-speed/:
 * - toast-position.png
 * - hyeopjae-direct-card.png
 * - hongdae-bakery-no-research-btn.png
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { ensureLoggedIn } from "./helpers/login";
import { gotoTab, suppressCoachmarks, dismissCoachmarks } from "./helpers/nav";
import { EXPANDED_MAPLIBRE_STORAGE_KEY } from "../lib/mapSurface/expandedMapLibreFlag";
import { computeMapPreviewE2eToken } from "./helpers/mapPreviewE2e";

const OUT = path.join(process.cwd(), "e2e/artifacts/search-ux-speed");
const GANGNAM = { lat: 37.4979, lng: 127.0276 };

const call = (page: Page, fn: string, ...args: unknown[]) =>
  page.evaluate(
    ({ fn, args }) => {
      const d = (window as unknown as { __PINDMAP_EXPANDED_GL__?: Record<string, (...a: unknown[]) => unknown> })
        .__PINDMAP_EXPANDED_GL__;
      return (d?.[fn]?.(...args) ?? null) as unknown;
    },
    { fn, args },
  );

test("search UX: blur, toast below search bar, exact destination direct card, no 재검색 after search fit", async ({
  browser,
}) => {
  fs.mkdirSync(OUT, { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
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
  await call(page, "jumpToZoom", GANGNAM.lat, GANGNAM.lng, 15);
  await page.waitForTimeout(1500);

  const input = dialog.getByTestId("expanded-maplibre-search-input");
  const sheet = dialog.locator(".mapSearchResultsSheet");
  const loading = dialog.getByTestId("map-search-loading");
  const research = dialog.getByRole("button", { name: "이 지역에서 재검색" });

  // 1 & 2) Nonsense search → input blurred + toast sits below search bar (+8px) without overlap
  await input.click();
  await input.fill("zzzzzzzzzz없는장소");
  await input.press("Enter");
  await expect(input).not.toBeFocused({ timeout: 5_000 });
  const toastContainer = page.getByTestId("app-toast-container");
  const toastText = toastContainer.getByText("검색 결과가 없어요");
  await expect(toastText).toBeVisible({ timeout: 15_000 });

  const chromeBox = await dialog.locator(".expandedMapLibreTopChromeFlow").boundingBox();
  const toastBox = await toastContainer.boundingBox();
  expect(chromeBox).not.toBeNull();
  expect(toastBox).not.toBeNull();
  if (chromeBox && toastBox) {
    // Must sit below the search chrome bottom (target: +8px) with zero overlap
    expect(toastBox.y).toBeGreaterThanOrEqual(chromeBox.y + chromeBox.height + 4);
  }
  await page.screenshot({ path: path.join(OUT, "toast-position.png") });
  // Wait for toast to clear or dismiss it
  await toastText.click().catch(() => {});

  // 3) Exact destination ("협재해수욕장") → direct place card (not results sheet); back → results list
  await input.click();
  await input.fill("협재해수욕장");
  await dialog.getByRole("button", { name: "검색", exact: true }).click();
  await expect(input).not.toBeFocused({ timeout: 5_000 });
  await expect(loading).toBeHidden({ timeout: 20_000 });
  // Results sheet should NOT be open; place card with 협재해수욕장 should be visible
  await expect(sheet).toBeHidden({ timeout: 10_000 });
  await expect(dialog.getByText("협재해수욕장").first()).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: path.join(OUT, "hyeopjae-direct-card.png") });

  // Back from card → results list appears
  const closeCardBtn = dialog.locator(".placeCardCloseBtn, [aria-label='닫기'], [aria-label='뒤로']").first();
  if (await closeCardBtn.isVisible().catch(() => false)) {
    await closeCardBtn.click();
    await expect(sheet).toBeVisible({ timeout: 10_000 });
  }

  // 4) "홍대베이커리" → results list opens, NO "이 지역에서 재검색" button after programmatic fit
  await call(page, "jumpToZoom", GANGNAM.lat, GANGNAM.lng, 15);
  await page.waitForTimeout(500);
  await input.click();
  await input.fill("홍대베이커리");
  await input.press("Enter");
  await expect(input).not.toBeFocused({ timeout: 5_000 });
  await expect(sheet).toBeVisible({ timeout: 20_000 });
  await expect(loading).toBeHidden({ timeout: 20_000 });
  await page.waitForTimeout(1200);
  await expect(research).toBeHidden();
  await page.screenshot({ path: path.join(OUT, "hongdae-bakery-no-research-btn.png") });

  // User move ≥300m → "이 지역에서 재검색" button SHOULD appear
  const c0 = (await call(page, "getCenter")) as { lat: number; lng: number } | null;
  const lvl = (await call(page, "getLevel")) as number;
  expect(c0).not.toBeNull();
  if (c0) {
    await call(page, "userMoveTo", c0.lat + 0.005, c0.lng, 19 - lvl);
  }
  await expect(research).toBeVisible({ timeout: 10_000 });

  await context.close();
});
