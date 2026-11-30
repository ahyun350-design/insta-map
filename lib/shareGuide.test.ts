import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { WHATS_NEW_PACK_V1 } from "./whatsNew";
import { SHARE_GUIDE_MORE_TIP, shouldShowShareGuide } from "./shareGuide";

describe("share guide content reuses Whats New share_extension", () => {
  it("has share_extension slide with steps and images", () => {
    const slide = WHATS_NEW_PACK_V1.slides.find((s) => s.id === "share_extension");
    assert.ok(slide);
    assert.ok((slide!.steps?.length ?? 0) >= 3);
    assert.ok(slide!.steps!.every((s) => s.imageSrc?.startsWith("/whats-new/")));
  });

  it("adds more-tip line not in Whats New body", () => {
    const slide = WHATS_NEW_PACK_V1.slides.find((s) => s.id === "share_extension")!;
    assert.equal(slide.body.includes("더 보기"), false);
    assert.match(SHARE_GUIDE_MORE_TIP, /^PindMap이 안 보이면.*더 보기/);
  });
});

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
