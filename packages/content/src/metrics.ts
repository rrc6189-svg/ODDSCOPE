/**
 * Risk metric catalogue (PHASE 3, STEP 3-1): every metric shown to users has a definition, a formula, a unit,
 * its scope (per round vs per session) and its limits. `riskMetricValues` reads the values from engine output
 * only (Monte Carlo summary, optionally overridden by exact DP values) — nothing is computed from assumptions.
 */
import type { SimulationSummary } from '@oddscope/simulation';

export type MetricScope = 'round' | 'session';
export type MetricId =
  | 'house-edge'
  | 'ev-round'
  | 'expected-profit'
  | 'sd-profit'
  | 'profit-distribution'
  | 'p-bankrupt'
  | 'p-stop-loss'
  | 'p-survival'
  | 'p-time-end'
  | 'p-target'
  | 'max-drawdown'
  | 'losing-streak'
  | 'q01'
  | 'q05'
  | 'var05'
  | 'cvar05'
  | 'ci-mean'
  | 'loss-per-wagered';

export interface MetricDefinition {
  id: MetricId;
  name: string;
  scope: MetricScope;
  definition: string;
  formula: string;
  unit: string;
  /** How ODDSCOPE computes it. */
  method: string;
  limits: string;
}

export const METRIC_DEFINITIONS: readonly MetricDefinition[] = [
  {
    id: 'house-edge',
    name: '하우스 엣지',
    scope: 'round',
    definition: '한 번 베팅할 때 베팅액 대비 평균 손실 비율.',
    formula: 'HE = −Σ p(결과) × 순수익 배수(결과)',
    unit: '% (베팅액 대비)',
    method: '게임 규칙에서 유리수로 정확 계산',
    limits: '한 회차의 평균만 말해 줍니다. 세션 결과의 퍼짐(분산)이나 꼬리 위험은 알려주지 않습니다.',
  },
  {
    id: 'ev-round',
    name: '회차당 기대값',
    scope: 'round',
    definition: '현재 베팅액으로 한 회차를 했을 때의 평균 손익.',
    formula: 'E[회차 손익 | 베팅액 b] = Σ p(결과) × 정산액(b, 결과)  (내림 정산 반영)',
    unit: '원',
    method: '정확 계산',
    limits: '전략이 베팅액을 바꾸면 회차마다 값이 달라집니다.',
  },
  {
    id: 'expected-profit',
    name: '세션 기대손익',
    scope: 'session',
    definition: '한 세션(시작부터 종료 조건까지)이 끝났을 때의 평균 손익.',
    formula: 'E[최종 잔액 − 초기 자금] = Σ_t E[t회차 손익] (선택적 정지 정리)',
    unit: '원',
    method: '정확 DP(가능할 때) 또는 몬테카를로 평균 ± 95% 신뢰구간',
    limits: '평균일 뿐, 실제 한 세션의 결과는 이와 크게 다를 수 있습니다.',
  },
  {
    id: 'sd-profit',
    name: '세션 손익 표준편차',
    scope: 'session',
    definition: '세션 손익이 평균에서 얼마나 퍼져 있는지.',
    formula: 'SD = √(E[(손익 − 평균)²])',
    unit: '원',
    method: '몬테카를로 Welford 스트리밍',
    limits: '분포가 비대칭(자주 조금 따고 가끔 크게 잃는 등)이면 표준편차만으로 위험을 설명하기 어렵습니다. 분위수·CVaR을 함께 보세요.',
  },
  {
    id: 'profit-distribution',
    name: '손익 분포',
    scope: 'session',
    definition: '세션 손익 값들이 어떤 비율로 나타나는지.',
    formula: '히스토그램 / 분위수',
    unit: '원 · 세션 비율',
    method: '몬테카를로 세션별 값(정확 분위수) 또는 저수지 표본(근사, 표시됨)',
    limits: '표본 수가 적으면 드문 결과가 빠지거나 과장됩니다.',
  },
  {
    id: 'p-bankrupt',
    name: '자금 고갈 확률',
    scope: 'session',
    definition: '자금이 0이 되거나 다음 최소 베팅을 할 수 없어 끝난 세션의 비율.',
    formula: 'P(BANKRUPT) + P(INSUFFICIENT_FUNDS)',
    unit: '확률',
    method: '정확 DP 또는 몬테카를로 비율 + Wilson 95% 구간',
    limits: '손실 한도를 사전 예약 방식으로 두면 자금 고갈 대신 손실 한도 도달로 집계될 수 있습니다.',
  },
  {
    id: 'p-stop-loss',
    name: '손실 한도 도달 확률',
    scope: 'session',
    definition: '설정한 손실 한도에 도달해 끝난 세션의 비율.',
    formula: 'P(STOP_LOSS)',
    unit: '확률',
    method: '정확 DP 또는 몬테카를로 + Wilson 95% 구간',
    limits: '손실 한도를 설정하지 않으면 0입니다(대신 자금 고갈로 끝남).',
  },
  {
    id: 'p-survival',
    name: '생존 확률',
    scope: 'session',
    definition: '손실 한도·자금 고갈·테이블 한도 없이 세션을 끝낸 비율(목표 도달, 시간·회차 종료 등).',
    formula: '1 − P(STOP_LOSS ∪ BANKRUPT ∪ INSUFFICIENT_FUNDS ∪ TABLE_LIMIT)',
    unit: '확률',
    method: '정확 DP 또는 몬테카를로',
    limits: '생존이 이익을 뜻하지 않습니다. 시간 종료로 끝난 세션도 대부분 손실일 수 있습니다.',
  },
  {
    id: 'p-time-end',
    name: '시간·회차 종료 확률',
    scope: 'session',
    definition: '최대 회차나 시간 제한에 도달해 끝난 세션의 비율.',
    formula: 'P(MAX_ROUNDS) + P(TIME_LIMIT)',
    unit: '확률',
    method: '정확 DP 또는 몬테카를로',
    limits: '시간 제한은 "시간당 판수" 가정으로 회차로 바뀝니다.',
  },
  {
    id: 'p-target',
    name: '목표 도달 확률',
    scope: 'session',
    definition: '목표 이익에 도달해 끝난 세션의 비율.',
    formula: 'P(TARGET_REACHED)',
    unit: '확률',
    method: '정확 DP 또는 몬테카를로',
    limits: '목표 도달 확률이 높아도 기대손익은 음수일 수 있습니다(실패 시 손실이 큼).',
  },
  {
    id: 'max-drawdown',
    name: '최대 낙폭',
    scope: 'session',
    definition: '세션 중 최고 잔액에서 이후 가장 많이 내려간 금액.',
    formula: 'max_t (max_{s≤t} 잔액_s − 잔액_t)',
    unit: '원',
    method: '몬테카를로 세션별 계산 (평균 ± CI, 95번째 백분위)',
    limits: '세션 길이가 길수록 커집니다. 회차 수가 다른 설정끼리 비교할 때 주의하세요.',
  },
  {
    id: 'losing-streak',
    name: '최장 연패',
    scope: 'session',
    definition: '세션 안에서 가장 길었던 연속 패배 횟수(무승부는 연패를 끊지 않음).',
    formula: 'max 연속 LOSS 길이',
    unit: '회',
    method: '몬테카를로 세션별 계산(분포·95번째 백분위)',
    limits: '연패가 길었다고 다음 판 승률이 오르지 않습니다(독립 시행).',
  },
  {
    id: 'q01',
    name: '하위 1% 결과',
    scope: 'session',
    definition: '세션 손익을 낮은 순으로 놓았을 때 1% 지점의 값.',
    formula: 'Q(0.01)',
    unit: '원',
    method: '몬테카를로 정확 분위수(세션별 값 보관 시) 또는 저수지 표본 근사',
    limits: '1% 꼬리는 표본 100개 중 1개 수준이라 세션 수가 적으면 불안정합니다.',
  },
  {
    id: 'q05',
    name: '하위 5% 결과',
    scope: 'session',
    definition: '세션 손익을 낮은 순으로 놓았을 때 5% 지점의 값.',
    formula: 'Q(0.05)',
    unit: '원',
    method: '몬테카를로 분위수',
    limits: '그보다 나쁜 5%의 결과가 얼마나 나쁜지는 알려주지 않습니다(→ CVaR).',
  },
  {
    id: 'var05',
    name: 'VaR (95%)',
    scope: 'session',
    definition: '100번 중 95번은 이보다 적게 잃는 손실 금액.',
    formula: 'VaR₀.₀₅ = −Q(0.05) (양수 = 손실)',
    unit: '원 (손실)',
    method: '몬테카를로 분위수',
    limits: '나머지 5%의 손실 크기를 무시합니다. 꼬리가 두꺼우면 위험을 과소평가합니다.',
  },
  {
    id: 'cvar05',
    name: 'CVaR (95%)',
    scope: 'session',
    definition: '가장 나쁜 5% 세션들의 평균 손익.',
    formula: 'CVaR₀.₀₅ = E[손익 | 손익 ≤ Q(0.05)]',
    unit: '원',
    method: '몬테카를로 하위 5% 표본 평균',
    limits: '꼬리 표본 수 = 세션 수 × 5%입니다. 세션 수가 적으면 불확실성이 큽니다.',
  },
  {
    id: 'ci-mean',
    name: '평균 손익의 95% 신뢰구간',
    scope: 'session',
    definition: '같은 방법으로 반복 추정했을 때 95%가 참값을 포함하도록 만든 범위.',
    formula: '평균 ± 1.96 × SD/√n',
    unit: '원',
    method: '몬테카를로 (정확 DP일 때는 구간 없음)',
    limits: '추정의 불확실성만 나타냅니다. 개별 세션 결과의 범위가 아닙니다.',
  },
  {
    id: 'loss-per-wagered',
    name: '총 베팅 대비 기대손실',
    scope: 'session',
    definition: '세션 동안 테이블에 올린 금액 중 평균적으로 잃는 비율.',
    formula: '−E[손익] ÷ E[누적 베팅액]',
    unit: '%',
    method: '정확 DP 또는 몬테카를로 평균의 비',
    limits: '반올림(내림 정산)이 있으면 하우스 엣지보다 약간 클 수 있고, 여러 베팅을 섞으면 가중 평균이 됩니다.',
  },
];

