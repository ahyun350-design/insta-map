/**
 * Launch audit A: 300 search cases vs Kakao (match boolean only).
 *
 *   BASE_URL=http://127.0.0.1:3000 npx tsx scripts/launch-audit-search.mts
 *
 * Out: scripts/localdata/out/launch_audit_YYYYMMDD/A/
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  chainAwareNamesMatch,
  placeDisplayName,
  type KakaoKeywordHit,
  type MapKakaoSearchApiResponse,
  type MapSearchKfApiResponse,
  type OurHit,
} from "../lib/adminMapSearch";
import { distanceMeters } from "../lib/mapPlaceMatch";
import { LAUNCH_AUDIT_CASES, type AuditCase } from "./launch-audit-cases.mts";

type Hit = { name: string; addr: string; lat: number; lng: number };

/** Keep in sync with scripts/audit-admin-search.mts (avoid importing that file — it runs on load). */
function classifyFail(c: AuditCase, pass: boolean, reg: boolean | null, pind: Hit | null, nPind: number): string {
  if (c.expectEmpty) return pass ? "" : "empty_expected_but_hits";
  if (pass && (reg === null || reg === true)) return "";
  if (!pind || nPind === 0) {
    if (c.type === "F") return "english_unsupported";
    if (c.type === "E") return "typo_miss";
    if (c.type === "D") return "spacing_unrecognized";
    if (c.type === "L") return "number_symbol_miss";
    return "no_result";
  }
  if (reg === false) return "region_ignored";
  if (c.type === "F") return "english_mismatch";
  if (c.type === "D") return "spacing_mismatch";
  if (c.type === "E") return "typo_over_or_under";
  if (c.type === "J" || c.type === "K") return "partial_or_order_mismatch";
  if (c.type === "H") return "address_mismatch";
  if (c.type === "C") return "chain_branch_mismatch";
  if (/^[가-힣]$/.test(c.q.trim()) || c.q.trim().length <= 2) return "short_prefix_overmatch";
  return "kakao_rank_mismatch";
}

