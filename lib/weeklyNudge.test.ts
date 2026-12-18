import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ADMIN_USER_ID,
  assignWeeklyNudgeVariant,
  buildAdminMirrorNudges,
  buildWeeklyNudgeCopy,
  campaignForVariant,
  encodeWeeklyNudgeTargetText,
  evaluateWeeklyNudgeSendGate,
  isEligibleWeeklyNudge,
  isWeeklyNudgeAdminUserId,
  isWeeklyNudgeHoldout,
  isWeeklyNudgeQuietHours,
  isWeeklyNudgeSendWindow,
  parseWeeklyNudgeTargetText,
  resolveWeeklyNudgeSendMode,
  type WeeklyNudgeCandidate,
} from "./weeklyNudge";

/** Wall-clock KST → UTC epoch ms. */
function kstMs(
  y: number,
  m: number,
  d: number,
  h: number,
  min: number,
): number {
  return Date.UTC(y, m - 1, d, h, min) - 9 * 60 * 60 * 1000;
}

const base: WeeklyNudgeCandidate = {
  userId: "11111111-1111-1111-1111-111111111111",
  fcmTokenPresent: true,
  placeCount: 3,
  latestPlaceName: "성수 카페",
  lastAppOpenAt: null,
  lastWeeklyNudgeAt: null,
};

describe("assignWeeklyNudgeVariant", () => {
  it("is stable for the same user_id", () => {
    const a = assignWeeklyNudgeVariant(ADMIN_USER_ID);
    const b = assignWeeklyNudgeVariant(ADMIN_USER_ID);
    assert.equal(a, b);
    assert.ok(a === "a" || a === "b");
  });

  it("maps to campaign weekly_a / weekly_b", () => {
    assert.equal(campaignForVariant("a"), "weekly_a");
    assert.equal(campaignForVariant("b"), "weekly_b");
  });
});

describe("isEligibleWeeklyNudge", () => {
  const now = Date.parse("2026-11-30T10:00:00Z");

  it("requires token and placeCount >= 1", () => {
    assert.equal(isEligibleWeeklyNudge({ ...base, fcmTokenPresent: false }, now), false);
    assert.equal(isEligibleWeeklyNudge({ ...base, placeCount: 0 }, now), false);
    assert.equal(isEligibleWeeklyNudge(base, now), true);
  });

  it("excludes users with app_open within 3 days", () => {
    assert.equal(
      isEligibleWeeklyNudge(
        { ...base, lastAppOpenAt: "2026-11-28T12:00:00Z" },
        now,
      ),
      false,
    );
    assert.equal(
      isEligibleWeeklyNudge(
        { ...base, lastAppOpenAt: "2026-11-26T10:00:00Z" },
        now,
      ),
      true,
    );
  });

  it("excludes users nudged within 6 days", () => {
    assert.equal(
      isEligibleWeeklyNudge(
        { ...base, lastWeeklyNudgeAt: "2026-11-25T10:00:00Z" },
        now,
      ),
      false,
    );
    assert.equal(
      isEligibleWeeklyNudge(
        { ...base, lastWeeklyNudgeAt: "2026-11-23T10:00:00Z" },
        now,
      ),
      true,
    );
  });
});

describe("resolveWeeklyNudgeSendMode", () => {
  it("defaults to dry_run when not enabled", () => {
    assert.deepEqual(
      resolveWeeklyNudgeSendMode({ onlyAdmin: false, enabled: false }),
      { mode: "dry_run" },
    );
  });

  it("only=admin sends even when disabled", () => {
    assert.deepEqual(
      resolveWeeklyNudgeSendMode({ onlyAdmin: true, enabled: false }),
      { mode: "admin_only" },
    );
  });

  it("full only when enabled and not only=admin", () => {
    assert.deepEqual(
      resolveWeeklyNudgeSendMode({ onlyAdmin: false, enabled: true }),
      { mode: "full" },
    );
  });
});

describe("buildWeeklyNudgeCopy", () => {
  it("builds A and B copy", () => {
    const a = buildWeeklyNudgeCopy({
      variant: "a",
      placeName: "연남동 식당",
      placeCount: 5,
    });
    assert.match(a.body, /연남동 식당/);
    const b = buildWeeklyNudgeCopy({
      variant: "b",
      placeName: "x",
      placeCount: 5,
    });
    assert.match(b.body, /5개/);
  });
});

describe("encodeWeeklyNudgeTargetText", () => {
  it("round-trips campaign and body", () => {
    const enc = encodeWeeklyNudgeTargetText("weekly_a", "hello|world");
    const parsed = parseWeeklyNudgeTargetText(enc);
    assert.equal(parsed.campaign, "weekly_a");
    assert.equal(parsed.body, "hello|world");
  });
});

