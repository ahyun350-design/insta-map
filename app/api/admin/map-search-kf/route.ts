/**
 * Admin MapLibre search — Kakao-first + PinMap enrichment.
 * Shared pipeline: lib/mapSearchKfServer.ts (also used by /api/map/search).
 */
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/adminRouteGate";
import { QUERY_MAX_LEN, RESULT_LIMIT } from "@/lib/adminMapSearch";
import { runMapSearchKf } from "@/lib/mapSearchKfServer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Body = {
  q?: unknown;
  lat?: unknown;
  lng?: unknown;
  myLat?: unknown;
  myLng?: unknown;
  limit?: unknown;
  skipTypoCorrection?: unknown;
};

export async function POST(req: Request) {
  const gate = await requireAdmin(req);
  if (!gate.ok) {
    return NextResponse.json({ error: gate.error }, { status: gate.status });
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
    parallelSavedPrefetch: true,
  });
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }
  const d = result.data.diag as Record<string, unknown>;
  const stParts: string[] = [];
  const pushDur = (name: string, val: unknown) => {
    const n = Number(val);
    if (Number.isFinite(n) && n >= 0) stParts.push(`${name};dur=${Math.round(n)}`);
  };
  pushDur("total", d.ms);
  pushDur("db", d.dbMs);
  pushDur("kakao", d.kakaoMs);
  pushDur("kakao1", d.kakao1Ms);
  pushDur("kakao2", d.kakao2Ms);
  pushDur("saved", d.savedMs);
  pushDur("merge", d.mergeMs);
  return NextResponse.json(result.data, {
    headers: {
      "Cache-Control": "no-store",
      ...(stParts.length ? { "Server-Timing": stParts.join(", ") } : {}),
    },
  });
}
