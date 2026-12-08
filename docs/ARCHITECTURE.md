# ODDSCOPE 아키텍처 (PHASE 3 기준)

## 1. 모듈 구조

pnpm workspace 모노레포. 의존 방향은 위에서 아래로만 흐르며, 아래 계층은 위 계층을 모릅니다.

```
packages/
  web/          React 19 + Vite + Tailwind v4 + ECharts + Zustand + Dexie. 7개 화면, Worker 풀, Playwright e2e
  content/      전략 백과, 종료 조건·제약 안내, 30개 항목 추적표, 지식·용어집, 템플릿 결과 설명(AI 제공자 인터페이스)
  validation/   교차 검증, 불변식 검사, fast-check 생성기, 검증 보고서(pnpm verify), 벤치마크
  simulation/   세션 엔진, 종료 규칙, 제약 처리, 몬테카를로 러너, 집계·요약, Worker 프로토콜, 해석해·DP
  strategies/   베팅 전략 상태 기계와 레지스트리
  games/        RoundModel(결과 공간 + 지급 함수), 바카라·이더 페어·룰렛·식보·박보·판탄·드래곤 타이거·안다르 바하르,
                ModelSpec 레지스트리·프리셋, 게임 카탈로그와 복잡 게임 인터페이스
  core/         시드 RNG, 이산 확률분포, 유리수(BigInt), 통계·신뢰구간 — 카지노 개념 없음
  shared/       공통 타입: 금액(정수)·반올림, 종료 사유·우선순위, 출처·신뢰도, 다국어 텍스트, 시간 모델, 버전
```

`core`와 `shared`는 카지노 개념을 포함하지 않으므로 향후 다른 분야(금융 위험 분석 등)에서 재사용할 수 있습니다.

## 2. 핵심 인터페이스 (서로 독립적으로 교체 가능)

| 인터페이스 | 위치 | 역할 |
| --- | --- | --- |
| `RoundModel` | games/src/types.ts | 한 라운드의 결과 공간(확률)과 각 베팅의 지급 함수(결과 → 순수익 배수 num/den). 같은 라운드의 여러 베팅은 같은 결과로 정산되므로 상관관계가 정확함 |
| `Strategy` | strategies/src/types.ts | `nextStake(ctx)` → 원하는 베팅액, `onResult(win/loss)` → 상태 전이. `getState/setState`로 직렬화(정확 DP·재생용) |
| `StopRule` | simulation/src/stopRules.ts | `check(state)` → 종료 여부. 우선순위 값으로 정렬. 사용자 정의 규칙을 추가할 수 있음 |

세션 엔진(`runSession`)은 이 세 가지만 조합합니다. 몬테카를로 러너, Worker, DP 솔버는 모두 같은 함수(`resolveStake`, `settleMain`, `firstTriggered`)를 사용하므로 게임 루프의 정의는 하나뿐입니다.

## 3. 금액·반올림 규칙

- 모든 금액은 **정수 최소 단위**(원)이며 `Number.isSafeInteger` 범위(±2⁵³−1) 안에서만 허용됩니다. 위반 시 `MoneyError`.
- 지급액 = `floor(stake × num / den)` — **내림(하우스 유리)**. 곱이 2⁵³을 넘을 수 있으면 BigInt로 계산합니다. −0은 0으로 정규화합니다.
- 뱅커 커미션: 승리 시 `19/20` 배. 예: 1,010원 → 959원(959.5원 내림).
- 원하는 베팅액은 `stakeRounding`(기본 내림)으로 칩 단위에 맞춥니다.
- 바카라 확률은 BigInt 유리수로 정확히 계산한 뒤 double로 변환합니다.

## 4. 베팅액 결정 순서 (라운드 전)

1. 전략이 0 이하를 요구 → `STRATEGY_DECLINED` (예: 음수 기대값의 켈리)
2. 칩 단위 반올림
3. 테이블 최소 미만 → `raise`(최소로 올림) 또는 `stop`(`TABLE_LIMIT`)
4. 테이블 최대 초과 → `cap`(최대로 제한) 또는 `stop`(`TABLE_LIMIT`)
5. 베팅액 + 사이드 베팅 > 사용 가능 금액(잔액 − 손실 한도 바닥) → `bet-remaining`(남은 금액) 또는 `stop`(`INSUFFICIENT_FUNDS`)

