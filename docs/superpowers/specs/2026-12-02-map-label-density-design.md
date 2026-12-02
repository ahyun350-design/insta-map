# Map Label Density Design (Naver-like)

**Branch:** `map-label-density`  
**Surface:** Admin MapLibre (`lib/pindmapMapStyle.ts` + `MapLibreMapAdapter` overlay layers)  
**Deploy:** Railway only. No main merge/push in this task.

## Goal

번화가에서 글씨 겹침을 줄이고, 네이버지도식 우선순위·강조·줌 밀도에 맞춘다. 측정: 글씨-글씨 겹침 목표 0, z15 일반 장소 글씨 ≈15/화면, 지하철역 가시성 상향.

## Decision (추천안 채택 — 사용자: 추천안으로 진행)

### Approaches considered

| | Approach | Pros | Cons |
|---|----------|------|------|
| A | Style-only (`pindmapMapStyle` layout/paint) | 단순 | 화면당 개수 정확 제어 어려움 |
| **B** | **Style collision + sort-key ladder + `shopZoomCap` 밀도 + 오버레이 강조** | 기존 장치 활용, 네이버 규칙과 정합 | e2e `shopMax` z15 상향 필요(하한 유지) |
| C | 커스텀 충돌 엔진 | 정밀 | 과도한 범위·회귀 위험 |

**선택: B.** 이유: `text-optional`/`symbol-sort-key`/`shopZoomCap`이 이미 있고, 겹침 0·z15≈15·검색 중 흐림을 한 번에 맞출 수 있음. A는 밀도 목표에 부족하고 C는 YAGNI.

## Rules (Naver mapping)

1. **Collision:** 모든 장소 글씨 `text-allow-overlap: false`. 자리 없으면 글씨만 숨김(`text-optional: true`); 아이콘은 `icon-allow-overlap: true`(+ 필요 시 ignore-placement)로 유지. 검색·선택 핀 아이콘은 기존처럼 overlap 허용.
2. **symbol-sort-key (낮을수록 우선, MapLibre 4.7):** 선택 핀(이미 ignore-placement) > 검색 결과 글씨 > 핀맵 저장(discover) > 지하철역 > 랜드마크·관광 > 일반 상점. 역 sort-key를 음수로 고쳐 상점(400–850)보다 항상 앞선다(현재 ~2199는 역전됨).
3. **강조:** 검색·저장 = Bold + 검정 계열. 일반 장소 = 업종색·1–2px 축소·opacity 소폭 하향. 검색 결과 표시 중 일반 장소 dim을 더 연하게(0.35→≈0.22).
4. **줌 밀도:** `shopZoomCap` z15 예산 ≈15(업종·rank 순). z17+ 기존 밴드가 늘림. 스타일 rank 필터는 e2e 하한(`shopMin`)을 깨지 않게 유지/완화만.
5. **지하철:** 배지 `icon-size`를 검색 핀 시각 무게에 가깝게(~1.25). 역 이름은 Bold·고우선·`text-optional: false` 유지(이름+아이콘 동반 우선).

## Out of scope / constraints

- `lib/mapSurface/rollout.ts` 수정 금지(0%, 관리자 전용).
- 보호 목록 수정 금지. layout에 feature-state 금지. MapLibre 4.7.1 미지원 속성 금지.
- `npm run validate:map-style` 통과. e2e 기준값 **낮추기** 금지(`shopMin`/`totalMin` 유지; `shopMax` 상향은 허용).
- 측정 채점 기준 변경 시 옛 기준(`overlap_or_clip`)도 병행 보고.
- vercel 명령·브라우저 인증 금지. main 병합·push 금지.
- Workspace: `/Users/ahyun/Desktop/ insta-map ` (앞뒤 공백).

## Measurement

- Baseline: `scripts/localdata/out/launch_audit_20261201/B` (10곳 × 3줌).
- After: 동일 스크립트 재실행 + (필요 시) 진짜 AABB 글씨-글씨 겹침 수 병행.
- Shots: 강남역·홍대입구역·성수동 연무장길 z16 before/after, 동일 지점 「카페」검색 before/after → `e2e/artifacts/label-density/`.

## Files (expected)

- `lib/pindmapMapStyle.ts` — shop/sangga optional·size/opacity, station sort-key/size
- `lib/mapSurface/shopZoomCap.ts` — z15 max≈15
- `lib/mapSurface/MapLibreMapAdapter.ts` — search/discover sort-key·강조, dim opacity
- `scripts/launch-audit-map.mts` — 겹침 지표(옛/신 병행 시)
- `e2e/map-preview-load.spec.ts` — z15 `shopMax`만 상향(하한 유지)
- unit tests for sort-key / cap constants if extracted
