import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { chromium, devices } from "@playwright/test";
import { MEASURE_VIEWPORT_JS } from "./label-measure-core.mjs";

const PHASE = process.env.PHASE || "before";
const BASE = (process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const OUT = path.resolve("e2e/artifacts/label-density");
fs.mkdirSync(OUT, { recursive: true });

const env: Record<string, string> = {};
for (const line of fs.readFileSync(".env.local", "utf8").split("\n")) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
  if (m) env[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
}
const secret = (env.EXTRACT_INTERNAL_SECRET || env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
const token = createHash("sha256")
  .update(`pindmap-map-preview-e2e:v1:${secret}`)
  .digest("hex")
  .slice(0, 32);

const SPOTS = [
  { id: "gangnam", name: "강남역", moveQuery: "강남역", lat: 37.4979, lng: 127.0276 },
  { id: "hongdae", name: "홍대입구역", moveQuery: "홍대입구역", lat: 37.5572, lng: 126.9254 },
  { id: "seongsu", name: "성수동 연무장길", moveQuery: "성수역", lat: 37.5445, lng: 127.0567 },
];

const EXPANDED_MAPLIBRE_STORAGE_KEY = "pindmap_expanded_maplibre_v1";

async function main() {
  const browser = await chromium.launch({ headless: true });

  // 1) Measure z15 & z16 + capture z16 shots at identical coordinates
  const ctx = await browser.newContext({
    ...devices["iPhone 13"],
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    locale: "ko-KR",
  });
  const page = await ctx.newPage();
  const metrics: Array<Record<string, unknown>> = [];

  for (const s of SPOTS) {
    for (const z of [15, 16]) {
      await page.goto(
        `${BASE}/map-preview?selfTiles=1&mode=nopins&theme=paper&lat=${s.lat}&lng=${s.lng}&z=${z}&e2e=${token}&t=${Date.now()}`,
        { waitUntil: "domcontentloaded", timeout: 120000 },
      );
      await page.waitForFunction(() => (window as any).__PINDMAP_PREVIEW_MAP__ != null, {
        timeout: 90000,
      });
      await page.evaluate(`(async () => {
        const m = window.__PINDMAP_PREVIEW_MAP__;
        m.jumpTo({ center: [${s.lng}, ${s.lat}], zoom: ${z} });
        await new Promise((r) => { m.once("idle", r); setTimeout(r, 5000); });
        await new Promise((r) => setTimeout(r, 600));
      })()`);
      const m = (await page.evaluate(MEASURE_VIEWPORT_JS)) as Record<string, unknown>;
      // Also collect placed layer counts + sample names at z16 for diagnostics
      const breakdown = await page.evaluate(`(() => {
        const map = window.__PINDMAP_PREVIEW_MAP__;
        const style = map.style;
        const opacities = (style.placement && style.placement.opacities) || {};
        const canvas = map.getCanvas();
        const dpr = window.devicePixelRatio || 1;
        const W = canvas.width / dpr, H = canvas.height / dpr;
        const seen = new Set();
        const byLayer = {};
        const english = [];
        for (const sid of Object.keys(style.sourceCaches)) {
          const sc = style.sourceCaches[sid];
          const ids = sc.getRenderableIds ? sc.getRenderableIds() : Object.keys(sc._tiles || {});
          for (const tid of ids) {
            const tile = sc.getTileByID ? sc.getTileByID(tid) : sc._tiles[tid];
            if (!tile || !tile.buckets) continue;
            const canon = tile.tileID && (tile.tileID.canonical || tile.tileID);
            if (!canon) continue;
            for (const lid of Object.keys(tile.buckets)) {
              const b = tile.buckets[lid];
              if (!b || !b.symbolInstances || !b.symbolInstances.get) continue;
              for (let i = 0; i < b.symbolInstances.length; i++) {
                const inst = b.symbolInstances.get(i);
                const cid = inst.crossTileID;
                if (seen.has(cid)) continue;
                const op = opacities[cid];
                if (!op || !op.text || !op.text.placed || op.text.opacity <= 0.05) continue;
                seen.add(cid);
                const lng = (canon.x + inst.anchorX / 8192) / Math.pow(2, canon.z) * 360 - 180;
                const n = Math.PI - 2 * Math.PI * (canon.y + inst.anchorY / 8192) / Math.pow(2, canon.z);
                const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
                const pt = map.project([lng, lat]);
                if (pt.x < 0 || pt.y < 0 || pt.x > W || pt.y > H) continue;
                byLayer[lid] = (byLayer[lid] || 0) + 1;
              }
            }
          }
        }
        return byLayer;
      })()`);
      metrics.push({ spot: s.id, name: s.name, z, ...m, byLayer: breakdown });
      if (z === 16) {
        const out = path.join(OUT, `${s.id}_z16_${PHASE}.png`);
        await page.screenshot({ path: out });
        console.log("shot:", out, "placed:", m.label_count_placed, "ov:", m.text_text_overlap_placed);
      }
    }
  }
  await ctx.close();
  fs.writeFileSync(path.join(OUT, `metrics_3spots_${PHASE}.json`), JSON.stringify(metrics, null, 2));

  // 2) '카페' search shots: skip onboarding, login, open expanded MapLibre, move to each neighborhood, search '카페'
  const uiCtx = await browser.newContext({
    ...devices["iPhone 13"],
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    locale: "ko-KR",
    geolocation: { latitude: 37.4979, longitude: 127.0276 },
    permissions: ["geolocation"],
    baseURL: BASE,
  });
  await uiCtx.addInitScript(
    ({ k }) => {
      (window as any).__PINDMAP_E2E_FORCE_MAPLIBRE__ = true;
      (window as any).__PINDMAP_E2E_MAP_GL_REMOTE__ = true;
      window.localStorage.setItem(k, "1");
      window.localStorage.setItem("pindmap_onboarding_seen", "1");
      window.localStorage.setItem("pindmap_coachmarks_done_v1", "1");
    },
    { k: EXPANDED_MAPLIBRE_STORAGE_KEY },
  );
  const ui = await uiCtx.newPage();
  for (const p of [
    "**/api/admin/map-place",
    "**/api/admin/map-search",
    "**/api/admin/map-search-kf",
    "**/api/admin/map-geocode",
    "**/api/admin/map-kakao-search",
    "**/api/admin/map-transit",
  ]) {
    await ui.route(p, (route) =>
      route.continue({ headers: { ...route.request().headers(), "x-pindmap-e2e": token } }),
    );
  }

  const { loadEnvLocal } = await import("../e2e/helpers/env");
  loadEnvLocal();
  const { ensureLoggedIn } = await import("../e2e/helpers/login");
  const { gotoTab, dismissCoachmarks, suppressCoachmarks } = await import("../e2e/helpers/nav");
  await suppressCoachmarks(uiCtx);
  await ensureLoggedIn(ui);
  await dismissCoachmarks(ui);
  await gotoTab(ui, "map");
  await ui.locator(".kakaoMap.mapCompactMap").waitFor({ timeout: 45_000 });
  await ui.waitForTimeout(1200);
  await ui.locator(".mapCompactTapLayer").click({ force: true });
  const dialog = ui.locator('[aria-label="전체 지도"]');
  await dialog.locator(".is-maplibre-expanded").waitFor({ timeout: 60_000 });
  await ui.waitForTimeout(2000);

  const input = dialog.getByTestId("expanded-maplibre-search-input");
  const loading = dialog.getByTestId("map-search-loading");
  const sheet = dialog.locator(".mapSearchResultsSheet");

  for (const s of SPOTS) {
    // Step A: move map to neighborhood by searching landmark name and clicking first result (or waiting map pan)
    await uiCtx.setGeolocation({ latitude: s.lat, longitude: s.lng });
    await input.click();
    await input.fill(s.moveQuery);
    await input.press("Enter");
    await loading.waitFor({ state: "hidden", timeout: 30_000 }).catch(() => {});
    await sheet.waitFor({ timeout: 20_000 }).catch(() => {});
    await ui.waitForTimeout(1500);
    // Click first result so map centers cleanly on the station/area
    const first = sheet.locator(".mapSearchResultsSheetItem").first();
    if (await first.count()) {
      await first.click().catch(() => {});
      await ui.waitForTimeout(1500);
    }
    // Step B: now search '카페' around that neighborhood
    await input.click();
    await input.fill("카페");
    await input.press("Enter");
    await loading.waitFor({ state: "hidden", timeout: 30_000 }).catch(() => {});
    await sheet.waitFor({ timeout: 20_000 }).catch(() => {});
    await ui.waitForTimeout(2200);

    const out = path.join(OUT, `${s.id}_cafe_search_${PHASE}.png`);
    await ui.screenshot({ path: out, fullPage: false });
    console.log("shot:", out);
  }

  await uiCtx.close();
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