손실 한도는 두 방식(`stop.stopLossMode`)을 지원합니다.

| 방식 | 동작 | 실현 손실 |
| --- | --- | --- |
| `reserve` (기본) | `초기 자금 − 손실 한도`를 바닥으로 예약. 5단계의 "사용 가능 금액"이 이 바닥 위의 금액이므로, 바닥을 넘는 베팅은 줄이거나(`bet-remaining`) 베팅 전에 종료(`stop` → `INSUFFICIENT_FUNDS`) | 한도를 넘지 않음 |
| `after-round` | 사용 가능 금액 = 잔액 전체. 라운드가 끝난 뒤 손실 ≥ 한도이면 `STOP_LOSS` (잔액 0이면 `BANKRUPT` 우선) | 마지막 베팅만큼 초과 가능 |

## 5. 종료 사유와 우선순위

모든 세션은 정확히 하나의 종료 사유를 가집니다.

| 시점 | 우선순위 (높음 → 낮음) |
| --- | --- |
| 라운드 후 | `STOP_LOSS` / `BANKRUPT` → `TARGET_REACHED` → `TRAILING_STOP` → `LOSING_STREAK_LIMIT` → `WINNING_STREAK_LIMIT` → `STRATEGY_STOP` → `TIME_LIMIT` → `MAX_ROUNDS` |
| 라운드 전 | `STRATEGY_DECLINED` → `TABLE_LIMIT` → `INSUFFICIENT_FUNDS` |

- `STOP_LOSS`는 손실 한도를 설정한 경우, `BANKRUPT`는 한도 없이 자금이 0이 된 경우입니다.
- push(타이)는 연승·연패를 끊지 않으며, 전략 상태는 `push` 정책(`hold` 유지 / `reset` 초기화)을 따릅니다.
- 트레일링 스톱(`stop.trailingStop = { activateAt, giveBack }`): 최고 손익이 `activateAt`에 도달한 뒤 최고 잔액보다 `giveBack` 이상 떨어지면 `TRAILING_STOP`. DP는 이때 최고 잔액을 상태에 포함합니다.
- 시간 제한은 "시간당 판수" 가정으로 회차로 변환하며(`TimeModel`), 1회차 미만이 되는 설정은 거부합니다.

## 6. 시뮬레이션

- 세션 i의 난수열은 `sessionRng(seed, i)`로만 결정됩니다(xoshiro128**, splitmix32 시딩). 그 결과:
  - 같은 시드 → 같은 결과 (재현성)
  - 작업을 몇 조각·몇 개 Worker로 나눠도 세션별 결과와 정수 지표(손익·회차·누적 베팅액·최대 낙폭·연승·연패)의 합·제곱합은 단일 실행과 비트 단위로 같음(PHASE 4: BigInt 정수 누산). 본질적으로 소수인 검증용 잔차(`residual`)의 평균·분산만 병합 순서에 따라 부동소수점 반올림 수준(상대 1e-15)으로 다를 수 있음
  - 전략 비교 시 세션 i의 모든 전략이 같은 결과 시퀀스를 봄 (공통 난수, CRN)
- 집계: 평균·분산은 Welford 스트리밍. 정확한 분위수는 세션별 값을 보관하며, `memoryLimitSessions`(기본 100만)를 넘으면 저수지 표본으로 근사하고 요약에 표시합니다.
- 취소: `signal.aborted`를 청크마다 확인. 비동기 러너는 청크 사이에 이벤트 루프에 양보하므로 Worker가 `cancel` 메시지를 받을 수 있습니다. 취소된 결과는 완료된 세션만으로 요약하고 경고를 붙입니다.
- Worker 프로토콜: `run` / `cancel` 요청 → `progress` / `result` / `error` 응답. 모델은 BigInt를 포함하므로 `ModelSpec`으로 보내고 Worker에서 재구성합니다.

