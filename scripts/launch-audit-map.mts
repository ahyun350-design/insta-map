/**
 * Launch audit B: MapLibre screenshots + label/icon metrics.
 *
 *   PLAYWRIGHT_BASE_URL=http://127.0.0.1:3000 npx tsx scripts/launch-audit-map.mts
 *
 * Out: scripts/localdata/out/launch_audit_YYYYMMDD/B/
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { chromium, devices } from "@playwright/test";
import { MEASURE_VIEWPORT_JS } from "./label-measure-core.mjs";

const ROOT = process.cwd();
const BASE = (process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const DAY = process.env.AUDIT_DAY || new Date().toISOString().slice(0, 10).replace(/-/g, "");
const OUT = path.join(ROOT, "scripts/localdata/out", `launch_audit_${DAY}`, "B");
fs.mkdirSync(OUT, { recursive: true });

const env: Record<string, string> = {};
for (const line of fs.readFileSync(path.join(ROOT, ".env.local"), "utf8").split("\n")) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
  if (m) env[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
}
const raw = (env.EXTRACT_INTERNAL_SECRET || env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
const token = createHash("sha256").update(`pindmap-map-preview-e2e:v1:${raw}`).digest("hex").slice(0, 32);
const EXPANDED_MAPLIBRE_STORAGE_KEY = "pindmap_admin_expanded_maplibre";

type Place = { id: string; name: string; lat: number; lng: number; zooms: number[] };
const PLACES: Place[] = [
  { id: "01_mangwon", name: "망원동 망원시장", lat: 37.5565, lng: 126.9102, zooms: [15, 17, 12] },
  { id: "02_gangnam", name: "강남역", lat: 37.4979, lng: 127.0276, zooms: [15, 17, 12] },
  { id: "03_hongdae", name: "홍대입구역", lat: 37.5572, lng: 126.9254, zooms: [15, 17, 12] },
  { id: "04_seoul", name: "서울 전체", lat: 37.5665, lng: 126.978, zooms: [11] },
  { id: "05_hyeopjae", name: "제주 협재해변", lat: 33.394, lng: 126.2397, zooms: [15, 17, 12] },
  { id: "06_hangang", name: "한강공원 여의도", lat: 37.5285, lng: 126.9326, zooms: [15, 17, 12] },
  { id: "07_haeundae", name: "부산 해운대역", lat: 35.1631, lng: 129.1635, zooms: [15, 17, 12] },
  { id: "08_seongsu", name: "성수동 연무장길", lat: 37.5445, lng: 127.0545, zooms: [15, 17, 12] },
  { id: "09_gyeongbok", name: "경복궁", lat: 37.5796, lng: 126.977, zooms: [15, 17, 12] },
  { id: "10_daebu", name: "대부도", lat: 37.2394, lng: 126.5847, zooms: [15, 17, 12] },
];

type Metrics = {
  place_id: string;
  place: string;
  zoom: number;
  shot: string;
  label_count: number;
  /** Legacy: clipped boxes + same-name cross-layer AABB (unchanged scoring). */
  overlap_or_clip: number;
  /** Legacy AABB: any two named Point symbols (includes icon-only). */
  text_text_overlap: number;
  /** Corrected: MapLibre-placed text + HTML marker text only. */
  label_count_placed: number;
  /** Corrected: text–text AABB overlaps on placed text + HTML markers (target 0). */
  text_text_overlap_placed: number;
  /** Symbols whose icon placed while text was hidden via text-optional. */
  icon_only_count: number;
  html_marker_text_count: number;
  place_icons: number;
  buildings: boolean;
  road_name_count: number;
  subway_station_count: number;
  render_ms: number;
  problem_score: number;
};

const csvEscape = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

