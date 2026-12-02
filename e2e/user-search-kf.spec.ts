/**
 * before/after search result screenshots (390×844).
 * Localhost cannot load Kakao Maps JS, so we use expanded MapLibre + the shared
 * MapSearchResultsSheet and inject:
 *   before ← /api/admin/map-kakao-search (legacy Kakao keyword)
 *   after  ← /api/map/search (user KF)
 *
 *   PLAYWRIGHT_BASE_URL=http://127.0.0.1:3002 npx playwright test e2e/user-search-kf.spec.ts
 *
 * Out: e2e/artifacts/user-search-kf/{slug}-before.png / -after.png
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { ensureLoggedIn } from "./helpers/login";
import { gotoTab, suppressCoachmarks, dismissCoachmarks } from "./helpers/nav";
import { EXPANDED_MAPLIBRE_STORAGE_KEY } from "../lib/mapSurface/expandedMapLibreFlag";
import { computeMapPreviewE2eToken } from "./helpers/mapPreviewE2e";
import { toSearchRow, type KakaoKeywordHit, type OurHit } from "../lib/adminMapSearch";
import { userHitsToKakaoPlaces, type UserSearchKfApiResponse } from "../lib/userSearchKf";

const OUT = path.join(process.cwd(), "e2e/artifacts/user-search-kf");
const BASE = (process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3002").replace(/\/$/, "");
const HONGDAE = { lat: 37.5563, lng: 126.9236 };
const QUERIES = ["강남역", "서울시청", "협재해수욕장", "홍대 베이커리", "여의도한강공원"] as const;

const call = (page: Page, fn: string, ...args: unknown[]) =>
  page.evaluate(
    ({ fn, args }) => {
      const d = (window as unknown as { __PINDMAP_EXPANDED_GL__?: Record<string, (...a: unknown[]) => unknown> })
        .__PINDMAP_EXPANDED_GL__;
      return (d?.[fn]?.(...args) ?? null) as unknown;
    },
    { fn, args },
  );

async function postJson<T>(route: string, body: unknown, token: string): Promise<T> {
  const res = await fetch(`${BASE}${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-pindmap-e2e": token },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${route} → ${res.status}`);
  return (await res.json()) as T;
}

async function inject(page: Page, rows: unknown[]) {
  await page.evaluate((list) => {
    const api = (window as unknown as { __PINDMAP_E2E_SEARCH__?: { inject: (p: unknown[]) => void } })
      .__PINDMAP_E2E_SEARCH__;
    if (!api?.inject) throw new Error("missing __PINDMAP_E2E_SEARCH__.inject");
    api.inject(list);
  }, rows);
}

test("user-search-kf before/after screenshots", async ({ browser }) => {
  fs.mkdirSync(OUT, { recursive: true });
  const token = computeMapPreviewE2eToken();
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
  for (const p of [
    "**/api/admin/map-place",
    "**/api/admin/map-search",
    "**/api/admin/map-search-kf",
    "**/api/admin/map-geocode",
    "**/api/admin/map-kakao-search",
    "**/api/map/search",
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
  await page.waitForTimeout(1200);
  await page.locator(".mapCompactTapLayer").click({ force: true });
  const dialog = page.locator('[aria-label="전체 지도"]');
  await expect(dialog.locator(".is-maplibre-expanded")).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => call(page, "searchPinState"), { timeout: 60_000 }).not.toBeNull();
  await call(page, "jumpToZoom", HONGDAE.lat, HONGDAE.lng, 14);
  await page.waitForTimeout(1500);

  const sheet = dialog.locator(".mapSearchResultsSheet");
  const rows = sheet.locator(".mapSearchResultsSheetItem");

  for (const q of QUERIES) {
    const body = { q, lat: HONGDAE.lat, lng: HONGDAE.lng, limit: 15 };
    const legacy = await postJson<{ hits: KakaoKeywordHit[] }>("/api/admin/map-kakao-search", body, token);
    const beforeRows = (legacy.hits ?? []).map((h) => toSearchRow(h));
    expect(beforeRows.length, `legacy hits ${q}`).toBeGreaterThan(0);
    await inject(page, beforeRows);
    await expect(sheet).toBeVisible({ timeout: 10_000 });
    await expect(rows.first()).toBeVisible({ timeout: 10_000 });
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT, `${q.replace(/\s+/g, "_")}-before.png`) });
  }

  for (const q of QUERIES) {
    const body = { q, lat: HONGDAE.lat, lng: HONGDAE.lng, limit: 15 };
    const kf = await postJson<UserSearchKfApiResponse>("/api/map/search", body, token);
    const afterRows = userHitsToKakaoPlaces((kf.hits ?? []) as OurHit[]);
    expect(afterRows.length, `kf hits ${q}`).toBeGreaterThan(0);
    await inject(page, afterRows);
    await expect(sheet).toBeVisible({ timeout: 10_000 });
    await expect(rows.first()).toBeVisible({ timeout: 10_000 });
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT, `${q.replace(/\s+/g, "_")}-after.png`) });
  }

  await context.close();
});
