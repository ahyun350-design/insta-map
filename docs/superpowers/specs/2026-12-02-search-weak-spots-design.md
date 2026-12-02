# Search Weak Spots Design (X/Y/C/M)

**Branch:** `search-weak-spots`  
**Pipeline:** `lib/mapSearchKfServer.ts` (shared admin + user)  
**Deploy:** Railway only. No main merge/push in this task.

## Goal

Close launch_audit_20261201 gaps: X 5→10/12, Y 2→6/8, C 6→11/12, M 9→10/10. Keep 33/33, region ≥95%, p50 ≤800ms.

## Approach (approved)

1. **X:** Accept `q.length >= 1`. Short (1–2) = Kakao as-is + near bias; no prefix overboost / our-append.
2. **Y:** Pure choseong → expand via chain aliases + famous candidates (+ nearby saved names if present) → Kakao ≤2; reuse `typoCorrection` banner.
3. **C:** Region+name (dong nickname without `점`) uses same anchor bias + `reorderKakaoByBranchAnchor` near-1km preference. `점` strip refill stays `점`-only.
4. **M:** Repeated nonsense (`없음없음…`) → empty hits early.

## Constraints

Workspace path with spaces; no rollout/protected-list edits; no Kakao cache; no sangga_places index/full scan; no key prints; no e2e baseline lower; no vercel/browser auth.
