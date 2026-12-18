import { createHash } from "node:crypto";

export const WEEKLY_NUDGE_TYPE = "weekly_nudge" as const;
export const WEEKLY_NUDGE_CONFIG_KEY = "weekly_nudge_enabled";
export const WEEKLY_NUDGE_HOLDOUT_EVENT = "weekly_nudge_holdout" as const;
export const ADMIN_USER_ID = "63772749-e01b-4396-a41c-c17a4d3acfe6";

/** Holdout share of eligible users (stable hash). */
export const WEEKLY_NUDGE_HOLDOUT_PERCENT = 10;

export type WeeklyNudgeVariant = "a" | "b";
export type WeeklyNudgeCampaign = "weekly_a" | "weekly_b";

export type WeeklyNudgeSkipReason =
  | "quiet_hours"
  | "outside_send_window"
  | "already_sent_this_week";

export type WeeklyNudgeSendGate =
  | { ok: true }
  | { ok: false; reason: WeeklyNudgeSkipReason };

const MS_DAY = 24 * 60 * 60 * 1000;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
/** Thursday 18:30–20:30 KST inclusive (minutes from midnight). */
const SEND_WINDOW_START_MIN = 18 * 60 + 30;
const SEND_WINDOW_END_MIN = 20 * 60 + 30;

export type WeeklyNudgeCandidate = {
  userId: string;
  fcmTokenPresent: boolean;
  placeCount: number;
  latestPlaceName: string | null;
  lastAppOpenAt: string | null;
  lastWeeklyNudgeAt: string | null;
};

export type WeeklyNudgeSendMode =
  | { mode: "dry_run" }
  | { mode: "admin_only" }
  | { mode: "full" }
  | { mode: "blocked_disabled" };

/** KST calendar parts from a UTC/epoch instant. */
export function kstParts(nowMs: number = Date.now()): {
  year: number;
  month: number;
  day: number;
  /** 0=Sun … 4=Thu … 6=Sat */
  weekday: number;
  hour: number;
  minute: number;
  minutesFromMidnight: number;
} {
  const k = new Date(nowMs + KST_OFFSET_MS);
  return {
    year: k.getUTCFullYear(),
    month: k.getUTCMonth() + 1,
    day: k.getUTCDate(),
    weekday: k.getUTCDay(),
    hour: k.getUTCHours(),
    minute: k.getUTCMinutes(),
    minutesFromMidnight: k.getUTCHours() * 60 + k.getUTCMinutes(),
  };
}

/** 21:00–08:00 KST — never send (any mode with real inserts). */
export function isWeeklyNudgeQuietHours(nowMs: number = Date.now()): boolean {
  const { hour } = kstParts(nowMs);
  return hour >= 21 || hour < 8;
}

/** Thursday 18:30–20:30 KST inclusive. */
export function isWeeklyNudgeSendWindow(nowMs: number = Date.now()): boolean {
  const p = kstParts(nowMs);
  if (p.weekday !== 4) return false;
  return (
    p.minutesFromMidnight >= SEND_WINDOW_START_MIN &&
    p.minutesFromMidnight <= SEND_WINDOW_END_MIN
  );
}

/**
 * Real inserts (full + admin_only): Thu 18:30–20:30 KST only, never quiet hours.
 * already_sent_this_week applies to full only (admin mirror does not count).
 */
export function evaluateWeeklyNudgeSendGate(input: {
  nowMs?: number;
  mode: "full" | "admin_only";
  alreadySentThisWeek: boolean;
}): WeeklyNudgeSendGate {
  const nowMs = input.nowMs ?? Date.now();
  if (isWeeklyNudgeQuietHours(nowMs)) {
    return { ok: false, reason: "quiet_hours" };
  }
  if (!isWeeklyNudgeSendWindow(nowMs)) {
    return { ok: false, reason: "outside_send_window" };
  }
  if (input.mode === "full" && input.alreadySentThisWeek) {
    return { ok: false, reason: "already_sent_this_week" };
  }
  return { ok: true };
}

/** Admin always gets both A and B copy (same text/deeplink as users). Not in selection stats. */
export type AdminMirrorNudge = {
  userId: typeof ADMIN_USER_ID;
  variant: WeeklyNudgeVariant;
  campaign: WeeklyNudgeCampaign;
  title: string;
  body: string;
  targetText: string;
  placeCount: number;
  placeName: string | null;
};

export function buildAdminMirrorNudges(input: {
  placeName: string | null;
  placeCount: number;
}): AdminMirrorNudge[] {
  const placeCount = Math.max(1, input.placeCount);
  const placeName = input.placeName;
  return (["a", "b"] as const).map((variant) => {
    const campaign = campaignForVariant(variant);
    const copy = buildWeeklyNudgeCopy({ variant, placeName, placeCount });
    return {
      userId: ADMIN_USER_ID,
      variant,
      campaign,
      title: copy.title,
      body: copy.body,
      targetText: encodeWeeklyNudgeTargetText(campaign, copy.body),
      placeCount,
      placeName,
    };
  });
}

