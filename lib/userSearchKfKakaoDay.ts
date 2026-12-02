/**
 * Anonymous daily Kakao REST call counter for user KF search (app_config).
 * No user id, no query text.
 */
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import {
  USER_SEARCH_KF_KAKAO_DAY_KEY,
  nextKakaoDayCounter,
  parseKakaoDayCounter,
  todayUtcDateString,
  type KakaoDayCounter,
} from "@/lib/userSearchKf";

export async function readUserSearchKfKakaoDay(
  nowMs: number = Date.now(),
): Promise<KakaoDayCounter> {
  const today = todayUtcDateString(nowMs);
  try {
    const admin = getSupabaseAdmin();
    const { data } = await admin
      .from("app_config")
      .select("value")
      .eq("key", USER_SEARCH_KF_KAKAO_DAY_KEY)
      .maybeSingle();
    return parseKakaoDayCounter(data?.value, today);
  } catch {
    return { date: today, calls: 0 };
  }
}

/** Best-effort increment; races may under/over-count slightly — OK for ops card. */
export async function bumpUserSearchKfKakaoDay(addCalls: number): Promise<void> {
  const n = Math.max(0, Math.floor(addCalls));
  if (n <= 0) return;
  try {
    const admin = getSupabaseAdmin();
    const { data } = await admin
      .from("app_config")
      .select("value")
      .eq("key", USER_SEARCH_KF_KAKAO_DAY_KEY)
      .maybeSingle();
    const next = nextKakaoDayCounter(data?.value, n);
    await admin.from("app_config").upsert(
      {
        key: USER_SEARCH_KF_KAKAO_DAY_KEY,
        value: next,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "key" },
    );
  } catch (e) {
    console.error("[user-search-kf] kakao day bump failed", e);
  }
}
