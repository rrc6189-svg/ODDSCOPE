# ODDSCOPE PHASE 3 개발 결과 보고서 — 시각화 · 성능 · 위험 인텔리전스

- 작성일: 2026-11-26 · 기준 커밋: `0638648`(PHASE 2) → PHASE 3 커밋
- 상태: **구현·로컬 검증 완료, 사용자 승인 대기** (PHASE 4 미진입, 배포·유료 API 연결 없음)
- 이 보고서의 모든 수치는 실제 실행 결과입니다. 측정하지 않은 값은 적지 않았고, 원자료 파일 경로를 함께 적었습니다.

## 0. 한눈에 보기

| 항목 | 결과 |
| --- | --- |
| 자동 테스트 (Vitest) | 17개 파일 · **292개 통과** (PHASE 2: 223개) |
| 수학 검증 보고서 | PHASE 1·2 보고서 재생성 + PHASE 3 검증 **53건 중 실패 0건** ([PHASE3-VERIFICATION.md](PHASE3-VERIFICATION.md)) |
| 브라우저 검증 (Playwright) | **37개 통과 · 실패 0 · 재시도 0** (Chromium 33 · Firefox 2 · WebKit 2), 화면 5개 폭 × 8개 화면 |
| 타입 검사 · 린트 · 빌드 | `pnpm check` 통과 (오류·경고 0) |
| 게임 규칙 레지스트리 | 36개 레코드 · 열람 페이지 75개(공식 33 · 보조 29 · 수학 참고 13) · 열지 못한 페이지 8개 · 불일치 19건 기록 |
| 정확 DP 가속 | 랩 기본값(바카라 뱅커 플랫 200회차): **55.8초 → 0.60초**(약 93배), 최대 상태 97,641 → 1,399. 결과 동일 |
| 대규모 실행 (100만 세션, 중앙값 3회) | 화면 스레드 힙 148.4MB → **36.4MB**, 최대 프레임 간격 367ms → **67ms**, 벽시계 14.6초 → 12.7초(반복 간 편차 큼, 아래 참고) |
| 새 화면·기능 | 학습 실험실, 규칙 레지스트리 탭, 규칙 시각화 탭, 그래프 H·I·J, 초보자 6단계 결과 구성, 모바일 입력/결과 탭 |

## 1. 개발 완료 기능

1. **게임 규칙 레지스트리** (`games/src/registry.ts`) — 36개 게임·변형의 공식 이름, 한국어 이름, 제공사와 제공사 확인 상태, 버전, 진행 방식, 결과 결정 방식, 확률 모델, 배당, 수수료, 사이드 베팅, 무작위 배수, RTP 주장(출처별), 가정·한계, 공식/보조 출처, 확인일, 출처 간 불일치, 구현 상태, 수학 검증 메모. 상태 5종(VERIFIED · PARTIALLY_VERIFIED · SOURCE_CONFLICT · INSUFFICIENT_DATA · NOT_IMPLEMENTED)과 판정 규칙. 게임 랩의 "규칙 레지스트리·출처" 탭에서 필터·상세·출처·미열람 페이지를 볼 수 있습니다.
2. **정확 DP 가속** — 전략의 정준 상태 키(`stateKey`)와 같은 지급의 결과 병합. 압축 없는 PHASE 2 DP와 결과가 같음을 21개 전략 전부에서 검증.
3. **Worker 집계·요약** — 청크 병합과 요약(분위수 정렬 포함)을 전용 Worker로 이동. 메모리 한도를 병합 단계에서도 강제(PHASE 2에서는 병합 시 한도가 적용되지 않던 문제를 발견해 수정). 점진적 요약 간격은 요약 시간에 맞춰 자동 조정.
4. **위험 지표 카탈로그와 해석** — 17개 지표의 정의·공식·단위·범위(라운드/세션)·계산 방법·한계. 종료 사유 4개 묶음(손실·목표·시간·규칙). 엔진 결과로 만드는 템플릿 문장(핵심 결과 · 주요 위험 · 쉬운 설명). 베팅액·전략·목표를 추천하지 않음.
5. **그래프 H** 위험 프로필 레이더(정규화 방법 화면 공개, 종합 점수·순위 없음), **그래프 I** 계산된 세션의 단계별 재생(재생·일시정지·한 회차 이동·슬라이더·초기화·속도), **그래프 J** 위험 민감도(입력 1개 변경, 350ms 디바운스, 이전 계산 취소, 설정별 캐시, 정확/추정 표시와 95% 구간).
6. **전략 규칙 시각화** — 실제 전략 코드에 승·패를 넣어 상태 전이 그래프, 연패 체인(다음 베팅액·누적 손실), 노출 한계(손실 허용 범위·테이블 최대), 종료 조건을 표시. 비례형 전략은 "내부 상태 없음"으로 정직하게 표시.
7. **학습 실험실** (`/learn`) — ① 연속 결과 뒤 확률(도박사의 오류), ② 무작위 속 긴 연속(정확 확률 비교), ③ 평균 회귀 오해(희석 vs 보상), ④ 비복원 추출(1덱/8덱, 바카라 모델의 가정 명시), ⑤ 큰 수의 법칙(평균의 수렴과 누적 손실의 확산). 모두 Worker에서 계산, 이론선은 정확 공식, 지식 문서로 연결.
8. **UI/UX 개편** — 본문 16px·줄간격 1.6, 버튼·입력 44px, 카드·표 여백 확대, 펼치기(Disclosure), 접근성 탭(화살표 키), 상태 배지(글자+기호), 초보자 결과 순서(핵심 결과 → 주요 위험 → 쉬운 설명 → 핵심 그래프 → 상세 통계 → 계산 방법·출처), 전문가 모드는 모두 펼친 상태, 작은 화면 입력/결과 탭, 차트 지연 초기화.

## 2. STEP별 진행 결과

### STEP 1 — 게임 규칙 조사와 레지스트리

- 열람: 제공사 공식(games.evolution.com, evolution.com) 33개, 보조(oncaplus) 29개, 수학 참고(Wizard of Odds 등) 13개 페이지. 모두 2026-11-25에 자동 열람 도구로 읽었으며, 긴 페이지는 도구가 일부 요약했을 수 있어 레지스트리 `note`에 표시했습니다. 로그인·가입·입금·우회는 하지 않았습니다.
- 열지 못한 페이지 8개는 "읽은 것"으로 취급하지 않고 `UNREACHED_SOURCES`에 사유와 함께 기록(부록 B).
- 상태 분포: VERIFIED 3(유럽·미국·프랑스 룰렛) · PARTIALLY_VERIFIED 6 · SOURCE_CONFLICT 1(박보) · INSUFFICIENT_DATA 17 · NOT_IMPLEMENTED 9.
- RTP만 공개된 게임(라이트닝 계열, 게임쇼 등)은 분산·꼬리·세션 분포를 계산하지 않고 "평균만 결정됨"으로 표시. 제공사를 공식 자료로 확인하지 못한 게임은 "제공사 미확인".
- 공개 RTP 주장 11건을 엔진 정확값과 대조: 9건 일치, 2건(노커미션 98.94%) 불일치 — 표준 뱅커 RTP와 같은 값이라 출처 표기 문제로 판단해 `conflicts`에 기록. 판탄 8개 베팅 모두 공개 범위 96.25–98.75% 안.

