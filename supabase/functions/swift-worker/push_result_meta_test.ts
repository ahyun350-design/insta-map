import { assertEquals } from "jsr:@std/assert@1";
import {
  buildPushResultMeta,
  extractFcmErrorCode,
} from "./push_result_meta.ts";

Deno.test("extractFcmErrorCode prefers details errorCode over status", () => {
  const code = extractFcmErrorCode({
    error: {
      status: "NOT_FOUND",
      details: [{ "@type": "type.googleapis.com/google.firebase.fcm.v1.FcmError", errorCode: "UNREGISTERED" }],
    },
  });
  assertEquals(code, "UNREGISTERED");
});

Deno.test("extractFcmErrorCode falls back to error.status", () => {
  assertEquals(
    extractFcmErrorCode({ error: { status: "THIRD_PARTY_AUTH_ERROR" } }),
    "THIRD_PARTY_AUTH_ERROR",
  );
});

Deno.test("extractFcmErrorCode returns null on success-shaped body", () => {
  assertEquals(extractFcmErrorCode({ name: "projects/x/messages/y" }), null);
});

Deno.test("buildPushResultMeta for FCM success", () => {
  assertEquals(
    buildPushResultMeta({
      notifType: "extract_complete",
      fcmStatus: 200,
      fcmResponseJson: { name: "projects/x/messages/y" },
    }),
    {
      notif_type: "extract_complete",
      fcm_status: 200,
      error_code: null,
      skipped_reason: null,
    },
  );
});

Deno.test("buildPushResultMeta for FCM error", () => {
  assertEquals(
    buildPushResultMeta({
      notifType: "like",
      fcmStatus: 404,
      fcmResponseJson: {
        error: {
          status: "NOT_FOUND",
          details: [{ errorCode: "UNREGISTERED" }],
        },
      },
    }),
    {
      notif_type: "like",
      fcm_status: 404,
      error_code: "UNREGISTERED",
      skipped_reason: null,
    },
  );
});

Deno.test("buildPushResultMeta for early skip no_token", () => {
  assertEquals(
    buildPushResultMeta({
      notifType: "extract_complete",
      skippedReason: "no_token",
    }),
    {
      notif_type: "extract_complete",
      fcm_status: null,
      error_code: null,
      skipped_reason: "no_token",
    },
  );
});