## 7. 정확 계산

- `gamblersRuin`, `martingaleCycle`, `probLosingRunAtLeast`: 닫힌 공식.
- `exactSession`: (잔액, 연승·연패, 최고 잔액(트레일링 시), 전략 상태)에 대한 DP. 시뮬레이터와 동일한 규칙을 쓰고 난수만 확률 전파로 대체합니다. 상태 수 상한을 넘으면 `DPStateLimitError`, 시간 예산을 넘으면 `DPTimeLimitError`. 회차별 상태 수(`stateGrowth`)를 함께 반환합니다.
- `tryExactSession`: 예산 안에서 DP를 시도하고, 초과하면 `{ method: 'monte-carlo', reason }`을 돌려줍니다. 웹은 이 계산을 Worker에서 실행(상태 15만·6초)하고 화면에 정확값/추정값과 전환 사유를 표시합니다.

## 8. 검증 불변식

- **일반화 항등식**: 세션마다 `잔차 = 손익 − Σ_t E[t회차 손익 | 그 회차의 베팅액]`. 선택적 정지 정리에 의해 모든 전략·베팅 조합·반올림 규칙에서 `E[잔차] = 0`입니다. 몬테카를로에서는 |z| ≤ 4로, DP에서는 부동소수점 정밀도로 검사합니다.
- **고정 엣지 특수형**: 모든 베팅이 같은 기대수익률을 갖고 반올림 손실이 없을 때 `E[손익] = −HE × E[누적 베팅액]`.
- 누적 베팅액에는 push 라운드의 베팅액도 포함됩니다.

## 9. 확장 지점

- 새 게임: `RoundModel`을 반환하는 엔진 추가 + `ModelSpec`에 등록. `sequenceModel`은 현재 `iid-fixed-probability`만 지원하며, 유한 슈 등 상태 의존 모델은 이 필드로 확장합니다.
- 새 전략: `StrategyDefinition` 추가. 파라미터만 다르면 `ProgressionStrategy` 프리셋으로 충분합니다.
- 새 종료 규칙: `StopRule`을 `customStopRules`로 전달합니다.
- 데이터 신뢰도: `DataConfidence`(`exact-computed` / `published-verified` / `rtp-only` / `unverified`)와 `SourceRef[]`를 모든 모델에 기록합니다.

## 10. 웹 앱 (PHASE 2)

| 영역 | 구현 |
| --- | --- |
| 화면 | 개요, 게임 랩, 전략 랩(백과·비교·30개 추적), 시뮬레이션 랩, 위험 랩, 지식, 설정 — `HashRouter`, 페이지 단위 지연 로딩 |
| 디자인 토큰 | `web/src/styles.css`의 Tailwind v4 `@theme`. 배경 #0b1220, 표면 #111a2c, 청록 #2dd4bf, 호박 #f5b83d. 고대비 테마. Fira Sans/Code + Pretendard 자체 호스팅(외부 CDN 없음) |
| 차트 | `web/src/charts/builders.ts` — 엔진 출력만 입력으로 받는 순수 함수. 계열 색 #199e9a·#c98500·#6d7fe8·#d55181·#3987e5 (어두운 표면 기준 색각 이상 검증 통과). 모든 차트에 표 보기와 정확값/추정값 배지 |
| 상태 | Zustand: `settings`(언어·모드·단위·테마·Worker·시드 정책), `lab`(입력), `run`(진행·점진적 결과·정확 DP) |
| 저장 | Dexie(IndexedDB) `oddscope` v1: `kv`(설정·입력), `runs`(설정 전체·시드·엔진 버전·모델 스펙·요약·정확값). JSON 내보내기/가져오기(`schemaVersion`) |
| Worker 풀 | `web/src/sim/pool.ts` — 세션 범위를 청크로 나눠 유휴 Worker에 순서대로 배정하고, 완료된 청크를 **연속 접두부만** 병합. 따라서 진행 중 결과와 취소된 결과도 같은 시드의 단일 실행과 동일. Worker 수·최대 세션·정확 분위수 보관 한도는 `device.ts`가 기기(코어·메모리·모바일)로 결정 |
| 설명 | `content/src/explain.ts` 템플릿(초보자: 자연 빈도, 전문가: CI·CVaR·시드). `ExplanationProvider` 인터페이스는 향후 AI 제공자용이며 현재 연결 없음 |
| 브라우저 검증 | `web/e2e` Playwright — 320/390/768/1440/1920px 레이아웃·잘림·콘솔 오류·axe 접근성, 실행·취소·저장·재현·단일/병렬 일치, 스크린샷 → `docs/reports/phase2-screenshots` |

