import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  normalizePushCampaign,
  readCampaignFromSearch,
} from "./pushOpenCampaign";

describe("normalizePushCampaign", () => {
  it("accepts weekly_a / weekly_b", () => {
    assert.equal(normalizePushCampaign("weekly_a"), "weekly_a");
    assert.equal(normalizePushCampaign(" weekly_b "), "weekly_b");
  });

  it("rejects empty", () => {
    assert.equal(normalizePushCampaign(""), null);
    assert.equal(normalizePushCampaign("   "), null);
    assert.equal(normalizePushCampaign(null), null);
  });
});

describe("readCampaignFromSearch", () => {
  it("reads campaign query", () => {
    assert.equal(readCampaignFromSearch("?tab=saved&campaign=weekly_a"), "weekly_a");
    assert.equal(readCampaignFromSearch("tab=saved&campaign=weekly_b"), "weekly_b");
  });

  it("returns null without campaign", () => {
    assert.equal(readCampaignFromSearch("?tab=saved"), null);
  });
});
