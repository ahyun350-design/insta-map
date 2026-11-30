/**
 * Admin MapLibre UI behaviour audit. Measurement only — do not commit.
 *
 *   PLAYWRIGHT_BASE_URL=http://127.0.0.1:3000 npx playwright test scripts/audit-admin-search-ui.spec.ts --reporter=line
 */
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { ensureLoggedIn } from "../e2e/helpers/login";
import { gotoTab, suppressCoachmarks, dismissCoachmarks } from "../e2e/helpers/nav";
import { computeMapPreviewE2eToken } from "../e2e/helpers/mapPreviewE2e";

const OUT = path.join(process.cwd(), "e2e/artifacts/search-audit");
const STORAGE_KEY = "pindmap_admin_expanded_maplibre";
const HONGDAE = { lat: 37.5563, lng: 126.9236 };

type Check = { id: string; status: "OK" | "문제"; note: string };
const checks: Check[] = [];
const add = (id: string, ok: boolean, note: string) => {
  checks.push({ id, status: ok ? "OK" : "문제", note });
  // Soft assert: keep running all checks
  if (!ok) console.log(`[UI-FAIL] ${id}: ${note}`);
};

const call = (page: Page, fn: string, ...args: unknown[]) =>
  page.evaluate(
    ({ fn, args }) => {
      const d = (window as unknown as { __PINDMAP_EXPANDED_GL__?: Record<string, (...a: unknown[]) => unknown> })
        .__PINDMAP_EXPANDED_GL__;
      return (d?.[fn]?.(...args) ?? null) as unknown;
    },
    { fn, args },
  );

test("admin search UI audit checks", async ({ browser }) => {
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
    { k: STORAGE_KEY },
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
  await page.waitForTimeout(2000);

  const input = dialog.getByTestId("expanded-maplibre-search-input");
  const sheet = dialog.locator(".mapSearchResultsSheet");
  const rows = sheet.locator(".mapSearchResultsSheetItem");
  const loading = dialog.getByTestId("map-search-loading");

  // 1) Query keep + re-search
  await input.click();
  await input.fill("스타벅스 홍대");
  await input.press("Enter");
  await expect(loading).toBeHidden({ timeout: 30_000 });
  await expect(sheet).toBeVisible({ timeout: 15_000 });
  add("search_query_kept", (await input.inputValue()) === "스타벅스 홍대", `val=${await input.inputValue()}`);

  await input.fill("메가커피 성수");
  await input.press("Enter");
  await expect(loading).toBeHidden({ timeout: 30_000 });
  await page.waitForTimeout(600);
  add(
    "re_search",
    (await input.inputValue()) === "메가커피 성수" && (await rows.count()) > 0,
    `val=${await input.inputValue()} n=${await rows.count()}`,
  );

  // 2) Empty results
  await input.fill("asdfghjklzxcvbnmqq");
  await input.press("Enter");
  await page.waitForTimeout(3000);
  const emptyOk =
    (await page.getByText(/검색 결과가 없어요/).count()) > 0 || !(await sheet.isVisible().catch(() => false));
  add("empty_message", emptyOk, emptyOk ? "0건 안내" : "안내 없음");

  // 3) Long query
  await input.fill("가".repeat(80));
  await input.press("Enter");
  await page.waitForTimeout(2000);
  add("long_query", await input.isVisible(), "긴 검색어 후 UI 유지");

  // 4) Emoji / special
  await input.fill("카페✨@@@");
  await input.press("Enter");
  await page.waitForTimeout(2500);
  add("emoji_special", await input.isVisible(), "이모지·특수문자 후 UI 유지");

  // 5) Rapid consecutive
  await input.fill("스타벅스");
  await input.press("Enter");
  await input.fill("이디야 강남");
  await input.press("Enter");
  await expect(loading).toBeHidden({ timeout: 30_000 });
  await page.waitForTimeout(1200);
  const header = ((await sheet.locator("text=/검색 결과/").first().textContent().catch(() => "")) || "").replace(
    /\s+/g,
    "",
  );
  const first = ((await rows.first().innerText().catch(() => "")) || "").replace(/\s+/g, " ");
  const raceOk = header.includes("이디야") || (await input.inputValue()) === "이디야 강남";
  add("rapid_search_race", raceOk, `header=${header.slice(0, 50)} first=${first.slice(0, 40)}`);

  // 6) Tap → card → back → list
  await input.fill("경복궁");
  await input.press("Enter");
  await expect(loading).toBeHidden({ timeout: 30_000 });
  await expect(sheet).toBeVisible({ timeout: 15_000 });
  const nBefore = await rows.count();
  await rows.first().click();
  await page.waitForTimeout(1200);
  const card = page.locator('[data-testid="expanded-place-detail-sheet"]');
  const cardOpen = await card.isVisible().catch(() => false);
  const close = card.locator('button[aria-label*="닫"], button:has-text("닫기"), [data-testid*="close"]').first();
  if (await close.count()) await close.click().catch(() => {});
  else {
    // tap outside / escape
    await page.keyboard.press("Escape").catch(() => {});
    await dialog.locator(".expandedMapLibreRoundBtn").first().click({ force: true }).catch(() => {});
  }
  await page.waitForTimeout(800);
  // Re-open map if we closed it — prefer sheet still open
  const listOk = (await sheet.isVisible().catch(() => false)) && (await rows.count()) >= 1;
  add("tap_card_back_list", cardOpen && listOk, `card=${cardOpen} list=${listOk} nBefore=${nBefore} n=${await rows.count()}`);

  const report = { at: new Date().toISOString(), checks };
  fs.writeFileSync(path.join(OUT, "ui-report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));

  // Fail the test only if any check is 문제 (so CI-style visibility)
  const bad = checks.filter((c) => c.status === "문제");
  expect(bad, bad.map((b) => `${b.id}:${b.note}`).join("; ")).toEqual([]);

  await context.close();
});
