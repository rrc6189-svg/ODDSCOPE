# ODDSCOPE

**수학적 베팅 전략 · 위험 분석 플랫폼** — 다음 판의 승패를 예측하지 않습니다. 사용자가 고른 베팅 방식이 어떤 위험과 결과를 만들 수 있는지를 확률과 통계로 분석합니다.

> 어떤 베팅 전략도 카지노의 수학적 우위(하우스 엣지)를 없애지 못합니다. 모든 결과는 손실 위험을 포함하며 수익을 보장하지 않습니다.
> 도박 문제 상담: 한국도박문제예방치유원 ☎ 1336 (24시간)

현재 단계: **PHASE 3 / 5 — 시각화 · 성능 · 위험 인텔리전스** (사용자 승인 대기). 바카라·룰렛·식보·드래곤 타이거·판탄·박보·안다르 바하르(15개 규칙 변형), 전략 21종, 8개 화면, 게임 규칙 레지스트리 36개 레코드, 그래프 A~J, 학습 실험실.

## 요구 사항

- Node.js 20 이상 (개발 환경: Node 26)
- pnpm 10 (`npm install -g pnpm@10`)

## 실행 방법

```bash
pnpm install          # 의존성 설치
pnpm test             # 전체 자동 테스트 (Vitest + fast-check)
pnpm typecheck        # TypeScript 타입 검사
pnpm lint             # ESLint
pnpm verify           # 수학 검증 보고서 생성 → docs/reports/PHASE1~3-VERIFICATION.md
pnpm bench            # 단일 스레드 성능 측정 + DP 압축 전후 비교 → docs/reports/phase3-bench.json
pnpm build            # 타입 검사 + 웹 빌드 (packages/web/dist)
pnpm check            # 타입 검사 + 린트 + 테스트 + 웹 빌드 (완료 판정용)
pnpm e2e              # 웹 빌드 + Playwright 검증: Chromium 전체, Firefox·WebKit 교차 엔진
                      # (최초 1회: pnpm --filter @oddscope/web exec playwright install chromium firefox webkit)
pnpm e2e:perf         # 5천~100만 세션 성능 측정 → docs/reports/perf-*.json
pnpm --filter @oddscope/web dev   # 웹 앱 개발 서버 (http://localhost:5173)
```

## 코드에서 사용하기

```ts
import { defineSession, simulate, exactSession } from '@oddscope/simulation';

const config = defineSession({
  betId: 'player',                       // 8덱 바카라 플레이어 베팅
  initialBankroll: 127_000,              // 원 단위 정수
  strategy: { id: 'martingale' },
  stop: { targetProfit: 20_000, maxRounds: 1000 },
});

const mc = simulate({ config, sessions: 10_000, seed: 42 });   // 몬테카를로 (재현 가능)
mc.probabilities.targetReached;   // { p, lower, upper, k, n, reliability, display }
mc.profit.mean; mc.profit.tail.cvar;  // 기대손익 추정, 하위 5% 평균 손실
mc.invariant;                     // E[손익] 항등식 검증 결과

const exact = exactSession(config); // 상태 공간이 작으면 DP 정확해
```

## 문서

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — 모듈 구조, 핵심 인터페이스, 금액·반올림 규칙, 종료 사유 우선순위
- [docs/ROADMAP.md](docs/ROADMAP.md) — 5단계 로드맵과 기능 추적표
- [docs/DECISIONS.md](docs/DECISIONS.md) — 설계 결정 (사용자 지시 / 위임 적용 / 확인 필요 구분)
- [docs/PROJECT_BRIEF.md](docs/PROJECT_BRIEF.md) — 프로젝트 최상위 기준 문서
- [docs/reports/PHASE1-DEVELOPMENT-REPORT.md](docs/reports/PHASE1-DEVELOPMENT-REPORT.md) — PHASE 1 개발 보고서
- [docs/reports/PHASE1-VERIFICATION.md](docs/reports/PHASE1-VERIFICATION.md) — 자동 생성 수학 검증 보고서 (PHASE 1)
- [docs/reports/PHASE2-DEVELOPMENT-REPORT.md](docs/reports/PHASE2-DEVELOPMENT-REPORT.md) — PHASE 2 개발 보고서
- [docs/reports/PHASE2-VERIFICATION.md](docs/reports/PHASE2-VERIFICATION.md) — 자동 생성 수학 검증 보고서 (신규 게임·엔진 확장)
- [docs/reports/PHASE3-DEVELOPMENT-REPORT.md](docs/reports/PHASE3-DEVELOPMENT-REPORT.md) — PHASE 3 개발 보고서
- [docs/reports/PHASE3-VERIFICATION.md](docs/reports/PHASE3-VERIFICATION.md) — 자동 생성 검증 보고서 (레지스트리·DP 압축·집계·학습 실험)