describe("send window / quiet hours boundaries (KST)", () => {
  // 2026-12-24 is Thursday; 2026-12-25 is Friday.
  it("Thu 18:29 outside, 18:30–20:30 inside, 20:31 outside", () => {
    assert.equal(isWeeklyNudgeSendWindow(kstMs(2026, 12, 24, 18, 29)), false);
    assert.equal(isWeeklyNudgeSendWindow(kstMs(2026, 12, 24, 18, 30)), true);
    assert.equal(isWeeklyNudgeSendWindow(kstMs(2026, 12, 24, 20, 30)), true);
    assert.equal(isWeeklyNudgeSendWindow(kstMs(2026, 12, 24, 20, 31)), false);
  });

  it("Thu 21:00 and Fri 01:00 are quiet hours", () => {
    assert.equal(isWeeklyNudgeQuietHours(kstMs(2026, 12, 24, 21, 0)), true);
    assert.equal(isWeeklyNudgeQuietHours(kstMs(2026, 12, 25, 1, 0)), true);
    assert.equal(isWeeklyNudgeQuietHours(kstMs(2026, 12, 24, 20, 30)), false);
  });

  it("full gate: boundary skips + quiet hours", () => {
    assert.deepEqual(
      evaluateWeeklyNudgeSendGate({
        nowMs: kstMs(2026, 12, 24, 18, 29),
        mode: "full",
        alreadySentThisWeek: false,
      }),
      { ok: false, reason: "outside_send_window" },
    );
    assert.deepEqual(
      evaluateWeeklyNudgeSendGate({
        nowMs: kstMs(2026, 12, 24, 18, 30),
        mode: "full",
        alreadySentThisWeek: false,
      }),
      { ok: true },
    );
    assert.deepEqual(
      evaluateWeeklyNudgeSendGate({
        nowMs: kstMs(2026, 12, 24, 20, 30),
        mode: "full",
        alreadySentThisWeek: false,
      }),
      { ok: true },
    );
    assert.deepEqual(
      evaluateWeeklyNudgeSendGate({
        nowMs: kstMs(2026, 12, 24, 20, 31),
        mode: "full",
        alreadySentThisWeek: false,
      }),
      { ok: false, reason: "outside_send_window" },
    );
    assert.deepEqual(
      evaluateWeeklyNudgeSendGate({
        nowMs: kstMs(2026, 12, 24, 21, 0),
        mode: "full",
        alreadySentThisWeek: false,
      }),
      { ok: false, reason: "quiet_hours" },
    );
    assert.deepEqual(
      evaluateWeeklyNudgeSendGate({
        nowMs: kstMs(2026, 12, 25, 1, 0),
        mode: "full",
        alreadySentThisWeek: false,
      }),
      { ok: false, reason: "quiet_hours" },
    );
  });

  it("full gate skips when already sent this week", () => {
    assert.deepEqual(
      evaluateWeeklyNudgeSendGate({
        nowMs: kstMs(2026, 12, 24, 19, 0),
        mode: "full",
        alreadySentThisWeek: true,
      }),
      { ok: false, reason: "already_sent_this_week" },
    );
  });

  it("admin_only uses same Thu window and quiet hours", () => {
    assert.deepEqual(
      evaluateWeeklyNudgeSendGate({
        nowMs: kstMs(2026, 12, 24, 12, 0),
        mode: "admin_only",
        alreadySentThisWeek: false,
      }),
      { ok: false, reason: "outside_send_window" },
    );
    assert.deepEqual(
      evaluateWeeklyNudgeSendGate({
        nowMs: kstMs(2026, 12, 24, 19, 0),
        mode: "admin_only",
        alreadySentThisWeek: true,
      }),
      { ok: true },
    );
    assert.deepEqual(
      evaluateWeeklyNudgeSendGate({
        nowMs: kstMs(2026, 12, 25, 1, 0),
        mode: "admin_only",
        alreadySentThisWeek: false,
      }),
      { ok: false, reason: "quiet_hours" },
    );
  });
});

describe("buildAdminMirrorNudges", () => {
  it("always returns A and B for admin with same copy encoding", () => {
    const mirrors = buildAdminMirrorNudges({
      placeName: "테스트카페",
      placeCount: 0,
    });
    assert.equal(mirrors.length, 2);
    assert.equal(mirrors[0].userId, ADMIN_USER_ID);
    assert.equal(mirrors[1].userId, ADMIN_USER_ID);
    assert.equal(mirrors[0].variant, "a");
    assert.equal(mirrors[1].variant, "b");
    assert.equal(mirrors[0].campaign, "weekly_a");
    assert.equal(mirrors[1].campaign, "weekly_b");
    assert.match(mirrors[0].body, /테스트카페/);
    assert.match(mirrors[1].body, /1개/);
    assert.ok(mirrors[0].targetText.startsWith("weekly_a|"));
    assert.ok(mirrors[1].targetText.startsWith("weekly_b|"));
    assert.equal(isWeeklyNudgeAdminUserId(mirrors[0].userId), true);
  });
});

describe("isWeeklyNudgeHoldout", () => {
  it("is stable and roughly 10%", () => {
    assert.equal(isWeeklyNudgeHoldout(ADMIN_USER_ID), isWeeklyNudgeHoldout(ADMIN_USER_ID));
    let hold = 0;
    for (let i = 0; i < 1000; i++) {
      const id = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
      if (isWeeklyNudgeHoldout(id)) hold += 1;
    }
    assert.ok(hold >= 50 && hold <= 150, `holdout count ${hold}`);
  });
});
