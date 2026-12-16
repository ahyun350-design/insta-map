/**
 * Admin SDK gate: general-user Kakao surface must not multi-load sdk.js,
 * and Kakao map load + search must work on an allowed origin.
 *
 * Local (our build): PLAYWRIGHT_BASE_URL=http://127.0.0.1:3100
 * Allowed origin (Kakao JS): PLAYWRIGHT_BASE_URL=https://pindmap.com
 */
import { test, expect } from "@playwright/test";
import { ensureLoggedIn } from "./helpers/login";
import { gotoTab, suppressCoachmarks, dismissCoachmarks, safeClick } from "./helpers/nav";

async function openKakaoMapTab(
  browser: import("@playwright/test").Browser,
): Promise<{
  context: import("@playwright/test").BrowserContext;
  page: import("@playwright/test").Page;
  sdkUrls: string[];
}> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: "ko-KR",
  });
  await suppressCoachmarks(context);
  await context.addInitScript(() => {
    (
      window as unknown as { __PINDMAP_E2E_MAP_GL_REMOTE__?: boolean | null }
    ).__PINDMAP_E2E_MAP_GL_REMOTE__ = false;
    try {
      window.localStorage.removeItem("pindmap_admin_compact_maplibre");
      window.localStorage.removeItem("pindmap_admin_expanded_maplibre");
    } catch {
      /* ignore */
    }
  });
  const page = await context.newPage();
  const sdkUrls: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("dapi.kakao.com/v2/maps/sdk.js")) {
      sdkUrls.push(req.url());
    }
  });
  await ensureLoggedIn(page);
  await dismissCoachmarks(page);
  await gotoTab(page, "map");
  const compact = page.locator(".kakaoMap.mapCompactMap");
  await expect(compact).toBeVisible({ timeout: 45_000 });
  await page.waitForTimeout(2500);
  const loading = page.locator(".mapCompactLoading");
  if (await loading.isVisible().catch(() => false)) {
    await loading.waitFor({ state: "hidden", timeout: 30_000 }).catch(() => null);
  }
  return { context, page, sdkUrls };
}

test("single sdk.js inject on Kakao surface", async ({ browser }) => {
  const { context, page, sdkUrls } = await openKakaoMapTab(browser);
  expect(await page.locator("script[data-pindmap-kakao]").count()).toBeLessThanOrEqual(1);
  expect(sdkUrls.length, `sdk.js request count=${sdkUrls.length}`).toBeLessThanOrEqual(1);
  await context.close();
});

test("Kakao map load + search", async ({ browser }) => {
  test.skip(
    /127\.0\.0\.1|localhost/.test(process.env.PLAYWRIGHT_BASE_URL || ""),
    "Kakao Maps JS domain allowlist blocks localhost — run against https://pindmap.com",
  );
  const { context, page, sdkUrls } = await openKakaoMapTab(browser);
  expect(await page.locator("script[data-pindmap-kakao]").count()).toBeLessThanOrEqual(1);
  expect(sdkUrls.length).toBeLessThanOrEqual(1);

  await expect(page.getByText("카카오맵 로딩에 실패")).toHaveCount(0);

  await safeClick(page.locator(".mapCompactTapLayer"));
  const dialog = page.locator('[aria-label="전체 지도"]');
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  await expect(dialog.locator(".kakaoMap")).toBeVisible({ timeout: 20_000 });

  const search = dialog
    .locator(
      'input[data-testid="expanded-maplibre-search-input"], input[placeholder*="검색"], input[type="search"]',
    )
    .first();
  await expect(search).toBeVisible({ timeout: 15_000 });
  await search.fill("강남역");
  await search.press("Enter");

  const sheet = page.locator(".mapSearchResultsSheet");
  const pins = dialog.locator(".kakaoMap img, img[src*='marker'], img[src*='pin']");
  await expect
    .poll(
      async () =>
        (await sheet.isVisible().catch(() => false)) || (await pins.count()) > 0,
      { timeout: 30_000 },
    )
    .toBe(true);

  await context.close();
});
