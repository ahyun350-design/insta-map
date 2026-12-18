/**
 * Admin MapLibre search pin polish:
 * - fit padding + inward label flip; all fit pins fully in viewport
 * - label overlap hide (selected/#1 keep)
 * - collapsible attribution: default collapsed ⓘ above sheet
 *
 * Artifacts: e2e/artifacts/search-pin-polish/
 *   hongdae-bakery-before.png, hongdae-bakery.png, coex.png, list-tap.png
 */
import { test, expect, type Page, type Locator } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { ensureLoggedIn } from "./helpers/login";
import { gotoTab, suppressCoachmarks, dismissCoachmarks } from "./helpers/nav";
import { EXPANDED_MAPLIBRE_STORAGE_KEY } from "../lib/mapSurface/expandedMapLibreFlag";
import { computeMapPreviewE2eToken } from "./helpers/mapPreviewE2e";
import {
  SEARCH_FIT_EDGE_MARGIN_PX,
  SEARCH_FIT_ICON_H,
  SEARCH_FIT_ICON_HALF_W,
} from "../lib/mapSurface/searchFitViewport";

const OUT = path.join(process.cwd(), "e2e/artifacts/search-pin-polish");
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
  await page.waitForTimeout(900);
  return sheet;
}

/** Every rendered fit pin tip leaves room for the full icon + 16px. */
async function expectFitPinsInViewport(page: Page, dialog: Locator) {
  const canvas = dialog.locator(".maplibregl-canvas").first();
  const sheet = dialog.locator(".mapSearchResultsSheet");
  const cBox = await canvas.boundingBox();
  const sBox = (await sheet.isVisible().catch(() => false)) ? await sheet.boundingBox() : null;
  expect(cBox).toBeTruthy();
  const bottomInset = sBox && cBox ? Math.max(0, cBox.y + cBox.height - sBox.y) : 0;
  const left = SEARCH_FIT_ICON_HALF_W + SEARCH_FIT_EDGE_MARGIN_PX;
  const right = cBox!.width - (SEARCH_FIT_ICON_HALF_W + SEARCH_FIT_EDGE_MARGIN_PX);
  const top = SEARCH_FIT_ICON_H + SEARCH_FIT_EDGE_MARGIN_PX;
  const bottom = cBox!.height - Math.max(bottomInset, SEARCH_FIT_EDGE_MARGIN_PX);
  const pins = await pinPoints(page);
  expect(pins.length, "at least one fit pin on the map").toBeGreaterThan(0);
  for (const p of pins) {
    expect(p.x, `pin ${p.id} x in viewport`).toBeGreaterThanOrEqual(left);
    expect(p.x, `pin ${p.id} x in viewport`).toBeLessThanOrEqual(right);
    expect(p.y, `pin ${p.id} y in viewport`).toBeGreaterThanOrEqual(top);
    expect(p.y, `pin ${p.id} y in viewport`).toBeLessThanOrEqual(bottom);
  }
}

async function expectAttribCollapsed(dialog: Locator) {
  const wrap = dialog.getByTestId("maplibre-attrib-wrap");
  const toggle = dialog.getByTestId("maplibre-attrib-toggle");
  const credit = dialog.getByTestId("maplibre-corner-attribution");
  await expect(toggle).toBeVisible({ timeout: 5_000 });
  await expect(wrap).toHaveClass(/is-collapsed/);
  await expect(credit).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
}

test("search-pin-polish: fit pins in view, collapsed attrib, overlap polish", async ({ browser }) => {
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

  await jump(page, HONGDAE.lat, HONGDAE.lng, 15);
  await expectAttribCollapsed(dialog);
  await page.screenshot({ path: path.join(OUT, "hongdae-bakery-before.png") });

  const sheet = await runSearch(dialog, page, "홍대베이커리");
  await expect.poll(() => pinCount(page), { timeout: 12_000 }).toBeGreaterThan(0);
  await expectFitPinsInViewport(page, dialog);
  await expectAttribCollapsed(dialog);

  // Expand once to prove license, then collapse again before photos.
  const toggle = dialog.getByTestId("maplibre-attrib-toggle");
  const credit = dialog.getByTestId("maplibre-corner-attribution");
  await toggle.click();
  await expect(credit).toBeVisible();
  await expect(credit).toContainText(/OpenMapTiles|OpenStreetMap/);
  await toggle.click();
  await expectAttribCollapsed(dialog);

  const sheetBox = await sheet.boundingBox();
  const toggleBox = await toggle.boundingBox();
  expect(sheetBox).toBeTruthy();
  expect(toggleBox).toBeTruthy();
  expect(toggleBox!.y + toggleBox!.height, "ⓘ sits above the results sheet").toBeLessThanOrEqual(
    sheetBox!.y + 4,
  );
  expect(toggleBox!.x, "ⓘ on the right half").toBeGreaterThan(390 * 0.45);

  await page.screenshot({ path: path.join(OUT, "hongdae-bakery.png") });

  await jump(page, COEX.lat, COEX.lng, 14);
  await runSearch(dialog, page, "코엑스");
  await expectFitPinsInViewport(page, dialog);
  await expectAttribCollapsed(dialog);
  await page.screenshot({ path: path.join(OUT, "coex.png") });

  await jump(page, HONGDAE.lat, HONGDAE.lng, 14);
  const sheet2 = await runSearch(dialog, page, "홍대베이커리");
  await expectFitPinsInViewport(page, dialog);
  await expectAttribCollapsed(dialog);
  const rows = sheet2.locator(".mapSearchResultsSheetItem");
  await expect(rows.nth(2)).toBeVisible({ timeout: 10_000 });
  await rows.nth(2).click();
  await expect(rows.nth(2)).toHaveClass(/is-highlighted/, { timeout: 5_000 });
  await expect.poll(() => selectedPin(page), { timeout: 5_000 }).not.toBeNull();
  await page.waitForTimeout(400);
  await expectAttribCollapsed(dialog);
  await page.screenshot({ path: path.join(OUT, "list-tap.png") });

  await context.close();
});