## 11. PHASE 3 추가 구조

### 11-1. 게임 규칙 레지스트리 (`games/src/registry.ts`)

`GAME_RULE_REGISTRY`는 조사한 게임마다 공식 이름·한국어 이름·제공사와 제공사 확인 상태·버전·진행 방식·결과 결정 방식·확률 모델 종류·배당·수수료·사이드 베팅·무작위 배수·RTP 주장(출처별)·가정·공식/보조 출처·확인일·출처 간 불일치·구현 상태(연결된 `MODEL_PRESETS` 키)·검증 상태·수학 검증 메모를 담습니다. `REGISTRY_SOURCES`(열람한 페이지)와 `UNREACHED_SOURCES`(열지 못한 페이지와 사유)를 분리하고, `validateRegistry()`가 구조를 검사합니다. 공개 RTP 주장과 엔진 값의 대조는 `validation/src/registryCheck.ts`.

### 11-2. DP 가속 (`simulation/src/exact/dp.ts`)

- `Strategy.stateKey?()`: 다음 행동에 영향을 주는 상태만 담은 정준 키. 예) 진행형 전략은 단위·(상한이 있을 때만) 연승·연패·정지 플래그, 오스카 그라인드는 사이클 수를 제외. 기본값은 `getState()`.
- 결과 병합: 지급(분자/분모)·사이드 손익·승패 분류가 같은 결과를 확률 합으로 묶음.
- 상태 저장: 전략 키 그룹 → 잔액 Map. `exactSession(cfg, { compress: false })`로 PHASE 2 동작을 재현할 수 있고, 두 방식의 결과가 같음을 모든 전략에 대해 테스트합니다.
- `exactDistributionMetrics()`: 정확한 최종 분포에서 평균·표준편차·분위수(하위 규약)·CVaR 5%·손실/이익 확률.

### 11-3. Worker 역할

| 역할 | 메시지 | 내용 |
| --- | --- | --- |
| 시뮬레이션 | `run` / `cancel` | 세션 범위 청크 실행 (PHASE 2와 동일) |
| 집계 | `agg-init` / `agg-chunk` / `agg-summarize` / `agg-dispose` | `PrefixAggregator`가 청크를 세션 순서대로만 붙이고(어긋나면 오류) 요약을 계산. 세션별 배열은 메모리 한도까지만 보관하고, 넘으면 단일 실행과 같은 저수지 표본을 재구성. 청크 배열은 transfer로 넘겨 화면 스레드가 사본을 갖지 않음 |
| 정확 DP | `exact` | 예산 안 DP 시도 |
| 범용 계산 | `compute` (`replay`, `sensitivity`, `streak`, `longestRun`, `dilution`, `replacement`, `lln`) | 재생·민감도·학습 실험. `runCompute()`는 호출마다 Worker를 만들고 `cancel()` 시 종료 |

### 11-4. 위험 지표·설명 (`content/src/metrics.ts`, `riskStory.ts`)

`METRIC_DEFINITIONS`는 지표마다 정의·공식·단위·범위(라운드/세션)·계산 방법·한계를 가집니다. `riskMetricValues()`는 요약(과 있으면 정확값)에서만 값을 만들고 추정값에는 n과 신뢰구간을 붙입니다. `TERMINATION_GROUPS`는 종료 사유를 손실·목표·시간·규칙 네 묶음으로 나눕니다. `riskStory()`는 같은 입력으로 핵심 결과·주요 위험·쉬운 설명 문장을 만드는 템플릿이며 베팅액·전략·목표를 추천하지 않습니다.

