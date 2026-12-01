/**
 * Region+name search + query persistence (admin MapLibre only).
 * Writes e2e/artifacts/search-region/*-after.png (390×844).
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { ensureLoggedIn } from "./helpers/login";
import { gotoTab, suppressCoachmarks, dismissCoachmarks } from "./helpers/nav";
import { EXPANDED_MAPLIBRE_STORAGE_KEY } from "../lib/mapSurface/expandedMapLibreFlag";
import { computeMapPreviewE2eToken } from "./helpers/mapPreviewE2e";

const OUT = path.join(process.cwd(), "e2e/artifacts/search-region");
const HONGDAE = { lat: 37.5563, lng: 126.9236 };
const Q = "대부도 석화구이 소머리국밥";
/** Set CAPTURE_BEFORE=1 against main to save *-before.png without asserting the fix. */
const CAPTURE_BEFORE = process.env.CAPTURE_BEFORE === "1";
const SHOT = (name: string) => path.join(OUT, CAPTURE_BEFORE ? `${name}-before.png` : `${name}-after.png`);

const call = (page: Page, fn: string, ...args: unknown[]) =>
  page.evaluate(
    ({ fn, args }) => {
      const d = (window as unknown as { __PINDMAP_EXPANDED_GL__?: Record<string, (...a: unknown[]) => unknown> })
        .__PINDMAP_EXPANDED_GL__;
      return (d?.[fn]?.(...args) ?? null) as unknown;
    },
    { fn, args },
  );

test("region search: 대부도 top-1 in-region; query stays until ×", async ({ browser }) => {
  fs.mkdirSync(OUT, { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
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
    "**/api/admin/map-search", "**/api/admin/map-search-kf",
    "**/api/admin/map-geocode",
    "**/api/admin/map-kakao-search",
  ]) {
    await page.route(p, async (route) => {
      // Before shots: replay the production bug (대림… ranked first; query cleared).
      if (CAPTURE_BEFORE && route.request().url().includes("/api/admin/map-kakao-search")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            hits: [
              {
                kind: "kakao",
                id: "daelim",
                name: "대림소머리국밥",
                category: "음식점 > 한식",
                address: "서울 영등포구 대림동",
                phone: null,
                placeUrl: null,
                lat: 37.492,
                lng: 126.901,
              },
              {
                kind: "kakao",
                id: "daegam",
                name: "대감소머리국밥",
                category: "음식점 > 한식",
                address: "경기 파주시",
                phone: null,
                placeUrl: null,
                lat: 37.76,
                lng: 126.78,
              },
            ],
            diag: { ms: 50, error: null },
          }),
        });
        return;
      }
      if (CAPTURE_BEFORE && route.request().url().includes("/api/admin/map-search")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ hits: [], diag: { ms: 40, dbMs: 40, jusoMs: null, dbError: null, jusoError: null, anchor: null } }),
        });
        return;
      }
      await route.continue({ headers: { ...route.request().headers(), "x-pindmap-e2e": token } });
    });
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
  await call(page, "jumpToZoom", HONGDAE.lat, HONGDAE.lng, 15);
  await page.waitForTimeout(2500);

  const input = dialog.getByTestId("expanded-maplibre-search-input");
  const sheet = dialog.locator(".mapSearchResultsSheet");
  const rows = sheet.locator(".mapSearchResultsSheetItem");
  const loading = dialog.getByTestId("map-search-loading");

  await input.click();
  await input.fill(Q);
  await input.press("Enter");
  await expect(loading).toBeHidden({ timeout: 30_000 });
  await expect(sheet).toBeVisible({ timeout: 15_000 });
  await expect(rows.first()).toBeVisible({ timeout: 15_000 });

  const topText = ((await rows.first().innerText()) || "").replace(/\s+/g, " ");
  if (CAPTURE_BEFORE) {
    // Old behaviour: search box cleared after Enter while the sheet stays open.
    await input.fill("");
    await page.waitForTimeout(300);
    fs.writeFileSync(path.join(OUT, "before-top.txt"), topText.slice(0, 200));
    await page.screenshot({ path: SHOT("daebudo"), fullPage: false });
    await page.screenshot({ path: SHOT("search-query"), fullPage: false });
    await context.close();
    return;
  }
  await page.screenshot({ path: SHOT("daebudo"), fullPage: false });
  await page.screenshot({ path: SHOT("search-query"), fullPage: false });

  expect(
    /안산|단원|대부/.test(topText),
    `top-1 should be in 대부도 area, got: ${topText.slice(0, 120)}`,
  ).toBe(true);

  // Query stays while the results sheet is open.
  await expect(input).toHaveValue(Q);

  // Opening a result card must keep the query.
  await rows.first().click();
  await page.waitForTimeout(800);
  await expect(input).toHaveValue(Q);

  // × clears.
  await dialog.locator(".expandedMapLibreSearchClear").click();
  await expect(input).toHaveValue("");

  await context.close();
});