### STEP 2 — 정확 계산·몬테카를로 성능

**DP 압축 전후** (Node 26, 같은 기기, `pnpm bench` → [phase3-bench.json](phase3-bench.json); 예산 60초)

| 설정 (랩 기본값) | 회차 | PHASE 2 DP | PHASE 3 DP | 최대 상태 수 (2 → 3) |
| --- | ---: | ---: | ---: | ---: |
| 바카라 뱅커 · 플랫 | 30 | 308ms | 22ms | 7,815 → 445 |
| 바카라 뱅커 · 플랫 | 60 | 3,143ms | 123ms | 46,001 → 1,189 |
| 바카라 뱅커 · 플랫 | 100 | 17,170ms | 224ms | 87,878 → 1,399 |
| 바카라 뱅커 · 플랫 | 200 | 55,822ms | 602ms | 97,641 → 1,399 |
| 바카라 뱅커 · 플랫 | 500 | 시간 초과 | 1,620ms | — → 1,399 |
| 바카라 뱅커 · 마틴게일 | 200 | 시간 초과 | 45,938ms | — → 73,073 |
| 바카라 뱅커 · 라부셰르 | 100 | 시간 초과 | 시간 초과 | — |
| 바카라 뱅커 · 오스카 그라인드 | 100 | 시간 초과 | 상태 수 초과 | — |
| 유럽식 룰렛 레드 · 달랑베르 | 200 | 시간 초과 | 281ms | — → 1,834 |

기대손익은 두 방식이 소수 8자리 이상 일치(예: 200회차 −20,521.58195). 브라우저 예산(상태 15만·6초)에서는 플랫·달랑베르 등은 정확값, 마틴게일 200회차·라부셰르·오스카 그라인드는 여전히 몬테카를로로 전환되고 화면에 사유가 표시됩니다(e2e로 확인).

**대규모 시뮬레이션 — PHASE 2 빌드 vs PHASE 3 빌드, 같은 조건** ([phase3-perf-comparison.json](phase3-perf-comparison.json), 원자료 `perf-phase2-r1~3.json`, `perf-phase3-r1~3.json`)

조건: Windows 11, 6코어·16GB, Playwright Chromium 159(`--enable-precise-memory-info`), 1440×900, 랩 기본값(바카라 뱅커 플랫 200회차, 시드 고정), 시뮬레이션 Worker 5개(PHASE 3은 집계 Worker 1개 추가), 두 빌드를 번갈아 3회씩 실행. 벽시계 = 실행 버튼 클릭부터 "완료" 표시까지. 화면 스레드 힙 = 실행 완료 직후 `performance.memory.usedJSHeapSize`.

| 세션 | 벽시계 중앙값 (2 → 3) | 최대 프레임 간격 중앙값 | p99 프레임 간격 | 화면 스레드 힙 중앙값 | 오류 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 5,000 | 626ms → 1,075ms | 183 → 183ms | 183 → 183ms | 20.4 → 19.2MB | 0 / 0 |
| 20,000 | 996 → 1,137ms | 83 → 67ms | 83 → 67ms | 48.4 → 26.1MB | 0 / 0 |
| 100,000 | 3,255 → 2,131ms | 200 → 183ms | 183 → 183ms | 64.6 → 24.5MB | 0 / 0 |
| 200,000 | 4,752 → 2,674ms | 183 → 67ms | 133 → 50ms | 93.1 → 37.3MB | 0 / 0 |
| 500,000 | 9,113 → 6,934ms | 317 → 133ms | 150 → 50ms | 87.6 → 29.9MB | 0 / 0 |
| 1,000,000 | 14,615 → 12,739ms | 367 → 67ms | 233 → 50ms | 148.4 → 36.4MB | 0 / 0 |

원값(벽시계, 3회): 100만 세션 PHASE 2 [21,569 · 10,259 · 14,615]ms, PHASE 3 [18,057 · 12,739 · 9,911]ms. 최대 프레임 간격 원값 중 PHASE 3 50만 세션 1회차 1,417ms가 있습니다(같은 시리즈의 다른 회차 133·67ms). 해석:

- **화면 스레드 메모리**: 요약을 Worker로 옮겨 20만 세션 이상에서 약 60~75% 감소. 집계 Worker가 보관하는 메모리는 화면에 표시(100만 세션 31.3MB).
- **응답성**: 20만 세션 이상에서 최대·p99 프레임 간격이 줄었습니다. 단, 첫 실행과 예외적 1회(1,417ms)는 남아 있어 "항상 개선"이라고 말할 수 없습니다.
- **벽시계 시간**: 반복 간 편차가 ±50% 수준이라 개선을 주장하지 않습니다. 5천 세션은 오히려 느렸는데(정확 DP·집계 Worker 시작 비용), 결과는 정확값으로 표시됩니다.
- 점진적 결과·취소·부분 결과·시드 재현·단일/병렬 일치는 e2e로 확인했습니다. 최대 세션 수는 기기별(데스크톱 100만, 모바일·저메모리 20만) 제한을 유지합니다.

### STEP 3 — 위험 지표와 해석

- 지표 17개: 하우스 엣지·라운드 기대값(라운드 범위), 세션 기대손익, 표준편차, 손실/이익 확률, 손실 한도·자금 고갈, 목표 도달, 생존, 최대 낙폭, 최장 연패, 하위 1%/5% 분위수, VaR 5%, CVaR 5%, 기대손익의 신뢰구간, 누적 베팅 대비 기대손실 등. 화면: 시뮬레이션 랩 "상세 통계 → 지표 정의" 표.
- 추정값에는 n과 95% 구간, 정확값에는 "정확값" 배지. 종료 조건은 4개 묶음으로 구분 표시.
- 설명 문장은 `riskStory` 템플릿(외부 AI 없음). 검증 보고서 §8에서 금지 표현 0건 확인.

### STEP 4 — 그래프

- 기존 11개(A~G, 결과 분포, 하우스 엣지 비교, 팬 차트, 수렴) 유지. 추가: H(레이더), I(재생), J(민감도 2종), 규칙 시각화 2종, 학습 실험 7종.
- 공통: 정확/추정 배지, 축 이름·단위, 한국어 툴팁, 표 보기, 색각 이상 검증된 팔레트(PHASE 2 검증 유지), 빈 상태 안내, 불확실성(음영 구간·빈 점) 표시, 터치(슬라이더·버튼 44px). 레이더는 종합 점수·면적 해석 금지 문구, 민감도는 "최적·추천 아님" 문구.

### STEP 5 — 전략 시각화와 학습

