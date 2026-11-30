import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { shouldShowShareGuide } from "./shareGuide";

describe("shouldShowShareGuide", () => {
  it("shows after first save with places when never seen and no share history", () => {
    assert.equal(
      shouldShowShareGuide({
        placeCount: 1,
        localSeen: false,
        hasShareReceived: false,
        extractEntry: "app",
      }),
      true,
    );
  });

  it("hides when placeCount is 0", () => {
    assert.equal(
      shouldShowShareGuide({
        placeCount: 0,
        localSeen: false,
        hasShareReceived: false,
      }),
      false,
    );
  });

  it("hides when local flag already seen", () => {
    assert.equal(
      shouldShowShareGuide({
        placeCount: 2,
        localSeen: true,
        hasShareReceived: false,
      }),
      false,
    );
  });

  it("hides when share_received history exists", () => {
    assert.equal(
      shouldShowShareGuide({
        placeCount: 1,
        localSeen: false,
        hasShareReceived: true,
      }),
      false,
    );
  });

  it("hides when current extract entry is share", () => {
    assert.equal(
      shouldShowShareGuide({
        placeCount: 1,
        localSeen: false,
        hasShareReceived: false,
        extractEntry: "share",
      }),
      false,
    );
  });
});
