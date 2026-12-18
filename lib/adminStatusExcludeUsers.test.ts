import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  adminStatusExcludeUserIds,
  filterOutAdminStatusExcludedUsers,
  isAdminStatusExcludedUserId,
  resetAdminStatusExcludeUserIdsForTests,
} from "./adminStatusExcludeUsers";

describe("adminStatusExcludeUsers", () => {
  it("has at least one built-in E2E exclude id", () => {
    resetAdminStatusExcludeUserIdsForTests();
    assert.ok(adminStatusExcludeUserIds().size >= 1);
  });

  it("filters excluded user_id and meta.e2e=1", () => {
    resetAdminStatusExcludeUserIdsForTests();
    const e2eId = [...adminStatusExcludeUserIds()][0]!;
    assert.equal(isAdminStatusExcludedUserId(e2eId), true);
    assert.equal(isAdminStatusExcludedUserId("not-e2e"), false);

    const kept = filterOutAdminStatusExcludedUsers([
      { event: "app_open", user_id: "real-user", meta: {} },
      { event: "app_open", user_id: e2eId, meta: {} },
      { event: "app_open", user_id: "real-2", meta: { e2e: 1 } },
      { event: "app_open", user_id: "real-3", meta: { e2e: true } },
    ]);
    assert.deepEqual(
      kept.map((r) => r.user_id),
      ["real-user"],
    );
  });
});
