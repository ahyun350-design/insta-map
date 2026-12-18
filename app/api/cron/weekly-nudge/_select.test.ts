import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ADMIN_USER_ID } from "@/lib/weeklyNudge";
import { filterTargetsForSendMode, summarizeTargets, type NudgeTarget } from "./_select";

function t(partial: Partial<NudgeTarget> & { userId: string; variant: "a" | "b" }): NudgeTarget {
  return {
    campaign: partial.variant === "a" ? "weekly_a" : "weekly_b",
    title: "핀맵",
    body: "x",
    targetText: "weekly_a|x",
    placeCount: 1,
    placeName: "p",
    ...partial,
  };
}

describe("summarizeTargets / filterTargetsForSendMode", () => {
  const targets = [
    t({ userId: ADMIN_USER_ID, variant: "a" }),
    t({ userId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", variant: "a" }),
    t({ userId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", variant: "b" }),
  ];

  it("counts A/B", () => {
    assert.deepEqual(summarizeTargets(targets), {
      eligible: 3,
      variantA: 2,
      variantB: 1,
    });
  });

  it("dry_run sends none", () => {
    assert.equal(filterTargetsForSendMode(targets, "dry_run").length, 0);
  });

  it("only=admin sends admin only", () => {
    const sent = filterTargetsForSendMode(targets, "admin_only");
    assert.equal(sent.length, 1);
    assert.equal(sent[0].userId, ADMIN_USER_ID);
  });

  it("full sends all eligible", () => {
    assert.equal(filterTargetsForSendMode(targets, "full").length, 3);
  });
});

describe("admin/E2E exclusion contract", () => {
  it("full mode without admin id sends only non-admin; admin_only needs admin in list", () => {
    // loadWeeklyNudgeTargets skips ADMIN_USER_ID (+ E2E); admin_only uses ensureAdminTarget.
    const withoutAdmin = [
      t({ userId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", variant: "a" }),
      t({ userId: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", variant: "b" }),
    ];
    assert.equal(filterTargetsForSendMode(withoutAdmin, "full").length, 2);
    assert.equal(filterTargetsForSendMode(withoutAdmin, "admin_only").length, 0);
    assert.ok(ADMIN_USER_ID.length > 0);
  });
});
