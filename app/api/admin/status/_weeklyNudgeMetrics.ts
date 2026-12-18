/**
 * Last weekly_nudge round → A/B send + holdout + 48h revisit (app_open).
 * Pure helpers for admin status card; no PII in output.
 * Caller must exclude admin (+ E2E) rows before calling.
 */

import { ADMIN_USER_ID } from "@/lib/weeklyNudge";

export type WeeklyNudgeNotifRow = {
  user_id: string;
  created_at: string;
  target_id: string | null;
};

export type WeeklyNudgeAppOpenRow = {
  user_id: string;
  created_at: string;
};

export type WeeklyNudgeHoldoutRow = {
  user_id: string;
  created_at: string;
};

export type WeeklyNudgePushResultRow = {
  user_id: string | null;
  created_at: string;
  meta?: { notif_type?: unknown; fcm_status?: unknown } | null;
};

export type WeeklyNudgeStatusMetrics = {
  lastRoundAt: string | null;
  /** KST wall clock `YYYY-MM-DD HH:mm` */
  lastRoundAtKst: string | null;
  /** Non-admin notifications in last round (= 대상 수). */
  targetCount: number;
  /** Non-admin push_result fcm_status 200 in round window. */
  deliverySuccess: number;
  sent: number;
  sentA: number;
  sentB: number;
  holdout: number;
  revisit48hA: number;
  revisit48hB: number;
  revisit48hHoldout: number;
};

const MS_48H = 48 * 60 * 60 * 1000;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
/** Cluster notifications within this window as one "round". */
const ROUND_CLUSTER_MS = 2 * 60 * 60 * 1000;

export function emptyWeeklyNudgeMetrics(): WeeklyNudgeStatusMetrics {
  return {
    lastRoundAt: null,
    lastRoundAtKst: null,
    targetCount: 0,
    deliverySuccess: 0,
    sent: 0,
    sentA: 0,
    sentB: 0,
    holdout: 0,
    revisit48hA: 0,
    revisit48hB: 0,
    revisit48hHoldout: 0,
  };
}

