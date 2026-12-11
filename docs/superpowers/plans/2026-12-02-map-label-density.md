# Map Label Density Implementation Plan

> **For agentic workers:** Execute task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Admin MapLibre에서 네이버식 글씨 겹침 제거·우선순위·z15≈15 일반 장소 글씨·지하철 강조.

**Architecture:** `pindmapMapStyle` collision/visuals + `shopZoomCap` viewport budget + adapter overlay sort-key/dim. Measure with launch-audit B; report old overlap metric if scoring changes.

**Tech Stack:** MapLibre 4.7.1, Next.js, Playwright, Vitest/node:test

## Global Constraints

- Toplevel `/Users/ahyun/Desktop/ insta-map ` only (leading+trailing space).
- No `lib/mapSurface/rollout.ts`; no protected lists; no layout feature-state; no MapLibre 4.7.1-unsupported props.
- `validate:map-style` pass; do not lower e2e floors; Railway only; no vercel/browser auth; no main merge/push.

---

## Task 1: Sort-key ladder + station prominence

**Files:** `lib/pindmapMapStyle.ts`, optionally small exported constants + unit test

- [ ] Set `poi_transit` / `poi_transit_mid` `symbol-sort-key` to ~`-2000` band (beat shops 400–850 and parks ~180).
- [ ] Bump station `icon-size` to ~1.25; keep Bold + `text-optional: false`.
- [ ] Confirm landmark/tour keys stay between stations and shops.
- [ ] Unit test or style assert: station sort-key numeric base < shop food base (700).

## Task 2: General place text optional + softer look + density

**Files:** `lib/pindmapMapStyle.ts`, `lib/mapSurface/shopZoomCap.ts`, `e2e/map-preview-load.spec.ts`

- [ ] Shop/sangga: `text-optional: true`, `text-allow-overlap: false`, `icon-allow-overlap: true` (icons keep when text drops).
- [ ] Reduce `SHOP_TEXT_SIZE` by 1–2px; `text-opacity` ~0.82 (street slightly higher ok).
- [ ] `SHOP_ZOOM_CAP` z15 `max: 15` (z14 keep or mild raise); z16+ uncapped by this module as today.
- [ ] e2e z15: keep `shopMin: 5`; raise `shopMax` to ~18 (not lowering floors).

## Task 3: Search / saved overlay hierarchy + dim

**Files:** `lib/mapSurface/MapLibreMapAdapter.ts`

- [ ] Search layer: `text-allow-overlap: false`, `text-optional: true`, Bold + dark, `symbol-sort-key` ~`-4000 + rank`, `icon-allow-overlap: true` (already).
- [ ] Discover labels: Bold + near-black; sort-key ~`-3000`.
- [ ] `RESULT_DIM_OPACITY` 0.35 → ~0.22 for general POI while search results shown.

## Task 4: Measure + screenshots

**Files:** `scripts/launch-audit-map.mts` (if adding AABB metric), `e2e/artifacts/label-density/`

- [ ] Capture before shots (main style) for gangnam/hongdae/seongsu z16 + 카페 search if not already from 20261201; else copy baseline refs.
- [ ] After impl: rerun audit B (10×3); table before/after: 글씨-글씨 겹침, label_count, place_icons. If metric changed, also report legacy `overlap_or_clip`.
- [ ] Save after shots under `e2e/artifacts/label-density/`.

## Task 5: Verify + commit + stop

- [ ] Unit tests for touched logic; `npm run validate:map-style`; one build; one server; related e2e fail 0.
- [ ] Commit on `map-label-density`; report table, files, commit hash. No main merge/push.
