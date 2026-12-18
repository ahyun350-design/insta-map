import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  ADMIN_USER_ID,
  WEEKLY_NUDGE_CONFIG_KEY,
  WEEKLY_NUDGE_HOLDOUT_EVENT,
  WEEKLY_NUDGE_TYPE,
  buildAdminMirrorNudges,
  evaluateWeeklyNudgeSendGate,
  resolveWeeklyNudgeSendMode,
  startOfNudgeWeekKstIso,
  type AdminMirrorNudge,
} from "@/lib/weeklyNudge";
import {
  filterTargetsForSendMode,
  loadWeeklyNudgeTargets,
  summarizeTargets,
  type NudgeTarget,
} from "./_select";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function readSecret(req: Request): string | null {
  const dedicated = req.headers.get("x-rematch-secret")?.trim();
  if (dedicated) return dedicated;
  const auth = req.headers.get("authorization") || req.headers.get("Authorization");
  if (auth?.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return null;
}

async function readEnabled(admin: ReturnType<typeof getSupabaseAdmin>): Promise<boolean> {
  const { data, error } = await admin
    .from("app_config")
    .select("value")
    .eq("key", WEEKLY_NUDGE_CONFIG_KEY)
    .maybeSingle();
  if (error || !data) return false;
  const v = (data as { value: unknown }).value;
  if (v === true || v === "true") return true;
  if (typeof v === "boolean") return v;
  return false;
}

/** True if any non-admin weekly_nudge was inserted since this week's Thursday 00:00 KST. */
async function hasSentThisNudgeWeek(
  admin: ReturnType<typeof getSupabaseAdmin>,
  nowMs: number,
): Promise<boolean> {
  const since = startOfNudgeWeekKstIso(nowMs);
  const { count, error } = await admin
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("type", WEEKLY_NUDGE_TYPE)
    .neq("user_id", ADMIN_USER_ID)
    .gte("created_at", since)
    .limit(1);
  if (error) throw error;
  return (count ?? 0) > 0;
}

/** Load admin place context for A/B mirror copy (eligibility ignored). */
async function loadAdminMirrorNudges(
  admin: ReturnType<typeof getSupabaseAdmin>,
): Promise<AdminMirrorNudge[]> {
  const { data: user } = await admin
    .from("users")
    .select("id,fcm_token")
    .eq("id", ADMIN_USER_ID)
    .maybeSingle();
  const token = (user as { fcm_token?: string | null } | null)?.fcm_token;
  if (!token || !String(token).trim()) return [];

  const { count } = await admin
    .from("places")
    .select("id", { count: "exact", head: true })
    .eq("user_id", ADMIN_USER_ID);
  const placeCount = count ?? 0;
  const { data: latest } = await admin
    .from("places")
    .select("name")
    .eq("user_id", ADMIN_USER_ID)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const placeName =
    typeof (latest as { name?: string } | null)?.name === "string"
      ? String((latest as { name: string }).name)
      : null;
  return buildAdminMirrorNudges({ placeName, placeCount });
}

function mirrorToTarget(m: AdminMirrorNudge): NudgeTarget {
  return {
    userId: m.userId,
    variant: m.variant,
    campaign: m.campaign,
    title: m.title,
    body: m.body,
    targetText: m.targetText,
    placeCount: m.placeCount,
    placeName: m.placeName,
  };
}

async function insertNudge(
  admin: ReturnType<typeof getSupabaseAdmin>,
  t: NudgeTarget,
): Promise<{ ok: boolean; error?: string }> {
  const id =
    typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const { error } = await admin.from("notifications").insert({
    id,
    user_id: t.userId,
    type: WEEKLY_NUDGE_TYPE,
    actor_id: t.userId,
    actor_username: "",
    target_id: t.campaign,
    target_text: t.targetText,
    read: false,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

async function recordHoldouts(
  admin: ReturnType<typeof getSupabaseAdmin>,
  userIds: string[],
  nowMs: number,
): Promise<number> {
  if (userIds.length === 0) return 0;
  const week = startOfNudgeWeekKstIso(nowMs);
  let n = 0;
  const chunk = 100;
  for (let i = 0; i < userIds.length; i += chunk) {
    const slice = userIds.slice(i, i + chunk);
    const rows = slice.map((user_id) => ({
      user_id,
      event: WEEKLY_NUDGE_HOLDOUT_EVENT,
      meta: { week, campaign: "holdout" },
    }));
    const { error } = await admin.from("user_events").insert(rows);
    if (!error) n += slice.length;
    else console.error("[cron/weekly-nudge] holdout insert", error.message);
  }
  return n;
}

export async function GET(req: Request) {
  return handle(req);
}

export async function POST(req: Request) {
  return handle(req);
}

async function handle(req: Request) {
  const expected = process.env.REMATCH_SECRET?.trim();
  if (!expected) {
    return NextResponse.json({ error: "server_misconfigured" }, { status: 500 });
  }
  const provided = readSecret(req);
  if (!provided || provided !== expected) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let admin: ReturnType<typeof getSupabaseAdmin>;
  try {
    admin = getSupabaseAdmin();
  } catch {
    return NextResponse.json({ error: "server_misconfigured" }, { status: 500 });
  }

  const url = new URL(req.url);
  const onlyAdmin =
    url.searchParams.get("only") === "admin" ||
    url.searchParams.get("onlyAdmin") === "1";
  const enabled = await readEnabled(admin);
  const sendMode = resolveWeeklyNudgeSendMode({ onlyAdmin, enabled });
  const nowMs = Date.now();

  try {
    const selection = await loadWeeklyNudgeTargets(admin, nowMs);
    const targets = selection.targets;
    const holdoutUserIds = selection.holdoutUserIds;
    const summary = summarizeTargets(targets, holdoutUserIds.length);

    if (sendMode.mode === "dry_run") {
      return NextResponse.json({
        ok: true,
        mode: "dry_run",
        enabled,
        eligible: summary.eligible,
        variantA: summary.variantA,
        variantB: summary.variantB,
        holdout: summary.holdout,
        sent: 0,
        adminSent: 0,
      });
    }

    const mode = sendMode.mode === "admin_only" ? "admin_only" : "full";
    const alreadySentThisWeek =
      mode === "full" ? await hasSentThisNudgeWeek(admin, nowMs) : false;
    const gate = evaluateWeeklyNudgeSendGate({
      nowMs,
      mode,
      alreadySentThisWeek,
    });
    if (!gate.ok) {
      return NextResponse.json({
        ok: true,
        mode: "skip",
        skipReason: gate.reason,
        enabled,
        eligible: summary.eligible,
        variantA: summary.variantA,
        variantB: summary.variantB,
        holdout: summary.holdout,
        sent: 0,
        adminSent: 0,
      });
    }

    const userToSend = filterTargetsForSendMode(
      targets,
      sendMode.mode === "admin_only" ? "admin_only" : "full",
    );
    // admin_only: user list empty; still mirror A+B to admin below.
    const adminMirrors = (await loadAdminMirrorNudges(admin)).map(mirrorToTarget);

    let sent = 0;
    let adminSent = 0;
    const errors: string[] = [];

    if (sendMode.mode === "full") {
      for (const t of userToSend) {
        const r = await insertNudge(admin, t);
        if (r.ok) sent += 1;
        else if (r.error) errors.push(r.error.slice(0, 120));
      }
    }

    for (const t of adminMirrors) {
      const r = await insertNudge(admin, t);
      if (r.ok) adminSent += 1;
      else if (r.error) errors.push(r.error.slice(0, 120));
    }

    let holdoutRecorded = 0;
    if (sendMode.mode === "full") {
      holdoutRecorded = await recordHoldouts(admin, holdoutUserIds, nowMs);
    }

    return NextResponse.json({
      ok: true,
      mode: sendMode.mode,
      enabled,
      eligible: summary.eligible,
      variantA: summary.variantA,
      variantB: summary.variantB,
      holdout: summary.holdout,
      holdoutRecorded,
      sent,
      adminSent,
      errors: errors.slice(0, 5),
    });
  } catch (e) {
    console.error("[cron/weekly-nudge]", e);
    return NextResponse.json(
      { error: "failed", message: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}
