/**
 * Last weekly_nudge round → A/B send + holdout + 48h revisit (app_open).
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

export type WeeklyNudgeHoldoutRow = {
  user_id: string;
  created_at: string;
};

export type WeeklyNudgeStatusMetrics = {
  lastRoundAt: string | null;
  sent: number;
  sentA: number;
  sentB: number;
  holdout: number;
  revisit48hA: number;
  revisit48hB: number;
  revisit48hHoldout: number;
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
    holdout: 0,
    revisit48hA: 0,
    revisit48hB: 0,
    revisit48hHoldout: 0,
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
  holdouts: WeeklyNudgeHoldoutRow[] = [],
): WeeklyNudgeStatusMetrics {
  const round = selectLastWeeklyNudgeRound(notifs);
  if (round.length === 0 && holdouts.length === 0) {
    return emptyWeeklyNudgeMetrics();
  }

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

  // Holdouts clustered to the same round (or alone if no notifs yet).
  const holdoutAnchor = lastMs || Math.max(
    0,
    ...holdouts.map((h) => Date.parse(h.created_at)).filter(Number.isFinite),
  );
  const holdoutByUser = new Map<string, number>();
  for (const h of holdouts) {
    const uid = String(h.user_id || "").trim();
    if (!uid) continue;
    const at = Date.parse(h.created_at);
    if (!Number.isFinite(at)) continue;
    if (holdoutAnchor && Math.abs(at - holdoutAnchor) > ROUND_CLUSTER_MS) continue;
    if (!holdoutByUser.has(uid)) holdoutByUser.set(uid, at);
    if (at >= lastMs) {
      lastMs = at;
      lastRoundAt = h.created_at;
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

  let revisit48hHoldout = 0;
  for (const [uid, at] of holdoutByUser) {
    const times = opensByUser.get(uid) || [];
    if (times.some((t) => t >= at && t <= at + MS_48H)) revisit48hHoldout += 1;
  }

  return {
    lastRoundAt,
    sent: byUser.size,
    sentA,
    sentB,
    holdout: holdoutByUser.size,
    revisit48hA,
    revisit48hB,
    revisit48hHoldout,
  };
}
