/**
 * User KF vs admin KF: top-1 match + latency on launch-audit 300 cases + 5 named queries.
 *
 *   BASE_URL=http://127.0.0.1:3000 npx tsx scripts/measure-user-search-kf.mts
 *
 * Out: e2e/artifacts/user-search-kf/measure.json
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import type { MapSearchKfApiResponse, OurHit } from "../lib/adminMapSearch";
import { topHitName, type UserSearchKfApiResponse } from "../lib/userSearchKf";
import { LAUNCH_AUDIT_CASES } from "./launch-audit-cases.mts";

const ROOT = process.cwd();
const BASE = (process.env.BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const OUT_DIR = path.join(ROOT, "e2e/artifacts/user-search-kf");
const OUT = path.join(OUT_DIR, "measure.json");
const CENTER = { lat: 37.5563, lng: 126.9236 };
const NAMED = ["강남역", "서울시청", "협재해수욕장", "홍대 베이커리", "여의도한강공원"];

const env: Record<string, string> = {};
for (const line of fs.readFileSync(path.join(ROOT, ".env.local"), "utf8").split("\n")) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
  if (m) env[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
}
const raw = (env.EXTRACT_INTERNAL_SECRET || env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
if (!raw) throw new Error("e2e secret missing in .env.local");
const E2E = createHash("sha256").update(`pindmap-map-preview-e2e:v1:${raw}`).digest("hex").slice(0, 32);

const post = async <T,>(
  route: string,
  body: unknown,
): Promise<{ data: T | null; ms: number; status: number }> => {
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

const firstName = (hits: OurHit[] | undefined): string | null => topHitName(hits?.[0] ?? null);

const percentile = (sorted: number[], p: number): number | null => {
  if (!sorted.length) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]!);
};

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const cases = LAUNCH_AUDIT_CASES.slice(0, 300);
  console.log(`[measure-user-search-kf] cases=${cases.length} base=${BASE} e2eTokenLen=${E2E.length}`);
  let top1Match = 0;
  let compared = 0;
  const userMs: number[] = [];
  const adminMs: number[] = [];
  const statusCounts: Record<string, number> = {};
  const namedCompare: Array<{
    q: string;
    legacyTop: string | null;
    userKfTop: string | null;
    adminKfTop: string | null;
    userMs: number;
    adminMs: number;
  }> = [];

  // Probe once
  {
    const probeBody = { q: "강남역", lat: CENTER.lat, lng: CENTER.lng, limit: 5 };
    const [adminProbe, userProbe] = await Promise.all([
      post<MapSearchKfApiResponse>("/api/admin/map-search-kf", probeBody),
      post<UserSearchKfApiResponse>("/api/map/search", probeBody),
    ]);
    console.log(
      `[probe] admin status=${adminProbe.status} ms=${Math.round(adminProbe.ms)} hits=${adminProbe.data?.hits?.length ?? 0}`,
    );
    console.log(
      `[probe] user status=${userProbe.status} ms=${Math.round(userProbe.ms)} hits=${userProbe.data?.hits?.length ?? 0}`,
    );
  }

  for (const c of cases) {
    const body = { q: c.q, lat: CENTER.lat, lng: CENTER.lng, limit: 15 };
    const [admin, user] = await Promise.all([
      post<MapSearchKfApiResponse>("/api/admin/map-search-kf", body),
      post<UserSearchKfApiResponse>("/api/map/search", body),
    ]);
    statusCounts[`admin_${admin.status}`] = (statusCounts[`admin_${admin.status}`] ?? 0) + 1;
    statusCounts[`user_${user.status}`] = (statusCounts[`user_${user.status}`] ?? 0) + 1;
    if (admin.data && user.data) {
      compared += 1;
      adminMs.push(admin.ms);
      userMs.push(user.ms);
      const a = firstName(admin.data.hits);
      const u = firstName(user.data.hits as OurHit[]);
      if (a && u && a === u) top1Match += 1;
      else if (!a && !u) top1Match += 1;
    }
  }

  for (const q of NAMED) {
    const body = { q, lat: CENTER.lat, lng: CENTER.lng, limit: 15 };
    // Legacy = admin map-kakao-search accuracy? Spec: "지금 방식 vs 새 방식"
    // 지금 방식 for users = client Places; proxy via admin map-kakao-search if exists,
    // else compare admin KF vs user KF for named (already same pipeline) and also
    // hit /api/admin/map-kakao-search for "legacy-ish" top1.
    const [legacy, user, admin] = await Promise.all([
      post<{ hits?: Array<{ name?: string }> }>("/api/admin/map-kakao-search", body),
      post<UserSearchKfApiResponse>("/api/map/search", body),
      post<MapSearchKfApiResponse>("/api/admin/map-search-kf", body),
    ]);
    namedCompare.push({
      q,
      legacyTop: legacy.data?.hits?.[0]?.name ?? null,
      userKfTop: firstName(user.data?.hits as OurHit[] | undefined),
      adminKfTop: firstName(admin.data?.hits),
      userMs: Math.round(user.ms),
      adminMs: Math.round(admin.ms),
    });
  }

  userMs.sort((a, b) => a - b);
  adminMs.sort((a, b) => a - b);
  const summary = {
    compared,
    top1Match,
    top1MatchRate: compared ? Math.round((1000 * top1Match) / compared) / 10 : null,
    user: { p50: percentile(userMs, 50), p90: percentile(userMs, 90), n: userMs.length },
    admin: { p50: percentile(adminMs, 50), p90: percentile(adminMs, 90), n: adminMs.length },
    statusCounts,
    namedCompare,
    at: new Date().toISOString(),
  };
  fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
