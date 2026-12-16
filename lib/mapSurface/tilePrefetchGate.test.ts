import assert from "node:assert/strict";
import { describe, it } from "node:test";

/**
 * Mirrors call-site policy in app/page.tsx:
 * prefetchTilesForSearchResults / prefetchZ14Around only when MapLibre is active.
 */
function shouldPrefetchSearchTiles(mapLibreActive: boolean): boolean {
  return mapLibreActive === true;
}

describe("tile prefetch MapLibre gate", () => {
  it("allows prefetch only for MapLibre surfaces", () => {
    assert.equal(shouldPrefetchSearchTiles(true), true);
    assert.equal(shouldPrefetchSearchTiles(false), false);
  });
});
