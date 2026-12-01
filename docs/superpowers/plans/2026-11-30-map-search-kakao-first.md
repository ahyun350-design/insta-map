# Map Search Kakao-First Implementation Plan

> **For agentic workers:** Execute inline in this session. Checkboxes track progress.

**Goal:** Admin MapLibre search quality via Kakao-first + PinMap enrichment on one endpoint.

**Architecture:** `POST /api/admin/map-search-kf` runs Kakao keyword (≤2 pages, 1.5s) in parallel with our DB; merges Kakao order + badges + ≤5 our-only appends; falls back to `rankMergedHits` on Kakao failure. Client displays/restores only.

**Tech Stack:** Next.js route, `lib/adminMapSearch*.ts`, Playwright, existing audit scripts.

## Global Constraints

- Toplevel `/Users/ahyun/Desktop/ insta-map `; no `rollout.ts`; no Kakao persistence; no sangga full-scan/new indexes; no key printing; no e2e threshold lowering; no main merge/push.

---

### Task 1: Pure merge helpers + unit tests

**Files:** Create `lib/adminMapSearchKf.ts`, `lib/adminMapSearchKf.test.ts`; extend types in `lib/adminMapSearch.ts` (`pinSaveCount` on hits/rows).

- [ ] Bias, token filter, Kakao-first merge, append-5, fallback flag helpers
- [ ] Unit tests for bias, append-on-empty-kakao, order preservation, no old-engine fill
- [ ] Commit

### Task 2: API route + status metrics

**Files:** Create `app/api/admin/map-search-kf/route.ts`; modify `app/api/admin/status/*`, admin status UI.

- [ ] Address branch = existing flow; else parallel Kakao+DB+places bbox
- [ ] `diag.fallback` / reason / kakaoCalls; status 7d fallback rate
- [ ] Commit

### Task 3: Client single-call + list restore

**Files:** `app/page.tsx`, `components/MapSearchResultsSheet.tsx`

- [ ] Enter search → kf only; badge UI; restore sheet/pins/scroll on card back
- [ ] Commit

### Task 4: Audit/measure/e2e

**Files:** audit scripts, measure scripts, e2e screenshot harness

- [ ] Point audit + 33-case measure at kf
- [ ] Screenshots before/after under `e2e/artifacts/search-kakao-first/`
- [ ] Unit + build once + server once + related e2e
- [ ] Commit + final report
