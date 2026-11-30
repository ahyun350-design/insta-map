/**
 * Region+name search: top-1 must sit in the named region (address contains region token).
 * Also re-runs the 33 D-2 + local-shop merge cases for regression.
 *
 *   BASE_URL=http://127.0.0.1:3000 npx tsx scripts/measure-search-region.mts
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  KAKAO_FILL_BELOW,
  KAKAO_KEYWORD_TIMEOUT_MS,
  mergeOursWithKakao,
  rankMergedHits,
  toSearchRow,
  type MapKakaoSearchApiResponse,
  type MapSearchApiResponse,
  type OurHit,
} from "../lib/adminMapSearch";
import { CENTER, QUERIES, judge } from "./d2-search-cases.mjs";

const ROOT = process.cwd();
const BASE = (process.env.BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const OUT = path.join(ROOT, "e2e/artifacts/search-region/measure.json");
const LABEL = process.env.MEASURE_LABEL || "after";
/** before = old fill path (ours, Kakao only when <5); after = parallel + region-aware rankMergedHits */
const MODE = (process.env.MEASURE_MODE || LABEL) === "before" ? "before" : "after";

const env: Record<string, string> = {};
for (const line of fs.readFileSync(path.join(ROOT, ".env.local"), "utf8").split("\n")) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
  if (m) env[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
}
const raw = (env.EXTRACT_INTERNAL_SECRET || env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
const E2E = createHash("sha256").update(`pindmap-map-preview-e2e:v1:${raw}`).digest("hex").slice(0, 32);

type Top = { name: string; addr?: string | null; lat?: number; lng?: number };

const REGION_CASES: Array<{ q: string; regions: string[] }> = [
  { q: "대부도 석화구이 소머리국밥", regions: ["대부도", "안산", "단원"] },
  { q: "성수 카페 어니언", regions: ["성수", "성동"] },
  { q: "제주 협재 카페", regions: ["협재", "제주", "한림"] },
  { q: "부산 해운대 돼지국밥", regions: ["해운대", "부산"] },
  { q: "강릉 초당 순두부", regions: ["초당", "강릉"] },
];

/** Top-1 is in-region when its address (not just the shop name) mentions the place. */
const inRegion = (top: Top | null, regions: string[]) => {
  if (!top) return false;
  const addr = String(top.addr ?? "");
  if (!addr.trim()) return false;
  return regions.some((r) => addr.includes(r));
};

const post = async <T,>(route: string, body: unknown): Promise<{ data: T | null; ms: number }> => {
  const t0 = performance.now();
  try {
    const res = await fetch(`${BASE}${route}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-pindmap-e2e": E2E },
      body: JSON.stringify(body),
    });
    return { data: res.ok ? ((await res.json()) as T) : null, ms: performance.now() - t0 };
  } catch {
    return { data: null, ms: performance.now() - t0 };
  }
};

const topOf = (row: ReturnType<typeof toSearchRow> | undefined): Top | null =>
  row
    ? {
        name: row.place_name,
        addr: row.road_address_name || row.address_name,
        lat: parseFloat(String(row.y)),
        lng: parseFloat(String(row.x)),
      }
    : null;

const searchTop = async (q: string, center = CENTER): Promise<{ top: Top | null; ms: number; anchor: unknown }> => {
  const body = { q, lat: center.lat, lng: center.lng, limit: 15 };
  const t0 = performance.now();
  if (MODE === "before") {
    const oursB = await post<MapSearchApiResponse>("/api/admin/map-search", body);
    let rows = (oursB.data?.hits ?? []).map(toSearchRow);
    if (rows.length < KAKAO_FILL_BELOW) {
      const k = await post<MapKakaoSearchApiResponse>("/api/admin/map-kakao-search", body);
      rows = mergeOursWithKakao(rows, (k.data?.hits ?? []).map(toSearchRow)) as typeof rows;
    }
    return {
      top: topOf(rows[0]),
      ms: Math.round(performance.now() - t0),
      anchor: oursB.data?.diag.anchor ?? null,
    };
  }
  const [oursA, kA] = await Promise.all([
    post<MapSearchApiResponse>("/api/admin/map-search", body),
    post<MapKakaoSearchApiResponse>("/api/admin/map-kakao-search", body),
  ]);
  const kakaoInTime = kA.ms <= KAKAO_KEYWORD_TIMEOUT_MS;
  const origin = oursA.data?.diag.anchor ?? center;
  const ranked = rankMergedHits(
    (oursA.data?.hits ?? []) as OurHit[],
    kakaoInTime ? kA.data?.hits ?? [] : [],
    q,
    origin,
    15,
  );
  return {
    top: topOf(ranked.map(toSearchRow)[0]),
    ms: Math.round(performance.now() - t0),
    anchor: oursA.data?.diag.anchor ?? null,
  };
};

const regionRows = [];
for (const c of REGION_CASES) {
  const r = await searchTop(c.q);
  regionRows.push({
    q: c.q,
    ok: inRegion(r.top, c.regions),
    top: r.top?.name ?? null,
    addr: r.top?.addr ?? null,
    ms: r.ms,
    hasAnchor: !!r.anchor,
  });
}

const norm = (s: string) => s.toLowerCase().replace(/[\s()[\]·.,'"\-_/]/g, "");
const distM = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
  111320 * Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180));

type Case = { q: string; type: string; center: { lat: number; lng: number }; judgeTop: (top: Top | null) => boolean };
const cases: Case[] = QUERIES.map((t: { q: string; type: string }) => ({
  q: t.q,
  type: t.type,
  center: CENTER,
  judgeTop: (top: Top | null) => judge(t, top),
}));
const localFile = path.join(ROOT, "e2e/artifacts/search-merge/local-shops.json");
if (fs.existsSync(localFile)) {
  for (const s of JSON.parse(fs.readFileSync(localFile, "utf8")) as Array<{
    q: string;
    type: string;
    center: [number, number];
  }>) {
    const center = { lat: s.center[0], lng: s.center[1] };
    cases.push({
      q: s.q,
      type: s.type,
      center,
      judgeTop: (top) =>
        !!top &&
        Number.isFinite(top.lat) &&
        [top.name, top.name.split(/\s+/)[0] ?? ""].some((n) => norm(n) === norm(s.q)) &&
        distM(center, { lat: top.lat!, lng: top.lng! }) <= 1500,
    });
  }
}

const regression = [];
for (const c of cases) {
  const r = await searchTop(c.q, c.center);
  regression.push({
    q: c.q,
    type: c.type,
    ok: c.judgeTop(r.top),
    top: r.top?.name ?? null,
    ms: r.ms,
  });
}

const summary = {
  label: LABEL,
  base: BASE,
  region: { n: regionRows.length, ok: regionRows.filter((r) => r.ok).length, rows: regionRows },
  regression: {
    n: regression.length,
    ok: regression.filter((r) => r.ok).length,
    fail: regression.filter((r) => !r.ok).map((r) => ({ q: r.q, top: r.top })),
  },
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
const outPath = path.join(path.dirname(OUT), `measure-${LABEL}.json`);
fs.writeFileSync(outPath, JSON.stringify(summary, null, 2));
fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
