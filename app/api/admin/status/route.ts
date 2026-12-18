/**
 * 관리자 서비스 상태 카드.
 * 집계는 public.admin_status() 단일 RPC. 45초 인메모리 캐시.
 * Claude 장애 경고는 RPC 외 extract_jobs / user_events로 보강.
 */
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { classifyClaudeFailCode } from "@/app/api/extract/_claudeFailCode";
import { extractFailCode } from "@/app/api/extract/_timing";
import { reclaimStaleExtractJobs } from "@/app/api/extract/_reclaim";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  computePipelineWarn,
  topFailCodes,
  type FailCodeTopEntry,
  type PipelineWarn,
} from "./_pipelineWarn";
import {
  computeMapGlStatusMetrics,
  emptyMapGlWindow,
  type MapGlStatusMetrics,
} from "./_mapGlMetrics";
import { countShareSaveUsers } from "./_shareMetrics";
import {
  countShareExtAuthFailsByReason,
  formatShareExtAuthFailSummary,
} from "./_shareAuthFailMetrics";
import {
  computeSearchKfMetrics,
  emptySearchKfMetrics,
  type SearchKfStatusMetrics,
} from "./_searchKfMetrics";
import { readUserSearchKfKakaoDay } from "@/lib/userSearchKfKakaoDay";
import { filterOutAdminStatusExcludedUsers } from "@/lib/adminStatusExcludeUsers";
import {
  computeWeeklyNudgeRevisitMetrics,
  emptyWeeklyNudgeMetrics,
  type WeeklyNudgeStatusMetrics,
} from "./_weeklyNudgeMetrics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ADMIN_USER_ID = "63772749-e01b-4396-a41c-c17a4d3acfe6";
const CACHE_TTL_MS = 45_000;

export type { PipelineWarn };
export { computePipelineWarn };

type AdminStatusBody = {
  today: { attempts: number; success: number; failed: number };
  last7Days: {
    attempts: number;
    success: number;
    failed: number;
    successRate: number;
  };
  lastSuccessAt: string | null;
  stuckJobs: number;
  recentFailures: Array<{ error_message: string | null; at: string | null }>;
  signups: { today: number; total: number };
  activeUsers7d: number;
  /** Distinct users: extract_timing entry∈{share,share_fallback} ∪ share_received (7d) */
  shareSaveUsers7d?: number;
  /** Share-extension extract/start 401s in 7d, by reason (display string) */
  shareExtAuthFail7dSummary?: string;
  /** Share-extension auth fail counts by reason (7d) */
  shareExtAuthFail7dByReason?: Record<string, number>;
  userEventsTotal: number;
  userEventsEstimated?: boolean;
  todayPlaces: {
    total: number;
    poi: number;
    poiRate: number | null;
  };
  /** Claude credit/auth in 30m, or ≥7/10 same *system* fail_code */
  pipelineWarn?: PipelineWarn;
  /** Recent failure reason top-3 (content + system), for admin panel line */
  recentFailTop3?: FailCodeTopEntry[];
  /** MapLibre timing / fallback / auto-off windows */
  mapGl?: MapGlStatusMetrics;
  /** Admin Kakao-first search fallback rate (7d) */
  searchKf?: SearchKfStatusMetrics;
  /** Anonymous user KF Kakao REST calls today (UTC day; no user/query). */
  userSearchKfKakaoCallsToday?: number;
  /** Last weekly_nudge round A/B send + 48h revisit. */
  weeklyNudge?: WeeklyNudgeStatusMetrics;
  timings?: Record<string, number>;
  cached?: boolean;
};

let cache: { at: number; body: AdminStatusBody } | null = null;

function asNumber(v: unknown, fallback = 0): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) {
    return Number(v);
  }
  return fallback;
}

function codeFromFailureMessage(msg: string | null | undefined): string {
  const claude = classifyClaudeFailCode(msg);
  if (claude) return claude;
  return extractFailCode(msg ?? "unknown");
}

