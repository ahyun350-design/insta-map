import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeWeeklyNudgeRevisitMetrics,
  selectLastWeeklyNudgeRound,
} from "./_weeklyNudgeMetrics";

describe("selectLastWeeklyNudgeRound", () => {
  it("keeps newest 2h cluster only", () => {
    const round = selectLastWeeklyNudgeRound([
      { user_id: "u1", created_at: "2026-12-11T02:00:00Z", target_id: "weekly_a" },
      { user_id: "u2", created_at: "2026-12-18T16:00:00Z", target_id: "weekly_b" },
      { user_id: "u3", created_at: "2026-12-18T16:05:00Z", target_id: "weekly_a" },
    ]);
    assert.equal(round.length, 2);
    assert.ok(round.every((r) => r.created_at.startsWith("2026-12-18")));
  });
});

describe("computeWeeklyNudgeRevisitMetrics", () => {
  it("counts A/B send, holdout, and 48h app_open revisit", () => {
    const m = computeWeeklyNudgeRevisitMetrics(
      [
        { user_id: "a1", created_at: "2026-12-18T16:00:00Z", target_id: "weekly_a" },
        { user_id: "b1", created_at: "2026-12-18T16:00:00Z", target_id: "weekly_b" },
        { user_id: "b2", created_at: "2026-12-18T16:01:00Z", target_id: "weekly_b" },
      ],
      [
        { user_id: "a1", created_at: "2026-12-19T10:00:00Z" },
        { user_id: "b1", created_at: "2026-12-21T16:01:00Z" },
        { user_id: "b2", created_at: "2026-12-18T20:00:00Z" },
        { user_id: "h1", created_at: "2026-12-19T01:00:00Z" },
      ],
      [{ user_id: "h1", created_at: "2026-12-18T16:00:00Z" }],
    );
    assert.equal(m.sent, 3);
    assert.equal(m.sentA, 1);
    assert.equal(m.sentB, 2);
    assert.equal(m.holdout, 1);
    assert.equal(m.revisit48hA, 1);
    assert.equal(m.revisit48hB, 1);
    assert.equal(m.revisit48hHoldout, 1);
    assert.ok(m.lastRoundAt);
  });

  it("returns empty when no notifications", () => {
    const m = computeWeeklyNudgeRevisitMetrics([], []);
    assert.equal(m.sent, 0);
    assert.equal(m.holdout, 0);
    assert.equal(m.lastRoundAt, null);
  });
});
