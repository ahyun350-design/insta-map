/**
 * 33-case regression: before (legacy merge) vs after (map-search-kf).
 *
 *   BASE_URL=http://127.0.0.1:3000 npx tsx scripts/measure-search-kf.mts
 *
 * Output: e2e/artifacts/search-kakao-first/measure-33.json
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  KAKAO_FILL_BELOW,
  mergeOursWithKakao,
  toSearchRow,
  type MapKakaoSearchApiResponse,
  type MapSearchApiResponse,
  type MapSearchKfApiResponse,
  type OurHit,
} from "../lib/adminMapSearch";
import {
  applyClientTopPinRule,
  isConfidentClientTopHit,
  mergeServerRowsSmoothly,
} from "../lib/kakaoClientPlaces";
import { BRANCH_POINT_QUERIES, CENTER, QUERIES, judge } from "./d2-search-cases.mjs";

const ROOT = process.cwd();
const BASE = (process.env.BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const OUT = path.join(ROOT, "e2e/artifacts/search-kakao-first/measure-33.json");
const env: Record<string, string> = {};
for (const line of fs.readFileSync(path.join(ROOT, ".env.local"), "utf8").split("\n")) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
  if (m) env[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
}
const raw = (env.EXTRACT_INTERNAL_SECRET || env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
const E2E = createHash("sha256").update(`pindmap-map-preview-e2e:v1:${raw}`).digest("hex").slice(0, 32);

type Top = { name: string; addr?: string | null; lat?: number; lng?: number };
type Case = {
  q: string;
  type: string;
  center: { lat: number; lng: number };
  judgeTop: (top: Top | null) => boolean;
  /** Branch-point: also require top-1..3 within top3R of the same anchor. */
  judgeTops?: (tops: Top[]) => boolean;
};

const norm = (s: string) => s.toLowerCase().replace(/[\s()[\]·.,'"\-_/]/g, "");
const distM = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
  111320 * Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180));

const toCase = (t: { q: string; type: string }, center = CENTER): Case => ({
  q: t.q,
  type: t.type,
  center,
  judgeTop: (top: Top | null) => judge(t, top),
});
const cases: Case[] = QUERIES.map((t: { q: string; type: string }) => toCase(t));
const branchCases: Case[] = BRANCH_POINT_QUERIES.map(
  (t: { q: string; type: string; name: RegExp; at: { lat: number; lng: number; r: number }; top3R?: number }) => ({
    ...toCase(t),
    judgeTops: (tops: Top[]) => {
      if (!judge(t, tops[0] ?? null)) return false;
      const r3 = t.top3R ?? 1000;
      const need = Math.min(3, Math.max(1, tops.length));
      if (tops.length < need) return false;
      return tops.slice(0, need).every(
        (top) =>
          !!top &&
          t.name.test(top.name || "") &&
          Number.isFinite(top.lat) &&
          Number.isFinite(top.lng) &&
          distM(t.at, { lat: top.lat!, lng: top.lng! }) <= r3,
      );
    },
  }),
);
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