- 규칙 시각화: 21개 전략 모두 그래프 생성 테스트 통과. 사용자 정의 단계 수열·복합 전략도 같은 경로로 그려짐.
- 학습 실험: 검증 보고서 §7 — 100만 스핀에서 k연속 뒤 확률이 7/7행 모두 이론값 18/37의 95% 구간 안, 최장 연속 4~7 정확 확률과 시뮬레이션 차이 4·SE 이내, 비복원 7/7 일치, 큰 수의 법칙 범위 포함 비율 95.5%.
- 바카라 모델은 "라운드마다 가득 찬 8덱 슈" 가정임을 비복원 실험에 명시(카드 제거 효과는 PHASE 4 유한 슈 모델).

### STEP 6 — UI/UX

- UI Pro Max 스킬로 점검: 타이포 16px 이상, 터치 대상 44px, 진행형 공개, 색에만 의존하지 않는 상태 표시, 모션 줄이기 존중. 팔레트는 기존 "Mathematical Observatory" 유지(사용자 지시).
- 320 / 390 / 768 / 1440 / 1920px 전 화면: 가로 넘침 0, 잘린 글자 0, 콘솔 오류 0, axe 심각·치명 위반 0 (e2e).
- 모드 전환 시 입력·결과 유지(e2e), 작은 화면에서 실행하면 결과 탭으로 자동 이동하고 입력값 유지(e2e).

### STEP 7 — 검증

- 단위·속성 테스트 292개 통과. 15개 게임 변형 확률 합·34개 하우스 엣지 회귀·기대값/분산·정확 vs MC·신뢰구간·희귀 사건·종료 규칙·반올림·시드·단일 vs 병렬·극단/잘못된 입력·오버플로는 PHASE 1·2 테스트가 계속 통과(삭제한 테스트 없음).
- PHASE 3 추가: DP 압축 동등성 24개, 집계기 5개, 재생·민감도·학습·그래프 20개, 레지스트리 10개, 지표·설명·데이터 호환 20개 등.
- 데이터 호환: IndexedDB 스키마 v1 그대로(`db.ts` 변경 없음), `SimulationSummary`·`ExactDigest` 형태 변경 없음 → 마이그레이션 불필요. PHASE 2 형식 데이터를 JSON 왕복 후 PHASE 3 화면 함수에 넣는 테스트 추가. 사용자 데이터 삭제 코드 추가 없음.
- 책임 있는 이용: 19+ 확인, "가상 시뮬레이션" 표시, ☎1336, 예측 기능 없음, 음의 기대값 명시, 레지스트리의 외부 링크는 "출처 확인용, 이용 권유 아님" 문구와 `rel="nofollow noopener"`. 금지 표현 자동 검사 통과.

## 3. PHASE 2 대비 개선 사항

| 영역 | PHASE 2 | PHASE 3 |
| --- | --- | --- |
| 랩 기본값의 기대손익·종료 확률 | 몬테카를로 추정(DP 예산 초과) | 정확값 (0.6초) |
| 요약 계산 위치 | 화면 스레드 | 집계 Worker |
| 100만 세션 화면 스레드 힙 | 148.4MB | 36.4MB |
| 결과 화면 | 지표·해설·그래프 나열 | 초보자 6단계 순서 + 펼치기 |
| 게임 규칙 출처 | 모델별 출처 메모 | 36개 레코드 레지스트리, 상태·불일치·미열람 관리 |
| 그래프 | A~G + 4종 | + H·I·J, 규칙 시각화, 학습 실험 |
| 브라우저 | Chromium | Chromium + Firefox + WebKit(데스크톱 엔진) |

## 4. 신규 게임 조사 목록

부록 A(레지스트리 레코드 표) 참고. 새로 조사·기록한 레코드: 스피드/노커미션/라이트닝/익스트림/골든 웰스/프로스퍼리티 트리/피크/올웨이즈 8 바카라, 라이트닝/익스트림/레드 도어/골드 볼트/더블 볼 룰렛, 표준/인피니트/라이트닝/프리벳 블랙잭, 라이트닝 박보, 슈퍼 식보, 라이트닝 드래곤 타이거, 카지노 홀덤, 틴 패티, 크레이지 타임, 드림 캐처, 모노폴리 라이브, 모노폴리 빅 볼러, 아이스 피싱, 캐시 오어 크래시 등. 이번 PHASE에서 **새 확률 모델은 추가하지 않았습니다**(지시서 범위: 조사·레지스트리. 모델 확장은 PHASE 4).

## 5. 실제 열람한 자료 · 접근하지 못한 자료 · 불일치

부록 B(열람 75개, 미열람 8개)와 부록 C(불일치 19건). 주요 불일치: 박보 타이 배당(공식 전체 배당표 미확인 → SOURCE_CONFLICT 유지), 익스트림 라이트닝 룰렛 스트레이트 배당, 레드 도어 룰렛 RTP·배당, 블랙잭 딜러 규칙 표기, 프리벳 블랙잭 RTP, 슈퍼 식보 배당표, 크레이지 타임 RTP(공식 96.08% vs 보조 94.4%).

## 6. 수학 검증 결과

[PHASE3-VERIFICATION.md](PHASE3-VERIFICATION.md) — 53건 통과, 실패 0. 요점: 압축 DP와 기존 DP의 최종 분포 최대 차이 1.9×10⁻¹⁶(부동소수점 오차), 집계기 결과가 단일 실행과 비트 단위 동일, 정확 분포 SD·CVaR와 MC(4만 세션) 상대 차이 0.04%·0.00%, 민감도 MC 구간이 정확값 포함, 재생 세션 20개 최종 자금 일치. PHASE 1·2 검증 보고서도 `pnpm verify`로 재생성되어 통과.

## 7. 메모리 사용량

- 화면 스레드 힙: §2 표. 집계 Worker 보관 메모리(화면 "계산 방법 및 출처"에 표시): 5천 0.9MB · 2만 1.4MB · 10만 3.8MB · 20만 6.9MB · 50만 16.0MB · 100만 31.3MB. 한도(데스크톱 100만 세션)를 넘으면 저수지 표본(8바이트 × 한도)으로 제한되며, 이 경로가 단일 실행과 같은 표본을 만드는 것을 테스트로 확인.
- Worker 힙은 브라우저 API로 측정할 수 없어 보고하지 않았습니다.

## 8. 전체 테스트 결과

| 종류 | 결과 | 원자료 |
| --- | --- | --- |
| Vitest | 17 파일 · 292 통과 · 0 실패 | `pnpm test` |
| 수학 검증 | PHASE 3: 53/53, PHASE 1·2 보고서 재생성 | `pnpm verify` |
| Playwright | 37 통과 · 0 실패 · 0 불안정 (Chromium 33: 레이아웃·axe 5개 폭, 모바일 결과 3개 폭, 시뮬레이션 9, PHASE 3 7, 교차 엔진 2 / Firefox 2 / WebKit 2), 소요 3.1분 | [phase3-e2e-results.json](phase3-e2e-results.json) |
| 성능 | 2개 빌드 × 3회 × 6개 규모, 오류 0 | `perf-*.json` |
| 타입·린트·빌드 | 통과 | `pnpm check` |

