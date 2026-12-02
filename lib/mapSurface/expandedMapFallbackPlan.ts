/**
 * Expanded MapLibre failure → keep the fullscreen slot filled (Kakao), never blank.
 */

export type ExpandedMapLibreFailReason =
  | "webglcontextlost"
  | "style_timeout"
  | "style_error"
  | "tile_timeout"
  | "webgl_unsupported"
  | "error"
  | "init_failed"
  | "self_tiles_error"
  | "auto_off";

export type ExpandedMapLibreFailurePlan = {
  /** Soft OFM path — keep MapLibre, do not tear down. */
  keepMapLibre: boolean;
  /** Try another MapLibre remount (contextlost budget). */
  remountMapLibre: boolean;
  /** Skip MapLibre branch on next effect (deferredExpandedForceKakaoRef). */
  deferSkipMapLibre: boolean;
  /** Session gate so later opens stay on Kakao. */
  sessionForceKakao: boolean;
  /** Bump remount key immediately so Kakao mounts in the same container. */
  remountKakaoNow: boolean;
  showToast: boolean;
};

/**
 * Context-lost while expanded is hidden: wait until visible (caller tracks pending).
 */
export function planExpandedHiddenContextLost(): {
  ignoreUntilVisible: true;
} {
  return { ignoreUntilVisible: true };
}

/**
 * Visible contextlost: remount MapLibre while budget remains; else Kakao in-place.
 */
export function planExpandedVisibleContextLost(opts: {
  canRemountMapLibre: boolean;
}): ExpandedMapLibreFailurePlan {
  if (opts.canRemountMapLibre) {
    return {
      keepMapLibre: false,
      remountMapLibre: true,
      deferSkipMapLibre: false,
      sessionForceKakao: false,
      remountKakaoNow: false,
      showToast: false,
    };
  }
  return planExpandedHardFailure({ mapExpandedLive: true });
}

/**
 * Hard failure (timeout / error / init / auto-off) while fullscreen is open:
 * always remount Kakao in the same slot — never leave an empty container.
 */
export function planExpandedHardFailure(opts: {
  mapExpandedLive: boolean;
  reason?: ExpandedMapLibreFailReason;
}): ExpandedMapLibreFailurePlan {
  if (opts.reason === "self_tiles_error") {
    return {
      keepMapLibre: true,
      remountMapLibre: false,
      deferSkipMapLibre: false,
      sessionForceKakao: false,
      remountKakaoNow: false,
      showToast: false,
    };
  }
  // Mid-fullscreen or not: prefer an immediate Kakao remount when live.
  if (opts.mapExpandedLive) {
    return {
      keepMapLibre: false,
      remountMapLibre: false,
      deferSkipMapLibre: true,
      sessionForceKakao: true,
      remountKakaoNow: true,
      showToast: true,
    };
  }
  return {
    keepMapLibre: false,
    remountMapLibre: false,
    deferSkipMapLibre: false,
    sessionForceKakao: true,
    remountKakaoNow: true,
    showToast: true,
  };
}