async function loadPipelineWarn(
  admin: ReturnType<typeof getSupabaseAdmin>,
): Promise<{ pipelineWarn: PipelineWarn; recentFailTop3: FailCodeTopEntry[] }> {
  const since30 = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const failCodesLast30m: string[] = [];
  const failCodesLast10: string[] = [];

  try {
    const { data: recent30 } = await admin
      .from("extract_jobs")
      .select("error_message,updated_at")
      .eq("status", "failed")
      .gte("updated_at", since30)
      .order("updated_at", { ascending: false })
      .limit(50);
    for (const row of recent30 ?? []) {
      failCodesLast30m.push(codeFromFailureMessage(row.error_message as string | null));
    }
  } catch {
    /* ignore */
  }

  // Prefer normalized fail_code from extract_timing when present
  try {
    const { data: timingRows } = await admin
      .from("user_events")
      .select("meta,created_at")
      .eq("event", "extract_timing")
      .gte("created_at", since30)
      .order("created_at", { ascending: false })
      .limit(80);
    for (const row of timingRows ?? []) {
      const meta = (row.meta && typeof row.meta === "object" ? row.meta : {}) as {
        ok?: boolean;
        fail_code?: string | null;
      };
      if (meta.ok === false && typeof meta.fail_code === "string" && meta.fail_code) {
        failCodesLast30m.push(extractFailCode(meta.fail_code));
      }
    }
  } catch {
    /* ignore */
  }

  try {
    const { data: last10 } = await admin
      .from("extract_jobs")
      .select("error_message")
      .eq("status", "failed")
      .order("updated_at", { ascending: false })
      .limit(10);
    for (const row of last10 ?? []) {
      failCodesLast10.push(codeFromFailureMessage(row.error_message as string | null));
    }
  } catch {
    /* ignore */
  }

  return {
    pipelineWarn: computePipelineWarn({ failCodesLast30m, failCodesLast10 }),
    // Prefer last-10 window for the panel line; fall back to 30m pool.
    recentFailTop3: topFailCodes(
      failCodesLast10.length > 0 ? failCodesLast10 : failCodesLast30m,
      3,
    ),
  };
}

async function loadMapGlMetrics(
  admin: ReturnType<typeof getSupabaseAdmin>,
): Promise<MapGlStatusMetrics> {
  const since7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const events = ["map_gl_timing", "map_gl_fallback", "map_gl_auto_off"];
  try {
    const { data } = await admin
      .from("user_events")
      .select("event,meta,user_id,created_at")
      .in("event", events)
      .gte("created_at", since7d)
      .order("created_at", { ascending: false })
      .limit(4000);
    const rows7d = filterOutAdminStatusExcludedUsers(
      (data ?? []) as Array<{
        event: string;
        meta: unknown;
        user_id?: string | null;
        created_at?: string | null;
      }>,
    );
    const cut = new Date(since24h).getTime();
    const rows24h = rows7d.filter((r) => {
      const t = r.created_at ? Date.parse(r.created_at) : NaN;
      return Number.isFinite(t) && t >= cut;
    });
    return computeMapGlStatusMetrics({ rows24h, rows7d });
  } catch (e) {
    console.error("[admin/status] mapGl metrics", e);
    return { last24h: emptyMapGlWindow(), last7d: emptyMapGlWindow() };
  }
}

/** Route-side count only — does not change admin_status RPC / DB functions. */
async function loadSearchKfMetrics(
  admin: ReturnType<typeof getSupabaseAdmin>,
): Promise<SearchKfStatusMetrics> {
  const since7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  try {
    const { data } = await admin
      .from("user_events")
      .select("event,meta,user_id")
      .eq("event", "admin_map_search")
      .gte("created_at", since7d)
      .order("created_at", { ascending: false })
      .limit(4000);
    return computeSearchKfMetrics(
      filterOutAdminStatusExcludedUsers(
        (data ?? []) as Array<{
          event: string;
          meta: unknown;
          user_id?: string | null;
        }>,
      ),
    );
  } catch (e) {
    console.error("[admin/status] searchKf metrics", e);
    return emptySearchKfMetrics();
  }
}