## 9. PC 및 모바일 실제 화면

`docs/reports/phase3-screenshots/` (e2e가 저장한 실제 화면). 긴 화면의 전체 캡처에서는 고정된 사이드바·상단 바가 중간에 한 번 더 찍혀 보이는데, 이는 Playwright의 전체 페이지 캡처 방식 때문이며 실제 화면에서는 생기지 않습니다. 주요 화면: `1440-*.png`(데스크톱 각 화면), `390-*.png`·`320-*.png`(휴대폰 폭), `p3-01-fallback-replay.png`(MC 전환 표시 + 재생 I), `p3-02-beginner-results.png`(초보자 결과 순서), `p3-03-risk-sensitivity.png`(J), `flow-09-strategy-radar.png`(H), `p3-04-strategy-rules.png`, `p3-05-learn.png`, `p3-06-registry.png`, `p3-07-390-results-tab.png`, `xb-firefox-*`·`xb-webkit-*`. 독립 실행형 HTML 보고서에 대표 화면을 포함했습니다.

## 10. 발견한 오류와 해결 과정

| 발견 | 원인 | 해결 |
| --- | --- | --- |
| PHASE 2 병합에서 메모리 한도가 적용되지 않음 | 화면 스레드 병합이 세션별 배열을 모두 이어 붙임 | 집계기가 한도 초과 시 단일 실행과 같은 저수지 표본으로 전환, 테스트 추가 |
| 기본 설정의 DP가 55초 | 행동과 무관한 카운터(연승·연패·사이클 수)가 상태를 쪼갬 | 정준 키·결과 병합 |
| 레지스트리 노트의 98.94% 해석 오류 | 노커미션 값으로 오인 | 표준 뱅커 값과 같음을 확인, 불일치로 기록 |
| 결과 첫 렌더링 시 최대 프레임 간격 667~1,117ms | 차트 6개가 한 작업에서 동시에 초기화 | 화면 근처·유휴 시간 순차 초기화 → 267ms |
| 민감도(J)에서 입력을 바꾸면 이전 입력의 값(기본 단위 10,000)이 새 입력(최대 회차) 축에 찍힘 | ① 디바운스된 슬라이더 값이 한 번의 렌더 동안 새 입력에 적용됨 ② 현재 설정은 어느 입력에서 와도 같은 설정이라 캐시가 다른 입력의 x를 돌려줌 | 값과 결과에 입력 종류를 붙이고, 캐시 적중 시 호출한 쪽의 x로 다시 표시. 표의 x 범위를 검사하는 e2e 회귀 테스트 추가 |
| 전략 비교 결과가 탭 전환 시 사라짐 | 탭 패널 언마운트 | 비교 패널은 숨김 상태로 유지 |
| 학습 화면 버튼 대비 위반(axe, 1920px) | 비활성↔활성 색 전환 중 측정 | 실행 중에도 버튼을 활성 유지(재실행 = 이전 계산 취소) |
| "?" 용어 버튼이 잘린 글자로 검출 | 44px 터치 영역용 투명 의사 요소 | 검사기에서 `.hit-area` 제외(글자는 잘리지 않음) |
| Firefox에서 글꼴 다운로드 실패 로그 | 테스트의 페이지 이동이 글꼴 요청을 취소(NS_BINDING_ABORTED) | 이 코드 하나만 오류 검사에서 제외, 다른 오류는 모두 실패 처리 |
| e2e: 모드 전환 후 기대손익 불일치 | DP가 끝나기 전 값을 읽음 | 정확 계산 완료를 기다린 뒤 비교 |

## 11. 미구현 및 미검증 항목

- **실기기 검증 안 함**: iOS Safari·Android Chrome 실기기. Playwright WebKit·Firefox 데스크톱 엔진과 Chromium 모바일 폭·터치 에뮬레이션까지만 확인했습니다.
- **스크린 리더 실사용 검증 안 함**: axe 자동 검사, 키보드 조작(탭 화살표·펼치기 Enter·건너뛰기 링크)만 확인. NVDA·VoiceOver 실사용은 미검증.
- **시각적 전략 빌더 미구현**: 규칙 시각화는 완료, 블록 조립형 편집기는 PHASE 4로 이월.
- **DP 한계**: 마틴게일 200회차(46초)·라부셰르·오스카 그라인드 100회차는 브라우저에서 정확 계산 불가 → MC(표시됨).
- **벽시계 시간 개선 미입증**: 측정 편차가 커서 개선이라고 보고하지 않습니다.
- **영어 장문 콘텐츠** 없음(PHASE 5).
- 레지스트리의 INSUFFICIENT_DATA 17개·NOT_IMPLEMENTED 9개 게임은 수치 모델이 없습니다(의도적).

## 12. 개발 중 자체 결정

[DECISIONS.md](../DECISIONS.md)의 "PHASE 3" 절: 레지스트리 상태 판정 기준, 제공사 확인 4단계, RTP 비교 허용 오차, 수렴 상태 기준(5%/25%), 레이더 정규화, 민감도 지점·예산, 재생 속도, 차트 지연 초기화, 적응형 요약 간격, 팔레트 유지, Firefox 글꼴 취소 로그 제외. 모두 **사용자 확인이 필요**합니다.

## 13. 완료 기준 판정 (18개)

| # | 기준 | 판정 | 근거 / 원인과 후속 계획 |
| ---: | --- | --- | --- |
| 1 | 기존 PHASE 1·2 기능 보존 | 충족 | 기존 테스트 전부 통과, 기존 e2e 유지(결과 구조 변경에 맞춰 기대값만 갱신), 삭제한 기능 없음 |
| 2 | 기존 테스트·수학 검증 통과 | 충족 | 292 테스트, PHASE 1·2 검증 보고서 재생성 |
| 3 | 게임 규칙 조사 레지스트리 | 충족 | 36개 레코드. 단 공식 전체 배당표를 못 찾은 게임은 INSUFFICIENT_DATA로 남김 |
| 4 | 출처·검증 상태 관리 체계 | 충족 | 5개 상태·판정 규칙·제공사 확인 상태·미열람 목록·구조 검사 |
| 5 | 정확 계산 최적화·비교 측정 | 충족 | 동등성 검증 + 전후 측정. 일부 전략은 여전히 예산 초과(공개) |
| 6 | Worker 기반 요약 계산 | 충족 | 집계 Worker, 화면 스레드 힙 감소 측정 |
| 7 | 대규모 시뮬레이션 성능·안정성 | 부분 충족 | 100만 세션까지 오류 0, 메모리·응답성 개선. **벽시계 시간 개선은 입증 못 함**, 50만 세션 1회 1.4초 프레임 정지 관찰 → PHASE 4에서 Worker 수·집계 코어 경합 조정과 반복 측정 확대 |
| 8 | 그래프 H·I·J | 충족 | e2e로 렌더링·조작·표 보기 확인 |
| 9 | 위험 분석 해석 고도화 | 충족 | 지표 카탈로그·종료 묶음·템플릿 설명 |
| 10 | 전략 규칙 교육용 시각화 | 부분 충족 | 상태 전이·연패 체인·노출·종료 조건 완료. **시각적 전략 빌더(편집기)는 미구현** → PHASE 4 |
| 11 | 도박사의 오류 대화형 학습 | 충족 | 실험 ①②③④ |
| 12 | 큰 수의 법칙 대화형 학습 | 충족 | 실험 ⑤ |
| 13 | 초보자·전문가 UI/UX 개선 | 충족 | 6단계 순서·펼치기·전문가 전체 공개, 5개 폭 검증 |
| 14 | 모바일 및 브라우저 검증 | 부분 충족 | Chromium·Firefox·WebKit 엔진과 모바일 폭 에뮬레이션 통과. **실기기 iOS/Android·스크린 리더 실사용 미검증** → 사용자 기기 확인 또는 PHASE 4 |
| 15 | 저장 데이터 호환성 | 충족 | 스키마 v1 유지, 형태 변경 없음, 호환 테스트 추가 |
| 16 | 책임 있는 이용 원칙 | 충족 | 고지·1336·가상 표시·금지 표현 검사·외부 링크 처리 |
| 17 | 타입 검사·린트·테스트·빌드 | 충족 | `pnpm check` 통과 |
| 18 | 개발 결과 보고서 | 충족 | 이 문서 + 독립 실행형 HTML + PDF |

