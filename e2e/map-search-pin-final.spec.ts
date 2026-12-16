/**
 * Admin MapLibre: Design A search pins + camera fit + basemap keep.
 * Captures e2e/artifacts/search-pin-final/:
 *   hongdae-bakery-before.png, hongdae-bakery.png (after),
 *   coex.png, list-tap-3.png, (+ pin-tap-list / search-pill)
 */
import { test, expect, type Page, type Locator } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { ensureLoggedIn } from "./helpers/login";
import { gotoTab, suppressCoachmarks, dismissCoachmarks } from "./helpers/nav";
import { EXPANDED_MAPLIBRE_STORAGE_KEY } from "../lib/mapSurface/expandedMapLibreFlag";
import { computeMapPreviewE2eToken } from "./helpers/mapPreviewE2e";

const OUT = path.join(process.cwd(), "e2e/artifacts/search-pin-final");
const HONGDAE = { lat: 37.5563, lng: 126.9236 };
const COEX = { lat: 37.5126, lng: 127.059 };

type PinPt = { id: string; x: number; y: number };

const pinPoints = (page: Page) =>
  page.evaluate(() => {
    const d = (window as unknown as {
      __PINDMAP_EXPANDED_GL__?: { searchPinPoints?: () => PinPt[] };
    }).__PINDMAP_EXPANDED_GL__;
    return d?.searchPinPoints?.() ?? [];
  });

const pinCount = async (page: Page) => (await pinPoints(page)).length;

const selectedPin = (page: Page) =>
  page.evaluate(() => {
    const d = (window as unknown as {
      __PINDMAP_EXPANDED_GL__?: { getSelectedSearchPin?: () => string | null };
    }).__PINDMAP_EXPANDED_GL__;
    return d?.getSelectedSearchPin?.() ?? null;
  });

const mapZoom = (page: Page) =>
  page.evaluate(() => {
    const d = (window as unknown as {
      __PINDMAP_EXPANDED_GL__?: { getZoom?: () => number };
    }).__PINDMAP_EXPANDED_GL__;
    return d?.getZoom?.() ?? 0;
  });

/** Pins whose tip sits in the visible map band above the results sheet. */
async function visibleSearchPinCount(page: Page, dialog: Locator): Promise<number> {
  const canvas = dialog.locator(".maplibregl-canvas").first();
  const sheet = dialog.locator(".mapSearchResultsSheet");
  const cBox = await canvas.boundingBox();
  const sBox = (await sheet.isVisible().catch(() => false))
    ? await sheet.boundingBox()
    : null;
  if (!cBox) return 0;
  const top = 0;
  const bottom = sBox ? Math.max(0, sBox.y - cBox.y) : cBox.height;
  const left = 0;
  const right = cBox.width;
  const pins = await pinPoints(page);
  return pins.filter((p) => p.x >= left && p.x <= right && p.y >= top && p.y <= bottom).length;
}

async function openExpanded(page: Page) {
  await gotoTab(page, "map");
  await expect(page.locator(".kakaoMap.mapCompactMap")).toBeVisible({ timeout: 45_000 });
  await page.waitForTimeout(1200);
  await page.locator(".mapCompactTapLayer").click({ force: true });
  const dialog = page.locator('[aria-label="전체 지도"]');
  await expect(dialog.locator(".is-maplibre-expanded")).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => pinCount(page).then(() => true), { timeout: 60_000 }).toBe(true);
  return dialog;
}

async function jump(page: Page, lat: number, lng: number, zoom: number) {
  await page.evaluate(
    ({ lat: a, lng: b, zoom: z }) => {
      (window as unknown as { __PINDMAP_EXPANDED_GL__?: { jumpToZoom?: (x: number, y: number, zz: number) => void } })
        .__PINDMAP_EXPANDED_GL__?.jumpToZoom?.(a, b, z);
    },
    { lat, lng, zoom },
  );
  await page.waitForTimeout(1600);
}

