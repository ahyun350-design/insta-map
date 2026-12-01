/**
 * Expanded MapLibre hard failures must remount Kakao in-place (never blank).
 * Covers: webgl_unsupported, tile_timeout, style_timeout.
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
            (window as unknown as { __PINDMAP_EXPANDED_GL__?: { triggerFallback?: unknown } })
              .__PINDMAP_EXPANDED_GL__?.triggerFallback,
          ),
        ),
      { timeout: 60_000 },
    )
    .toBe(true);
  return dialog;
}

async function assertSlotNotBlank(page: Page, dialog: ReturnType<Page["locator"]>, label: string) {
  await expect
    .poll(
      async () => {
        const snap = await page.evaluate(() => {
          const stage = document.querySelector(".expandedMapLibreStage") as HTMLElement | null;
          const mapEl = document.querySelector('[aria-label="전체 지도"] .kakaoMap') as HTMLElement | null;
          const placeholder = document.querySelector(
            '[data-testid="expanded-map-boot-placeholder"]',
          );
          const fill = document.querySelector('[data-testid="expanded-map-fallback-fill"]');
          const canvas = mapEl?.querySelector("canvas");
          const kids = mapEl ? mapEl.childElementCount : 0;
          return {
            hasPlaceholder: Boolean(placeholder),
            hasFill: Boolean(fill),
            hasCanvas: Boolean(canvas),
            childCount: kids,
            mapH: mapEl?.clientHeight ?? 0,
            stageH: stage?.clientHeight ?? 0,
            dialogOpen: Boolean(document.querySelector('[aria-label="전체 지도"]')),
          };
        });
        if (!snap.dialogOpen) return `closed:${JSON.stringify(snap)}`;
        if (snap.mapH < 40 || snap.stageH < 40) return `tiny:${JSON.stringify(snap)}`;
        if (snap.hasPlaceholder || snap.hasFill || snap.hasCanvas || snap.childCount > 0) {
          return "ok";
        }
        return `blank:${JSON.stringify(snap)}`;
      },
      { timeout: 25_000, intervals: [200, 400, 800] },
    )
    .toBe("ok");
  // After settle: placeholder, paper fill, Kakao/MapLibre children, or canvas.
  const finalOk = await page.evaluate(() => {
    const dialogEl = document.querySelector('[aria-label="전체 지도"]');
    if (!dialogEl) return false;
    if (dialogEl.querySelector('[data-testid="expanded-map-boot-placeholder"]')) return true;
    if (dialogEl.querySelector('[data-testid="expanded-map-fallback-fill"]')) return true;
    const mapEl = dialogEl.querySelector(".kakaoMap");
    if (!mapEl) return false;
    return mapEl.childElementCount > 0 || Boolean(mapEl.querySelector("canvas"));
  });
  expect(finalOk, label).toBe(true);
}

for (const reason of ["webgl_unsupported", "tile_timeout", "style_timeout"] as const) {
  test(`expanded failure ${reason} → Kakao/placeholder fills slot`, async ({ browser }) => {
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
    await page.evaluate((r) => {
      (
        window as unknown as {
          __PINDMAP_EXPANDED_GL__?: { triggerFallback?: (x: string) => void };
        }
      ).__PINDMAP_EXPANDED_GL__?.triggerFallback?.(r);
    }, reason);
    await assertSlotNotBlank(page, dialog, reason);
    // MapLibre class must clear once Kakao/fill path takes over (or never reappear).
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const ml = document.querySelector('[aria-label="전체 지도"] .is-maplibre-expanded');
            const fill = document.querySelector(
              '[data-testid="expanded-map-boot-placeholder"], [data-testid="expanded-map-fallback-fill"], [aria-label="전체 지도"] .kakaoMap canvas, [aria-label="전체 지도"] .kakaoMap > *',
            );
            return { ml: Boolean(ml), filled: Boolean(fill) };
          }),
        { timeout: 20_000 },
      )
      .toMatchObject({ ml: false, filled: true });
    await context.close();
  });
}