### 11-5. 웹 (PHASE 3)

| 영역 | 구현 |
| --- | --- |
| 화면 | 학습 실험실(`/learn`) 추가 → 8개 화면. 게임 랩에 규칙 레지스트리 탭, 전략 랩에 규칙 시각화 탭과 레이더(H), 위험 랩에 민감도(J), 시뮬레이션 랩에 재생(I)과 초보자 결과 순서 |
| 공통 컴포넌트 | `Disclosure`(네이티브 details), `Tabs`/`TabPanel`(화살표·Home·End), `StatusBadge`(글자+기호, 색만으로 구분하지 않음) |
| 차트 | 모두 `charts/builders.ts`의 순수 함수. 새 빌더: `riskRadar`, `replayChart`, `sensitivityCharts`, `strategyStateGraph`, `lossChainChart`, `streakChart`, `longestRunChart`, `dilutionCharts`, `replacementChart`, `llnCharts`. `EChart`는 화면 근처에서만(또는 유휴 시간에 하나씩) 초기화 |
| 성능 측정 | `web/e2e/perf.spec.ts` (`pnpm e2e:perf`) — 5천~100만 세션의 벽시계 시간, 최대·p99 프레임 간격, 화면 스레드 힙(Chromium 정밀 메모리), 오류. `PERF_BASE_URL`로 다른 빌드(예: PHASE 2)를 같은 조건에서 측정 |
| 브라우저 검증 | Chromium 전체 스펙, Firefox·WebKit 교차 엔진 스펙(Playwright 데스크톱 엔진 — 실기기 iOS/Android 아님) |

## 12. PHASE 4

### 웹 통합

- 게임 랩은 가정 규칙 블랙잭의 순손익 분포와 출처 충돌을 표시합니다. 시뮬레이션에 전달할 때 규칙을 모델 사양에 포함하며, 라운드 최대 노출은 원 베팅의 4배입니다. 레지스트리의 모델별 검증 기록을 출처 불일치 안내에 사용합니다.
- 사이드 베팅과 유한 슈는 기존 Worker의 `side-bet`, `shoe-position`, `shoe-vs-iid`를 호출합니다. 유한 슈는 무작위 슈 집계와 독립 시행 비교만 제공합니다. 드림 캐처와 검증 정보가 부족한 베팅은 보류 목록에 있습니다.
- 전략 빌더는 기존 `sequence` 설정에 선택적 단계별 이동 규칙을 추가합니다. 단계 재배치 시 명시적 대상도 함께 이동합니다. 미리보기는 종료 상태에서 다음 베팅액을 0으로 표시합니다. 이전 공통 이동 설정도 읽을 수 있습니다. 사용자 전략은 기존 IndexedDB `kv`에 전략별 키로 저장하며 기존 `kv`·`runs`와 v1 JSON 내보내기 형식을 그대로 사용합니다. 비교는 선택한 전략마다 자체 매개변수를 실행 입력에 복사합니다.
- 집계 Worker는 세션별 값을 보관하는 실행에서 최대 낙폭 히스토그램과 회차별 고갈 확률을 생성합니다. 하위 5% 평균의 신뢰구간은 DKW 분포 오차 경계로 계산합니다. 누적 손익 경로·분위수는 초기 자금 기준 0에서 시작합니다. 수렴 차트의 이론선은 세션당 DP 기대손익에 완료 세션 수를 곱합니다. 전문가 결과에서 실행 시드, 엔진 버전, 모델 사양, 전체 설정을 복사할 수 있습니다.
- 성인 확인은 메모리에 즉시 반영하고 설정 재수화는 한 번만 실행합니다. Playwright는 IndexedDB에 확인 값이 저장된 뒤 화면 이동과 새로고침을 검증합니다.

### 리얼리티 랩

