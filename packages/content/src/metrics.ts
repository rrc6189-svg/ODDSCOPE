/**
 * Risk metric catalogue (PHASE 3, STEP 3-1): every metric shown to users has a definition, a formula, a unit,
 * its scope (per round vs per session) and its limits. `riskMetricValues` reads the values from engine output
 * only (Monte Carlo summary, optionally overridden by exact DP values) — nothing is computed from assumptions.
 */
import { estimateProportion } from '@oddscope/core';
import { RISK_TERMINATION_REASONS, type TerminationReason } from '@oddscope/shared';
import type { ExactDistributionMetrics, SimulationSummary } from '@oddscope/simulation';

export const TERMINATION_RISK_METRICS = {
  fundsExhausted: { label: '자금 고갈', reasons: RISK_TERMINATION_REASONS.fundsExhausted },
  lossLimit: { label: '손실 한도 도달', reasons: RISK_TERMINATION_REASONS.lossLimit },
} as const;

export type MetricScope = 'round' | 'session';
export type MetricId =
  | 'house-edge'
  | 'ev-round'
  | 'expected-profit'
  | 'q50'
  | 'p-loss'
  | 'sd-profit'
  | 'profit-distribution'
  | 'p-bankrupt'
  | 'p-stop-loss'
  | 'p-survival'
  | 'p-time-end'
  | 'p-target'
  | 'max-drawdown'
  | 'drawdown-median'
  | 'drawdown-p95'
  | 'drawdown-max'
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
    id: 'q50',
    name: '최종 손익 중앙값',
    scope: 'session',
    definition: '손익 분포의 가운데 지점입니다. 절반 이상이 이 값 이하이고, 절반 이상이 이 값 이상입니다.',
    formula: 'Q(0.50)',
    unit: '원',
    method: '정확 DP 또는 몬테카를로 분위수(메모리 한도 초과 시 저수지 표본)',
    limits: '평균 손익이나 손실 확률과는 다른 지표입니다.',
  },
  {
    id: 'p-loss',
    name: '손실로 끝날 확률',
    scope: 'session',
    definition: '최종 잔액이 초기 자금보다 적은 세션의 비율.',
    formula: 'P(최종 손익 < 0)',
    unit: '확률',
    method: '정확 DP 또는 몬테카를로 비율 + Wilson 95% 구간',
    limits: '손실의 크기는 하위 분위수와 CVaR로 확인할 수 있습니다.',
  },
  {
    id: 'p-bankrupt',
    name: `${TERMINATION_RISK_METRICS.fundsExhausted.label} 확률`,
    scope: 'session',
    definition: '잔액이 소진되거나 다음 베팅에 필요한 자금이 부족해 끝난 세션의 비율.',
    formula: TERMINATION_RISK_METRICS.fundsExhausted.reasons.map((reason) => `P(${reason})`).join(' + '),
    unit: '확률',
    method: '정확 DP 또는 몬테카를로 비율 + Wilson 95% 구간',
    limits: '손실 한도를 사전 예약 방식으로 두면 자금 고갈 대신 손실 한도 도달로 집계될 수 있습니다.',
  },
  {
    id: 'p-stop-loss',
    name: `${TERMINATION_RISK_METRICS.lossLimit.label} 확률`,
    scope: 'session',
    definition: '설정한 손실 한도에 도달해 끝난 세션의 비율.',
    formula: TERMINATION_RISK_METRICS.lossLimit.reasons.map((reason) => `P(${reason})`).join(' + '),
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
    id: 'drawdown-median',
    name: '최대 낙폭 중앙값',
    scope: 'session',
    definition: '세션별 최대 낙폭 분포의 중앙값.',
    formula: 'Q(0.50) of MDD',
    unit: '원',
    method: '몬테카를로 세션별 값 전수 정렬',
    limits: '메모리 한도로 세션별 값을 보존하지 못하면 계산할 수 없습니다.',
  },
  {
    id: 'drawdown-p95',
    name: '최대 낙폭 p95',
    scope: 'session',
    definition: '세션별 최대 낙폭의 95번째 백분위.',
    formula: 'Q(0.95) of MDD',
    unit: '원',
    method: '몬테카를로 세션별 값 전수 정렬',
    limits: '메모리 한도로 세션별 값을 보존하지 못하면 계산할 수 없습니다.',
  },
  {
    id: 'drawdown-max',
    name: '최대 낙폭 최댓값',
    scope: 'session',
    definition: '가상 세션에서 관측된 가장 큰 낙폭.',
    formula: 'max(MDD)',
    unit: '원',
    method: '몬테카를로 세션별 값의 최댓값',
    limits: '관측된 최댓값은 가능한 낙폭의 상한을 뜻하지 않습니다.',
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
    limits: '경계 이하에 최소 5%가 놓입니다. 경계 동률 때문에 미만과 이하의 확률은 다를 수 있으며, 가장 낮은 5% 질량의 평균은 CVaR로 봅니다.',
  },
  {
    id: 'var05',
    name: 'VaR (95%)',
    scope: 'session',
    definition: '손익의 하위 5% 분위수에 대응하는 손실 경계입니다. 경계 이하(등호 포함)로 잃을 확률은 95% 이상입니다.',
    formula: 'VaR₀.₀₅ = −Q(0.05) (양수 = 손실)',
    unit: '원 (손실)',
    method: '몬테카를로 분위수',
    limits: '경계 동률에 따라 손실이 경계를 초과할 확률은 5%보다 작을 수 있습니다. 초과 손실의 크기는 별도로 확인합니다.',
  },
  {
    id: 'cvar05',
    name: 'CVaR (95%)',
    scope: 'session',
    definition: '손익 분포의 하위 5% 확률질량의 평균. 경계에 같은 손익이 몰려 있으면 5%를 채우는 데 필요한 양만 포함합니다.',
    formula: 'CVaR₀.₀₅ = (1 / 0.05) × ∫₀^₀.₀₅ Q(u) du',
    unit: '원',
    method: '정확 DP 또는 몬테카를로 분포의 하위 5% 질량 가중평균. 전체 세션 표본을 보관한 경우 DKW 분포 오차 경계로 신뢰구간을 구합니다.',
    limits: '꼬리 표본 수 = 세션 수 × 5%입니다. 세션 수가 적으면 불확실성이 큽니다.',
  },
  {
    id: 'ci-mean',
    name: '평균 손익의 95% 신뢰구간',
    scope: 'session',
    definition: '독립 세션을 같은 절차로 반복 표집하면 구간의 약 95%가 참평균을 포함하도록 만든 정규 근사 구간입니다.',
    formula: '평균 ± 1.96 × SD/√n',
    unit: '원',
    method: '몬테카를로 (정확 DP일 때는 구간 없음)',
    limits: '표본이 작거나 꼬리가 두꺼우면 포함률이 95%에서 벗어날 수 있습니다. 구간은 평균 추정의 불확실성을 나타냅니다.',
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
  pProfitNegative?: number;
  metrics?: ExactDistributionMetrics;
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
  reservoir?: boolean;
}

