/**
 * Launch audit C: environment / interaction checks with screenshots.
 *
 *   PLAYWRIGHT_BASE_URL=http://127.0.0.1:3000 npx tsx scripts/launch-audit-env.mts
 *
 * Out: scripts/localdata/out/launch_audit_YYYYMMDD/C/
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { chromium, devices, type Browser, type BrowserContext, type Page } from "@playwright/test";

const ROOT = process.cwd();
const BASE = (process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const DAY = process.env.AUDIT_DAY || new Date().toISOString().slice(0, 10).replace(/-/g, "");
const OUT = path.join(ROOT, "scripts/localdata/out", `launch_audit_${DAY}`, "C");
fs.mkdirSync(OUT, { recursive: true });

const env: Record<string, string> = {};
for (const line of fs.readFileSync(path.join(ROOT, ".env.local"), "utf8").split("\n")) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
  if (m) env[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
}
const raw = (env.EXTRACT_INTERNAL_SECRET || env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
const token = createHash("sha256").update(`pindmap-map-preview-e2e:v1:${raw}`).digest("hex").slice(0, 32);
const EXPANDED_KEY = "pindmap_admin_expanded_maplibre";

type Check = { id: string; status: "OK" | "문제"; note: string; shot: string };
const checks: Check[] = [];
const add = (id: string, ok: boolean, note: string, shot = "") =>
  checks.push({ id, status: ok ? "OK" : "문제", note, shot });

async function openExpanded(page: Page) {
  for (const p of [
    "**/api/admin/map-place",
    "**/api/admin/map-search",
    "**/api/admin/map-search-kf",
    "**/api/admin/map-geocode",
    "**/api/admin/map-kakao-search",
    "**/api/admin/map-transit",
    "**/api/directions**",
  ]) {
    await page.route(p, (route) =>
      route.continue({ headers: { ...route.request().headers(), "x-pindmap-e2e": token } }),
    );
  }
  const { loadEnvLocal } = await import("../e2e/helpers/env");
  loadEnvLocal();
  const { ensureLoggedIn } = await import("../e2e/helpers/login");
  const { gotoTab, dismissCoachmarks, suppressCoachmarks } = await import("../e2e/helpers/nav");
  await suppressCoachmarks(page.context());
  await ensureLoggedIn(page);
  await dismissCoachmarks(page);
  await gotoTab(page, "map");
  await page.locator(".kakaoMap.mapCompactMap").waitFor({ timeout: 45_000 });
  await page.waitForTimeout(1000);
  await page.locator(".mapCompactTapLayer").click({ force: true });
  const dialog = page.locator('[aria-label="전체 지도"]');
  await dialog.locator(".is-maplibre-expanded").waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  return dialog;
}

async function makeContext(
  browser: Browser,
  opts: {
    width: number;
    height: number;
    colorScheme?: "light" | "dark";
    permissions?: string[];
  },
): Promise<BrowserContext> {
  const context = await browser.newContext({
    ...devices["iPhone 13"],
    viewport: { width: opts.width, height: opts.height },
    deviceScaleFactor: 2,
    locale: "ko-KR",
    colorScheme: opts.colorScheme ?? "light",
    geolocation: { latitude: 37.5563, longitude: 126.9236 },
    permissions: opts.permissions ?? ["geolocation"],
    baseURL: BASE,
  });
  await context.addInitScript(
    ({ k }) => {
      (window as any).__PINDMAP_E2E_FORCE_MAPLIBRE__ = true;
      (window as any).__PINDMAP_E2E_MAP_GL_REMOTE__ = true;
      window.localStorage.setItem(k, "1");
      window.localStorage.setItem("pindmap_coachmarks_done_v1", "1");
    },
    { k: EXPANDED_KEY },
  );
  return context;
}