async function loadWeeklyNudgeMetrics(
  admin: ReturnType<typeof getSupabaseAdmin>,
): Promise<WeeklyNudgeStatusMetrics> {
  const since30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  try {
    const { data: notifs } = await admin
      .from("notifications")
      .select("user_id,created_at,target_id")
      .eq("type", "weekly_nudge")
      .gte("created_at", since30d)
      .order("created_at", { ascending: false })
      .limit(2000);
    const filteredNotifs = filterOutAdminStatusExcludedUsers(
      (notifs ?? []) as Array<{
        user_id?: string | null;
        created_at: string;
        target_id: string | null;
        meta?: unknown;
      }>,
    ).filter((n) => n.user_id !== ADMIN_USER_ID && typeof n.user_id === "string");

    const { data: holdoutRecent } = await admin
      .from("user_events")
      .select("user_id,created_at")
      .eq("event", "weekly_nudge_holdout")
      .gte("created_at", since30d)
      .order("created_at", { ascending: false })
      .limit(2000);

    const holdoutPreview = filterOutAdminStatusExcludedUsers(
      (holdoutRecent ?? []) as Array<{
        user_id?: string | null;
        created_at: string;
        meta?: unknown;
      }>,
    ).filter((o) => o.user_id !== ADMIN_USER_ID && typeof o.user_id === "string");

    if (filteredNotifs.length === 0 && holdoutPreview.length === 0) {
      return emptyWeeklyNudgeMetrics();
    }

    const newest =
      filteredNotifs[0]?.created_at ?? holdoutPreview[0]?.created_at ?? null;
    const openSince = newest
      ? new Date(Date.parse(newest) - 2 * 60 * 60 * 1000).toISOString()
      : since30d;
    const openUntil = newest
      ? new Date(Date.parse(newest) + 48 * 60 * 60 * 1000).toISOString()
      : new Date().toISOString();

    const { data: opens } = await admin
      .from("user_events")
      .select("user_id,created_at")
      .eq("event", "app_open")
      .gte("created_at", openSince)
      .lte("created_at", openUntil)
      .order("created_at", { ascending: false })
      .limit(5000);

    const holdoutRows = holdoutPreview.filter((h) => {
      const t = Date.parse(h.created_at);
      return (
        Number.isFinite(t) &&
        t >= Date.parse(openSince) &&
        t <= Date.parse(openUntil)
      );
    });

    const filteredOpens = filterOutAdminStatusExcludedUsers(
      (opens ?? []) as Array<{
        user_id?: string | null;
        created_at: string;
        meta?: unknown;
      }>,
    ).filter((o) => o.user_id !== ADMIN_USER_ID && typeof o.user_id === "string");

    const filteredHoldouts = filterOutAdminStatusExcludedUsers(
      (holdoutRows ?? []) as Array<{
        user_id?: string | null;
        created_at: string;
        meta?: unknown;
      }>,
    ).filter((o) => o.user_id !== ADMIN_USER_ID && typeof o.user_id === "string");

    const { data: pushRows } = await admin
      .from("user_events")
      .select("user_id,created_at,meta")
      .eq("event", "push_result")
      .gte("created_at", openSince)
      .lte("created_at", openUntil)
      .order("created_at", { ascending: false })
      .limit(5000);

    const filteredPush = filterOutAdminStatusExcludedUsers(
      (pushRows ?? []) as Array<{
        user_id?: string | null;
        created_at: string;
        meta?: unknown;
      }>,
    ).filter((o) => o.user_id !== ADMIN_USER_ID);

    return computeWeeklyNudgeRevisitMetrics(
      filteredNotifs.map((n) => ({
        user_id: String(n.user_id),
        created_at: n.created_at,
        target_id: n.target_id,
      })),
      filteredOpens.map((o) => ({
        user_id: String(o.user_id),
        created_at: o.created_at,
      })),
      filteredHoldouts.map((o) => ({
        user_id: String(o.user_id),
        created_at: o.created_at,
      })),
      filteredPush.map((o) => ({
        user_id: typeof o.user_id === "string" ? o.user_id : null,
        created_at: o.created_at,
        meta:
          o.meta && typeof o.meta === "object"
            ? (o.meta as { notif_type?: unknown; fcm_status?: unknown })
            : null,
      })),
    );
  } catch (e) {
    console.error("[admin/status] weeklyNudge metrics", e);
    return emptyWeeklyNudgeMetrics();
  }
}