export function terminationProbability(
  s: SimulationSummary,
  exact: ExactValues | null,
  reasons: readonly TerminationReason[],
): { p: number; lower: number | null; upper: number | null } {
  if (exact) {
    const p = reasons.reduce((sum, reason) => sum + (exact.reasonProbabilities[reason] ?? 0), 0);
    return { p, lower: null, upper: null };
  }
  const k = reasons.reduce((sum, reason) => sum + s.reasons[reason].k, 0);
  return estimateProportion(k, s.meta.sessions, s.meta.confidence);
}

/** Values of every catalogued metric from engine output. */
export function riskMetricValues(s: SimulationSummary, exact: ExactValues | null = null): MetricValue[] {
  const n = s.meta.sessions;
  const ex = exact?.reasonProbabilities;
  const probability = (id: MetricId, est: { p: number; lower: number | null; upper: number | null }, isExact: boolean): MetricValue =>
    ({ id, value: est.p, lower: est.lower, upper: est.upper, basis: isExact ? 'exact' : 'estimate', n: isExact ? null : n, kind: 'probability' });
  const pr = (id: MetricId, keys: readonly TerminationReason[]) => probability(id, terminationProbability(s, exact, keys), !!exact);
  const tail = (id: MetricId, estimate: number, dp: number | undefined): MetricValue => {
    const reservoir = dp === undefined && s.meta.quantileMethod === 'reservoir';
    return {
      id, value: dp ?? estimate, lower: null, upper: null, kind: 'money',
      basis: dp === undefined ? 'estimate' : 'exact',
      n: dp !== undefined ? null : reservoir ? (s.meta.quantileSamples ?? null) : n,
      reservoir,
    };
  };
  const loss = exact?.metrics?.pLoss ?? exact?.pProfitNegative;
  const m = exact?.metrics;
  const unable = s.probabilities.unableToContinue;
  const out: MetricValue[] = [
    { id: 'house-edge', value: s.bet.houseEdge, lower: null, upper: null, basis: 'exact', n: null, kind: 'ratio' },
    exact
      ? { id: 'expected-profit', value: exact.expectedProfit, lower: null, upper: null, basis: 'exact', n: null, kind: 'money' }
      : { id: 'expected-profit', value: s.profit.mean, lower: s.profit.lower, upper: s.profit.upper, basis: 'estimate', n, kind: 'money' },
    { id: 'sd-profit', value: s.profit.sd, lower: null, upper: null, basis: 'estimate', n, kind: 'money' },
    tail('q50', s.profit.quantiles.p50, m?.q50),
    probability('p-loss', loss === undefined ? s.probabilities.profitNegative : { p: loss, lower: null, upper: null }, loss !== undefined),
    pr('p-bankrupt', TERMINATION_RISK_METRICS.fundsExhausted.reasons),
    pr('p-stop-loss', TERMINATION_RISK_METRICS.lossLimit.reasons),
    ex
      ? {
          id: 'p-survival',
          value: 1 - [...TERMINATION_RISK_METRICS.lossLimit.reasons, ...TERMINATION_RISK_METRICS.fundsExhausted.reasons, 'TABLE_LIMIT'].reduce((a, k) => a + (ex[k] ?? 0), 0),
          lower: null,
          upper: null,
          basis: 'exact',
          n: null,
          kind: 'probability',
        }
      : { id: 'p-survival', value: 1 - unable.p, lower: 1 - unable.upper, upper: 1 - unable.lower, basis: 'estimate', n, kind: 'probability' },
    pr('p-time-end', ['MAX_ROUNDS', 'TIME_LIMIT']),
    pr('p-target', ['TARGET_REACHED']),
    { id: 'max-drawdown', value: s.maxDrawdown.mean, lower: s.maxDrawdown.lower, upper: s.maxDrawdown.upper, basis: 'estimate', n, kind: 'money' },
    { id: 'drawdown-median', value: s.maxDrawdown.median ?? NaN, lower: null, upper: null, basis: 'estimate', n, kind: 'money' },
    { id: 'drawdown-p95', value: s.maxDrawdown.p95, lower: null, upper: null, basis: 'estimate', n, kind: 'money' },
    { id: 'drawdown-max', value: s.maxDrawdown.max ?? NaN, lower: null, upper: null, basis: 'estimate', n, kind: 'money' },
    { id: 'losing-streak', value: s.longestLosingStreak.mean, lower: s.longestLosingStreak.lower, upper: s.longestLosingStreak.upper, basis: 'estimate', n, kind: 'count' },
    tail('q01', s.profit.quantiles.p01, m?.q01),
    tail('q05', s.profit.quantiles.p05, m?.q05),
    tail('var05', Math.max(0, -s.profit.quantiles.p05), m && Math.max(0, -m.q05)),
    {
      ...tail('cvar05', s.profit.tail.cvar, m?.cvar05),
      ...(m?.cvar05 === undefined && s.profit.tail.interval),
    },
    exact
      ? { id: 'loss-per-wagered', value: exact.expectedWagered > 0 ? -exact.expectedProfit / exact.expectedWagered : 0, lower: null, upper: null, basis: 'exact', n: null, kind: 'ratio' }
      : { id: 'loss-per-wagered', value: -s.profitPerUnitWagered, lower: null, upper: null, basis: 'estimate', n, kind: 'ratio' },
  ];
  return out;
}

/** Termination reasons grouped for display: they are different events and are never added up as "loss". */
export const TERMINATION_GROUPS: readonly { id: string; label: string; reasons: readonly TerminationReason[]; meaning: string }[] = [
  { id: 'loss', label: '손실로 인한 종료', reasons: [...TERMINATION_RISK_METRICS.lossLimit.reasons, ...TERMINATION_RISK_METRICS.fundsExhausted.reasons], meaning: '손실 한도 도달, 자금 소진, 또는 다음 베팅 자금 부족' },
  { id: 'target', label: '목표 도달', reasons: ['TARGET_REACHED', 'TRAILING_STOP'], meaning: '목표 이익 도달 또는 수익 일부 보호(트레일링 스톱)' },
  { id: 'time', label: '시간·회차 종료', reasons: ['MAX_ROUNDS', 'TIME_LIMIT'], meaning: '정한 회차·시간을 모두 진행' },
  { id: 'rule', label: '규칙·전략에 의한 종료', reasons: ['LOSING_STREAK_LIMIT', 'WINNING_STREAK_LIMIT', 'STRATEGY_STOP', 'STRATEGY_DECLINED', 'TABLE_LIMIT'], meaning: '연패·연승 제한, 전략 자체 중단, 테이블 한도' },
];
