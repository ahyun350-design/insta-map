import type { SupabaseClient } from "@supabase/supabase-js";
import { isAdminStatusExcludedUserId } from "@/lib/adminStatusExcludeUsers";
import {
  ADMIN_USER_ID,
  WEEKLY_NUDGE_TYPE,
  assignWeeklyNudgeVariant,
  buildWeeklyNudgeCopy,
  campaignForVariant,
  encodeWeeklyNudgeTargetText,
  isEligibleWeeklyNudge,
  isWeeklyNudgeHoldout,
  type WeeklyNudgeCandidate,
  type WeeklyNudgeVariant,
} from "@/lib/weeklyNudge";

export type NudgeTarget = {
  userId: string;
  variant: WeeklyNudgeVariant;
  campaign: ReturnType<typeof campaignForVariant>;
  title: string;
  body: string;
  targetText: string;
  placeCount: number;
  placeName: string | null;
};

export type WeeklyNudgeSelection = {
  /** Eligible non-holdout targets to send (A/B). */
  targets: NudgeTarget[];
  /** Eligible holdout user ids (no send). */
  holdoutUserIds: string[];
};

type UserRow = { id: string; fcm_token: string | null };

/**
 * Load candidates with places ≥1 and fcm_token, attach last app_open / weekly_nudge.
 * Splits 10% holdout (hash) from sendable A/B targets.
 */
export async function loadWeeklyNudgeTargets(
  admin: SupabaseClient,
  nowMs: number = Date.now(),
): Promise<WeeklyNudgeSelection> {
  const { data: users, error: usersErr } = await admin
    .from("users")
    .select("id,fcm_token")
    .not("fcm_token", "is", null);
  if (usersErr) throw usersErr;

  const withToken = ((users || []) as UserRow[]).filter(
    (u) => typeof u.fcm_token === "string" && u.fcm_token.trim().length > 0,
  );
  if (withToken.length === 0) return { targets: [], holdoutUserIds: [] };

  const ids = withToken.map((u) => u.id);
  const placeCount = new Map<string, number>();
  const latestName = new Map<string, string>();

  const chunk = 200;
  for (let i = 0; i < ids.length; i += chunk) {
    const slice = ids.slice(i, i + chunk);
    const { data: places, error } = await admin
      .from("places")
      .select("user_id,name,created_at")
      .in("user_id", slice)
      .order("created_at", { ascending: false });
    if (error) throw error;
    for (const p of places || []) {
      const uid = String((p as { user_id: string }).user_id);
      placeCount.set(uid, (placeCount.get(uid) || 0) + 1);
      if (!latestName.has(uid)) {
        const name = String((p as { name?: string }).name || "").trim();
        if (name) latestName.set(uid, name);
      }
    }
  }

  const sinceApp = new Date(nowMs - 3 * 24 * 60 * 60 * 1000).toISOString();
  const sinceNudge = new Date(nowMs - 6 * 24 * 60 * 60 * 1000).toISOString();
  const lastAppOpen = new Map<string, string>();
  const lastNudge = new Map<string, string>();

  for (let i = 0; i < ids.length; i += chunk) {
    const slice = ids.slice(i, i + chunk);
    const { data: opens, error } = await admin
      .from("user_events")
      .select("user_id,created_at")
      .eq("event", "app_open")
      .in("user_id", slice)
      .gte("created_at", sinceApp)
      .order("created_at", { ascending: false });
    if (error) throw error;
    for (const row of opens || []) {
      const uid = String((row as { user_id: string }).user_id);
      if (!lastAppOpen.has(uid)) {
        lastAppOpen.set(uid, String((row as { created_at: string }).created_at));
      }
    }
  }

  for (let i = 0; i < ids.length; i += chunk) {
    const slice = ids.slice(i, i + chunk);
    const { data: nudges, error } = await admin
      .from("notifications")
      .select("user_id,created_at")
      .eq("type", WEEKLY_NUDGE_TYPE)
      .in("user_id", slice)
      .gte("created_at", sinceNudge)
      .order("created_at", { ascending: false });
    if (error) throw error;
    for (const row of nudges || []) {
      const uid = String((row as { user_id: string }).user_id);
      if (!lastNudge.has(uid)) {
        lastNudge.set(uid, String((row as { created_at: string }).created_at));
      }
    }
  }

  const targets: NudgeTarget[] = [];
  const holdoutUserIds: string[] = [];

  for (const u of withToken) {
    if (u.id === ADMIN_USER_ID) continue;
    if (isAdminStatusExcludedUserId(u.id)) continue;

    const candidate: WeeklyNudgeCandidate = {
      userId: u.id,
      fcmTokenPresent: true,
      placeCount: placeCount.get(u.id) || 0,
      latestPlaceName: latestName.get(u.id) || null,
      lastAppOpenAt: lastAppOpen.get(u.id) || null,
      lastWeeklyNudgeAt: lastNudge.get(u.id) || null,
    };
    if (!isEligibleWeeklyNudge(candidate, nowMs)) continue;

    if (isWeeklyNudgeHoldout(u.id)) {
      holdoutUserIds.push(u.id);
      continue;
    }

    const variant = assignWeeklyNudgeVariant(u.id);
    const campaign = campaignForVariant(variant);
    const copy = buildWeeklyNudgeCopy({
      variant,
      placeName: candidate.latestPlaceName,
      placeCount: candidate.placeCount,
    });
    targets.push({
      userId: u.id,
      variant,
      campaign,
      title: copy.title,
      body: copy.body,
      targetText: encodeWeeklyNudgeTargetText(campaign, copy.body),
      placeCount: candidate.placeCount,
      placeName: candidate.latestPlaceName,
    });
  }
  return { targets, holdoutUserIds };
}

export function summarizeTargets(
  targets: NudgeTarget[],
  holdoutCount: number = 0,
) {
  let a = 0;
  let b = 0;
  for (const t of targets) {
    if (t.variant === "a") a += 1;
    else b += 1;
  }
  return {
    eligible: targets.length + holdoutCount,
    variantA: a,
    variantB: b,
    holdout: holdoutCount,
  };
}

export function filterTargetsForSendMode(
  targets: NudgeTarget[],
  mode: "dry_run" | "admin_only" | "full",
): NudgeTarget[] {
  if (mode === "dry_run") return [];
  if (mode === "admin_only") {
    return targets.filter((t) => t.userId === ADMIN_USER_ID);
  }
  return targets;
}