async function main() {
  const browser = await chromium.launch({ headless: true });

  // --- Slow 3G ---
  {
    const ctx = await makeContext(browser, { width: 390, height: 844 });
    const page = await ctx.newPage();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 400,
      downloadThroughput: (500 * 1024) / 8,
      uploadThroughput: (500 * 1024) / 8,
      connectionType: "cellular3g",
    });
    try {
      const dialog = await openExpanded(page);
      // Something must show within 10s: placeholder or canvas.
      const mapOk = await Promise.race([
        dialog.getByTestId("expanded-map-boot-placeholder").waitFor({ state: "visible", timeout: 10_000 }).then(() => true),
        dialog.locator(".is-maplibre-expanded canvas, canvas.maplibregl-canvas, .kakaoMap canvas").first().waitFor({ state: "visible", timeout: 10_000 }).then(() => true),
      ]).catch(() => false);
      await page.waitForTimeout(500);
      const shot = "slow3g.png";
      await page.screenshot({ path: path.join(OUT, shot), fullPage: false });
      add("network_slow3g", mapOk, mapOk ? "placeholder/canvas visible under Slow 3G ≤10s" : "map missing >10s", shot);
    } catch (e) {
      add("network_slow3g", false, String(e).slice(0, 180), "");
    }
    await ctx.close();
  }

  // --- Offline / disconnect ---
  {
    const ctx = await makeContext(browser, { width: 390, height: 844 });
    const page = await ctx.newPage();
    try {
      const dialog = await openExpanded(page);
      await page.context().setOffline(true);
      await page.waitForTimeout(2000);
      // try a search while offline
      const input = dialog.getByTestId("expanded-maplibre-search-input");
      await input.fill("강남역");
      await input.press("Enter");
      await page.waitForTimeout(2000);
      const shot = "offline.png";
      await page.screenshot({ path: path.join(OUT, shot), fullPage: false });
      const stillThere = await dialog.locator(".is-maplibre-expanded").isVisible();
      add("network_offline", stillThere, stillThere ? "UI survives offline" : "UI lost", shot);
    } catch (e) {
      add("network_offline", false, String(e).slice(0, 180), "");
    }
    await ctx.close();
  }

  // --- Small / large phone ---
  for (const [id, w, h] of [
    ["phone_small", 320, 568],
    ["phone_large", 430, 932],
  ] as const) {
    const ctx = await makeContext(browser, { width: w, height: h });
    const page = await ctx.newPage();
    try {
      const dialog = await openExpanded(page);
      const shot = `${id}.png`;
      await page.screenshot({ path: path.join(OUT, shot), fullPage: false });
      const input = dialog.getByTestId("expanded-maplibre-search-input");
      const ok = await input.isVisible();
      add(id, ok, `${w}x${h} search visible=${ok}`, shot);
    } catch (e) {
      add(id, false, String(e).slice(0, 180), "");
    }
    await ctx.close();
  }

  // --- Text 150% ---
  {
    const ctx = await makeContext(browser, { width: 390, height: 844 });
    await ctx.addInitScript(() => {
      document.documentElement.style.fontSize = "150%";
    });
    const page = await ctx.newPage();
    try {
      const dialog = await openExpanded(page);
      await page.addStyleTag({ content: "html { font-size: 150% !important; }" });
      await page.waitForTimeout(500);
      const shot = "text_150.png";
      await page.screenshot({ path: path.join(OUT, shot), fullPage: false });
      const input = dialog.getByTestId("expanded-maplibre-search-input");
      const box = await input.boundingBox();
      const ok = !!box && box.width > 0 && box.y >= 0 && box.y < 844;
      add("text_150", ok, `input box=${JSON.stringify(box)}`, shot);
    } catch (e) {
      add("text_150", false, String(e).slice(0, 180), "");
    }
    await ctx.close();
  }

  // --- Dark mode ---
  {
    const ctx = await makeContext(browser, { width: 390, height: 844, colorScheme: "dark" });
    const page = await ctx.newPage();
    try {
      const dialog = await openExpanded(page);
      const shot = "dark_mode.png";
      await page.screenshot({ path: path.join(OUT, shot), fullPage: false });
      const ok = await dialog.locator(".is-maplibre-expanded").isVisible();
      add("dark_mode", ok, "dark colorScheme map visible", shot);
    } catch (e) {
      add("dark_mode", false, String(e).slice(0, 180), "");
    }
    await ctx.close();
  }

  // --- Pinch zoom 20x, rotate north, search loop, geoloc deny, bg, tab switch ---
  {
    const ctx = await makeContext(browser, { width: 390, height: 844 });
    const page = await ctx.newPage();
    try {
      const dialog = await openExpanded(page);
      await page.evaluate(() => {
        (window as any).__PINDMAP_EXPANDED_GL__?.jumpToZoom?.(37.5563, 126.9236, 14);
      });
      await page.waitForTimeout(800);

      // Pinch zoom 20 times via camera API (WebGL-safe)
      let pinchOk = true;
      for (let i = 0; i < 20; i++) {
        const z = 12 + (i % 6);
        await page.evaluate((zz) => {
          const g = (window as any).__PINDMAP_EXPANDED_GL__;
          g?.jumpToZoom?.(37.5563, 126.9236, zz);
        }, z);
        await page.waitForTimeout(80);
      }
      const afterPinch = await page.evaluate(() => {
        const g = (window as any).__PINDMAP_EXPANDED_GL__;
        return { has: !!g, lost: !!(window as any).__PINDMAP_WEBGL_LOST__ };
      });
      pinchOk = afterPinch.has && !afterPinch.lost;
      const pinchShot = "pinch_zoom20.png";
      await page.screenshot({ path: path.join(OUT, pinchShot), fullPage: false });
      add("pinch_zoom_20", pinchOk, JSON.stringify(afterPinch), pinchShot);

      // Rotate then north (debug API: setBearing / getBearing / resetNorth — not getMap)
      await page.evaluate(() => {
        const g = (window as any).__PINDMAP_EXPANDED_GL__;
        g?.setBearing?.(90);
      });
      await page.waitForTimeout(400);
      const compass = dialog.locator('[data-testid="expanded-maplibre-compass"], .expandedMapLibreCompassBtn, button[aria-label*="북쪽"], button[aria-label*="north"]').first();
      if (await compass.count()) {
        await compass.click().catch(() => {});
      } else {
        await page.evaluate(() => {
          const g = (window as any).__PINDMAP_EXPANDED_GL__;
          g?.resetNorth?.(0) ?? g?.setBearing?.(0);
        });
      }
      await page.waitForTimeout(500);
      const bearing = await page.evaluate(() => {
        const g = (window as any).__PINDMAP_EXPANDED_GL__;
        return typeof g?.getBearing === "function" ? Math.abs(g.getBearing()) : -1;
      });
      const northShot = "rotate_north.png";
      await page.screenshot({ path: path.join(OUT, northShot), fullPage: false });
      add("rotate_north", bearing >= 0 && bearing < 2, `bearing=${bearing}`, northShot);

      // Search → card → directions → back ×10 + WebGL check
      const input = dialog.getByTestId("expanded-maplibre-search-input");
      let loopOk = true;
      let lastNote = "";
      for (let i = 0; i < 10; i++) {
        await input.fill(i % 2 ? "스타벅스 강남역점" : "홍대 베이커리");
        await input.press("Enter");
        await page.getByTestId("map-search-loading").waitFor({ state: "hidden", timeout: 25_000 }).catch(() => {});
        const row = dialog.locator(".mapSearchResultsSheetItem").first();
        if (await row.count()) {
          await row.click().catch(() => {});
          await page.waitForTimeout(600);
          const card = page.locator('[data-testid="expanded-place-detail-sheet"]');
          const dir = card.getByRole("button", { name: /길찾기|대중교통|도보|자동차/ }).first();
          if (await dir.count()) await dir.click().catch(() => {});
          await page.waitForTimeout(500);
          const back = card.getByRole("button", { name: "닫기" });
          if (await back.count()) await back.click().catch(() => {});
          // Do not Escape — it can dismiss the whole expanded map.
        }
        const gl = await page.evaluate(() => {
          const g = (window as any).__PINDMAP_EXPANDED_GL__;
          return { has: !!g, alive: typeof g?.alive === "function" ? g.alive() : !!g };
        });
        if (!gl.has || !gl.alive) {
          loopOk = false;
          lastNote = `webgl lost at iter ${i}`;
          break;
        }
        lastNote = `iters=${i + 1}`;
      }
      const loopShot = "search_card_loop10.png";
      await page.screenshot({ path: path.join(OUT, loopShot), fullPage: false });
      add("search_card_loop_webgl", loopOk, lastNote, loopShot);

      // Background resume
      await page.evaluate(() => {
        document.dispatchEvent(new Event("visibilitychange"));
        window.dispatchEvent(new Event("pagehide"));
        window.dispatchEvent(new Event("pageshow"));
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await page.waitForTimeout(800);
      const bgShot = "background_resume.png";
      await page.screenshot({ path: path.join(OUT, bgShot), fullPage: false });
      const still = await dialog.locator(".is-maplibre-expanded").isVisible();
      add("background_resume", still, `expanded=${still}`, bgShot);

      // Tab switch 10x (MainTab has home|message|map|saved|my — not "list")
      const { gotoTab } = await import("../e2e/helpers/nav");
      let tabOk = true;
      // Close expanded first so tab bar is clickable.
      await page.keyboard.press("Escape").catch(() => {});
      await dialog.locator('button[aria-label="전체 지도 닫기"]').click({ timeout: 5_000 }).catch(() => {});
      await page.waitForTimeout(400);
      for (let i = 0; i < 10; i++) {
        await gotoTab(page, i % 2 === 0 ? "home" : "map").catch(() => {});
        await page.waitForTimeout(200);
      }
      await gotoTab(page, "map");
      await page.locator(".kakaoMap.mapCompactMap").waitFor({ timeout: 30_000 }).catch(() => {
        tabOk = false;
      });
      const tabShot = "tab_switch10.png";
      await page.screenshot({ path: path.join(OUT, tabShot), fullPage: false });
      add("tab_switch_10", tabOk, `map_tab_ok=${tabOk}`, tabShot);
    } catch (e) {
      add("interaction_block", false, String(e).slice(0, 200), "");
    }
    await ctx.close();
  }

  // --- Geoloc deny ---
  {
    const ctx = await makeContext(browser, { width: 390, height: 844, permissions: [] });
    await ctx.clearPermissions();
    const page = await ctx.newPage();
    try {
      const dialog = await openExpanded(page);
      const locate = dialog.locator('[data-testid="expanded-maplibre-locate"], .expandedMapLibreLocateBtn, button[aria-label*="내 위치"]').first();
      if (await locate.count()) {
        await locate.click().catch(() => {});
        await page.waitForTimeout(1000);
      }
      const shot = "geoloc_deny.png";
      await page.screenshot({ path: path.join(OUT, shot), fullPage: false });
      const ok = await dialog.locator(".is-maplibre-expanded").isVisible();
      add("geoloc_deny", ok, "map remains without geolocation permission", shot);
    } catch (e) {
      add("geoloc_deny", false, String(e).slice(0, 180), "");
    }
    await ctx.close();
  }

  const csv = [
    "id,status,note,shot",
    ...checks.map((c) => [c.id, c.status, `"${c.note.replace(/"/g, '""')}"`, c.shot].join(",")),
  ].join("\n");
  fs.writeFileSync(path.join(OUT, "env_checks.csv"), csv, "utf8");
  fs.writeFileSync(path.join(OUT, "env_summary.json"), JSON.stringify({ day: DAY, base: BASE, checks }, null, 2), "utf8");
  console.log(JSON.stringify({ checks }, null, 2));
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
