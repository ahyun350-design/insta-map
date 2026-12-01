# Admin Map Search Kakao-First Design

**Branch:** `map-search-kakao-first`  
**Scope:** Admin MapLibre expanded search only. Zero impact on general users.  
**Deploy:** Railway only (no Vercel). No main merge/push in this task.

## Goal

Search quality at Kakao level via **Kakao-first + PinMap enrichment**, single admin endpoint shared by app and audit.

## Constraints (hard)

- Workspace toplevel: `/Users/ahyun/Desktop/ insta-map ` (leading/trailing spaces).
- Do not modify `lib/mapSurface/rollout.ts` or protected lists.
- Kakao results: live display per request only — no DB/memory/file store or cache.
- No new `sangga_places` indexes; no full table scans.
- Never print API keys.
- Do not lower e2e baseline thresholds.
- No merge/push to `main`.

## Endpoint

`POST /api/admin/map-search-kf` (admin-only).

Keep `/api/admin/map-search` and `/api/admin/map-kakao-search` for fallback/compat; app + audit call **only** kf.

Request: `{ q, lat, lng, myLat?, myLng?, limit? }`  
Bias: if `my` within 1km of map center → my; else map center. Sort: accuracy. Max **2** Kakao keyword HTTP calls per search (page1 + optional page2).

### Branching

1. **Address query** (`looksLikeAddressQuery`): existing address flow (juso → Kakao address if empty + our places). No keyword.
2. **Else**: parallel Kakao keyword + our DB (`search_map_admin` etc.).
   - Kakao success: keep Kakao order; enrich matches (name similar + ≤100m) with `핀맵 N명 저장` via `places` bbox + `countSavedUsers`; append up to **5** our-only hits that contain **all** query tokens (prefer PinMap-saved / poi). **Kakao success with 0 docs still allows this append** (reels shops may be missing on Kakao). Do **not** fill with old-engine similarity ranking.
   - Kakao fail / >1.5s / quota: fall back to current `rankMergedHits` engine; `diag.fallback=true` + reason. Client tracks event; admin status shows 7d fallback rate.
   - Empty after success path (no Kakao docs and no token-complete our hits): return 0 — do not force-fill with old engine.

## Client

- One call to kf; render rows + badge.
- Bugfix: result → card → back restores results sheet, pins, and list scroll position.

## Measurement

- Audit 150 (`scripts/audit-admin-search*`) against kf. Targets: PASS ≥85%, region ≥90%, p50 ≤800ms.
- Regression: 33 D-2 + local-shop cases.
- Unit tests; one build; one server; related e2e fail 0.
- Compare screenshots 390×844 under `e2e/artifacts/search-kakao-first/`.

## Judgment calls (defaults)

- Endpoint name: `map-search-kf`.
- Save-count enrichment: single `places` bbox query over result extents (not per-row HTTP).
- Fallback telemetry: `user_events` event `admin_map_search` meta `{ fallback: 1, reason }` — no query text / Kakao payloads.
- Page2 when page1 `meta.is_end === false` and documents length === size.
