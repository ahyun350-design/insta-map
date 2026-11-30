import { createHash } from "node:crypto";

export const WEEKLY_NUDGE_TYPE = "weekly_nudge" as const;
export const WEEKLY_NUDGE_CONFIG_KEY = "weekly_nudge_enabled";
export const ADMIN_USER_ID = "63772749-e01b-4396-a41c-c17a4d3acfe6";

export type WeeklyNudgeVariant = "a" | "b";
export type WeeklyNudgeCampaign = "weekly_a" | "weekly_b";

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

const MS_DAY = 24 * 60 * 60 * 1000;

/** Stable A/B from user_id hash (A = even nibble, B = odd). */
export function assignWeeklyNudgeVariant(userId: string): WeeklyNudgeVariant {
  const hex = createHash("sha256").update(`weekly_nudge:v1:${userId}`).digest("hex");
  const n = parseInt(hex.slice(0, 8), 16);
  return n % 2 === 0 ? "a" : "b";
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
