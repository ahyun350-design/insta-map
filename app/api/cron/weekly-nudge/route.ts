import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  ADMIN_USER_ID,
  WEEKLY_NUDGE_CONFIG_KEY,
  WEEKLY_NUDGE_TYPE,
  assignWeeklyNudgeVariant,
  buildWeeklyNudgeCopy,
  campaignForVariant,
  encodeWeeklyNudgeTargetText,
  resolveWeeklyNudgeSendMode,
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

async function ensureAdminTarget(
  admin: ReturnType<typeof getSupabaseAdmin>,
  targets: NudgeTarget[],
): Promise<NudgeTarget[]> {
  if (targets.some((t) => t.userId === ADMIN_USER_ID)) return targets;
  const { data: user } = await admin
    .from("users")
    .select("id,fcm_token")
    .eq("id", ADMIN_USER_ID)
    .maybeSingle();
  const token = (user as { fcm_token?: string | null } | null)?.fcm_token;
  if (!token) return targets;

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
  const variant = assignWeeklyNudgeVariant(ADMIN_USER_ID);
  const campaign = campaignForVariant(variant);
  const copy = buildWeeklyNudgeCopy({
    variant,
    placeName,
    placeCount: Math.max(1, placeCount),
  });
  return [
    ...targets,
    {
      userId: ADMIN_USER_ID,
      variant,
      campaign,
      title: copy.title,
      body: copy.body,
      targetText: encodeWeeklyNudgeTargetText(campaign, copy.body),
      placeCount: Math.max(1, placeCount),
      placeName,
    },
  ];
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

  try {
    let targets = await loadWeeklyNudgeTargets(admin);
    const summary = summarizeTargets(targets);

    if (sendMode.mode === "dry_run") {
      return NextResponse.json({
        ok: true,
        mode: "dry_run",
        enabled,
        eligible: summary.eligible,
        variantA: summary.variantA,
        variantB: summary.variantB,
        sent: 0,
      });
    }

    if (sendMode.mode === "admin_only") {
      targets = await ensureAdminTarget(admin, targets);
    }

    const toSend = filterTargetsForSendMode(
      targets,
      sendMode.mode === "admin_only" ? "admin_only" : "full",
    );

    let sent = 0;
    const errors: string[] = [];
    for (const t of toSend) {
      const r = await insertNudge(admin, t);
      if (r.ok) sent += 1;
      else if (r.error) errors.push(r.error.slice(0, 120));
    }

    return NextResponse.json({
      ok: true,
      mode: sendMode.mode,
      enabled,
      eligible: summary.eligible,
      variantA: summary.variantA,
      variantB: summary.variantB,
      sent,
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