## 14. PHASE 4 이관 목록

- 블랙잭 등 의사결정형 게임, 랜덤 배수형 게임, 게임쇼 확률 모델(공식 배수 분포 자료 필요)
- 바카라 유한 슈 모델, 추가 사이드 베팅(퍼펙트 페어 등 무늬 기반), En Prison 재수감 규칙
- PHASE 3 레지스트리의 공식 규칙 기반 모델 확장(INSUFFICIENT_DATA·NOT_IMPLEMENTED 레코드)
- 시각적 전략 빌더(PHASE 3에서 이월)
- 대규모 실행 처리량(집계·DP·시뮬레이션 Worker 코어 경합) 조정, 큰 상태 공간 전략(마틴게일 장기·라부셰르·오스카 그라인드) DP 추가 가속 검토
- 실기기 iOS/Android 및 스크린 리더 실사용 검증

PHASE 5(변경 없음): PWA, 설정 공유 URL, CSV·PDF 내보내기, 영어 등 다국어 최종 정비, 안정화, 최종 디자인 검수, AI 설명 기능 검토(별도 승인), 배포 준비.

## 15. 사용자 승인이 필요한 사항

1. PHASE 3 결과 승인 및 PHASE 4 진입 여부
2. DECISIONS.md "PHASE 3 — 개발 중 결정" 항목들(특히 레지스트리 상태 기준과 RTP 불일치 처리 방식)
3. 박보: 공식 전체 배당표 확인 전까지 SOURCE_CONFLICT 유지
4. 부분 충족 3건(7·10·14)의 후속 계획
5. GitHub 업로드는 사용자 메시지("깃허브에 커밋하고 올려줘")에 따라 사용자가 2026-11-25에 만든 빈 저장소 github.com/rrc6189-svg/ODDSCOPE(**공개 저장소**)에 진행. 저장소 공개 여부는 사용자가 정한 그대로 두었고, 배포·유료 API 연결은 하지 않았으며 별도 승인 필요

---

## 부록 A. 레지스트리 레코드

| 게임 | 제공사 확인 | 확률 모델 | 구현 | 상태 |
|---|---|---|---|---|
| 바카라 (표준) (Live Baccarat) | official-mention | card-combinatorial | implemented (baccarat-standard) | PARTIALLY_VERIFIED |
| 스피드 바카라 (Speed Baccarat / Super Speed Baccarat) | official-page | card-combinatorial | model-shared (baccarat-standard) | PARTIALLY_VERIFIED |
| 노 커미션 바카라 (No Commission Baccarat) | official-page | card-combinatorial | implemented (baccarat-no-commission) | PARTIALLY_VERIFIED |
| 라이트닝 바카라 (Lightning Baccarat) | official-page | random-multiplier | not-implemented | INSUFFICIENT_DATA |
| XXXtreme 라이트닝 바카라 (XXXtreme Lightning Baccarat) | official-page | random-multiplier | not-implemented | INSUFFICIENT_DATA |
| 골든 웰스 바카라 (Golden Wealth Baccarat) | official-page | random-multiplier | not-implemented | INSUFFICIENT_DATA |
| 프로스퍼리티 트리 바카라 (Prosperity Tree Baccarat) | official-page | random-multiplier | not-implemented | INSUFFICIENT_DATA |
| 피크(훔쳐보기) 바카라 (Peek Baccarat) | official-page | sequential-decision | not-implemented | NOT_IMPLEMENTED |
| 올웨이즈 8 바카라 (Always 8 Baccarat) | unconfirmed | card-combinatorial | not-implemented | NOT_IMPLEMENTED |
| 유럽식 룰렛 (오토·이머시브·스피드 포함) (Live (European) Roulette / Auto Roulette / Immersive Roulette / Speed Roulette) | official-page | fixed-probability | implemented (roulette-european) | VERIFIED |
| 미국식 룰렛 (American Roulette) | official-page | fixed-probability | implemented (roulette-american) | VERIFIED |
| 프랑스식 룰렛 (La Partage / En Prison) (French Roulette (La Partage)) | official-mention | fixed-probability | implemented (roulette-la-partage, roulette-en-prison) | VERIFIED |
| 라이트닝 룰렛 (Lightning Roulette) | official-page | random-multiplier | interface-only | INSUFFICIENT_DATA |
| 익스트림(XXXtreme) 라이트닝 룰렛 (XXXtreme Lightning Roulette) | official-page | random-multiplier | not-implemented | INSUFFICIENT_DATA |
| 레드 도어 룰렛 (Red Door Roulette) | official-mention | random-multiplier | not-implemented | INSUFFICIENT_DATA |
| 골드 볼트 룰렛 (Gold Vault Roulette Live) | official-page | random-multiplier | not-implemented | INSUFFICIENT_DATA |
| 더블 볼 룰렛 (Double Ball Roulette) | official-page | fixed-probability | not-implemented | NOT_IMPLEMENTED |
| 블랙잭 (표준) (Live Blackjack) | official-mention | player-decision | interface-only | NOT_IMPLEMENTED |
| 인피니트 블랙잭 (Infinite Blackjack) | official-mention | player-decision | not-implemented | NOT_IMPLEMENTED |
| 라이트닝 블랙잭 (Lightning Blackjack) | official-page | player-decision | not-implemented | INSUFFICIENT_DATA |
| 프리벳 블랙잭 (Free Bet Blackjack) | official-mention | player-decision | not-implemented | NOT_IMPLEMENTED |
| 박보 (Bac Bo) | official-page | fixed-probability | implemented (bacbo-evolution) | SOURCE_CONFLICT |
| 라이트닝 박보 (Lightning Bac Bo) | unconfirmed | random-multiplier | not-implemented | INSUFFICIENT_DATA |
| 슈퍼 식보 (Super Sic Bo) | official-page | random-multiplier | not-implemented | INSUFFICIENT_DATA |
| 드래곤 타이거 (Dragon Tiger) | official-page | card-combinatorial | model-shared (dragontiger-pragmatic) | PARTIALLY_VERIFIED |
| 라이트닝 드래곤 타이거 (Lightning Dragon Tiger) | unconfirmed | random-multiplier | not-implemented | INSUFFICIENT_DATA |
| 판탄 (Fan Tan) | official-page | fixed-probability | implemented (fantan-classic) | PARTIALLY_VERIFIED |
| 안다르 바하르 (Andar Bahar (classic) / Super Andar Bahar) | other-provider | card-combinatorial | implemented (andarbahar-classic) | PARTIALLY_VERIFIED |
| 카지노 홀덤 (Casino Hold'em / 2 Hand Casino Hold'em) | official-page | player-decision | interface-only | NOT_IMPLEMENTED |
| 틴 패티 (Teen Patti) | official-mention | player-decision | interface-only | NOT_IMPLEMENTED |
| 크레이지 타임 (Crazy Time) | official-page | random-multiplier | interface-only | INSUFFICIENT_DATA |
| 드림 캐처 (Dream Catcher) | official-page | random-multiplier | not-implemented | INSUFFICIENT_DATA |
| 모노폴리 라이브 (MONOPOLY Live) | official-page | random-multiplier | interface-only | INSUFFICIENT_DATA |
| 모노폴리 빅 볼러 (MONOPOLY Big Baller) | official-page | random-multiplier | not-implemented | INSUFFICIENT_DATA |
| 아이스 피싱 (Ice Fishing) | official-page | random-multiplier | not-implemented | INSUFFICIENT_DATA |
| 캐시 오어 크래시 (Cash or Crash) | unconfirmed | sequential-decision | not-implemented | NOT_IMPLEMENTED |