export function formatWeeklyNudgeKst(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const k = new Date(ms + KST_OFFSET_MS);
  const y = k.getUTCFullYear();
  const m = String(k.getUTCMonth() + 1).padStart(2, "0");
  const d = String(k.getUTCDate()).padStart(2, "0");
  const hh = String(k.getUTCHours()).padStart(2, "0");
  const mm = String(k.getUTCMinutes()).padStart(2, "0");
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

/** Drop admin (and optional extra ids) from notification / event rows for stats. */
export function excludeAdminFromWeeklyNudgeRows<
  T extends { user_id?: string | null },
>(rows: T[], extraExclude: ReadonlySet<string> = new Set()): T[] {
  return rows.filter((row) => {
    const uid = typeof row.user_id === "string" ? row.user_id : "";
    if (!uid) return false;
    if (uid === ADMIN_USER_ID) return false;
    if (extraExclude.has(uid)) return false;
    return true;
  });
}

/** Pick the newest round cluster (by max created_at). */
export function selectLastWeeklyNudgeRound(
  rows: WeeklyNudgeNotifRow[],
): WeeklyNudgeNotifRow[] {
  if (rows.length === 0) return [];
  const sorted = [...rows].sort(
    (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at),
  );
  const newest = Date.parse(sorted[0].created_at);
  if (!Number.isFinite(newest)) return [];
  return sorted.filter((r) => {
    const t = Date.parse(r.created_at);
    return Number.isFinite(t) && newest - t <= ROUND_CLUSTER_MS;
  });
}

export function computeWeeklyNudgeRevisitMetrics(
  notifs: WeeklyNudgeNotifRow[],
  opens: WeeklyNudgeAppOpenRow[],
  holdouts: WeeklyNudgeHoldoutRow[] = [],
  pushResults: WeeklyNudgePushResultRow[] = [],
): WeeklyNudgeStatusMetrics {
  const round = selectLastWeeklyNudgeRound(notifs);
  if (round.length === 0 && holdouts.length === 0) {
    return emptyWeeklyNudgeMetrics();
  }

  const byUser = new Map<string, { at: number; camp: string }>();
  let lastRoundAt: string | null = null;
  let lastMs = 0;
  let roundMin = Number.POSITIVE_INFINITY;
  let roundMax = 0;
  for (const n of round) {
    const uid = String(n.user_id || "").trim();
    if (!uid || uid === ADMIN_USER_ID) continue;
    const at = Date.parse(n.created_at);
    if (!Number.isFinite(at)) continue;
    if (at >= lastMs) {
      lastMs = at;
      lastRoundAt = n.created_at;
    }
    roundMin = Math.min(roundMin, at);
    roundMax = Math.max(roundMax, at);
    if (!byUser.has(uid)) {
      byUser.set(uid, { at, camp: String(n.target_id || "") });
    }
  }

  const holdoutAnchor =
    lastMs ||
    Math.max(
      0,
      ...holdouts.map((h) => Date.parse(h.created_at)).filter(Number.isFinite),
    );
  const holdoutByUser = new Map<string, number>();
  for (const h of holdouts) {
    const uid = String(h.user_id || "").trim();
    if (!uid || uid === ADMIN_USER_ID) continue;
    const at = Date.parse(h.created_at);
    if (!Number.isFinite(at)) continue;
    if (holdoutAnchor && Math.abs(at - holdoutAnchor) > ROUND_CLUSTER_MS) continue;
    if (!holdoutByUser.has(uid)) holdoutByUser.set(uid, at);
    if (at >= lastMs) {
      lastMs = at;
      lastRoundAt = h.created_at;
    }
    roundMin = Math.min(roundMin, at);
    roundMax = Math.max(roundMax, at);
  }

  const opensByUser = new Map<string, number[]>();
  for (const o of opens) {
    const uid = String(o.user_id || "").trim();
    if (!uid || uid === ADMIN_USER_ID) continue;
    const t = Date.parse(o.created_at);
    if (!Number.isFinite(t)) continue;
    if (!opensByUser.has(uid)) opensByUser.set(uid, []);
    opensByUser.get(uid)!.push(t);
  }

  let sentA = 0;
  let sentB = 0;
  let revisit48hA = 0;
  let revisit48hB = 0;

  for (const [uid, info] of byUser) {
    const isA = info.camp === "weekly_a";
    const isB = info.camp === "weekly_b";
    if (isA) sentA += 1;
    else if (isB) sentB += 1;

    const times = opensByUser.get(uid) || [];
    const hit = times.some((t) => t >= info.at && t <= info.at + MS_48H);
    if (!hit) continue;
    if (isA) revisit48hA += 1;
    else if (isB) revisit48hB += 1;
  }

  let revisit48hHoldout = 0;
  for (const [uid, at] of holdoutByUser) {
    const times = opensByUser.get(uid) || [];
    if (times.some((t) => t >= at && t <= at + MS_48H)) revisit48hHoldout += 1;
  }

  const windowStart = Number.isFinite(roundMin) ? roundMin - 5 * 60 * 1000 : 0;
  const windowEnd = roundMax ? roundMax + 30 * 60 * 1000 : 0;
  let deliverySuccess = 0;
  for (const p of pushResults) {
    const uid = typeof p.user_id === "string" ? p.user_id : "";
    if (uid === ADMIN_USER_ID) continue;
    const at = Date.parse(p.created_at);
    if (!Number.isFinite(at) || at < windowStart || at > windowEnd) continue;
    const meta = p.meta && typeof p.meta === "object" ? p.meta : null;
    if (!meta || meta.notif_type !== "weekly_nudge") continue;
    if (meta.fcm_status === 200) deliverySuccess += 1;
  }

  return {
    lastRoundAt,
    lastRoundAtKst: formatWeeklyNudgeKst(lastRoundAt),
    targetCount: round.filter((n) => n.user_id !== ADMIN_USER_ID).length,
    deliverySuccess,
    sent: byUser.size,
    sentA,
    sentB,
    holdout: holdoutByUser.size,
    revisit48hA,
    revisit48hB,
    revisit48hHoldout,
  };
}
