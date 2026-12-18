/**
 * Last weekly_nudge round → A/B send counts + 48h revisit (app_open).
 * Pure helpers for admin status card; no PII in output.
 */

export type WeeklyNudgeNotifRow = {
  user_id: string;
  created_at: string;
  target_id: string | null;
};

export type WeeklyNudgeAppOpenRow = {
  user_id: string;
  created_at: string;
};

export type WeeklyNudgeStatusMetrics = {
  lastRoundAt: string | null;
  sent: number;
  sentA: number;
  sentB: number;
  revisit48hA: number;
  revisit48hB: number;
};

const MS_48H = 48 * 60 * 60 * 1000;
/** Cluster notifications within this window as one "round". */
const ROUND_CLUSTER_MS = 2 * 60 * 60 * 1000;

export function emptyWeeklyNudgeMetrics(): WeeklyNudgeStatusMetrics {
  return {
    lastRoundAt: null,
    sent: 0,
    sentA: 0,
    sentB: 0,
    revisit48hA: 0,
    revisit48hB: 0,
  };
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
): WeeklyNudgeStatusMetrics {
  const round = selectLastWeeklyNudgeRound(notifs);
  if (round.length === 0) return emptyWeeklyNudgeMetrics();

  const byUser = new Map<string, { at: number; camp: string }>();
  let lastRoundAt: string | null = null;
  let lastMs = 0;
  for (const n of round) {
    const uid = String(n.user_id || "").trim();
    if (!uid) continue;
    const at = Date.parse(n.created_at);
    if (!Number.isFinite(at)) continue;
    if (at >= lastMs) {
      lastMs = at;
      lastRoundAt = n.created_at;
    }
    if (!byUser.has(uid)) {
      byUser.set(uid, { at, camp: String(n.target_id || "") });
    }
  }

  const opensByUser = new Map<string, number[]>();
  for (const o of opens) {
    const uid = String(o.user_id || "").trim();
    if (!uid) continue;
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

  return {
    lastRoundAt,
    sent: byUser.size,
    sentA,
    sentB,
    revisit48hA,
    revisit48hB,
  };
}