## 부록 B. 열람한 자료와 열지 못한 자료

| 구분 | 페이지 | 주소 | 열람일 |
|---|---|---|---|
| 제공사 공식 | Evolution — brand page | https://www.evolution.com/brands/evolution | 2026-11-25 |
| 제공사 공식 | Evolution — Live Baccarat (hub) | https://games.evolution.com/live-casino/live-baccarat/ | 2026-11-25 |
| 제공사 공식 | Evolution — Live Roulette (hub) | https://games.evolution.com/live-casino/live-roulette/ | 2026-11-25 |
| 제공사 공식 | Evolution — Speed Baccarat | https://games.evolution.com/live-casino/live-baccarat/speed-baccarat/ | 2026-11-25 |
| 제공사 공식 | Evolution — Super Speed Baccarat | https://games.evolution.com/live-casino/live-baccarat/super-speed-baccarat/ | 2026-11-25 |
| 제공사 공식 | Evolution — No Commission Baccarat | https://games.evolution.com/live-casino/live-baccarat/no-commission-baccarat/ | 2026-11-25 |
| 제공사 공식 | Evolution — Lightning Baccarat | https://games.evolution.com/live-casino/live-baccarat/lightning-baccarat/ | 2026-11-25 |
| 제공사 공식 | Evolution — XXXtreme Lightning Baccarat | https://games.evolution.com/live-casino/live-baccarat/xxxtreme-lightning-baccarat/ | 2026-11-25 |
| 제공사 공식 | Evolution — Peek Baccarat | https://games.evolution.com/live-casino/live-baccarat/peek-baccarat/ | 2026-11-25 |
| 제공사 공식 | Evolution — Golden Wealth Baccarat | https://games.evolution.com/live-casino/live-baccarat/golden-wealth-baccarat/ | 2026-11-25 |
| 제공사 공식 | Evolution — Prosperity Tree Baccarat | https://games.evolution.com/live-casino/live-baccarat/prosperity-tree-baccarat/ | 2026-11-25 |
| 제공사 공식 | Evolution — Dragon Tiger | https://games.evolution.com/live-casino/dragon-tiger/ | 2026-11-25 |
| 제공사 공식 | Evolution — Super Speed Dragon Tiger | https://games.evolution.com/live-casino/live-baccarat/super-speed-dragon-tiger/ | 2026-11-25 |
| 제공사 공식 | Evolution — Bac Bo | https://games.evolution.com/live-casino/live-craps-and-dice/bac-bo/ | 2026-11-25 |
| 제공사 공식 | Evolution — Super Sic Bo | https://games.evolution.com/live-casino/live-baccarat/super-sic-bo/ | 2026-11-25 |
| 제공사 공식 | Evolution — Fan Tan | https://games.evolution.com/live-casino/fan-tan/ | 2026-11-25 |
| 제공사 공식 | Evolution — Super Andar Bahar | https://games.evolution.com/live-casino/super-andar-bahar/ | 2026-11-25 |
| 제공사 공식 | Evolution — Lightning Roulette | https://games.evolution.com/live-casino/live-roulette/lightning-roulette/ | 2026-11-25 |
| 제공사 공식 | Evolution — XXXtreme Lightning Roulette | https://games.evolution.com/live-casino/live-roulette/xxxtreme-lightning-roulette/ | 2026-11-25 |
| 제공사 공식 | Evolution — American Roulette | https://games.evolution.com/live-casino/live-roulette/american-roulette/ | 2026-11-25 |
| 제공사 공식 | Evolution — Auto Roulette | https://games.evolution.com/live-casino/live-roulette/auto-roulette/ | 2026-11-25 |
| 제공사 공식 | Evolution — Immersive Roulette | https://games.evolution.com/live-casino/live-roulette/immersive-roulette/ | 2026-11-25 |
| 제공사 공식 | Evolution — Speed Roulette | https://games.evolution.com/live-casino/live-roulette/speed-roulette/ | 2026-11-25 |
| 제공사 공식 | Evolution — Double Ball Roulette | https://games.evolution.com/live-casino/live-roulette/double-ball-roulette/ | 2026-11-25 |
| 제공사 공식 | Evolution — Gold Vault Roulette Live | https://games.evolution.com/live-casino/live-roulette/gold-vault-roulette-live/ | 2026-11-25 |
| 제공사 공식 | Evolution — MONOPOLY Roulette | https://games.evolution.com/live-casino/live-roulette/monopoly-roulette/ | 2026-11-25 |
| 제공사 공식 | Evolution — Lightning Blackjack | https://games.evolution.com/live-casino/live-blackjack/lightning-blackjack/ | 2026-11-25 |
| 제공사 공식 | Evolution — 2 Hand Casino Hold'em | https://games.evolution.com/live-casino/live-poker/2-hand-casino-holdem/ | 2026-11-25 |
| 제공사 공식 | Evolution — Crazy Time | https://games.evolution.com/live-casino/game-shows/crazy-time/ | 2026-11-25 |
| 제공사 공식 | Evolution — Dream Catcher | https://games.evolution.com/live-casino/game-shows/dream-catcher/ | 2026-11-25 |
| 제공사 공식 | Evolution — MONOPOLY Live | https://games.evolution.com/live-casino/game-shows/monopoly-live/ | 2026-11-25 |
| 제공사 공식 | Evolution — MONOPOLY Big Baller | https://games.evolution.com/live-casino/game-shows/monopoly-big-baller/ | 2026-11-25 |
| 제공사 공식 | Evolution — Ice Fishing | https://games.evolution.com/live-casino/game-shows/ice-fishing/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 에볼루션 카지노 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 에볼루션 바카라 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EB%B0%94%EC%B9%B4%EB%9D%BC/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 올웨이즈 8 바카라 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EB%B0%94%EC%B9%B4%EB%9D%BC/%EC%98%AC%EC%9B%A8%EC%9D%B4%EC%A6%88-8-%EB%B0%94%EC%B9%B4%EB%9D%BC/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 노 커미션 바카라 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EB%B0%94%EC%B9%B4%EB%9D%BC/%EB%85%B8-%EC%BB%A4%EB%AF%B8%EC%85%98-%EB%B0%94%EC%B9%B4%EB%9D%BC/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 라이트닝 바카라 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EB%B0%94%EC%B9%B4%EB%9D%BC/%EB%9D%BC%EC%9D%B4%ED%8A%B8%EB%8B%9D-%EB%B0%94%EC%B9%B4%EB%9D%BC/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 바카라 훔쳐보기 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EB%B0%94%EC%B9%B4%EB%9D%BC/%EB%B0%94%EC%B9%B4%EB%9D%BC-%ED%9B%94%EC%B3%90%EB%B3%B4%EA%B8%B0/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 라이트닝 박보 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EB%B0%94%EC%B9%B4%EB%9D%BC/%EB%9D%BC%EC%9D%B4%ED%8A%B8%EB%8B%9D-%EB%B0%95%EB%B3%B4/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 박보 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EC%8B%9D%EB%B3%B4/bac-bo/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 드래곤 타이거 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EB%B0%94%EC%B9%B4%EB%9D%BC/%EB%93%9C%EB%9E%98%EA%B3%A4-%ED%83%80%EC%9D%B4%EA%B1%B0-%EB%B0%94%EC%B9%B4%EB%9D%BC/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 라이트닝 드래곤 타이거 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EB%B0%94%EC%B9%B4%EB%9D%BC/%EB%9D%BC%EC%9D%B4%ED%8A%B8%EB%8B%9D-%EB%93%9C%EB%9E%98%EA%B3%A4-%ED%83%80%EC%9D%B4%EA%B1%B0/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 에볼루션 룰렛 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EB%A3%B0%EB%A0%9B/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 라이트닝 룰렛 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EB%A3%B0%EB%A0%9B/%EB%9D%BC%EC%9D%B4%ED%8A%B8%EB%8B%9D-%EB%A3%B0%EB%A0%9B/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — XXXTREME 라이트닝 룰렛 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EB%A3%B0%EB%A0%9B/xxxtreme-%EB%9D%BC%EC%9D%B4%ED%8A%B8%EB%8B%9D-%EB%A3%B0%EB%A0%9B/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 레드 도어 룰렛 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EB%A3%B0%EB%A0%9B/%EB%A0%88%EB%93%9C-%EB%8F%84%EC%96%B4-%EB%A3%B0%EB%A0%9B/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 에볼루션 블랙잭 (파워 블랙잭) | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EB%B8%94%EB%9E%99%EC%9E%AD/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 인피니트 벳 스태커 블랙잭 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EB%B8%94%EB%9E%99%EC%9E%AD/%EC%9D%B8%ED%94%BC%EB%8B%88%ED%8A%B8-%EB%B2%B3-%EC%8A%A4%ED%83%9C%EC%BB%A4-%EB%B8%94%EB%9E%99%EC%9E%AD/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 인피니트 펀펀 21 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EB%B8%94%EB%9E%99%EC%9E%AD/%EC%9D%B8%ED%94%BC%EB%8B%88%ED%8A%B8-%ED%8E%80%ED%8E%80-21-%EB%B8%94%EB%9E%99%EC%9E%AD/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 라이트닝 블랙잭 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EB%B8%94%EB%9E%99%EC%9E%AD/%EB%9D%BC%EC%9D%B4%ED%8A%B8%EB%8B%9D-%EB%B8%94%EB%9E%99%EC%9E%AD/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 프리벳 블랙잭 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EB%B8%94%EB%9E%99%EC%9E%AD/%ED%94%84%EB%A6%AC%EB%B2%B3-%EB%B8%94%EB%9E%99%EC%9E%AD/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 스피드 블랙잭 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EB%B8%94%EB%9E%99%EC%9E%AD/%EC%8A%A4%ED%94%BC%EB%93%9C-%EB%B8%94%EB%9E%99%EC%9E%AD/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 슈퍼 식보 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EC%8B%9D%EB%B3%B4/%EC%8A%88%ED%8D%BC-%EC%8B%9D%EB%B3%B4/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 라이트닝 식보 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EC%8B%9D%EB%B3%B4/%EB%9D%BC%EC%9D%B4%ED%8A%B8%EB%8B%9D-%EC%8B%9D%EB%B3%B4/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 라이트닝 다이스 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EC%8B%9D%EB%B3%B4/%EB%9D%BC%EC%9D%B4%ED%8A%B8%EB%8B%9D-%EB%8B%A4%EC%9D%B4%EC%8A%A4/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 판탄 라이브 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EC%8B%9D%EB%B3%B4/%ED%8C%90%ED%83%84-%EB%9D%BC%EC%9D%B4%EB%B8%8C/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 에볼루션 포커 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%ED%8F%AC%EC%BB%A4/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 크레이지 타임 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EA%B2%8C%EC%9E%84-%EC%87%BC/%ED%81%AC%EB%A0%88%EC%9D%B4%EC%A7%80-%ED%83%80%EC%9E%84/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 모노폴리 빅 볼러 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EA%B2%8C%EC%9E%84-%EC%87%BC/%EB%AA%A8%EB%85%B8%ED%8F%B4%EB%A6%AC-%EB%B9%85-%EB%B3%BC%EB%9F%AC/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 메가볼 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EA%B2%8C%EC%9E%84-%EC%87%BC/%EB%A9%94%EA%B0%80%EB%B3%BC/ | 2026-11-25 |
| 보조(참고) | 온카플러스 — 캐시 오어 크래시 | https://oncaplus.com/%EC%97%90%EB%B3%BC%EB%A3%A8%EC%85%98-%EC%B9%B4%EC%A7%80%EB%85%B8/%EA%B2%8C%EC%9E%84-%EC%87%BC/%EC%BA%90%EC%8B%9C-%EC%98%A4%EC%96%B4-%ED%81%AC%EB%9E%98%EC%8B%9C/ | 2026-11-25 |
| 수학 참고 | Wizard of Odds — Baccarat | https://wizardofodds.com/games/baccarat/ | 2026-11-25 |
| 수학 참고 | Wizard of Odds — Roulette | https://wizardofodds.com/games/roulette/ | 2026-11-25 |
| 수학 참고 | Wizard of Odds — Bac Bo | https://wizardofodds.com/games/bac-bo/ | 2026-11-25 |
| 수학 참고 | Wizard of Odds — Dragon Tiger | https://wizardofodds.com/games/dragon-tiger/ | 2026-11-25 |
| 수학 참고 | Wizard of Odds — Fan Tan | https://wizardofodds.com/games/fan-tan/ | 2026-11-25 |
| 수학 참고 | Wizard of Odds — Andar Bahar | https://wizardofodds.com/games/andar-bahar/ | 2026-11-25 |
| 수학 참고 | Wizard of Odds — Sic Bo | https://wizardofodds.com/games/sic-bo/ | 2026-11-25 |
| 수학 참고 | Wizard of Odds — Casino Hold 'em | https://wizardofodds.com/games/casino-hold-em/ | 2026-11-25 |
| 수학 참고 | Wizard of Odds — Teen Patti | https://wizardofodds.com/games/teen-patti/ | 2026-11-25 |
| 수학 참고 | Wizard of Odds — Free Bet Blackjack | https://wizardofodds.com/games/free-bet-blackjack/ | 2026-11-25 |
| 수학 참고 | Wizard of Odds — Lightning Blackjack | https://wizardofodds.com/games/lightning-blackjack/ | 2026-11-25 |
| 수학 참고 | Wizard of Odds — Crazy Time | https://wizardofodds.com/games/crazy-time/ | 2026-11-25 |
| 수학 참고 | Wizard of Odds — Dream Catcher | https://wizardofodds.com/games/dream-catcher/ | 2026-11-25 |

