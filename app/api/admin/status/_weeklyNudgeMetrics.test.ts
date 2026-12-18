import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ADMIN_USER_ID } from "@/lib/weeklyNudge";
import {
  computeWeeklyNudgeRevisitMetrics,
  excludeAdminFromWeeklyNudgeRows,
  formatWeeklyNudgeKst,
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

describe("excludeAdminFromWeeklyNudgeRows", () => {
  it("drops admin notifications from stats rows", () => {
    const rows = excludeAdminFromWeeklyNudgeRows([
      { user_id: ADMIN_USER_ID, created_at: "2026-12-18T16:00:00Z" },
      { user_id: "u1", created_at: "2026-12-18T16:00:00Z" },
      { user_id: ADMIN_USER_ID, created_at: "2026-12-18T16:01:00Z" },
    ]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].user_id, "u1");
  });
});

describe("computeWeeklyNudgeRevisitMetrics", () => {
  it("counts A/B send, holdout, delivery success; ignores admin rows", () => {
    const m = computeWeeklyNudgeRevisitMetrics(
      [
        { user_id: "a1", created_at: "2026-12-18T16:00:00Z", target_id: "weekly_a" },
        { user_id: "b1", created_at: "2026-12-18T16:00:00Z", target_id: "weekly_b" },
        { user_id: "b2", created_at: "2026-12-18T16:01:00Z", target_id: "weekly_b" },
        {
          user_id: ADMIN_USER_ID,
          created_at: "2026-12-18T16:00:00Z",
          target_id: "weekly_a",
        },
        {
          user_id: ADMIN_USER_ID,
          created_at: "2026-12-18T16:00:00Z",
          target_id: "weekly_b",
        },
      ],
      [
        { user_id: "a1", created_at: "2026-12-19T10:00:00Z" },
        { user_id: "b1", created_at: "2026-12-21T16:01:00Z" },
        { user_id: "b2", created_at: "2026-12-18T20:00:00Z" },
        { user_id: "h1", created_at: "2026-12-19T01:00:00Z" },
        { user_id: ADMIN_USER_ID, created_at: "2026-12-18T17:00:00Z" },
      ],
      [{ user_id: "h1", created_at: "2026-12-18T16:00:00Z" }],
      [
        {
          user_id: "a1",
          created_at: "2026-12-18T16:00:30Z",
          meta: { notif_type: "weekly_nudge", fcm_status: 200 },
        },
        {
          user_id: "b2",
          created_at: "2026-12-18T16:01:30Z",
          meta: { notif_type: "weekly_nudge", fcm_status: 200 },
        },
        {
          user_id: ADMIN_USER_ID,
          created_at: "2026-12-18T16:00:30Z",
          meta: { notif_type: "weekly_nudge", fcm_status: 200 },
        },
      ],
    );
    assert.equal(m.sent, 3);
    assert.equal(m.targetCount, 3);
    assert.equal(m.sentA, 1);
    assert.equal(m.sentB, 2);
    assert.equal(m.holdout, 1);
    assert.equal(m.revisit48hA, 1);
    assert.equal(m.revisit48hB, 1);
    assert.equal(m.revisit48hHoldout, 1);
    assert.equal(m.deliverySuccess, 2);
    assert.equal(m.lastRoundAtKst, formatWeeklyNudgeKst(m.lastRoundAt));
    assert.ok(m.lastRoundAt);
  });

  it("returns empty when no notifications", () => {
    const m = computeWeeklyNudgeRevisitMetrics([], []);
    assert.equal(m.sent, 0);
    assert.equal(m.holdout, 0);
    assert.equal(m.targetCount, 0);
    assert.equal(m.deliverySuccess, 0);
    assert.equal(m.lastRoundAt, null);
  });
});
