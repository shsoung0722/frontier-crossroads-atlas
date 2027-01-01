# 변경 교차로 여지도 — 문서 목차 (SSOT · NDD · v10 리포트)

> **활성 정사 기준:** `Canon v1.5` (`ADR-007` 고유명 체계 확정) · 대륙 축척 `2,200 × 1,400 km` (`ADR-005`)  
> **문서 의존 규칙:** `00_ssot/` ← `01_ndd/` *(단방향 참조)*  
> **라이브 여지도:** [변경 교차로 여지도 (GitHub Pages)](https://shsoung0722.github.io/frontier-crossroads-atlas/) · 원본 데이터: [`world_map_data.json`](../world_map_data.json)

---

## 1. 세계관 · 지리지 정사 DB (`00_ssot/`)

| 문서 | 내용 |
|---|---|
| [00_premise.md](./00_ssot/00_premise.md) | 세계 유형(비지구 2차 세계), 시대 기준선, 상속 차단 목록 (`world_000`) |
| [01_era_dynamics.md](./00_ssot/01_era_dynamics.md) | 정치·문화·경제 작동 구조 및 동북아형 변경 역학 (`world_001`) |
| [02_topology.md](./00_ssot/02_topology.md) | 변경 교차로 공간 관계도 및 `2,200 × 1,400 km` 축척 기준 (`world_002`) |
| [03_open_questions.md](./00_ssot/03_open_questions.md) | 미정 항목 목록 (`open_000`) |
| [04_current_polity_economy.md](./00_ssot/04_current_polity_economy.md) | `t = 0` 현재 시점 정치·외교·은/소금/곡물/군마 교역 역학 (`world_003`) |
| [05_gazetteer_draft.md](./00_ssot/05_gazetteer_draft.md) | **정사 지명록 (`v1.5`)** — 83개 거점 · 23개 산맥/수계 · 옛길 32선 전체 상세 (`world_004`) |
| [06_factions_and_clusters.md](./00_ssot/06_factions_and_clusters.md) | **7대 권역 · 21개 내부 파벌 · 6대 지방 촌락 군락** 설정 (`world_005`) |

### 확정 결정 기록 (`00_ssot/adr/`)

- [001-secondary-world.md](./00_ssot/adr/001-secondary-world.md) — 비(非)지구 2차 세계 원칙
- [002-era-dynamics-baseline.md](./00_ssot/adr/002-era-dynamics-baseline.md) — 1300~1600년대 동북아형 정세 기준선
- [003-frontier-scope.md](./00_ssot/adr/003-frontier-scope.md) — 변경 교차로 무대 범위
- [004-balhae-role-state.md](./00_ssot/adr/004-balhae-role-state.md) — 복합 문명국(발해 포지션) 배치
- [005-continental-scale.md](./00_ssot/adr/005-continental-scale.md) — `2,200 × 1,400 km` 대륙 축척
- [006-t0-polity-economy.md](./00_ssot/adr/006-t0-polity-economy.md) — `t = 0` 정치·경제·전초 사령부 구도
- [007-proper-naming-gazetteer.md](./00_ssot/adr/007-proper-naming-gazetteer.md) — 4개 어권 음운 규칙 및 정사 고유명 확정
- [008-supernatural-and-gunpowder-canon.md](./00_ssot/adr/008-supernatural-and-gunpowder-canon.md) — 역사·정치극 중심 톤, 초자연 절제(`성흔` 강조 제외), 플레이어 시스템 분리 및 초기 화약 과도기 확정

---

## 2. 서사 · 연출 설계 (`01_ndd/`)

- [00_tone_and_stage.md](./01_ndd/00_tone_and_stage.md) — 톤·표현 금기·질감·정보 전달 감각 (`ndd_000`)

---

## 3. 지도 엔진 · 시각 검수 리포트 (`reports/`)

- [v10_all82_release_report.md](./reports/v10_all82_release_report.md) — **전 82개 정착지 v10 수학적 절차 생성 엔진 전면 확장 & 배포 검수 리포트**
- [v10_showcase_report.md](./reports/v10_showcase_report.md) — 1단계 쇼케이스(대륙 0 KB 줌 · 박물관 화첩 뷰어 · 대표 4종 원형) 검수 기록
