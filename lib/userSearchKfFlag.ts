/**
 * Client read of app_config.user_search_kf_enabled (default false).
 * Fail/timeout/missing → false (legacy Kakao Places path).
 */
import {
  USER_SEARCH_KF_CONFIG_KEY,
  parseUserSearchKfEnabled,
} from "@/lib/userSearchKf";

export const USER_SEARCH_KF_FLAG_FETCH_TIMEOUT_MS = 1500;

let remoteEnabled: boolean | null = null;
let fetchInFlight: Promise<boolean> | null = null;

type E2eWindow = Window & {
  __PINDMAP_E2E_USER_SEARCH_KF__?: boolean | null;
};

function e2eOverride(): boolean | null | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const v = (window as E2eWindow).__PINDMAP_E2E_USER_SEARCH_KF__;
    if (v === true || v === false || v === null) return v;
    return undefined;
  } catch {
    return undefined;
  }
}

/** true only when remote config explicitly enables user KF. */
export function isUserSearchKfEnabled(): boolean {
  const e2e = e2eOverride();
  if (e2e === true) return true;
  if (e2e === false || e2e === null) return false;
  return remoteEnabled === true;
}

export function getUserSearchKfEnabledCached(): boolean | null {
  const e2e = e2eOverride();
  if (e2e === true || e2e === false) return e2e;
  if (e2e === null) return null;
  return remoteEnabled;
}

export function setUserSearchKfEnabledForTests(value: boolean | null): void {
  remoteEnabled = value;
}

export async function refreshUserSearchKfFlag(): Promise<boolean> {
  const e2e = e2eOverride();
  if (e2e === true || e2e === false) {
    remoteEnabled = e2e;
    return e2e;
  }
  if (e2e === null) {
    remoteEnabled = false;
    return false;
  }
  if (fetchInFlight) return fetchInFlight;

  fetchInFlight = (async () => {
    try {
      const { supabase } = await import("@/lib/supabase");
      const timeoutPromise = new Promise<"timeout">((resolve) => {
        setTimeout(() => resolve("timeout"), USER_SEARCH_KF_FLAG_FETCH_TIMEOUT_MS);
      });
      const queryPromise = supabase
        .from("app_config")
        .select("value")
        .eq("key", USER_SEARCH_KF_CONFIG_KEY)
        .maybeSingle()
        .then(
          (r) =>
            r as {
              data: { value: unknown } | null;
              error: { message?: string } | null;
            },
        );
      const raced = await Promise.race([queryPromise, timeoutPromise]);
      if (raced === "timeout" || raced.error) {
        remoteEnabled = false;
        return false;
      }
      remoteEnabled = parseUserSearchKfEnabled(raced.data?.value);
      return remoteEnabled;
    } catch {
      remoteEnabled = false;
      return false;
    } finally {
      fetchInFlight = null;
    }
  })();

  return fetchInFlight;
}

export function resetUserSearchKfFlagForTests(): void {
  remoteEnabled = null;
  fetchInFlight = null;
}