### 열지 못한 페이지

| 주소 | 사유 |
|---|---|
| https://www.evolution.com/our-games/ | HTTP 404 |
| https://games.evolution.com/all-games/ | 게임 목록이 렌더링되지 않음(스크립트 로딩 화면만 수신) |
| https://wizardofodds.com/games/lightning-roulette/ | HTTP 404 |
| https://wizardofodds.com/games/monopoly-live/ | HTTP 404 |
| https://wizardofodds.com/games/lightning-baccarat/ | HTTP 404 |
| https://wizardofodds.com/games/infinite-blackjack/ | HTTP 404 |
| https://wizardofodds.com/games/casino-holdem/ | HTTP 404 (casino-hold-em 주소로 대체 열람) |
| https://wizardofodds.com/games/monopoly-big-baller/ | HTTP 404 |

## 부록 C. 출처 간 불일치

| 게임 | 항목 | 내용 | 모델 영향 |
|---|---|---|---|
| 바카라 (표준) | 하우스 엣지 표기 | 온카플러스 바카라 룰 페이지는 플레이어 1.06%·뱅커 1.24%로, 훔쳐보기 페이지·WoO는 플레이어 1.24%·뱅커 1.06%로 표기(앞의 것이 뒤바뀐 표기로 보임). 엔진 계산은 뱅커 1.06%·플레이어 1.24% | 없음 |
| 노 커미션 바카라 | RTP 98.94% | 노 커미션 페이지의 RTP 98.94%는 엔진의 노 커미션 뱅커(98.54%)·플레이어(98.76%) 어느 것과도 다르고 표준 뱅커 RTP와 같음 | 없음 |
| 노 커미션 바카라 | 뱅커 6 배당 표기 | 온카플러스 본문은 "1 : 05", "50,000원", "50% 반환" 등 서로 다른 표현. 공식 페이지는 0.5:1로 명확 → 공식 값 사용 | 없음 |
| 프랑스식 룰렛 (La Partage / En Prison) | 0 처리 설명 | 온카플러스는 절반 반환과 "다음 라운드로 이월"을 함께 서술해 La Partage/En Prison 구분이 불분명. 공식 허브는 La Partage만 언급 | 없음 |
| 라이트닝 룰렛 | RTP | 같은 페이지에서 97.3%와 97.10%(하우스 엣지 2.90% vs 2.70%)를 함께 기재. 공식 페이지에는 RTP 없음 | 없음 |
| 익스트림(XXXtreme) 라이트닝 룰렛 | 스트레이트 기본 배당 | 온카플러스 표는 19:1, 같은 페이지의 전략 설명은 29:1 | 있음 |
| 레드 도어 룰렛 | RTP·스트리트 배당 | RTP 97.30% vs 97.09, 스트리트 11:1 vs 19:1 (같은 페이지) | 있음 |
| 블랙잭 (표준) | 딜러 규칙 | 온카플러스 블랙잭 룰 페이지는 딜러 블랙잭 시 "모든 베팅 푸시"와 "딜러 승"을 함께 기재 | 있음 |
| 인피니트 블랙잭 | 딜러 규칙 | 인피니트 펀펀 21 페이지에 "하드 18 스탠드·소프트 16 히트"와 "16 이하 히트·17 이상 스탠드"가 함께 기재 | 있음 |
| 라이트닝 블랙잭 | RTP | 99.49% vs 99.56% (같은 페이지). WoO 분석은 수수료 포함 총 베팅 대비 기대손실 8.82%로 전혀 다른 기준 | 없음 |
| 프리벳 블랙잭 | RTP | 98.45%(보조) vs 98.96%(WoO 표준 규칙) — 규칙 세부(덱 수·소프트 17)가 다를 가능성 | 있음 |
| 박보 | 타이 배당표 | WoO 규칙 본문은 "11 이하 7:1, 12-12 79:1", WoO 분석 표·온카플러스 표는 88/25/10/6/4. 공식 페이지는 "최대 88:1"과 "여러 배당"만 기재(본문 7:1/79:1과 불일치, 표와는 모순 없음). 공식 전체 배당표 미확인 | 있음 |
| 라이트닝 박보 | 타이 배당 | 같은 페이지의 규칙 설명과 배당표가 다름 | 있음 |
| 슈퍼 식보 | 식보 배당표 | 온카플러스 페이지마다 합 4/17 60:1 vs 50:1, 애니 트리플 24:1 vs 30:1, 더블 8:1 vs 10:1 등 서로 다름 | 있음 |
| 안다르 바하르 | 안다르 배당 | WoO 규칙 본문(0.9/0.95)과 분석 표(0.85/0.9)가 다름. ODDSCOPE는 4가지 배당을 모두 별도 베팅으로 제공 | 없음 |
| 틴 패티 | 배당 | 온카플러스 도입부·본문 최대 배당 불일치, WoO 6카드 보너스 규칙표(100/20/7)와 분석표(50/25/5) 불일치 | 있음 |
| 크레이지 타임 | RTP | 공식 FAQ 96.08% vs 온카플러스 색인 94.4% | 없음 |
| 모노폴리 빅 볼러 | 줄 배당 | 온카플러스 카드 "2~199배" vs 본문 "최대 50배" | 있음 |
| 아이스 피싱 | 최대 배당 | 머리말 "최대 5,000배" vs 보너스 범위 최대 500배 (같은 공식 페이지) | 없음 |
