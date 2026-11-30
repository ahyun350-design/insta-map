import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ADMIN_USER_ID,
  assignWeeklyNudgeVariant,
  buildWeeklyNudgeCopy,
  campaignForVariant,
  encodeWeeklyNudgeTargetText,
  isEligibleWeeklyNudge,
  parseWeeklyNudgeTargetText,
  resolveWeeklyNudgeSendMode,
  type WeeklyNudgeCandidate,
} from "./weeklyNudge";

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