async function loadShareSaveUsers7d(
  admin: ReturnType<typeof getSupabaseAdmin>,
): Promise<number> {
  const since7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  try {
    const { data } = await admin
      .from("user_events")
      .select("event,meta,user_id")
      .in("event", ["extract_timing", "share_received"])
      .gte("created_at", since7d)
      .order("created_at", { ascending: false })
      .limit(5000);
    return countShareSaveUsers(
      filterOutAdminStatusExcludedUsers(
        (data ?? []) as Array<{
          event: string;
          meta: unknown;
          user_id?: string | null;
        }>,
      ),
    );
  } catch (e) {
    console.error("[admin/status] shareSaveUsers7d", e);
    return 0;
  }
}

async function loadShareExtAuthFails7d(
  admin: ReturnType<typeof getSupabaseAdmin>,
): Promise<{ byReason: Record<string, number>; summary: string }> {
  const since7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  try {
    const { data } = await admin
      .from("user_events")
      .select("event,meta")
      .eq("event", "extract_start_auth_fail")
      .gte("created_at", since7d)
      .order("created_at", { ascending: false })
      .limit(5000);
    const byReason = countShareExtAuthFailsByReason(
      (data ?? []) as Array<{ event: string; meta: unknown }>,
    );
    return { byReason, summary: formatShareExtAuthFailSummary(byReason) };
  } catch (e) {
    console.error("[admin/status] shareExtAuthFail7d", e);
    return { byReason: {}, summary: "0건" };
  }
}

function normalizeRpcPayload(raw: unknown): AdminStatusBody {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const today = (o.today && typeof o.today === "object" ? o.today : {}) as Record<
    string,
    unknown
  >;
  const last7 = (
    o.last7Days && typeof o.last7Days === "object" ? o.last7Days : {}
  ) as Record<string, unknown>;
  const signups = (
    o.signups && typeof o.signups === "object" ? o.signups : {}
  ) as Record<string, unknown>;
  const todayPlaces = (
    o.todayPlaces && typeof o.todayPlaces === "object" ? o.todayPlaces : {}
  ) as Record<string, unknown>;

  const recentRaw = Array.isArray(o.recentFailures) ? o.recentFailures : [];
  const recentFailures = recentRaw.map((row) => {
    const r = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
    return {
      error_message:
        typeof r.error_message === "string" || r.error_message === null
          ? (r.error_message as string | null)
          : null,
      at:
        typeof r.at === "string" || r.at === null ? (r.at as string | null) : null,
    };
  });

  const poiRateRaw = todayPlaces.poiRate;
  const poiRate =
    poiRateRaw === null || poiRateRaw === undefined
      ? null
      : asNumber(poiRateRaw, 0);

  return {
    today: {
      attempts: asNumber(today.attempts),
      success: asNumber(today.success),
      failed: asNumber(today.failed),
    },
    last7Days: {
      attempts: asNumber(last7.attempts),
      success: asNumber(last7.success),
      failed: asNumber(last7.failed),
      successRate: asNumber(last7.successRate),
    },
    lastSuccessAt:
      typeof o.lastSuccessAt === "string" || o.lastSuccessAt === null
        ? (o.lastSuccessAt as string | null)
        : null,
    stuckJobs: asNumber(o.stuckJobs),
    recentFailures,
    signups: {
      today: asNumber(signups.today),
      total: asNumber(signups.total),
    },
    activeUsers7d: asNumber(o.activeUsers7d),
    userEventsTotal: asNumber(o.userEventsTotal),
    userEventsEstimated: o.userEventsEstimated !== false,
    todayPlaces: {
      total: asNumber(todayPlaces.total),
      poi: asNumber(todayPlaces.poi),
      poiRate,
    },
  };
}

