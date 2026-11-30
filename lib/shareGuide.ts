/** First-save Instagram share guide — show once after first successful extract. */

export const SHARE_GUIDE_SEEN_KEY = "pindmap_share_guide_seen";
/** Set when client runs share / share_fallback extract (non-admins cannot SELECT user_events). */
export const SHARE_FLOW_USED_KEY = "pindmap_share_flow_used";

/** Extra tip — not in Whats New share_extension body. */
export const SHARE_GUIDE_MORE_TIP =
  "PindMap이 안 보이면 목록 끝 '더 보기'에서 켜주세요";

export function shouldShowShareGuide(input: {
  placeCount: number;
  localSeen: boolean;
  hasShareReceived: boolean;
  /** Current extract entry; share users already know the flow */
  extractEntry?: string | null;
}): boolean {
  if (input.placeCount < 1) return false;
  if (input.localSeen) return false;
  if (input.hasShareReceived) return false;
  if (input.extractEntry === "share" || input.extractEntry === "share_fallback") {
    return false;
  }
  return true;
}

export function readShareGuideSeen(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(SHARE_GUIDE_SEEN_KEY) === "1";
  } catch {
    return true;
  }
}

export function markShareGuideSeen(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SHARE_GUIDE_SEEN_KEY, "1");
  } catch {
    /* ignore */
  }
}

export function readShareFlowUsed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SHARE_FLOW_USED_KEY) === "1";
  } catch {
    return false;
  }
}

export function markShareFlowUsed(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SHARE_FLOW_USED_KEY, "1");
  } catch {
    /* ignore */
  }
}