export function metricDefinition(id: MetricId): MetricDefinition {
  const d = METRIC_DEFINITIONS.find((m) => m.id === id);
  if (!d) throw new Error(`unknown metric ${id}`);
  return d;
}

/** Exact DP values that override Monte Carlo estimates where available. */
export interface ExactValues {
  expectedProfit: number;
  expectedWagered: number;
  reasonProbabilities: Record<string, number>;
}

export interface MetricValue {
  id: MetricId;
  /** Main value (probability 0–1, money in minor units, or ratio). */
  value: number;
  lower: number | null;
  upper: number | null;
  /** 'exact' = rule / DP; 'estimate' = Monte Carlo. */
  basis: 'exact' | 'estimate';
  /** Sample size behind an estimate (sessions). */
  n: number | null;
  kind: 'money' | 'probability' | 'ratio' | 'count';
}

/** Values of every catalogued metric from engine output. */
export function riskMetricValues(s: SimulationSummary, exact: ExactValues | null = null): MetricValue[] {
  const n = s.meta.sessions;
  const r = s.reasons;
  const ex = exact?.reasonProbabilities;
  const pr = (keys: string[], est: { p: number; lower: number; upper: number }): MetricValue =>
    ex
      ? { id: 'p-bankrupt', value: keys.reduce((a, k) => a + (ex[k] ?? 0), 0), lower: null, upper: null, basis: 'exact', n: null, kind: 'probability' }
      : { id: 'p-bankrupt', value: est.p, lower: est.lower, upper: est.upper, basis: 'estimate', n, kind: 'probability' };
  const sumEst = (...xs: { p: number; k: number }[]) => {
    const k = xs.reduce((a, x) => a + x.k, 0);
    const p = n > 0 ? k / n : 0;
    // Wilson interval for the combined count
    const z = 1.959963984540054;
    const d = 1 + (z * z) / n;
    const c = (p + (z * z) / (2 * n)) / d;
    const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
    return { p, lower: Math.max(0, c - h), upper: Math.min(1, c + h) };
  };
  const unable = s.probabilities.unableToContinue;
  const out: MetricValue[] = [
    { id: 'house-edge', value: s.bet.houseEdge, lower: null, upper: null, basis: 'exact', n: null, kind: 'ratio' },
    exact
      ? { id: 'expected-profit', value: exact.expectedProfit, lower: null, upper: null, basis: 'exact', n: null, kind: 'money' }
      : { id: 'expected-profit', value: s.profit.mean, lower: s.profit.lower, upper: s.profit.upper, basis: 'estimate', n, kind: 'money' },
    { id: 'sd-profit', value: s.profit.sd, lower: null, upper: null, basis: 'estimate', n, kind: 'money' },
    { ...pr(['BANKRUPT', 'INSUFFICIENT_FUNDS'], sumEst(r.BANKRUPT, r.INSUFFICIENT_FUNDS)), id: 'p-bankrupt' },
    { ...pr(['STOP_LOSS'], r.STOP_LOSS), id: 'p-stop-loss' },
    ex
      ? {
          id: 'p-survival',
          value: 1 - ['STOP_LOSS', 'BANKRUPT', 'INSUFFICIENT_FUNDS', 'TABLE_LIMIT'].reduce((a, k) => a + (ex[k] ?? 0), 0),
          lower: null,
          upper: null,
          basis: 'exact',
          n: null,
          kind: 'probability',
        }
      : { id: 'p-survival', value: 1 - unable.p, lower: 1 - unable.upper, upper: 1 - unable.lower, basis: 'estimate', n, kind: 'probability' },
    { ...pr(['MAX_ROUNDS', 'TIME_LIMIT'], sumEst(r.MAX_ROUNDS, r.TIME_LIMIT)), id: 'p-time-end' },
    { ...pr(['TARGET_REACHED'], r.TARGET_REACHED), id: 'p-target' },
    { id: 'max-drawdown', value: s.maxDrawdown.mean, lower: s.maxDrawdown.lower, upper: s.maxDrawdown.upper, basis: 'estimate', n, kind: 'money' },
    { id: 'losing-streak', value: s.longestLosingStreak.mean, lower: s.longestLosingStreak.lower, upper: s.longestLosingStreak.upper, basis: 'estimate', n, kind: 'count' },
    { id: 'q01', value: s.profit.quantiles.p01, lower: null, upper: null, basis: 'estimate', n, kind: 'money' },
    { id: 'q05', value: s.profit.quantiles.p05, lower: null, upper: null, basis: 'estimate', n, kind: 'money' },
    { id: 'var05', value: Math.max(0, -s.profit.quantiles.p05), lower: null, upper: null, basis: 'estimate', n, kind: 'money' },
    { id: 'cvar05', value: s.profit.tail.cvar, lower: null, upper: null, basis: 'estimate', n, kind: 'money' },
    exact
      ? { id: 'loss-per-wagered', value: exact.expectedWagered > 0 ? -exact.expectedProfit / exact.expectedWagered : 0, lower: null, upper: null, basis: 'exact', n: null, kind: 'ratio' }
      : { id: 'loss-per-wagered', value: -s.profitPerUnitWagered, lower: null, upper: null, basis: 'estimate', n, kind: 'ratio' },
  ];
  return out;
}

/** Termination reasons grouped for display: they are different events and are never added up as "loss". */
export const TERMINATION_GROUPS: readonly { id: string; label: string; reasons: string[]; meaning: string }[] = [
  { id: 'loss', label: '손실로 인한 종료', reasons: ['STOP_LOSS', 'BANKRUPT', 'INSUFFICIENT_FUNDS'], meaning: '손실 한도 도달, 자금 0, 또는 다음 최소 베팅을 할 돈이 없음' },
  { id: 'target', label: '목표 도달', reasons: ['TARGET_REACHED', 'TRAILING_STOP'], meaning: '목표 이익 도달 또는 수익 일부 보호(트레일링 스톱)' },
  { id: 'time', label: '시간·회차 종료', reasons: ['MAX_ROUNDS', 'TIME_LIMIT'], meaning: '정한 회차·시간을 모두 진행' },
  { id: 'rule', label: '규칙·전략에 의한 종료', reasons: ['LOSING_STREAK_LIMIT', 'WINNING_STREAK_LIMIT', 'STRATEGY_STOP', 'STRATEGY_DECLINED', 'TABLE_LIMIT'], meaning: '연패·연승 제한, 전략 자체 중단, 테이블 한도' },
];