export async function GET(req: Request) {
  const t0 = Date.now();
  const timings: Record<string, number> = {};
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
    if (!supabaseUrl || !anonKey) {
      return NextResponse.json({ error: "server_misconfigured" }, { status: 500 });
    }

    const authHeader =
      req.headers.get("authorization") || req.headers.get("Authorization");
    if (!authHeader?.toLowerCase().startsWith("bearer ")) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
    const jwt = authHeader.slice(7).trim();

    const tAuth = Date.now();
    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${jwt}` } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser(jwt);
    timings.auth_ms = Date.now() - tAuth;
    const authUser = userData?.user;
    if (userErr || !authUser) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
    if (authUser.id !== ADMIN_USER_ID) {
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    }

    const bypassCache =
      new URL(req.url).searchParams.get("nocache") === "1" ||
      new URL(req.url).searchParams.get("t") != null;

    if (!bypassCache && cache && Date.now() - cache.at < CACHE_TTL_MS) {
      timings.total_ms = Date.now() - t0;
      timings.cache_hit = 1;
      return NextResponse.json(
        { ...cache.body, timings, cached: true },
        {
          headers: {
            "Cache-Control": `private, max-age=${Math.floor(CACHE_TTL_MS / 1000)}`,
          },
        },
      );
    }

    let admin: ReturnType<typeof getSupabaseAdmin>;
    try {
      admin = getSupabaseAdmin();
    } catch (e) {
      console.error("[admin/status] admin client", e);
      return NextResponse.json({ error: "server_misconfigured" }, { status: 500 });
    }

    const tReclaim = Date.now();
    try {
      await reclaimStaleExtractJobs(admin);
    } catch (e) {
      console.error("[admin/status] reclaim", e);
    }
    timings.reclaim_ms = Date.now() - tReclaim;

    const tRpc = Date.now();
    const { data, error } = await admin.rpc("admin_status");
    timings.admin_status_rpc_ms = Date.now() - tRpc;
    if (error) {
      console.error("[admin/status] rpc", error);
      throw error;
    }

    const body = normalizeRpcPayload(data);
    const tWarn = Date.now();
    const { pipelineWarn, recentFailTop3 } = await loadPipelineWarn(admin);
    timings.pipeline_warn_ms = Date.now() - tWarn;
    const tMapGl = Date.now();
    const mapGl = await loadMapGlMetrics(admin);
    timings.map_gl_ms = Date.now() - tMapGl;
    const tShare = Date.now();
    const shareSaveUsers7d = await loadShareSaveUsers7d(admin);
    timings.share_save_users_ms = Date.now() - tShare;
    const tShareAuthFail = Date.now();
    const shareExtAuth = await loadShareExtAuthFails7d(admin);
    timings.share_ext_auth_fail_ms = Date.now() - tShareAuthFail;
    const tSearchKf = Date.now();
    const searchKf = await loadSearchKfMetrics(admin);
    timings.search_kf_ms = Date.now() - tSearchKf;
    const tWeeklyNudge = Date.now();
    const weeklyNudge = await loadWeeklyNudgeMetrics(admin);
    timings.weekly_nudge_ms = Date.now() - tWeeklyNudge;
    let userSearchKfKakaoCallsToday = 0;
    try {
      userSearchKfKakaoCallsToday = (await readUserSearchKfKakaoDay()).calls;
    } catch (e) {
      console.error("[admin/status] userSearchKf kakao day", e);
    }
    const withWarn: AdminStatusBody = {
      ...body,
      pipelineWarn,
      recentFailTop3,
      mapGl,
      searchKf,
      userSearchKfKakaoCallsToday,
      shareSaveUsers7d,
      shareExtAuthFail7dByReason: shareExtAuth.byReason,
      shareExtAuthFail7dSummary: shareExtAuth.summary,
      weeklyNudge,
    };
    cache = { at: Date.now(), body: withWarn };
    timings.total_ms = Date.now() - t0;

    return NextResponse.json(
      { ...withWarn, timings, cached: false },
      {
        headers: {
          "Cache-Control": `private, max-age=${Math.floor(CACHE_TTL_MS / 1000)}`,
        },
      },
    );
  } catch (error) {
    console.error("[admin/status]", error);
    return NextResponse.json({ error: "status_failed" }, { status: 500 });
  }
}