/** Stats / selection summaries never include admin. */
export function isWeeklyNudgeAdminUserId(userId: string | null | undefined): boolean {
  return typeof userId === "string" && userId === ADMIN_USER_ID;
}

/**
 * Start of this week's Thursday 00:00 KST (ISO UTC).
 * If before Thursday KST, uses previous Thursday.
 */
export function startOfNudgeWeekKstIso(nowMs: number = Date.now()): string {
  const k = new Date(nowMs + KST_OFFSET_MS);
  const daysSinceThu = (k.getUTCDay() - 4 + 7) % 7;
  const thuMidnightAsUtcFields = Date.UTC(
    k.getUTCFullYear(),
    k.getUTCMonth(),
    k.getUTCDate() - daysSinceThu,
    0,
    0,
    0,
    0,
  );
  return new Date(thuMidnightAsUtcFields - KST_OFFSET_MS).toISOString();
}

/** Stable A/B from user_id hash (A = even nibble, B = odd). */
export function assignWeeklyNudgeVariant(userId: string): WeeklyNudgeVariant {
  const hex = createHash("sha256").update(`weekly_nudge:v1:${userId}`).digest("hex");
  const n = parseInt(hex.slice(0, 8), 16);
  return n % 2 === 0 ? "a" : "b";
}

/** Fixed 10% holdout (orthogonal salt from A/B). */
export function isWeeklyNudgeHoldout(userId: string): boolean {
  const hex = createHash("sha256")
    .update(`weekly_nudge:holdout:v1:${userId}`)
    .digest("hex");
  const n = parseInt(hex.slice(0, 8), 16);
  return n % 100 < WEEKLY_NUDGE_HOLDOUT_PERCENT;
}

export function campaignForVariant(v: WeeklyNudgeVariant): WeeklyNudgeCampaign {
  return v === "a" ? "weekly_a" : "weekly_b";
}

export function buildWeeklyNudgeCopy(input: {
  variant: WeeklyNudgeVariant;
  placeName: string | null;
  placeCount: number;
}): { title: string; body: string } {
  if (input.variant === "a") {
    const name = (input.placeName || "장소").trim().slice(0, 40) || "장소";
    return {
      title: "핀맵",
      body: `지난주에 저장한 ${name}, 이번 주말에 가볼까요? 📍`,
    };
  }
  const n = Math.max(1, input.placeCount);
  return {
    title: "핀맵",
    body: `저장해둔 곳이 ${n}개 있어요. 이번 주말 코스로 묶어볼까요?`,
  };
}

export function isEligibleWeeklyNudge(
  c: WeeklyNudgeCandidate,
  nowMs: number = Date.now(),
): boolean {
  if (!c.fcmTokenPresent) return false;
  if (c.placeCount < 1) return false;
  if (c.lastAppOpenAt) {
    const t = Date.parse(c.lastAppOpenAt);
    if (Number.isFinite(t) && nowMs - t < 3 * MS_DAY) return false;
  }
  if (c.lastWeeklyNudgeAt) {
    const t = Date.parse(c.lastWeeklyNudgeAt);
    if (Number.isFinite(t) && nowMs - t < 6 * MS_DAY) return false;
  }
  return true;
}

/**
 * Default dry-run. only=admin → real send to admin only.
 * Full send only when app_config enabled AND not only=admin.
 */
export function resolveWeeklyNudgeSendMode(input: {
  onlyAdmin: boolean;
  enabled: boolean;
}): WeeklyNudgeSendMode {
  if (input.onlyAdmin) return { mode: "admin_only" };
  if (!input.enabled) return { mode: "dry_run" };
  return { mode: "full" };
}

/** target_text encodes campaign + display body for worker (pipe-separated). */
export function encodeWeeklyNudgeTargetText(
  campaign: WeeklyNudgeCampaign,
  body: string,
): string {
  return `${campaign}|${body}`;
}

export function parseWeeklyNudgeTargetText(raw: string | null | undefined): {
  campaign: WeeklyNudgeCampaign | null;
  body: string;
} {
  const s = String(raw ?? "").trim();
  const pipe = s.indexOf("|");
  if (pipe <= 0) return { campaign: null, body: s };
  const head = s.slice(0, pipe);
  const body = s.slice(pipe + 1);
  if (head === "weekly_a" || head === "weekly_b") {
    return { campaign: head, body };
  }
  return { campaign: null, body: s };
}