type Row = Record<string, unknown>;
const measureOne = async (c: Case): Promise<Row> => {
  const body = { q: c.q, lat: c.center.lat, lng: c.center.lng, limit: 15 };
  const oursB = await post<MapSearchApiResponse>("/api/admin/map-search", body);
  let beforeMs = oursB.ms;
  let beforeRows = (oursB.data?.hits ?? []).map(toSearchRow);
  if (beforeRows.length < KAKAO_FILL_BELOW) {
    const k = await post<MapKakaoSearchApiResponse>("/api/admin/map-kakao-search", body);
    beforeMs += k.ms;
    beforeRows = mergeOursWithKakao(beforeRows, (k.data?.hits ?? []).map(toSearchRow)) as typeof beforeRows;
  }
  const kf = await post<MapSearchKfApiResponse>("/api/admin/map-search-kf", body);
  const afterRows = (kf.data?.hits ?? []).map(toSearchRow);
  // (a) Reproduce direct client Kakao keywordSearch + applyClientTopPinRule
  const kRaw = await post<MapKakaoSearchApiResponse>("/api/admin/map-kakao-search", body);
  const kHits: OurHit[] = (kRaw.data?.hits ?? []).map((h) => ({
    id: h.id,
    kind: "place",
    source: "sangga",
    name: h.name,
    branch: null,
    category: h.category,
    address: h.address,
    floor: null,
    lat: h.lat,
    lng: h.lng,
    distM: null,
    score: 100,
  }));
  const clientHits = applyClientTopPinRule(c.q, kHits);
  const clientTopHit = clientHits[0];
  const confidentInstant = isConfidentClientTopHit(c.q, clientTopHit);
  const clientTop: Top | null =
    clientTopHit && "name" in clientTopHit
      ? { name: clientTopHit.name, addr: clientTopHit.address, lat: clientTopHit.lat, lng: clientTopHit.lng }
      : null;
  const clientOk = c.judgeTop(clientTop);
  // (c) Final displayed rows that the user actually sees after server merge
  const displayedFirst = confidentInstant
    ? clientHits.map((h) => ({
        place_name: "name" in h ? h.name : h.roadAddr,
        road_address_name: "address" in h ? h.address ?? "" : "",
        address_name: "address" in h ? h.address ?? "" : "",
        y: "lat" in h ? String(h.lat) : "",
        x: "lng" in h ? String(h.lng) : "",
      }))
    : [];
  const finalRows = confidentInstant
    ? mergeServerRowsSmoothly(displayedFirst as typeof afterRows, afterRows, c.q)
    : afterRows;
  const finalTop = topOf(finalRows[0]);
  const finalTops = finalRows.slice(0, 3).map(topOf).filter((x): x is Top => !!x);
  const finalOk = c.judgeTops ? c.judgeTops(finalTops) : c.judgeTop(finalTop);
  // Top-1 change visible to the user (only counts when instant display happened and #1 changed on server merge)
  const visibleTop1Changed =
    confidentInstant && norm(clientTop?.name ?? "") !== norm(finalTop?.name ?? "");
  const beforeTop = topOf(beforeRows[0]);
  const afterTop = topOf(afterRows[0]);
  const afterTops = afterRows.slice(0, 3).map(topOf).filter((x): x is Top => !!x);
  const afterOk = c.judgeTops ? c.judgeTops(afterTops) : c.judgeTop(afterTop);
  const top1Changed = norm(clientTop?.name ?? "") !== norm(afterTop?.name ?? "");
  const clientTop5 = clientHits.slice(0, 5).map((h) => norm("name" in h ? h.name : h.roadAddr));
  const afterTop5 = afterRows.slice(0, 5).map((r) => norm(r.place_name));
  const orderChanged = JSON.stringify(clientTop5) !== JSON.stringify(afterTop5);
  const anchor = kf.data?.diag?.anchor ?? null;
  return {
    q: c.q,
    type: c.type,
    beforeOk: c.judgeTop(beforeTop),
    beforeTop: beforeTop?.name ?? null,
    beforeMs: Math.round(beforeMs),
    clientOk,
    clientTop: clientTop?.name ?? null,
    confidentInstant,
    finalOk,
    finalTop: finalTop?.name ?? null,
    visibleTop1Changed,
    top1Changed,
    orderChanged,
    afterOk,
    afterTop: afterTop?.name ?? null,
    afterTop3: afterTops.map((t) => t.name),
    afterMs: Math.round(kf.ms),
    fallback: kf.data?.diag?.fallback ?? false,
    kakaoCalls: kf.data?.diag?.kakaoCalls ?? 0,
    anchorToken: anchor && "token" in anchor ? (anchor as { token?: string }).token ?? null : null,
    anchorSource: anchor && "source" in anchor ? (anchor as { source?: string }).source ?? null : null,
    anchorLat: anchor?.lat ?? null,
    anchorLng: anchor?.lng ?? null,
  };
};

const avg = (k: string, list: Row[]) =>
  Math.round(list.reduce((s, r) => s + Number(r[k] ?? 0), 0) / Math.max(1, list.length));
const summarize = (list: Row[]) => ({
  n: list.length,
  beforeCorrect: list.filter((r) => r.beforeOk).length,
  clientKakaoCorrect: list.filter((r) => r.clientOk).length,
  afterCorrect: list.filter((r) => r.afterOk).length,
  finalDisplayedCorrect: list.filter((r) => r.finalOk).length,
  confidentInstantCount: list.filter((r) => r.confidentInstant).length,
  serverWaitCount: list.filter((r) => !r.confidentInstant).length,
  visibleTop1Changed: list.filter((r) => r.visibleTop1Changed).length,
  top1Changed: list.filter((r) => r.top1Changed).length,
  orderChanged: list.filter((r) => r.orderChanged).length,
  beforeAvgMs: avg("beforeMs", list),
  afterAvgMs: avg("afterMs", list),
  afterP50: (() => {
    const a = [...list.map((r) => Number(r.afterMs))].sort((x, y) => x - y);
    return a[Math.floor(a.length / 2)] ?? 0;
  })(),
  fallbackCount: list.filter((r) => r.fallback).length,
});
const printRows = (list: Row[]) => {
  for (const r of list) {
    console.log(
      [r.type, r.q, r.beforeOk ? "O" : "X", r.beforeTop ?? "-", `${r.beforeMs}ms`, r.afterOk ? "O" : "X", r.afterTop ?? "-", `${r.afterMs}ms`, r.fallback ? "fb" : "-"].join(
        "\t",
      ),
    );
  }
};

const rows: Row[] = [];
for (const c of cases) rows.push(await measureOne(c));
const branchRows: Row[] = [];
for (const c of branchCases) branchRows.push(await measureOne(c));

const summary = summarize(rows);
const branchSummary = summarize(branchRows);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ base: BASE, summary, branchSummary, rows, branchRows }, null, 2));
console.log(JSON.stringify(summary));
printRows(rows);
console.log("--- branch-point ---");
console.log(JSON.stringify(branchSummary));
printRows(branchRows);
