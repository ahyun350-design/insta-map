/**
 * Capture map-buildings-zoom before/after shots.
 *
 *   PHASE=before|after PLAYWRIGHT_BASE_URL=http://127.0.0.1:3000 \
 *     node scripts/shot-map-buildings-zoom.mjs
 *
 * Writes e2e/artifacts/map-buildings-zoom/{hub}-z{zoom}-{phase}.png
 */
import { webkit, devices } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

function loadEnv(p) {
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    let k = line.slice(0, eq).trim();
    let v = line.slice(eq + 1).trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    if (process.env[k] === undefined) process.env[k] = v;
  }
}
loadEnv(".env.local");

function e2eToken() {
  const raw =
    process.env.EXTRACT_INTERNAL_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    "";
  if (!raw) throw new Error("missing EXTRACT_INTERNAL_SECRET / SERVICE_ROLE_KEY");
  return createHash("sha256")
    .update(`pindmap-map-preview-e2e:v1:${raw}`)
    .digest("hex")
    .slice(0, 32);
}

const BASE = (process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000").replace(
  /\/$/,
  "",
);
const PHASE = (process.env.PHASE || "after").trim();
const OUT = path.join(process.cwd(), "e2e/artifacts/map-buildings-zoom");
const ZOOMS = [15, 17, 19];
const HUBS = [
  { id: "mangwon", lat: 37.556, lng: 126.9055 },
  { id: "hongdae", lat: 37.5563, lng: 126.9236 },
  { id: "gangnam", lat: 37.4979, lng: 127.0276 },
];

fs.mkdirSync(OUT, { recursive: true });

async function main() {
  const token = e2eToken();
  const browser = await webkit.launch({ headless: true });
  const context = await browser.newContext({
    ...devices["iPhone 13"],
    locale: "ko-KR",
  });
  const page = await context.newPage();
  const first = HUBS[0];
  await page.goto(
    `${BASE}/map-preview?mode=nopins&theme=paper&selfTiles=1&lat=${first.lat}&lng=${first.lng}&z=15&e2e=${token}&t=${Date.now()}`,
    { waitUntil: "domcontentloaded", timeout: 120000 },
  );
  await page.waitForFunction(() => window.__PINDMAP_PREVIEW_MAP__ != null, null, {
    timeout: 90000,
  });
  await page.waitForTimeout(4000);

  const rows = [];
  for (const hub of HUBS) {
    for (const z of ZOOMS) {
      await page.evaluate(
        async ({ lat, lng, z }) => {
          const map = window.__PINDMAP_PREVIEW_MAP__;
          map.jumpTo({ zoom: z, center: [lng, lat] });
          await new Promise((r) => {
            map.once("idle", r);
            setTimeout(r, 8000);
          });
          await new Promise((r) => setTimeout(r, 1200));
        },
        { ...hub, z },
      );
      const m = await page.evaluate(() => {
        const map = window.__PINDMAP_PREVIEW_MAP__;
        const src = map.getSource("korea_buildings");
        return {
          zoom: map.getZoom(),
          kr_fill: map.getLayer("building_kr_fill")
            ? map.queryRenderedFeatures({ layers: ["building_kr_fill"] }).length
            : 0,
          omt: map.getLayer("building")
            ? map.queryRenderedFeatures({ layers: ["building"] }).length
            : 0,
          src_maxzoom: src?.maxzoom ?? null,
          fill_color: map.getLayer("building_kr_fill")
            ? map.getPaintProperty("building_kr_fill", "fill-color")
            : null,
          fill_minzoom: map.getLayer("building_kr_fill")?.minzoom ?? null,
        };
      });
      const file = `${hub.id}-z${z}-${PHASE}.png`;
      await page.screenshot({
        path: path.join(OUT, file),
        fullPage: false,
      });
      rows.push({ hub: hub.id, z, file, ...m });
      console.log(JSON.stringify({ hub: hub.id, z, phase: PHASE, ...m, file }));
    }
  }

  fs.writeFileSync(
    path.join(OUT, `summary-${PHASE}.json`),
    JSON.stringify(
      { base: BASE, phase: PHASE, at: new Date().toISOString(), rows },
      null,
      2,
    ),
  );
  await browser.close();
  console.error("OK wrote", OUT);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
