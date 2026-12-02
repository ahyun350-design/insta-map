/**
 * General-user Kakao-first search (same pipeline as /api/admin/map-search-kf).
 * Login required; per-user rate limit; stripped response (no diag/scores).
 * Kakao results never stored/cached. Daily Kakao call totals are anonymous.
 */
import { NextResponse } from "next/server";
import { QUERY_MAX_LEN, RESULT_LIMIT } from "@/lib/adminMapSearch";
import { isMapPreviewE2eTokenValid } from "@/lib/mapPreviewAccess";
import { runMapSearchKf } from "@/lib/mapSearchKfServer";
import { requireBearerClaims } from "@/lib/requireBearerClaims";
import {
  serializeUserSearchKfResponse,
  toUserSearchKfResponse,
} from "@/lib/userSearchKf";
import { bumpUserSearchKfKakaoDay } from "@/lib/userSearchKfKakaoDay";
import {
  USER_SEARCH_KF_RATE_LIMIT_MESSAGE,
  consumeUserSearchQuota,
} from "@/lib/userSearchRateLimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Synthetic id for e2e/measure scripts (equivalent to a non-admin user). */
const E2E_USER_ID = "e2e:user-search-kf";

type Body = {
  q?: unknown;
  lat?: unknown;
  lng?: unknown;
  myLat?: unknown;
  myLng?: unknown;
  limit?: unknown;
  skipTypoCorrection?: unknown;
};

async function requireUserSearchAuth(
  req: Request,
): Promise<{ userId: string } | { error: NextResponse }> {
  if (isMapPreviewE2eTokenValid(req.headers.get("x-pindmap-e2e"))) {
    return { userId: E2E_USER_ID };
  }
  const auth = await requireBearerClaims(req);
  if ("error" in auth) return { error: auth.error };
  return { userId: auth.user.id };
}

export async function POST(req: Request) {
  const auth = await requireUserSearchAuth(req);
  if ("error" in auth) return auth.error;

  // E2E/measure synthetic user skips quota so audit scripts can run 300+.
  if (auth.userId !== E2E_USER_ID) {
    const quota = consumeUserSearchQuota(auth.userId);
    if (!quota.ok) {
      return NextResponse.json(
        { error: "rate_limited", message: USER_SEARCH_KF_RATE_LIMIT_MESSAGE },
        {
          status: 429,
          headers: {
            "Cache-Control": "no-store",
            "Retry-After": String(quota.retryAfterSec),
          },
        },
      );
    }
  }

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: "bad_json" }, { status: 400 });
  }

  const q = typeof body.q === "string" ? body.q.replace(/\s+/g, " ").trim().slice(0, QUERY_MAX_LEN) : "";
  const result = await runMapSearchKf({
    q,
    lat: Number(body.lat),
    lng: Number(body.lng),
    myLat: Number(body.myLat),
    myLng: Number(body.myLng),
    limit: Math.max(1, Math.min(30, Number(body.limit) || RESULT_LIMIT)),
    skipTypoCorrection: body.skipTypoCorrection === true,
  });
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  const calls = result.data.diag.kakaoCalls ?? 0;
  void bumpUserSearchKfKakaoDay(calls);

  const safe = toUserSearchKfResponse(result.data);
  return NextResponse.json(serializeUserSearchKfResponse(safe), {
    headers: { "Cache-Control": "no-store" },
  });
}