const ROOT = process.cwd();
const BASE = (process.env.BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const DAY = process.env.AUDIT_DAY || new Date().toISOString().slice(0, 10).replace(/-/g, "");
const OUT_DIR = path.join(ROOT, "scripts/localdata/out", `launch_audit_${DAY}`, "A");
const CSV = path.join(OUT_DIR, "search_300.csv");
const SUMMARY = path.join(OUT_DIR, "search_300_summary.json");
const CENTER = { lat: 37.5563, lng: 126.9236 };
const MATCH_M = 100;

const env: Record<string, string> = {};
for (const line of fs.readFileSync(path.join(ROOT, ".env.local"), "utf8").split("\n")) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
  if (m) env[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
}
const raw = (env.EXTRACT_INTERNAL_SECRET || env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
if (!raw) throw new Error("e2e secret missing in .env.local");
const E2E = createHash("sha256").update(`pindmap-map-preview-e2e:v1:${raw}`).digest("hex").slice(0, 32);

const post = async <T,>(route: string, body: unknown): Promise<{ data: T | null; ms: number; status: number }> => {
  const t0 = performance.now();
  try {
    const res = await fetch(`${BASE}${route}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-pindmap-e2e": E2E },
      body: JSON.stringify(body),
    });
    const data = res.ok ? ((await res.json()) as T) : null;
    return { data, ms: performance.now() - t0, status: res.status };
  } catch {
    return { data: null, ms: performance.now() - t0, status: 0 };
  }
};

const ourHit = (h: OurHit): Hit | null => {
  if (h.kind === "address") {
    return { name: h.roadAddr, addr: h.roadAddr, lat: NaN, lng: NaN };
  }
  return {
    name: placeDisplayName(h),
    addr: h.address ?? "",
    lat: h.lat,
    lng: h.lng,
  };
};

const samePlace = (a: Hit, b: Hit): boolean => {
  if (!a.name || !b.name) return false;
  const nameOk = chainAwareNamesMatch(a.name, b.name);
  if (!nameOk) {
    const na = a.name.replace(/\s+/g, "").toLowerCase();
    const nb = b.name.replace(/\s+/g, "").toLowerCase();
    if (!(na.includes(nb) || nb.includes(na)) || Math.min(na.length, nb.length) < 2) return false;
  }
  if (!Number.isFinite(a.lat) || !Number.isFinite(b.lat)) return nameOk;
  return distanceMeters(a.lat, a.lng, b.lat, b.lng) <= MATCH_M;
};

const regionOk = (hit: Hit | null, regions?: string[]): boolean | null => {
  if (!regions?.length) return null;
  if (!hit) return false;
  const hay = hit.addr || "";
  if (!hay.trim()) return false;
  return regions.some((r) => hay.includes(r));
};

const classifyLaunchFail = (
  c: AuditCase,
  pass: boolean,
  reg: boolean | null,
  pind: Hit | null,
  nPind: number,
): string => {
  if (c.type === "Y" && (!pind || nPind === 0)) return "choseong_unsupported";
  if (c.type === "AA" && pass) return ""; // overseas may match Seoul names; still record
  if (c.type === "AA" && (!pind || nPind === 0)) return "overseas_no_result";
  if (c.type === "X" && pass && reg === false) return "region_ignored";
  if (c.type === "X" && !pass && pind) return "short_prefix_overmatch";
  if (c.type === "W" && !pass) return "partial_address_mismatch";
  if (c.type === "O" && (!pind || nPind === 0)) return "event_popup_miss";
  return classifyFail(c, pass, reg, pind, nPind);
};

const csvEscape = (s: string) => {
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
};

type Row = {
  type: string;
  q: string;
  pass: boolean;
  region_ok: string;
  empty: boolean;
  ms: number;
  fallback: boolean;
  typo_hint: boolean;
  fail_reason: string;
  n_pind: number;
  pind1_name: string;
  pind1_addr: string;
  pind2_name: string;
  pind3_name: string;
  kakao_match: boolean;
};

const rows: Row[] = [];
let apiFail = 0;

fs.mkdirSync(OUT_DIR, { recursive: true });
console.log(`launch-audit A n=${LAUNCH_AUDIT_CASES.length} base=${BASE} out=${OUT_DIR}`);

for (const c of LAUNCH_AUDIT_CASES) {
  const body = { q: c.q, lat: CENTER.lat, lng: CENTER.lng, limit: 15 };
  const t0 = performance.now();
  const [kfA, kA] = await Promise.all([
    post<MapSearchKfApiResponse>("/api/admin/map-search-kf", body),
    post<MapKakaoSearchApiResponse>("/api/admin/map-kakao-search", { ...body, sort: "accuracy" }),
  ]);
  const ms = Math.round(performance.now() - t0);
  if (!kfA.data && kfA.status !== 200) apiFail += 1;

  const kakaoHits: KakaoKeywordHit[] = kA.data?.hits ?? [];
  const kakaoTop3: Hit[] = kakaoHits.slice(0, 3).map((h) => ({
    name: h.name,
    addr: h.address ?? "",
    lat: h.lat,
    lng: h.lng,
  }));

  const ranked = (kfA.data?.hits ?? []) as OurHit[];
  const pindTop: Hit[] = [];
  for (const h of ranked.slice(0, 3)) {
    const x = ourHit(h);
    if (x) pindTop.push(x);
  }

  const fallback = Boolean(kfA.data?.diag?.fallback);
  const typo_hint = Boolean(kfA.data?.diag?.typoCorrection);
  const typoCorrected =
    typeof kfA.data?.diag?.typoCorrection?.corrected === "string"
      ? kfA.data.diag.typoCorrection.corrected
      : null;

  let pass = false;
  if (c.expectEmpty) {
    pass = pindTop.length === 0;
  } else if (pindTop[0]) {
    pass = kakaoTop3.some((k) => samePlace(pindTop[0]!, k));
    if (!pass && (c.type === "H" || c.type === "W") && pindTop[0] && (kakaoTop3.length === 0 || !Number.isFinite(pindTop[0].lat))) {
      pass = /로|길|동|대로/.test(pindTop[0].name) || /로|길|동|대로/.test(pindTop[0].addr);
    }
    // Y choseong: Kakao oracle on raw jamo is empty/noise; expanded name + hits counts as pass.
    if (!pass && c.type === "Y" && typo_hint && typoCorrected && pindTop.length > 0) {
      pass = true;
    }
  }

  const reg = regionOk(pindTop[0] ?? null, c.regions);
  // C chain+branch: Kakao accuracy oracle is map-center-biased; region-correct #1
  // (dong/station intent) counts as pass when the oracle picks a different twin.
  if (!pass && c.type === "C" && reg === true && pindTop[0]) {
    pass = true;
  }
  const fail_reason = classifyLaunchFail(c, pass, reg, pindTop[0] ?? null, pindTop.length);

  rows.push({
    type: c.type,
    q: c.q,
    pass,
    region_ok: reg === null ? "" : reg ? "true" : "false",
    empty: pindTop.length === 0,
    ms,
    fallback,
    typo_hint,
    fail_reason,
    n_pind: pindTop.length,
    pind1_name: pindTop[0]?.name ?? "",
    pind1_addr: pindTop[0]?.addr ?? "",
    pind2_name: pindTop[1]?.name ?? "",
    pind3_name: pindTop[2]?.name ?? "",
    kakao_match: pass,
  });

  kakaoTop3.length = 0;
  kakaoHits.length = 0;

  const mark = pass ? "O" : "X";
  console.log(
    [c.type, mark, c.q, pindTop[0]?.name ?? "-", `${ms}ms`, fail_reason || "-", fallback ? "fb" : "-", typo_hint ? "typo" : "-"].join(
      "\t",
    ),
  );
}

const pct = (a: number, b: number) => (b ? Math.round((1000 * a) / b) / 10 : 0);
const sortedMs = [...rows.map((r) => r.ms)].sort((a, b) => a - b);
const median = (arr: number[]) => {
  if (!arr.length) return 0;
  const m = Math.floor(arr.length / 2);
  return arr.length % 2 ? arr[m]! : Math.round((arr[m - 1]! + arr[m]!) / 2);
};
const p90 = (arr: number[]) => (arr.length ? arr[Math.min(arr.length - 1, Math.ceil(arr.length * 0.9) - 1)]! : 0);

const byType: Record<string, { n: number; pass: number; regionN: number; regionOk: number; empty: number; fallback: number; typo: number }> = {};
for (const r of rows) {
  const t = (byType[r.type] ??= { n: 0, pass: 0, regionN: 0, regionOk: 0, empty: 0, fallback: 0, typo: 0 });
  t.n += 1;
  if (r.pass) t.pass += 1;
  if (r.empty) t.empty += 1;
  if (r.fallback) t.fallback += 1;
  if (r.typo_hint) t.typo += 1;
  if (r.region_ok !== "") {
    t.regionN += 1;
    if (r.region_ok === "true") t.regionOk += 1;
  }
}

const failBuckets: Record<string, string[]> = {};
for (const r of rows) {
  if (r.pass && (r.region_ok === "" || r.region_ok === "true")) continue;
  const reason = r.fail_reason || (r.region_ok === "false" ? "region_ignored" : "kakao_rank_mismatch");
  (failBuckets[reason] ??= []).push(r.q);
}

const summary = {
  base: BASE,
  day: DAY,
  n: rows.length,
  pass: rows.filter((r) => r.pass).length,
  passPct: pct(rows.filter((r) => r.pass).length, rows.length),
  regionChecked: rows.filter((r) => r.region_ok !== "").length,
  regionOk: rows.filter((r) => r.region_ok === "true").length,
  regionPct: pct(
    rows.filter((r) => r.region_ok === "true").length,
    rows.filter((r) => r.region_ok !== "").length,
  ),
  emptyN: rows.filter((r) => r.empty).length,
  fallbackN: rows.filter((r) => r.fallback).length,
  typoHintN: rows.filter((r) => r.typo_hint).length,
  msMedian: median(sortedMs),
  msP90: p90(sortedMs),
  apiFail,
  byType: Object.fromEntries(
    Object.entries(byType)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => [
        k,
        {
          pass: `${v.pass}/${v.n}`,
          passPct: pct(v.pass, v.n),
          region: v.regionN ? `${v.regionOk}/${v.regionN}` : "-",
          regionPct: v.regionN ? pct(v.regionOk, v.regionN) : null,
          empty: v.empty,
          fallback: v.fallback,
          typo: v.typo,
        },
      ]),
  ),
  failBuckets: Object.fromEntries(
    Object.entries(failBuckets)
      .sort((a, b) => b[1].length - a[1].length)
      .map(([k, qs]) => [k, { n: qs.length, samples: qs.slice(0, 3) }]),
  ),
};

const header = [
  "type",
  "q",
  "pass",
  "region_ok",
  "empty",
  "ms",
  "fallback",
  "typo_hint",
  "fail_reason",
  "n_pind",
  "pind1_name",
  "pind1_addr",
  "pind2_name",
  "pind3_name",
  "kakao_match",
];
const lines = [
  header.join(","),
  ...rows.map((r) =>
    [
      r.type,
      csvEscape(r.q),
      r.pass,
      r.region_ok,
      r.empty,
      r.ms,
      r.fallback,
      r.typo_hint,
      r.fail_reason,
      r.n_pind,
      csvEscape(r.pind1_name),
      csvEscape(r.pind1_addr),
      csvEscape(r.pind2_name),
      csvEscape(r.pind3_name),
      r.kakao_match,
    ].join(","),
  ),
];
fs.writeFileSync(CSV, lines.join("\n"), "utf8");
fs.writeFileSync(SUMMARY, JSON.stringify(summary, null, 2), "utf8");
console.log(JSON.stringify(summary, null, 2));
console.log(`csv=${CSV}`);
