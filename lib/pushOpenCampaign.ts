import type { WeeklyNudgeCampaign } from "@/lib/weeklyNudge";

export const PUSH_OPEN_CAMPAIGN_KEY = "pindmap_push_open_campaign";

const WEEKLY: ReadonlySet<string> = new Set(["weekly_a", "weekly_b"]);

/** Normalize known weekly campaigns; other non-empty strings pass through. */
export function normalizePushCampaign(
  raw: unknown,
): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s) return null;
  if (WEEKLY.has(s)) return s as WeeklyNudgeCampaign;
  return s.slice(0, 64);
}

export function stashPushOpenCampaign(campaign: string): void {
  if (typeof window === "undefined") return;
  const c = normalizePushCampaign(campaign);
  if (!c) return;
  try {
    window.sessionStorage.setItem(PUSH_OPEN_CAMPAIGN_KEY, c);
  } catch {
    /* ignore */
  }
}

/** Read and clear pending campaign from a notification tap. */
export function consumePushOpenCampaign(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(PUSH_OPEN_CAMPAIGN_KEY);
    if (raw) window.sessionStorage.removeItem(PUSH_OPEN_CAMPAIGN_KEY);
    return normalizePushCampaign(raw);
  } catch {
    return null;
  }
}

export function readCampaignFromSearch(search: string): string | null {
  try {
    const q = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
    return normalizePushCampaign(q.get("campaign"));
  } catch {
    return null;
  }
}
