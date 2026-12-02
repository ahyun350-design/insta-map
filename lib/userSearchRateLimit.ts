/**
 * Per-user in-memory rate limit for /api/map/search.
 * Defaults: 30/min, 300/hour (override via env for tests/ops).
 */

export const USER_SEARCH_KF_PER_MIN = Math.max(
  1,
  Number(process.env.USER_SEARCH_KF_PER_MIN) || 30,
);
export const USER_SEARCH_KF_PER_HOUR = Math.max(
  1,
  Number(process.env.USER_SEARCH_KF_PER_HOUR) || 300,
);

export const USER_SEARCH_KF_RATE_LIMIT_MESSAGE = "잠시 후 다시 검색해 주세요";

type Bucket = { min: number[]; hour: number[] };

const buckets = new Map<string, Bucket>();

function prune(now: number, arr: number[], windowMs: number): number[] {
  const cut = now - windowMs;
  return arr.filter((t) => t > cut);
}

/** Test helper: clear all buckets. */
export function resetUserSearchRateLimitForTests(): void {
  buckets.clear();
}

/**
 * Returns ok:true and records the attempt, or ok:false when over limit.
 */
export function consumeUserSearchQuota(
  userId: string,
  nowMs: number = Date.now(),
): { ok: true } | { ok: false; retryAfterSec: number } {
  const id = userId.trim();
  if (!id) return { ok: false, retryAfterSec: 60 };

  let b = buckets.get(id);
  if (!b) {
    b = { min: [], hour: [] };
    buckets.set(id, b);
  }
  b.min = prune(nowMs, b.min, 60_000);
  b.hour = prune(nowMs, b.hour, 3_600_000);

  if (b.min.length >= USER_SEARCH_KF_PER_MIN) {
    const oldest = b.min[0] ?? nowMs;
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((oldest + 60_000 - nowMs) / 1000)) };
  }
  if (b.hour.length >= USER_SEARCH_KF_PER_HOUR) {
    const oldest = b.hour[0] ?? nowMs;
    return {
      ok: false,
      retryAfterSec: Math.max(1, Math.ceil((oldest + 3_600_000 - nowMs) / 1000)),
    };
  }

  b.min.push(nowMs);
  b.hour.push(nowMs);
  return { ok: true };
}