async function measureViewport(
  page: import("@playwright/test").Page,
): Promise<Omit<Metrics, "place_id" | "place" | "zoom" | "shot" | "problem_score">> {
  return page.evaluate(MEASURE_VIEWPORT_JS) as Promise<
    Omit<Metrics, "place_id" | "place" | "zoom" | "shot" | "problem_score">
  >;
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    ...devices["iPhone 13"],
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    locale: "ko-KR",
  });
  const page = await context.newPage();
  const rows: Metrics[] = [];

  for (const place of PLACES) {
    for (const z of place.zooms) {
      const url = `${BASE}/map-preview?selfTiles=1&mode=nopins&theme=paper&lat=${place.lat}&lng=${place.lng}&z=${z}&e2e=${token}&t=${Date.now()}`;
      const tNav = performance.now();
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 120_000 });
      await page.waitForFunction(() => (window as any).__PINDMAP_PREVIEW_MAP__ != null, { timeout: 90_000 });
      await page.evaluate(
        `async ({ lat, lng, z }) => {
          const map = window.__PINDMAP_PREVIEW_MAP__;
          map.jumpTo({ center: [lng, lat], zoom: z });
          await new Promise((resolve) => {
            map.once("idle", resolve);
            setTimeout(resolve, 5000);
          });
        }`,
        { lat: place.lat, lng: place.lng, z },
      );
      const m = await measureViewport(page);
      const shotName = `${place.id}_z${z}.png`;
      const shotPath = path.join(OUT, shotName);
      await page.screenshot({ path: shotPath, fullPage: false });
      const problem_score =
        m.overlap_or_clip * 3 +
        (m.label_count === 0 ? 20 : 0) +
        (m.buildings ? 0 : 5) +
        (m.render_ms > 3000 ? 5 : 0) +
        Math.max(0, 8 - m.road_name_count);
      const row: Metrics = {
        place_id: place.id,
        place: place.name,
        zoom: z,
        shot: shotName,
        label_count: m.label_count,
        overlap_or_clip: m.overlap_or_clip,
        text_text_overlap: m.text_text_overlap,
        label_count_placed: m.label_count_placed,
        text_text_overlap_placed: m.text_text_overlap_placed,
        icon_only_count: m.icon_only_count,
        html_marker_text_count: m.html_marker_text_count,
        place_icons: m.place_icons,
        buildings: m.buildings,
        road_name_count: m.road_name_count,
        subway_station_count: m.subway_station_count,
        render_ms: m.render_ms || Math.round(performance.now() - tNav),
        problem_score,
      };
      rows.push(row);
      console.log(JSON.stringify(row));
    }
  }

  // Release preview WebGL before expanded-map UI shots.
  await context.close();
  await browser.close();
  const browser2 = await chromium.launch({ headless: true });

  // UI shots: search results / place card / transit (admin expanded MapLibre)
  const uiContext = await browser2.newContext({
    ...devices["iPhone 13"],
    viewport: { width: 390, height: 844 },
    locale: "ko-KR",
    geolocation: { latitude: 37.5563, longitude: 126.9236 },
    permissions: ["geolocation"],
    baseURL: BASE,
  });
  await uiContext.addInitScript(
    ({ k }) => {
      (window as any).__PINDMAP_E2E_FORCE_MAPLIBRE__ = true;
      (window as any).__PINDMAP_E2E_MAP_GL_REMOTE__ = true;
      window.localStorage.setItem(k, "1");
      window.localStorage.setItem("pindmap_coachmarks_done_v1", "1");
    },
    { k: EXPANDED_MAPLIBRE_STORAGE_KEY },
  );
  const ui = await uiContext.newPage();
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

  const uiNotes: Array<{ id: string; status: string; note: string; shot: string }> = [];
  try {
    const { loadEnvLocal } = await import("../e2e/helpers/env");
    loadEnvLocal();
    const { ensureLoggedIn } = await import("../e2e/helpers/login");
    const { gotoTab, dismissCoachmarks, suppressCoachmarks } = await import("../e2e/helpers/nav");
    await suppressCoachmarks(uiContext);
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
    const sheet = dialog.locator(".mapSearchResultsSheet");
    const loading = dialog.getByTestId("map-search-loading");

    for (const q of ["홍대 베이커리", "스타벅스 강남역점"]) {
      await input.click();
      await input.fill(q);
      await input.press("Enter");
      await loading.waitFor({ state: "hidden", timeout: 30_000 }).catch(() => {});
      await sheet.waitFor({ timeout: 20_000 }).catch(() => {});
      await ui.waitForTimeout(1200);
      const shot = `ui_search_${q.replace(/\s+/g, "_")}.png`;
      await ui.screenshot({ path: path.join(OUT, shot), fullPage: false });
      const n = await sheet.locator(".mapSearchResultsSheetItem").count().catch(() => 0);
      uiNotes.push({ id: `search_${q}`, status: n > 0 ? "OK" : "문제", note: `rows=${n}`, shot });
    }

    // Place card from first result of 스타벅스 강남역점
    const first = sheet.locator(".mapSearchResultsSheetItem").first();
    if (await first.count()) {
      await first.click();
      await ui.waitForTimeout(2000);
      const cardShot = "ui_place_card.png";
      await ui.screenshot({ path: path.join(OUT, cardShot), fullPage: false });
      const cardVisible = await ui.locator('[data-testid="place-detail-sheet"], .placeDetailSheet, .PlaceDetailSheet').first().isVisible().catch(() => false)
        || (await ui.locator("text=길찾기").first().isVisible().catch(() => false));
      uiNotes.push({ id: "place_card", status: cardVisible ? "OK" : "문제", note: `visible=${cardVisible}`, shot: cardShot });

      // Transit detail if available
      const transitBtn = ui.getByRole("button", { name: /대중교통|길찾기/ }).first();
      if (await transitBtn.count()) {
        await transitBtn.click().catch(() => {});
        await ui.waitForTimeout(2000);
        const tShot = "ui_transit_detail.png";
        await ui.screenshot({ path: path.join(OUT, tShot), fullPage: false });
        const transitPanel = await ui.locator('[data-testid="transit-route-panel"], .TransitRoutePanel, text=환승').first().isVisible().catch(() => false);
        uiNotes.push({ id: "transit_detail", status: transitPanel ? "OK" : "문제", note: `panel=${transitPanel}`, shot: tShot });
      } else {
        uiNotes.push({ id: "transit_detail", status: "문제", note: "no transit/directions button", shot: "" });
      }
    } else {
      uiNotes.push({ id: "place_card", status: "문제", note: "no search rows", shot: "" });
      uiNotes.push({ id: "transit_detail", status: "문제", note: "skipped", shot: "" });
    }
  } catch (e) {
    uiNotes.push({ id: "ui_block", status: "문제", note: String(e).slice(0, 200), shot: "" });
  }

  const byPlace = new Map<string, Metrics[]>();
  for (const r of rows) {
    const arr = byPlace.get(r.place_id) ?? [];
    arr.push(r);
    byPlace.set(r.place_id, arr);
  }
  const placeSummary = [...byPlace.entries()]
    .map(([id, arr]) => {
      const score = arr.reduce((s, x) => s + x.problem_score, 0);
      const labels = arr.reduce((s, x) => s + x.label_count, 0);
      const overlaps = arr.reduce((s, x) => s + x.overlap_or_clip, 0);
      const textOverlaps = arr.reduce((s, x) => s + x.text_text_overlap, 0);
      const placedLabels = arr.reduce((s, x) => s + x.label_count_placed, 0);
      const placedOverlaps = arr.reduce((s, x) => s + x.text_text_overlap_placed, 0);
      return {
        place_id: id,
        place: arr[0]!.place,
        problem_score: score,
        label_sum: labels,
        overlap_sum: overlaps,
        text_text_overlap_sum: textOverlaps,
        label_placed_sum: placedLabels,
        text_text_overlap_placed_sum: placedOverlaps,
        buildings_any: arr.some((x) => x.buildings),
        render_ms_max: Math.max(...arr.map((x) => x.render_ms)),
      };
    })
    .sort((a, b) => b.problem_score - a.problem_score);

  const csvHeader = [
    "place_id",
    "place",
    "zoom",
    "shot",
    "label_count",
    "overlap_or_clip",
    "text_text_overlap",
    "label_count_placed",
    "text_text_overlap_placed",
    "icon_only_count",
    "html_marker_text_count",
    "place_icons",
    "buildings",
    "road_name_count",
    "subway_station_count",
    "render_ms",
    "problem_score",
  ];
  const csv = [
    csvHeader.join(","),
    ...rows.map((r) =>
      [
        r.place_id,
        csvEscape(r.place),
        r.zoom,
        r.shot,
        r.label_count,
        r.overlap_or_clip,
        r.text_text_overlap,
        r.label_count_placed,
        r.text_text_overlap_placed,
        r.icon_only_count,
        r.html_marker_text_count,
        r.place_icons,
        r.buildings,
        r.road_name_count,
        r.subway_station_count,
        r.render_ms,
        r.problem_score,
      ].join(","),
    ),
  ].join("\n");
  fs.writeFileSync(path.join(OUT, "map_metrics.csv"), csv, "utf8");
  fs.writeFileSync(
    path.join(OUT, "map_summary.json"),
    JSON.stringify({ day: DAY, base: BASE, placeSummary, uiNotes, rows }, null, 2),
    "utf8",
  );
  console.log(JSON.stringify({ placeSummary, uiNotes }, null, 2));
  await browser2.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