- 웹의 `/reality`는 여섯 가지 교육 실험을 제공합니다. 학습 실험실과 지식 문서에서 연결됩니다. 한국어 초보자·전문가 해설은 `content/src/reality.ts`에 있습니다. 각 그래프의 표와 범례는 `web/src/charts/builders.ts`에서 엔진 출력으로 구성합니다.
- `simulation/src/reality.ts`의 작업별 함수는 Worker `compute` 경로로 실행합니다. `runCompute` 취소는 해당 Worker를 종료합니다. A·F는 정수 정산으로 얻은 독립 회차 분포를 `games/src/exactConvolution.ts`의 BigInt 합성곱으로 계산합니다. 연산 한도를 넘으면 고정 시드 몬테카를로와 확률·분위수 신뢰구간을 사용합니다. 독립 고정 회차 분석에서는 자금 제약이나 중도 정지를 적용하지 않습니다.
- B는 기존 세션 루프로 전체 손익과 이익 세션의 조건부 손익을 집계합니다. C는 기존 `streak`와 `shoe-position`을 사용하며 유한 슈의 위치별 집계만 노출합니다. D의 목표는 한 기본 단위의 이익이며, 세션 DP와 몬테카를로에 동일한 베팅 한도·정산·정지 규칙을 적용합니다. 결과는 세션 손익과 회차별 기댓값의 합, 고정 하우스 엣지와 평균 누적 베팅액으로 구한 기댓값을 나란히 표시합니다.
- E는 이항 모형의 여사건과 적중 조건부 평균을 계산합니다. F는 지출 원금과 회전 가정이 정하는 누적 베팅액을 별도로 계산하며, 원금 비교에 투자 수익률·이자·물가를 적용하지 않습니다.

### 계산·모델 공통 구조

