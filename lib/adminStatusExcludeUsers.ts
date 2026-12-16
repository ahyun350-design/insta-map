/**
 * user_ids omitted from admin/status route-side aggregates (Playwright E2E accounts).
 * Keep in sync when rotating the general-user E2E login. Never log these ids.
 */
const BUILTIN_EXCLUDE = new Set<string>([
  "2c9f5dfa-a013-4616-96ee-ef2390690159",
]);

/** Extra ids from env (comma-separated), for local/ops without code change. */
function envExcludeIds(): Set<string> {
  const raw = process.env.ADMIN_STATUS_EXCLUDE_USER_IDS ?? "";
  const out = new Set<string>();
  for (const part of raw.split(",")) {
    const id = part.trim();
    if (id) out.add(id);
  }
  return out;
}

let cached: Set<string> | null = null;

export function adminStatusExcludeUserIds(): ReadonlySet<string> {
  if (cached) return cached;
  const merged = new Set<string>(BUILTIN_EXCLUDE);
  for (const id of envExcludeIds()) merged.add(id);
  cached = merged;
  return merged;
}

/** Test helper */
export function resetAdminStatusExcludeUserIdsForTests(): void {
  cached = null;
}

export function isAdminStatusExcludedUserId(
  userId: string | null | undefined,
): boolean {
  if (!userId) return false;
  return adminStatusExcludeUserIds().has(userId);
}

export function filterOutAdminStatusExcludedUsers<
  T extends { user_id?: string | null; meta?: unknown },
>(rows: T[]): T[] {
  const exclude = adminStatusExcludeUserIds();
  return rows.filter((row) => {
    const uid = typeof row.user_id === "string" ? row.user_id : "";
    if (uid && exclude.has(uid)) return false;
    const meta =
      row.meta && typeof row.meta === "object"
        ? (row.meta as Record<string, unknown>)
        : null;
    if (meta && (meta.e2e === 1 || meta.e2e === true)) return false;
    return true;
  });
}
