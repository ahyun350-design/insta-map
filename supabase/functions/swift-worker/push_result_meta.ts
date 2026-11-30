export type PushResultMeta = {
  notif_type: string | null;
  fcm_status: number | null;
  error_code: string | null;
  skipped_reason: string | null;
};

export function extractFcmErrorCode(respJson: unknown): string | null {
  if (!respJson || typeof respJson !== "object") return null;
  const err = (respJson as { error?: unknown }).error;
  if (!err || typeof err !== "object") return null;
  const details = (err as { details?: unknown }).details;
  if (Array.isArray(details)) {
    for (const d of details) {
      if (d && typeof d === "object" && typeof (d as { errorCode?: unknown }).errorCode === "string") {
        return (d as { errorCode: string }).errorCode;
      }
    }
  }
  const status = (err as { status?: unknown }).status;
  return typeof status === "string" ? status : null;
}

export function buildPushResultMeta(input: {
  notifType?: string | null;
  fcmStatus?: number | null;
  fcmResponseJson?: unknown;
  skippedReason?: string | null;
}): PushResultMeta {
  const skipped = input.skippedReason ?? null;
  const fcmStatus = skipped ? null : (input.fcmStatus ?? null);
  const errorCode = skipped
    ? null
    : extractFcmErrorCode(input.fcmResponseJson);
  return {
    notif_type: input.notifType ?? null,
    fcm_status: fcmStatus,
    error_code: errorCode,
    skipped_reason: skipped,
  };
}