- `shared/src/provenance.ts`의 `calcConfidence()`는 계산 방법, 자료 신뢰도, 레지스트리 상태 및 근사 사유에서 `EXACT`, `ESTIMATED`, `PARTIAL`, `UNVERIFIED`, `UNAVAILABLE`을 판정합니다. 출처 불일치나 미검증 자료가 계산 방법보다 우선합니다. 공개 RTP는 회차당 평균만 뒷받침합니다. DP가 상태·시간 예산을 넘으면 전환 사유와 몬테카를로 결과를 표시합니다.
- 정확 DP Worker는 최종 분포에서 중앙값, 하위 1%·5% 분위수, CVaR 5%, 손실 확률을 계산합니다. 저장 결과에 DP 분위수가 없으면 몬테카를로 요약을 사용하고 저수지 표본에는 `PARTIAL`을 표시합니다. CVaR는 하위 확률질량의 가중평균이며 경계 질량은 필요한 만큼 포함합니다. 집계 Worker는 최대 낙폭의 중앙값·p95·관측 최댓값과 최장 연패 분포를 제공합니다. 세션별 배열을 보존하지 못하면 일부 낙폭 분위수와 연패 분포를 계산할 수 없습니다.
- `content/src/metrics.ts`의 위험 지표가 공유 종료 사유 정의를 사용합니다. 자금 고갈은 `BANKRUPT + INSUFFICIENT_FUNDS`, 손실 한도 도달은 `STOP_LOSS`입니다. 테이블 한도는 별도 종료 사유이며 생존 확률에는 세 사건의 여사건을 사용합니다.
- 단계 수열의 베팅액과 복합 전략의 전환 조건을 생성 시 확인합니다. 완료 경로가 없는 수열과 구조·회차·가용 자금으로 도달 불가능함을 확인한 복합 단계에는 경고를 표시합니다. 세션 컴파일은 연승·연패 제한 및 시간 환산 범위를 확인합니다. 금액 합산이 안전 정수 범위를 벗어나면 해당 실행을 `MoneyError`로 중단합니다. 웹 입력의 잘못된 초안은 수정하거나 해당 입력을 닫을 때까지 실행을 막습니다.
- 카드 게임 `ModelSpec`에 `shoe`를 지정하면 `RoundModel.sequenceModel`이 `finite-shoe`가 됩니다. `games/src/shoe.ts`는 52개 랭크·무늬별 구성, 피셔–예이츠, 번, 컷을 관리합니다. 연구용 바카라 기본값은 8덱, 컷 뒤 14장, 첫 카드와 그 값만큼 번입니다. 컷에 도달한 판을 마치고 다음 판 전에 재셔플하며, 한 판에 필요한 최대 장수가 남지 않아도 재셔플합니다. 컷과 번은 실험 매개변수입니다.
- 세션 `i`의 결과 표본추출기는 `sessionRng(seed,i)`만 사용합니다. `simulation/src/session.ts`의 게임 루프가 기존 정산과 종료 규칙을 적용합니다. 정확 세션 DP는 유한 슈 요청을 받으면 몬테카를로 전환 사유를 반환합니다. 결과표와 이론 비교값은 번 전 새 슈 확률을 사용합니다. 유한 슈에서 독립 시행의 잔차 검증과 개별 경로 재생을 제공하지 않습니다.
- Worker의 `shoe-position`은 위치별 도달 빈도와 결과 빈도를 집계하고, 각 위치에 도달한 무작위 슈 일부에서 조합별 정확 확률의 분포 폭을 보고합니다. `shoe-vs-iid`는 같은 설정과 짝지은 시드로 세션 손익의 평균·분산·손실확률 차이와 신뢰구간을 추정합니다. 두 작업은 청크 사이에 취소 메시지를 처리합니다. 슈 구성이나 결과 원본을 연구 결과에 포함하지 않습니다.
- `games/src/sideBetAnalysis.ts`는 같은 라운드의 정확 결합분포에서 메인·사이드 정산과 공분산을 구합니다. 손익 금액은 동일한 정수 베팅액을 기존 지급 함수에 각각 적용합니다. 독립 시행 누적 손익은 BigInt 합성곱으로 계산하고, 연산 한도 이후에는 시드 몬테카를로와 손실확률·분위수 신뢰구간을 사용합니다. 필요한 결합 정보가 없으면 비교는 `UNAVAILABLE`입니다. Worker `side-bet`은 모델 사양으로 이 분석을 실행합니다. 배당 출처와 제외 항목은 게임 레지스트리에 기록하고, 검증 수치는 [PHASE 4 검증 보고서](reports/PHASE4-VERIFICATION.md)에서 재생성합니다.
- `games/src/blackjack.ts`는 A와 2~9 각각 1/13, 10값 4/13인 독립 추출로 딜러 최종 결과와 플레이어의 원 베팅 대비 순손익을 BigInt 유리수로 계산합니다. 플레이어가 합계·소프트 여부·페어·행동 자격에 따라 기대손익을 최대화한다고 가정합니다. 이 행동은 분포를 정의하기 위한 계산 가정입니다. 매번 에이스를 1로 센 합이 늘어나므로 히트 재귀는 끝납니다. 스플릿은 최대 두 손이며, 같은 딜러 결과에 조건화한 손익분포를 합성한 뒤 딜러 확률로 가중합니다. ENHC에서는 딜러 블랙잭에 원 베팅과 추가분을 전부 잃고, 레이트 서렌더의 절반 손실은 딜러 블랙잭이 없을 때 적용합니다.
- `blackjack-assumed-s17`은 S17, 3:2, 처음 두 장과 스플릿 후 더블 허용, 스플릿 A 한 장씩, 서렌더 없음, 딜러 피크를 사용합니다. 딜러 블랙잭 정산 출처 불일치와 유한 덱의 구성 의존 효과가 남으므로 계산 신뢰도는 `UNVERIFIED`입니다. 검증 CLI는 같은 행동 함수로 실제 카드를 뽑는 별도 몬테카를로로 회차 EV, 지급분포, 업카드별 딜러 버스트를 비교합니다. 세션 Worker와 세션 DP는 직렬화 가능한 같은 `ModelSpec`을 해석합니다.
- `BetDef.maxLossMultiple`의 기본값은 1입니다. `resolveStake`는 딜러·플레이어 행동 전에 가능한 최대 손실을 확보합니다. 기본 블랙잭은 원 베팅의 4배와 사이드 노출을 확보하며, 스플릿 후 더블 금지 규칙은 2배를 확보합니다. 가용액 사용 정책은 이 노출을 감당할 수 있는 칩 단위로 최초 베팅액을 줄입니다. 세션 DP·몬테카를로·Worker가 이 검사와 내림 정산을 공유합니다. 세션의 베팅액 합계는 최초 메인 베팅과 사이드 베팅으로 집계합니다.
- `games/src/catalog.ts`의 `DEFERRED_GAMES`는 보류 사유와 필요한 자료를 한국어와 영어로 제공합니다. 드림 캐처는 레지스트리에 Evolution 공식 베팅별 RTP가 없어 숫자 칸 재구성을 대조할 수 없는 상태입니다. 배수 분포가 빠진 게임은 공개 RTP에서 분산이나 꼬리 확률을 산출하지 않습니다.

