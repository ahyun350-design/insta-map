# Search Weak Spots Implementation Plan

> **For agentic workers:** Execute inline (user approved). TDD per task.

**Goal:** Close X/Y/C/M gaps in shared KF search pipeline.

**Architecture:** Pure helpers in `adminMapSearchKf.ts` (+ small choseong/nonsense utils); wire in `mapSearchKfServer.ts`. Reuse `typoCorrection` banner. Kakao ≤2.

## Global Constraints

Workspace path with spaces; no rollout/protected lists; no Kakao cache; no sangga index/full scan; no keys; no e2e baseline lower; no main merge/push; Railway only.

### Task 1: Nonsense + choseong + short + region reorder helpers
### Task 2: Wire `runMapSearchKf`
### Task 3: Unit tests green, build, server, e2e, audit 300, commit