async function runSearch(dialog: Locator, page: Page, query: string) {
  const input = dialog.getByTestId("expanded-maplibre-search-input");
  const clearBtn = dialog.getByRole("button", { name: "검색 지우기" });
  if (await clearBtn.isVisible().catch(() => false)) await clearBtn.click();
  await input.click();
  await input.fill(query);
  await input.press("Enter");
  const sheet = dialog.locator(".mapSearchResultsSheet");
  const row = sheet.locator(".mapSearchResultsSheetItem").first();
  const detail = page.getByRole("dialog", { name: "장소 정보" });
  await expect(row.or(detail).first()).toBeVisible({ timeout: 20_000 });
  if (await detail.isVisible().catch(() => false)) {
    await detail.getByRole("button", { name: "닫기" }).click();
    await expect(sheet).toBeVisible({ timeout: 10_000 });
  }
  await expect.poll(() => pinCount(page), { timeout: 12_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(700);
  return sheet;
}

test("search-pin-final: Design A pins, list↔pin, opaque search pill", async ({ browser }) => {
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
    "**/api/admin/map-search",
    "**/api/admin/map-search-kf",
    "**/api/admin/map-geocode",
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
  const dialog = await openExpanded(page);

  // Same Hongdae viewport: before / after search (buildings + labels proof)
  await jump(page, HONGDAE.lat, HONGDAE.lng, 15);
  await page.screenshot({ path: path.join(OUT, "hongdae-bakery-before.png") });

  await runSearch(dialog, page, "홍대베이커리");
  const resultCount = await dialog.locator(".mapSearchResultsSheetItem").count();
  const pinsTotal = await pinCount(page);
  const visible = await visibleSearchPinCount(page, dialog);
  const zoomAfter = await mapZoom(page);
  const need = Math.min(5, Math.min(resultCount, pinsTotal));
  expect(visible, `visible pins after Enter ≥ min(5, results); zoom=${zoomAfter}`).toBeGreaterThanOrEqual(
    need,
  );
  // map-instant zoom≥14: neighborhood fit of ≥5 Hongdae bakeries should stay ≥14 with maxZoom 16.
  // If this fails, report — do not lower the baseline.
  expect(zoomAfter, "search fit should not undercut map-instant zoom≥14").toBeGreaterThanOrEqual(14);
  await page.screenshot({ path: path.join(OUT, "hongdae-bakery.png") });

  // 코엑스
  await jump(page, COEX.lat, COEX.lng, 14);
  await runSearch(dialog, page, "코엑스");
  await page.screenshot({ path: path.join(OUT, "coex.png") });

  // 목록 3번 탭
  await jump(page, HONGDAE.lat, HONGDAE.lng, 14);
  const sheet = await runSearch(dialog, page, "홍대베이커리");
  const rows = sheet.locator(".mapSearchResultsSheetItem");
  await expect(rows.nth(2)).toBeVisible({ timeout: 10_000 });
  await rows.nth(2).click();
  await expect(rows.nth(2)).toHaveClass(/is-highlighted/, { timeout: 5_000 });
  await expect.poll(() => selectedPin(page), { timeout: 5_000 }).not.toBeNull();
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, "list-tap-3.png") });

  // 핀 탭 → 목록
  const pins = await pinPoints(page);
  expect(pins.length).toBeGreaterThan(0);
  const current = await selectedPin(page);
  const clickPin = pins.find((p) => p.id !== current) ?? pins[0]!;
  const canvas = dialog.locator(".maplibregl-canvas").first();
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  await page.mouse.click(box!.x + clickPin.x, box!.y + clickPin.y);
  await expect.poll(() => selectedPin(page), { timeout: 5_000 }).toBe(clickPin.id);
  await expect(sheet.locator(".mapSearchResultsSheetItem.is-highlighted")).toBeVisible({
    timeout: 5_000,
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, "pin-tap-list.png") });

  const pill = dialog.locator(".expandedMapLibreSearchPill");
  await expect(pill).toBeVisible();
  const pillBox = await pill.boundingBox();
  expect(pillBox).toBeTruthy();
  await page.screenshot({
    path: path.join(OUT, "search-pill.png"),
    clip: {
      x: Math.max(0, pillBox!.x - 8),
      y: Math.max(0, pillBox!.y - 8),
      width: Math.min(390, pillBox!.width + 16),
      height: Math.min(120, pillBox!.height + 16),
    },
  });
  const bg = await pill.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg).toMatch(/rgb\(\s*255,\s*255,\s*255\s*\)|#fff/i);

  await context.close();
});