### 독립 검증 후 수정 (PHASE 4 작업 6b)

- **계산 신뢰도의 자료 판정**: `games/src/registry.ts`의 `MODEL_VERIFICATION`이 프리셋마다 배당·수수료·덱 수·결과 분포가 공식(`official`)·보조(`secondary`)·가정(`assumed`) 중 무엇으로 확인되었는지와 연결 레지스트리 레코드를 기록합니다. 판정: 레지스트리 `VERIFIED` + 배당·분포 공식 → `EXACT`, 배당은 공식이지만 덱 수 등 일부 가정 → `PARTIAL`(가정 항목을 사유로 표시), 배당·분포가 보조 출처뿐이거나 레지스트리 연결이 없거나 다른 변형의 공식 링크뿐 → `UNVERIFIED`("보조 출처 수치 하의 정확값"). 판정은 프리셋 단위라 한 베팅의 배당만 보조 출처여도(예: 미국식 룰렛 Five Bet 6:1) 프리셋 전체가 보수적으로 내려갑니다. 화면 배지에는 "계산 방법(정확 열거·정확 DP·몬테카를로·혼합)"과 "자료(공식 확인·일부 가정·보조 출처)"를 따로 표시합니다. 근거 없는 `EXACT`가 0개임을 `validation/test/presetConfidence.test.ts`가 검사합니다.
- **정수 누산**: `simulation/src/sessionStats.ts`가 정수 지표의 합·제곱합을 BigInt로 누적하고 평균·분산을 그 값에서 계산하므로, 청크·Worker 분할과 병합 순서가 결과를 바꾸지 않습니다(독립 검증 재현 사례 — 룰렛 빨강 37판, 시드 47091, 503세션, 2·7분할 — 를 `simulation/test/aggregator.test.ts`에서 검사).
- **사이드 베팅 사전 검증**: 사이드 베팅액 또는 그 최대 정산액이 금액 상한을 넘으면 1차 설정 검증에서 `ConfigError`(한국어 메시지)로 거부합니다. 개별로는 유효해도 같은 결과의 합계가 안전 정수를 넘는 경우는 기존처럼 컴파일 시 `MoneyError`입니다.
- **경고 문구**: 엔진 요약 경고(영어 원문)는 `content`의 `translateWarning()`을 거쳐 결과 화면과 템플릿 설명 모두에서 한국어로 표시됩니다.
- **정수 누산 고속 경로**: 절댓값 94,906,265 이하의 값은 제곱까지 double로 정확히 더하고, 합이 2⁵³에 닿기 전에 BigInt로 옮깁니다. 결과는 순수 BigInt 누적과 같습니다(속성 테스트).
- **유한 슈 신뢰도**: `simulation/src/shoeConfidence.ts`의 `finiteShoeConfidence`(세션 요약·유한 슈 vs 독립 시행)와 `shoeStudyConfidence`(판 위치 연구, 리얼리티 C)가 프리셋의 `MODEL_VERIFICATION`과 컷·번 연구 가정을 함께 넘깁니다. 프리셋 결과는 최고 `PARTIAL`("일부 가정"), 프리셋에 없는 변형은 `UNVERIFIED`입니다.
