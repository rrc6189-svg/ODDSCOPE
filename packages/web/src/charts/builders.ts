/**
 * Chart option builders. Every builder takes engine output and returns { option, table }.
 * No builder invents data: inputs are RoundModel / BetAnalysis / SimulationSummary / pool convergence points.
 */
import { TERMINATION_RISK_METRICS } from '@oddscope/content';
import { Rational, type Histogram } from '@oddscope/core';
import { payoutValue, type RoundModel } from '@oddscope/games';
import { CALC_CONFIDENCE_LABELS, TERMINATION_LABELS, TERMINATION_REASONS, type CalcConfidence, type CalcConfidenceInput, type TerminationReason } from '@oddscope/shared';
import type { ComputeResult, RealityMeasure, SimulationSummary } from '@oddscope/simulation';
import { money, num, pct, realityMoney } from '../lib/format';
import { RESERVOIR_LIMIT, resultConfidence } from '../lib/confidence';
import type { UnitLabel } from '../state/settings';
import type { ChartTable } from './ChartCard';
import { INK2, MUTED, SERIES, baseAxis, tooltipBase, type EOption } from './EChart';

export interface Built {
  option: EOption;
  table: ChartTable;
}

const vBar = { borderRadius: [4, 4, 0, 0] };
const hBar = { borderRadius: [0, 4, 4, 0] };
const grid = (o: Partial<Record<'left' | 'right' | 'top' | 'bottom', number>> = {}) => ({ left: 8, right: 16, top: 24, bottom: 8, containLabel: true, ...o });
const compactMoney = (unit: UnitLabel) => (v: number) => money(v, unit, { compact: true });
const htmlText = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

// Reality Lab charts. Formatting and presentation only, including the accessible data tables.
export const realityPercent = (p: number) => {
  if (p > 0 && p < 0.0000005) return `${(p * 100).toExponential(3)}%`;
  if (p < 1 && p >= 0.9999995) return '100% 미만';
  return pct(p, 4);
};
export const realityJackpotHitText = (p: number) => p === 1 ? '100% 미만' : realityPercent(p);
export function realityMeasureText(value: RealityMeasure | null, format: (v: number) => string) {
  if (!value) return '—';
  return value.interval
    ? `${format(value.value)} (95% CI ${format(value.interval.lower)}~${format(value.interval.upper)}, n=${num(value.interval.n)})`
    : format(value.value);
}

type RealitySeries = { name: string; data: (number | null)[]; type: 'line' | 'bar'; color?: string; labels?: string[] };
const axisNumber = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 3 });
const axisProbability = (value: number) => `${axisNumber.format(value * 100)}%`;

function realityChart(
  categories: string[], x: string, y: string, series: RealitySeries[], table: ChartTable,
  format: (v: number) => string, probability = false,
) {
  return {
    option: {
      animation: false,
      grid: grid({ top: 54, bottom: 36, right: 22 }),
      legend: { type: 'scroll', top: 0, left: 4, right: 4, selectedMode: false, textStyle: { color: INK2, fontSize: 11 } },
      tooltip: { ...tooltipBase, trigger: 'axis', valueFormatter: format },
      xAxis: {
        ...baseAxis, type: 'category', data: categories, name: x, nameLocation: 'middle', nameGap: 26,
        splitLine: { show: false }, boundaryGap: true,
      },
      yAxis: {
        ...baseAxis, type: 'value', name: y, nameGap: 10,
        axisLabel: { ...baseAxis.axisLabel, formatter: probability ? axisProbability : (v: number) => axisNumber.format(v) },
        ...(probability && { min: 0, max: 1 }),
      },
      series: series.map(({ color, labels, ...s }, i) => ({
        ...s,
        itemStyle: { color: color ?? SERIES[i % SERIES.length], ...(s.type === 'bar' && vBar) },
        ...(s.type === 'bar'
          ? {
              barMaxWidth: 32,
              ...(labels && {
                markPoint: {
                  symbol: 'circle', symbolSize: 7,
                  itemStyle: { color: color ?? SERIES[i % SERIES.length] },
                  label: { show: true, position: 'top', color: INK2, fontSize: 11, formatter: '{b}' },
                  tooltip: { show: false },
                  data: labels.map((name, index) => ({ name, coord: [index, s.data[index]] })),
                },
              }),
            }
          : { lineStyle: { type: i % 2 === 0 ? 'solid' : 'dashed', width: 2 }, symbolSize: 7, symbol: i % 2 === 0 ? 'circle' : 'diamond' }),
      })),
    },
    table,
  };
}

const won = (value: number) => realityMoney(value);
const roundLabels = (rounds: number[]) => rounds.map((n) => num(n));

type SideAnalysis = Extract<ComputeResult<'side-bet'>, { available: true }>;
type SideHorizon = Extract<SideAnalysis['cumulative'], { available: true }>['horizons'][number];

export function sideCumulativeChart(h: SideHorizon): Built {
  const rows = h.method === 'exact'
    ? h.distribution.map((bin) => ({ profit: bin.profit, p: new Rational(BigInt(bin.weight), BigInt(h.denominator)).toNumber(), ci: '—', n: '—' }))
    : h.distribution.map(({ profit, probability: p }) => ({ profit, p: p.p, ci: `${realityPercent(p.lower)} ~ ${realityPercent(p.upper)}`, n: num(p.n) }));
  return {
    option: {
      animation: false,
      grid: grid({ bottom: 35, top: 46 }),
      legend: { top: 0, textStyle: { color: INK2 } },
      tooltip: { ...tooltipBase, valueFormatter: (v: unknown) => realityPercent(Number(v)) },
      xAxis: { ...baseAxis, type: 'value', name: '누적 손익 (원)', nameLocation: 'middle', nameGap: 27, scale: false },
      yAxis: { ...baseAxis, type: 'value', name: '확률 (%)', min: 0, axisLabel: { ...baseAxis.axisLabel, formatter: axisProbability } },
      series: [{ type: 'scatter', name: '손익별 확률', symbolSize: 7, data: rows.map((r) => [r.profit, r.p]), itemStyle: { color: SERIES[0] },
        markLine: { symbol: 'none', data: [{ xAxis: 0 }], label: { show: false } } }],
    },
    table: {
      head: ['누적 손익 (원)', '확률', '95% 구간', '표본 수'],
      rows: rows.map((r) => [r.profit, realityPercent(r.p), r.ci, r.n]),
    },
  };
}

export function sideRiskChart(result: SideAnalysis): Built {
  const rows = [
    ['사이드', result.side] as const,
    ...(result.comparison.available ? [['메인', result.comparison.main], ['메인 + 사이드', result.comparison.combined]] as const : []),
  ];
  return realityChart(rows.map(([name]) => name), '베팅 구성', '표준편차 (원)', [
    { type: 'bar', name: '한 판 손익 표준편차', data: rows.map(([, risk]) => risk.sd) },
  ], {
    head: ['베팅 구성', '기대손익 (원)', '하우스 엣지', '표준편차 (원)', '손실 확률', '적중 빈도'],
    rows: rows.map(([name, risk]) => [name, num(risk.ev, 4), pct(risk.houseEdge, 4), num(risk.sd, 4),
      realityPercent(risk.pLoss), risk.oneHitIn === null ? '발생 확률 0%' : `약 ${num(risk.oneHitIn, 1)}판에 1번 (${realityPercent(risk.pHit)})`]),
    numericCols: [1, 2, 3, 4],
  }, (v) => num(v, 2));
}

export function shoePositionChart(result: ComputeResult<'shoe-position'>, index: number, label: string): Built {
  const rows = result.rows.map((row) => ({ ...row.outcomes[index]!, position: row.position, reached: row.reached.k }));
  return realityChart(roundLabels(rows.map((r) => r.position)), '슈 내 위치 (판)', '결과 확률 (%)', [
    { type: 'line', name: '새 슈 정확값', data: rows.map((r) => r.freshProbability) },
    { type: 'line', name: label, data: rows.map((r) => r.estimate?.p ?? null) },
  ], {
    head: ['판 위치', '새 슈 확률 (정확값)', '관찰 확률', '95% 구간', '도달 표본 수'],
    rows: rows.map((r) => [r.position, realityPercent(r.freshProbability),
      r.estimate ? realityPercent(r.estimate.p) : '—',
      r.estimate ? `${realityPercent(r.estimate.lower)} ~ ${realityPercent(r.estimate.upper)}` : '—',
      num(r.reached)]),
  }, realityPercent, true);
}

/** Histograms share the engine's bin edges. The display preserves actual distances on the money axis. */
export function moneyHistogram(unit: UnitLabel, series: { name: string; histogram: Histogram }[], opts: {
  axis: string;
  reference?: { name: string; value: number };
  max?: number;
}): Built {
  const { edges } = series[0]!.histogram;
  const indices = series[0]!.histogram.counts.map((_, i) => i).filter((i) => opts.max === undefined || edges[i]! <= opts.max);
  const format = compactMoney(unit);
  const boundary = indices.length ? edges[indices.at(-1)! + 1] : undefined;
  return {
    option: {
      animation: false,
      grid: grid({ top: 48, bottom: 36 }),
      legend: { top: 0, type: 'scroll', textStyle: { color: INK2 } },
      tooltip: { ...tooltipBase, trigger: 'axis' },
      xAxis: { ...baseAxis, type: 'value', scale: opts.max !== undefined, max: opts.max === undefined ? undefined : boundary,
        name: opts.axis, nameLocation: 'middle', nameGap: 29, axisLabel: { ...baseAxis.axisLabel, formatter: format } },
      yAxis: { ...baseAxis, type: 'value', name: '세션 수', min: 0, minInterval: 1 },
      series: [
        ...series.map(({ name, histogram }, j) => ({
          name, type: 'line' as const, step: 'end' as const, symbol: 'none', areaStyle: { opacity: 0.14 },
          itemStyle: { color: SERIES[j] }, lineStyle: { width: 2, type: j === 0 ? 'solid' as const : 'dashed' as const },
          data: [...indices.map((i) => [edges[i]!, histogram.counts[i]!]), ...(boundary === undefined ? [] : [[boundary, 0]])],
          ...(j === 0 && (boundary === undefined || boundary >= 0) ? { markLine: { symbol: 'none', label: { show: false }, data: [{ xAxis: 0 }] } } : {}),
        })),
        ...(opts.reference ? [{
          name: opts.reference.name, type: 'line' as const, data: [], itemStyle: { color: SERIES[2] },
          markLine: { symbol: 'none', label: { show: false }, data: [{ xAxis: opts.reference.value }] },
        }] : []),
      ],
    },
    table: {
      head: [opts.axis, ...series.map((s) => s.name)],
      rows: indices.map((i) => [`${money(edges[i]!, unit)} ~ ${money(edges[i + 1]!, unit)}`, ...series.map((s) => s.histogram.counts[i]!)]),
    },
  };
}
function realityBand(built: ReturnType<typeof realityChart>, name: string, bounds: { lower: number; upper: number }[]) {
  const option = built.option;
  // Stacking across signs fills the interval between the two endpoints even for negative quantiles.
  const lower = {
    type: 'line', name: '띠 하한', stack: 'band', stackStrategy: 'all', symbol: 'none',
    lineStyle: { opacity: 0 }, silent: true, tooltip: { show: false }, z: 1,
    data: bounds.map((b) => b.lower),
  };
  const upper = {
    ...lower, name, areaStyle: { color: SERIES[0], opacity: 0.22 }, itemStyle: { color: SERIES[0] },
    data: bounds.map((b) => b.upper - b.lower),
  };
  return {
    ...built, option: {
      ...option,
      legend: { ...option.legend, data: [...option.series.map((s) => s.name), name] },
      series: [lower, upper, ...option.series],
    },
  };
}

export function realityLongRunCharts(result: ComputeResult<'reality-long-run'>) {
  const rows = result.rows;
  const categories = roundLabels(rows.map((r) => r.rounds));
  const method = (row: (typeof rows)[number]) => row.confidence.methodLabel.ko;
  const splitByMethod = (value: (row: (typeof rows)[number]) => number): RealitySeries[] =>
    [...new Set(rows.map((row) => row.method))].map((key) => ({
      type: 'line', name: method(rows.find((row) => row.method === key)!),
      data: rows.map((row) => row.method === key ? value(row) : null),
    }));
  const chance = realityChart(categories, '회차 (판)', '이익 확률 (%)', splitByMethod((r) => r.positive.value), {
    head: ['회차 (판)', '이익 확률', '95% 신뢰구간', '표본 수', '계산 방법', '기대손익 (원)', '하위 5% (원)', '중앙값 (원)', '상위 경계 95% (원)'],
    rows: rows.map((r) => [
      num(r.rounds), realityPercent(r.positive.value),
      r.positive.interval ? `${realityPercent(r.positive.interval.lower)}~${realityPercent(r.positive.interval.upper)}` : '—',
      r.trials ? num(r.trials) : '—', method(r), won(r.expectedProfit),
      realityMeasureText(r.q05, won), realityMeasureText(r.median, won), realityMeasureText(r.q95, won),
    ]),
  }, realityPercent, true);
  const perRound = (n: number) => num(n, 3);
  const average = realityChart(categories, '회차 (판)', '판당 평균 손익 (원)', [
    ...splitByMethod((r) => r.average.median.value),
    { type: 'line', name: '판당 기대손익', data: rows.map(() => result.expectedPerRound) },
  ], {
    head: ['회차 (판)', '하위 5% (원/판)', '중앙값 (원/판)', '95% 분위수 (원/판)', '기대손익 (원/판)', '계산 방법'],
    rows: rows.map((r) => [
      num(r.rounds), realityMeasureText(r.average.q05, perRound), realityMeasureText(r.average.median, perRound),
      realityMeasureText(r.average.q95, perRound), perRound(result.expectedPerRound), method(r),
    ]),
  }, perRound);
  return {
    chance,
    average: realityBand(average, '5~95% 분위수 띠', rows.map((r) => ({ lower: r.average.q05.value, upper: r.average.q95.value }))),
  };
}

export function realitySurvivorshipChart(result: ComputeResult<'reality-survivorship'>) {
  const labels = ['전체 세션', '이익 세션만'];
  return realityChart(labels, '관찰 집단', '평균 손익 (원)', [
    { type: 'bar', name: '평균 손익', data: [result.allMean.value, result.observedMean?.value ?? null] },
  ], {
    head: ['관찰 집단', '평균 손익 (원)', '손실 확률', '전체 중 관찰 비율'],
    rows: [
      [labels[0]!, realityMeasureText(result.allMean, won), realityMeasureText(result.lossShare, realityPercent), realityMeasureText(result.allShare, realityPercent)],
      [labels[1]!, realityMeasureText(result.observedMean, won), realityMeasureText(result.visibleLossShare, realityPercent), realityMeasureText(result.visibleShare, realityPercent)],
    ],
  }, won);
}

export function realityShoeChart(result: ComputeResult<'reality-independence'>['shoe']) {
  const rows = result.rows;
  const reference = '새 슈 정확값';
  const minimum = '구성별 표본 최솟값';
  const maximum = '구성별 표본 최댓값';
  return realityChart(roundLabels(rows.map((r) => r.position)), '슈 내 위치 (판)', '드래곤 승리 확률 (%)', [
    { type: 'line', name: minimum, data: rows.map((r) => r.conditional?.min ?? null) },
    { type: 'line', name: maximum, data: rows.map((r) => r.conditional?.max ?? null) },
    { type: 'line', name: reference, data: rows.map((r) => r.freshProbability) },
    { type: 'line', name: '구성별 확률 평균', data: rows.map((r) => r.conditional?.mean ?? null) },
    { type: 'line', name: '실제 결과 빈도', data: rows.map((r) => r.estimate?.p ?? null) },
  ], {
    head: ['위치 (판)', reference, minimum, maximum, '구성별 확률 평균', '실제 결과 빈도'],
    rows: rows.map((r) => [
      num(r.position), realityPercent(r.freshProbability),
      r.conditional ? realityPercent(r.conditional.min) : '—', r.conditional ? realityPercent(r.conditional.max) : '—',
      r.conditional ? realityMeasureText({ value: r.conditional.mean, interval: r.conditional }, realityPercent) : '—',
      r.estimate ? realityMeasureText({ value: r.estimate.p, interval: r.estimate }, realityPercent) : '—',
    ]),
  }, realityPercent, true);
}

export function realityMartingaleChart(result: ComputeResult<'reality-martingale'>) {
  const rows = result.distribution;
  const chart = realityChart(rows.map((r) => compactMoney('원')(r.profit)), '세션 손익 (원)', '확률 (%)', [
    { type: 'bar', name: '손익별 확률', data: rows.map((r) => r.probability.value),
      labels: rows.map((r) => `${realityPercent(r.probability.value)}\n${won(r.profit)}`) },
  ], {
    head: ['세션 손익 (원)', '확률'],
    rows: rows.map((r) => [won(r.profit), realityMeasureText(r.probability, realityPercent)]),
  }, realityPercent, true);
  const worst = rows[0];
  const rareLoss = worst && worst.profit < 0 && worst.probability.value <= 0.05
    ? `드문 큰 손실 · 확률 ${realityMeasureText(worst.probability, realityPercent)}, 금액 ${won(worst.profit)}`
    : null;
  return { ...chart, rareLoss };
}

export function realityJackpotCharts(result: ComputeResult<'reality-jackpot'>) {
  const hit = ['한 판 적중', '한 번 이상 적중'];
  const means = ['전체 세션', '적중 세션'];
  return {
    hit: realityChart(hit, '관찰 범위', '적중 확률 (%)', [
      { type: 'bar', name: '적중 확률', data: [result.p, result.atLeastOne],
        labels: [realityPercent(result.p), realityJackpotHitText(result.atLeastOne)] },
    ], {
      head: ['관찰 범위', '회차 (판)', '확률', '순배당', '기준 빈도'],
      rows: [
        [hit[0]!, 1, realityPercent(result.p), `${num(result.payout)}:1`, `약 ${num(result.oneIn)}판에 1번`],
        [hit[1]!, num(result.rounds), realityJackpotHitText(result.atLeastOne), '—', '—'],
      ],
    }, realityPercent, true),
    means: realityChart(means, '관찰 집단', '평균 손익 (원)', [
      { type: 'bar', name: '평균 손익', data: [result.expectation, result.hitMean] },
    ], { head: ['관찰 집단', '평균 손익 (원)'], rows: [[means[0]!, won(result.expectation)], [means[1]!, won(result.hitMean)]] }, won),
  };
}

export function realityOpportunityCharts(result: ComputeResult<'reality-opportunity-cost'>) {
  const amounts = ['그대로 보유', '베팅 후 기대 잔여'];
  const quantiles = ['5%', '50%', '95%'];
  const rows = [result.q05, result.median, result.q95];
  return {
    balance: realityChart(amounts, '지출 선택', '금액 (원)', [
      { type: 'bar', name: '명목 잔여 금액', data: [result.principal, result.expectedRemaining] },
    ], {
      head: ['지출 선택', '명목 잔여 금액 (원)'],
      rows: [[amounts[0]!, won(result.principal)], [amounts[1]!, won(result.expectedRemaining)]],
    }, won),
    loss: realityChart(quantiles, '분위수 (%)', '누적 손실 (원)', [
      { type: 'bar', name: '누적 손실 분위수', data: rows.map((r) => r.value) },
    ], {
      head: ['분위수', '누적 손실 (원)'],
      rows: rows.map((r, i) => [quantiles[i]!, realityMeasureText(r, won)]),
    }, won),
  };
}

// ---------------------------------------------------------------------------------------------
// 1. Outcome / net-payout distribution of one bet (exact)
// ---------------------------------------------------------------------------------------------
export function payoutDistribution(model: RoundModel, betId: string): Built {
  const bet = model.bets.find((b) => b.id === betId)!;
  const byValue = new Map<number, number>();
  for (const o of model.outcomes) {
    const v = payoutValue(bet.payouts[o.id]!);
    byValue.set(v, (byValue.get(v) ?? 0) + o.probability);
  }
  const rows = [...byValue.entries()].sort((a, b) => a[0] - b[0]);
  const label = (v: number) => (v === -1 ? '전액 손실' : v === 0 ? '원금 반환' : v < 0 ? `${+(v * 100).toFixed(2)}%` : `+${+v.toFixed(4)}배`);
  return {
    option: {
      grid: grid({ top: 28 }),
      tooltip: { ...tooltipBase, trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (v: number) => pct(v, 3) },
      xAxis: { ...baseAxis, type: 'category', data: rows.map(([v]) => label(v)), splitLine: { show: false }, name: '베팅 1단위당 순손익', nameLocation: 'middle', nameGap: 28 },
      yAxis: { ...baseAxis, type: 'value', axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => pct(v, 0) } },
      series: [
        {
          type: 'bar',
          name: '확률',
          data: rows.map(([, p]) => p),
          itemStyle: { color: SERIES[0], ...vBar },
          barMaxWidth: 36,
          label: { show: rows.length <= 6, position: 'top', color: INK2, fontSize: 12, formatter: (p: { value: number }) => pct(p.value, 2) },
        },
      ],
    },
    table: {
      head: ['순손익 (1단위당)', '확률'],
      rows: rows.map(([v, p]) => [label(v), pct(p, 4)]),
      numericCols: [1],
    },
  };
}

// ---------------------------------------------------------------------------------------------
// 2. House-edge comparison (exact), ranked horizontal bars
// ---------------------------------------------------------------------------------------------
export function houseEdgeBars(items: { label: string; houseEdge: number; flag?: string }[], name = '하우스 엣지'): Built {
  const rows = [...items].sort((a, b) => b.houseEdge - a.houseEdge);
  return {
    option: {
      grid: grid({ right: 56 }),
      tooltip: { ...tooltipBase, trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (v: number) => pct(v, 3) },
      xAxis: { ...baseAxis, type: 'value', axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => pct(v, 0) } },
      yAxis: { ...baseAxis, type: 'category', data: rows.map((r) => r.label), splitLine: { show: false }, axisLabel: { ...baseAxis.axisLabel, fontFamily: 'Fira Sans, Pretendard Variable, sans-serif', color: INK2, width: 170, overflow: 'truncate' } },
      series: [
        {
          type: 'bar',
          name,
          data: rows.map((r) => r.houseEdge),
          itemStyle: { color: SERIES[0], ...hBar },
          barMaxWidth: 16,
          label: { show: true, position: 'right', color: INK2, fontSize: 12, fontFamily: 'Fira Code, monospace', formatter: (p: { value: number }) => pct(p.value, 2) },
        },
      ],
    },
    table: { head: ['항목', name, '비고'], rows: rows.map((r) => [r.label, pct(r.houseEdge, 4), r.flag ?? '']), numericCols: [1] },
  };
}

// ---------------------------------------------------------------------------------------------
// 3. Expected profit comparison with confidence intervals (strategies)
// ---------------------------------------------------------------------------------------------
export interface CompareEntry {
  label: string;
  mean: number;
  lower: number;
  upper: number;
  exact: boolean;
  confidence: CalcConfidence;
  pTarget: number;
  pStop: number;
  cvar: number;
  wagered: number;
  /** Session profit SD, mean max drawdown, P(bankrupt ∪ insufficient funds). */
  sd?: number;
  drawdown?: number;
  pRuin?: number;
}

export function evComparison(entries: CompareEntry[], unit: UnitLabel): Built {
  const rows = entries;
  const fmt = compactMoney(unit);
  return {
    option: {
      grid: grid({ right: 24 }),
      tooltip: {
        ...tooltipBase,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (ps: { dataIndex: number }[]) => {
          const e = rows[ps[0]!.dataIndex]!;
          return `<b>${htmlText(e.label)}</b><br/>기대손익 ${money(e.mean, unit, { signed: true })} (${CALC_CONFIDENCE_LABELS[e.confidence].ko})${e.exact ? '' : `<br/>95% CI ${money(e.lower, unit, { signed: true })} ~ ${money(e.upper, unit, { signed: true })}`}<br/>목표 도달 ${pct(e.pTarget)} · ${TERMINATION_RISK_METRICS.lossLimit.label} ${pct(e.pStop)} · ${TERMINATION_RISK_METRICS.fundsExhausted.label} ${pct(e.pRuin ?? NaN)}<br/>CVaR 5% ${money(e.cvar, unit, { signed: true })}`;
        },
      },
      xAxis: { ...baseAxis, type: 'value', axisLabel: { ...baseAxis.axisLabel, formatter: fmt } },
      yAxis: { ...baseAxis, type: 'category', data: rows.map((r) => r.label), inverse: true, splitLine: { show: false }, axisLabel: { ...baseAxis.axisLabel, fontFamily: 'Fira Sans, Pretendard Variable, sans-serif', color: INK2, width: 120, overflow: 'truncate' } },
      series: [
        {
          type: 'bar',
          name: '기대손익',
          data: rows.map((r) => r.mean),
          itemStyle: { color: SERIES[0], borderRadius: 4 },
          barMaxWidth: 14,
        },
        {
          type: 'custom',
          name: '95% 신뢰구간',
          data: rows.map((r, i) => [i, r.lower, r.upper]),
          renderItem: (_params: unknown, api: { value: (i: number) => number; coord: (p: [number, number]) => [number, number]; size: (p: [number, number]) => [number, number] }) => {
            const i = api.value(0);
            const lo = api.coord([api.value(1), i]);
            const hi = api.coord([api.value(2), i]);
            const h = api.size([0, 1])[1] * 0.3;
            const style = { stroke: INK2, lineWidth: 1.5 };
            return {
              type: 'group',
              children: [
                { type: 'line', shape: { x1: lo[0], y1: lo[1], x2: hi[0], y2: hi[1] }, style },
                { type: 'line', shape: { x1: lo[0], y1: lo[1] - h / 2, x2: lo[0], y2: lo[1] + h / 2 }, style },
                { type: 'line', shape: { x1: hi[0], y1: hi[1] - h / 2, x2: hi[0], y2: hi[1] + h / 2 }, style },
              ],
            };
          },
          encode: { x: [1, 2], y: 0 },
          z: 3,
        },
      ],
    },
    table: {
      head: ['전략', '기대손익', '95% CI', '계산 유형', '목표 도달', TERMINATION_RISK_METRICS.lossLimit.label, TERMINATION_RISK_METRICS.fundsExhausted.label, 'CVaR 5%', '평균 누적 베팅'],
      rows: rows.map((r) => [
        r.label,
        money(r.mean, unit, { signed: true }),
        r.exact ? '—' : `${money(r.lower, unit, { signed: true })} ~ ${money(r.upper, unit, { signed: true })}`,
        CALC_CONFIDENCE_LABELS[r.confidence].ko,
        pct(r.pTarget),
        pct(r.pStop),
        pct(r.pRuin ?? NaN),
        money(r.cvar, unit, { signed: true }),
        money(r.wagered, unit),
      ]),
      numericCols: [1, 4, 5, 6, 7, 8],
    },
  };
}

// ---------------------------------------------------------------------------------------------
// 4. Bankroll sample paths (A)
// ---------------------------------------------------------------------------------------------
export function samplePaths(s: SimulationSummary, unit: UnitLabel): Built {
  const paths = s.samplePaths.slice(0, 30);
  const fmt = compactMoney(unit);
  return {
    option: {
      grid: grid({ top: 44, bottom: 32 }),
      legend: { top: 0, type: 'scroll', textStyle: { color: INK2 } },
      tooltip: { ...tooltipBase, trigger: 'item', formatter: (p: { seriesName: string; value: [number, number] }) => `${p.seriesName}<br/>${p.value[0]}회차 · ${money(p.value[1], unit)}` },
      xAxis: { ...baseAxis, type: 'value', name: '회차', nameLocation: 'middle', nameGap: 26, splitLine: { show: false } },
      yAxis: { ...baseAxis, type: 'value', name: '누적 손익', axisLabel: { ...baseAxis.axisLabel, formatter: fmt } },
      series: paths.map((p, i) => ({
        type: 'line',
        name: `세션 #${p.sessionIndex + 1}`,
        data: p.rounds.map((r, j) => [r, p.bankrolls[j]! - s.initialBankroll]),
        showSymbol: false,
        lineStyle: { width: 1.25, color: SERIES[0], opacity: 0.55 },
        emphasis: { focus: 'series', lineStyle: { width: 2.5, opacity: 1, color: SERIES[1] } },
        z: i,
        ...(i === 0 ? { markLine: { silent: true, symbol: 'none', lineStyle: { color: MUTED, width: 1, type: 'solid' }, label: { show: false }, data: [{ yAxis: 0 }] } } : {}),
      })),
    },
    table: {
      head: ['세션', '회차 수', '최종 누적 손익', '최저 누적 손익'],
      rows: paths.map((p) => [`#${p.sessionIndex + 1}`, p.rounds.at(-1) ?? 0, money(p.bankrolls.at(-1)! - s.initialBankroll, unit), money(Math.min(...p.bankrolls) - s.initialBankroll, unit)]),
      numericCols: [1, 2, 3],
    },
  };
}

// ---------------------------------------------------------------------------------------------
// 5. Final profit histogram (F)
// ---------------------------------------------------------------------------------------------
export function finalHistogram(s: SimulationSummary, unit: UnitLabel): Built {
  return moneyHistogram(unit, [{ name: '세션 수', histogram: s.profit.histogram }], { axis: '최종 순손익' });
}

// ---------------------------------------------------------------------------------------------
// 6. Quantile fan chart (bankroll percentiles over rounds)
// ---------------------------------------------------------------------------------------------
export function fanChart(s: SimulationSummary, unit: UnitLabel): Built | null {
  const b = s.bands;
  if (!b) return null;
  const fmt = compactMoney(unit);
  const profit = (value: number) => value - s.initialBankroll;
  const band = (lo: number[], hi: number[], name: string, opacity: number) => [
    { type: 'line', name, data: b.rounds.map((r, i) => [r, profit(lo[i]!)]), stack: name, stackStrategy: 'all', lineStyle: { opacity: 0 }, showSymbol: false, silent: true, tooltip: { show: false } },
    { type: 'line', name, data: b.rounds.map((r, i) => [r, hi[i]! - lo[i]!]), stack: name, stackStrategy: 'all', lineStyle: { opacity: 0 }, showSymbol: false, areaStyle: { color: SERIES[0], opacity }, silent: true, tooltip: { show: false } },
  ];
  return {
    option: {
      grid: grid({ top: 36 }),
      legend: { top: 0, left: 0, textStyle: { color: INK2, fontSize: 12 }, itemWidth: 14, itemHeight: 8, data: ['5–95% 구간', '25–75% 구간', '중앙값', '평균'] },
      tooltip: {
        ...tooltipBase,
        trigger: 'axis',
        formatter: (ps: { dataIndex: number }[]) => {
          const i = ps[0]!.dataIndex;
          return `${b.rounds[i]}회차<br/>95%: ${money(profit(b.p95[i]!), unit)}<br/>75%: ${money(profit(b.p75[i]!), unit)}<br/>중앙값: ${money(profit(b.p50[i]!), unit)}<br/>25%: ${money(profit(b.p25[i]!), unit)}<br/>5%: ${money(profit(b.p05[i]!), unit)}<br/>평균: ${money(profit(b.mean[i]!), unit)}`;
        },
      },
      xAxis: { ...baseAxis, type: 'value', name: '회차', nameLocation: 'middle', nameGap: 26, splitLine: { show: false }, max: 'dataMax' },
      yAxis: { ...baseAxis, type: 'value', name: '누적 손익', axisLabel: { ...baseAxis.axisLabel, formatter: fmt } },
      series: [
        ...band(b.p05, b.p95, '5–95% 구간', 0.18),
        ...band(b.p25, b.p75, '25–75% 구간', 0.32),
        { type: 'line', name: '중앙값', data: b.rounds.map((r, i) => [r, profit(b.p50[i]!)]), showSymbol: false, lineStyle: { width: 2, color: SERIES[0] }, itemStyle: { color: SERIES[0] },
          markLine: { symbol: 'none', label: { show: false }, data: [{ yAxis: 0 }] } },
        { type: 'line', name: '평균', data: b.rounds.map((r, i) => [r, profit(b.mean[i]!)]), showSymbol: false, lineStyle: { width: 2, color: SERIES[1] }, itemStyle: { color: SERIES[1] } },
      ],
    },
    table: {
      head: ['회차', '5%', '25%', '중앙값', '75%', '95%', '평균'],
      rows: b.rounds.map((r, i) => [r, ...[b.p05, b.p25, b.p50, b.p75, b.p95, b.mean].map((values) => money(profit(values[i]!), unit))]),
      numericCols: [0, 1, 2, 3, 4, 5, 6],
    },
  };
}

// ---------------------------------------------------------------------------------------------
// 7. Loss exceedance curve (E)
// ---------------------------------------------------------------------------------------------
export function lossExceedance(s: SimulationSummary, unit: UnitLabel): Built {
  const d = s.distributions.lossExceedance;
  const fmt = compactMoney(unit);
  return {
    option: {
      grid: grid({ top: 16 }),
      tooltip: { ...tooltipBase, trigger: 'axis', formatter: (ps: { value: [number, number] }[]) => `${money(ps[0]!.value[0], unit)} 이상 손실<br/>확률 ${pct(ps[0]!.value[1], 2)}` },
      xAxis: { ...baseAxis, type: 'value', name: '손실 금액 (이상)', nameLocation: 'middle', nameGap: 26, axisLabel: { ...baseAxis.axisLabel, formatter: fmt } },
      yAxis: { ...baseAxis, type: 'value', max: 1, axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => pct(v, 0) } },
      series: [{ type: 'line', name: 'P(손실 ≥ x)', step: 'end', data: d.loss.map((x, i) => [x, d.p[i]]), showSymbol: false, lineStyle: { width: 2, color: SERIES[0] }, areaStyle: { color: SERIES[0], opacity: 0.12 } }],
    },
    table: { head: ['손실 금액 이상', '확률'], rows: d.loss.filter((_, i) => i % 5 === 0).map((x, k) => [money(x, unit), pct(d.p[k * 5]!, 2)]), numericCols: [0, 1] },
  };
}

// ---------------------------------------------------------------------------------------------
// 8. Termination reasons (ranked bars, with CI in table)
// ---------------------------------------------------------------------------------------------
export function terminationBars(s: SimulationSummary, exactReasons?: Record<string, number> | null): Built {
  const rows = (TERMINATION_REASONS as readonly TerminationReason[])
    .map((r) => ({ r, e: s.reasons[r], exact: exactReasons?.[r] }))
    .filter((x) => x.e.k > 0 || (x.exact ?? 0) > 0)
    .sort((a, b) => (b.exact ?? b.e.p) - (a.exact ?? a.e.p));
  return {
    option: {
      grid: grid({ right: 56 }),
      tooltip: {
        ...tooltipBase,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (ps: { dataIndex: number }[]) => {
          const x = rows[ps[0]!.dataIndex]!;
          return `<b>${TERMINATION_LABELS[x.r].ko}</b><br/>${x.exact !== undefined ? `DP ${pct(x.exact, 2)}<br/>` : ''}몬테카를로 ${x.e.display} (95% CI ${pct(x.e.lower, 2)}–${pct(x.e.upper, 2)}, n=${s.meta.sessions.toLocaleString()})`;
        },
      },
      xAxis: { ...baseAxis, type: 'value', max: 1, axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => pct(v, 0) } },
      yAxis: { ...baseAxis, type: 'category', inverse: true, data: rows.map((x) => TERMINATION_LABELS[x.r].ko), splitLine: { show: false }, axisLabel: { ...baseAxis.axisLabel, fontFamily: 'Fira Sans, Pretendard Variable, sans-serif', color: INK2, width: 140, overflow: 'truncate' } },
      series: [
        {
          type: 'bar',
          name: '비율',
          data: rows.map((x) => x.exact ?? x.e.p),
          itemStyle: { color: SERIES[0], ...hBar },
          barMaxWidth: 16,
          label: { show: true, position: 'right', color: INK2, fontSize: 12, fontFamily: 'Fira Code, monospace', formatter: (p: { value: number }) => pct(p.value) },
        },
      ],
    },
    table: {
      head: ['종료 사유', 'DP', '몬테카를로', '95% CI', '관찰 수'],
      rows: rows.map((x) => [TERMINATION_LABELS[x.r].ko, x.exact !== undefined ? pct(x.exact, 3) : '—', x.e.display, `${pct(x.e.lower, 2)} – ${pct(x.e.upper, 2)}`, x.e.k]),
      numericCols: [1, 2, 4],
    },
  };
}

// ---------------------------------------------------------------------------------------------
// 9. Longest losing streak distribution (G)
// ---------------------------------------------------------------------------------------------
export function streakBars(s: SimulationSummary): Built | null {
  const d = s.distributions.losingStreak;
  if (!d) return null;
  const n = s.meta.sessions;
  const last = d.length.length - 1;
  const lab = (i: number) => (i === last && i >= 40 ? `${i}+` : String(i));
  return {
    option: {
      grid: grid({ top: 16 }),
      tooltip: { ...tooltipBase, trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: (ps: { dataIndex: number; value: number }[]) => `최장 연패 ${lab(ps[0]!.dataIndex)}회<br/>${pct(ps[0]!.value, 2)} (${d.count[ps[0]!.dataIndex]}세션)` },
      xAxis: { ...baseAxis, type: 'category', data: d.length.map((_, i) => lab(i)), name: '세션 중 최장 연패', nameLocation: 'middle', nameGap: 26, splitLine: { show: false } },
      yAxis: { ...baseAxis, type: 'value', axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => pct(v, 0) } },
      series: [{ type: 'bar', name: '세션 비율', data: d.count.map((c) => c / n), itemStyle: { color: SERIES[0], ...vBar }, barCategoryGap: '20%' }],
    },
    table: { head: ['최장 연패', '세션 수', '비율'], rows: d.count.map((c, i) => [lab(i), c, pct(c / n, 2)]), numericCols: [1, 2] },
  };
}

// ---------------------------------------------------------------------------------------------
// 10. Survival curve (C) — P(still playing after r rounds)
// ---------------------------------------------------------------------------------------------
export function survivalCurve(s: SimulationSummary): Built | null {
  const d = s.distributions.survival;
  if (!d) return null;
  const interval = (value: NonNullable<typeof d.intervals>[number] | undefined) =>
    value ? `${pct(value.lower, 2)} ~ ${pct(value.upper, 2)}` : '—';
  return {
    option: {
      grid: grid({ top: 46, bottom: 35 }),
      legend: { type: 'scroll', top: 0, textStyle: { color: INK2 } },
      tooltip: { ...tooltipBase, trigger: 'axis', valueFormatter: (v: unknown) => pct(Number(v), 2) },
      xAxis: { ...baseAxis, type: 'value', name: '회차', nameLocation: 'middle', nameGap: 26, splitLine: { show: false }, max: 'dataMax' },
      yAxis: { ...baseAxis, type: 'value', max: 1, min: 0, axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => pct(v, 0) } },
      series: [
        { type: 'line', name: '해당 회차에 도달', step: 'end', data: d.rounds.map((r, i) => [r, d.p[i]]), showSymbol: false, lineStyle: { width: 2, color: SERIES[0] } },
        ...(d.depletion ? [{ type: 'line', name: '누적 자금 고갈', step: 'end', data: d.rounds.map((r, i) => [r, d.depletion![i]]),
          showSymbol: false, lineStyle: { width: 2, color: SERIES[1], type: 'dashed' } }] : []),
      ],
    },
    table: {
      head: ['회차', '해당 회차에 도달', '95% 구간', ...(d.depletion ? ['누적 자금 고갈', '95% 구간'] : [])],
      rows: d.rounds.map((r, i) => [r, pct(d.p[i]!, 2), interval(d.intervals?.[i]),
        ...(d.depletion ? [pct(d.depletion[i]!, 2), interval(d.depletionIntervals?.[i])] : [])]),
    },
  };
}

// ---------------------------------------------------------------------------------------------
// 11. Convergence of the mean (progressive results)
// ---------------------------------------------------------------------------------------------
export function convergence(estimates: { sessions: number; mean: number; lower: number; upper: number }[], unit: UnitLabel, exactMean: number | null): Built {
  const points = estimates.map((p) => ({ sessions: p.sessions, mean: p.mean * p.sessions, lower: p.lower * p.sessions, upper: p.upper * p.sessions }));
  const theory = '이론 (세션 수 × EV)';
  const fmt = compactMoney(unit);
  const series: unknown[] = [
    { type: 'line', name: 'CI 하한', data: points.map((p) => [p.sessions, p.lower]), stack: 'ci', stackStrategy: 'all', lineStyle: { opacity: 0 }, showSymbol: false, silent: true },
    { type: 'line', name: '95% 신뢰구간', data: points.map((p) => [p.sessions, p.upper - p.lower]), stack: 'ci', stackStrategy: 'all', lineStyle: { opacity: 0 }, showSymbol: false, areaStyle: { color: SERIES[0], opacity: 0.22 }, itemStyle: { color: SERIES[0] } },
    {
      type: 'line',
      name: '누적 손익',
      data: points.map((p) => [p.sessions, p.mean]),
      showSymbol: points.length < 30,
      symbolSize: 6,
      lineStyle: { width: 2, color: SERIES[0] },
      itemStyle: { color: SERIES[0] },
      markLine: { silent: true, symbol: 'none', label: { show: false }, data: [{ yAxis: 0 }] },
    },
    ...(exactMean === null ? [] : [{ type: 'line', name: theory, data: points.map((p) => [p.sessions, exactMean * p.sessions]),
      showSymbol: true, lineStyle: { width: 2, color: SERIES[1], type: 'dashed' }, itemStyle: { color: SERIES[1] } }]),
  ];
  return {
    option: {
      grid: grid({ top: 36 }),
      legend: { top: 0, left: 0, type: 'scroll', textStyle: { color: INK2, fontSize: 12 }, data: ['누적 손익', '95% 신뢰구간', ...(exactMean !== null ? [theory] : [])] },
      tooltip: {
        ...tooltipBase,
        trigger: 'axis',
        formatter: (ps: { dataIndex: number }[]) => {
          const p = points[ps[0]!.dataIndex]!;
          return `${p.sessions.toLocaleString()}세션<br/>누적 ${money(p.mean, unit, { signed: true })}<br/>95% CI ${money(p.lower, unit, { signed: true })} ~ ${money(p.upper, unit, { signed: true })}`;
        },
      },
      xAxis: { ...baseAxis, type: 'value', name: '완료 세션 수', nameLocation: 'middle', nameGap: 26, splitLine: { show: false }, axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => v.toLocaleString() } },
      yAxis: { ...baseAxis, type: 'value', name: '누적 손익', axisLabel: { ...baseAxis.axisLabel, formatter: fmt } },
      series,
    },
    table: {
      head: ['완료 세션', '세션당 평균 손익', '누적 손익', '95% CI 하한', '95% CI 상한', theory],
      rows: points.map((p, i) => [num(p.sessions), money(estimates[i]!.mean, unit, { signed: true }),
        money(p.mean, unit, { signed: true }), money(p.lower, unit, { signed: true }), money(p.upper, unit, { signed: true }),
        exactMean === null ? '—' : money(p.sessions * exactMean, unit, { signed: true })]),
      numericCols: [0, 1, 2, 3, 4, 5],
    },
  };
}

// =============================================================================================
// PHASE 3 builders: H (risk radar), I (session replay), J (sensitivity), strategy rule graph,
// learning experiments. Inputs are engine outputs only.
// =============================================================================================

const LINE_TYPES = ['solid', 'dashed', 'dotted'] as const;
const SYMBOLS = ['circle', 'rect', 'triangle', 'diamond', 'roundRect'] as const;

/** Axes of graph H. Each axis is "larger = more risk"; raw values are always shown in the table. */
export const RADAR_AXES = [
  { key: 'loss', name: '기대손실', unit: 'money' },
  { key: 'sd', name: '변동성 (표준편차)', unit: 'money' },
  { key: 'drawdown', name: '평균 최대 낙폭', unit: 'money' },
  { key: 'tail', name: '꼬리 위험 (−CVaR 5%)', unit: 'money' },
  { key: 'ruin', name: `${TERMINATION_RISK_METRICS.fundsExhausted.label} 확률`, unit: 'prob' },
] as const;

export function radarRaw(e: CompareEntry): number[] {
  return [Math.max(0, -e.mean), e.sd ?? 0, e.drawdown ?? 0, Math.max(0, -e.cvar), e.pRuin ?? 0];
}

/**
 * Graph H — risk-profile radar. Normalisation (disclosed on screen): each axis is divided by the largest value of
 * that axis among the compared entries, so 1 = "largest among these", 0 = none. No composite score is formed and no
 * entry is ranked or recommended.
 */
export function riskRadar(entries: CompareEntry[], unit: UnitLabel): Built {
  const shown = entries;
  const raw = shown.map(radarRaw);
  const max = RADAR_AXES.map((_, j) => Math.max(0, ...raw.map((r) => r[j]!)));
  const norm = raw.map((r) => r.map((v, j) => (max[j]! > 0 ? v / max[j]! : 0)));
  const fmt = (v: number, j: number) => (RADAR_AXES[j]!.unit === 'prob' ? pct(v, 1) : money(v, unit, { compact: true }));
  return {
    option: {
      legend: { top: 0, left: 0, type: 'scroll', textStyle: { color: INK2, fontSize: 12 }, data: shown.map((e) => e.label) },
      tooltip: {
        ...tooltipBase,
        trigger: 'item',
        formatter: (p: { dataIndex: number; seriesIndex: number; name: string }) => {
          const i = p.dataIndex;
          if (!shown[i]) return '';
          return `<b>${htmlText(p.name)}</b><br/>${RADAR_AXES.map((a, j) => `${a.name}: ${fmt(raw[i]![j]!, j)} (정규화 ${norm[i]![j]!.toFixed(2)})`).join('<br/>')}`;
        },
      },
      radar: {
        center: ['50%', '56%'],
        radius: '62%',
        indicator: RADAR_AXES.map((a) => ({ name: a.name, max: 1, min: 0 })),
        axisName: { color: INK2, fontSize: 12 },
        splitLine: { lineStyle: { color: '#24324d' } },
        splitArea: { show: false },
        axisLine: { lineStyle: { color: '#34466a' } },
      },
      series: [
        {
          type: 'radar',
          data: shown.map((e, i) => ({
            name: e.label,
            value: norm[i],
            symbol: SYMBOLS[i % SYMBOLS.length],
            symbolSize: 6,
            lineStyle: { color: SERIES[i % SERIES.length], width: 2, type: LINE_TYPES[i % LINE_TYPES.length] },
            itemStyle: { color: SERIES[i % SERIES.length] },
            areaStyle: { color: SERIES[i % SERIES.length], opacity: 0.06 },
          })),
        },
      ],
    },
    table: {
      head: ['전략', ...RADAR_AXES.map((a) => `${a.name} (원본)`), ...RADAR_AXES.map((a) => `${a.name} (정규화)`)],
      rows: shown.map((e, i) => [e.label, ...raw[i]!.map((v, j) => fmt(v, j)), ...norm[i]!.map((v) => v.toFixed(3))]),
      numericCols: Array.from({ length: RADAR_AXES.length * 2 }, (_, j) => j + 1),
    },
  };
}

export interface ReplayData {
  sessionIndex: number;
  initialBankroll: number;
  reason: string;
  endRound: number;
  rounds: { round: number; stake: number; outcomeId: string; profit: number; bankroll: number; cumulativeProfit: number; drawdown: number; maxDrawdownSoFar: number }[];
}

/**
 * Graph I — replay of one already-simulated session. `upTo` reveals rounds 1..upTo; the axes always span the whole
 * session so nothing rescales while playing.
 */
export function replayChart(r: ReplayData, upTo: number, unit: UnitLabel, reasonLabel: string): Built {
  const fmt = compactMoney(unit);
  const shown = r.rounds.slice(0, Math.max(0, Math.min(upTo, r.rounds.length)));
  const all = r.rounds;
  const lo = Math.min(0, ...all.map((x) => Math.min(x.cumulativeProfit, -x.drawdown)));
  const hi = Math.max(0, ...all.map((x) => x.cumulativeProfit));
  const ended = upTo >= r.rounds.length;
  const cur = shown[shown.length - 1];
  return {
    option: {
      grid: grid({ top: 36, bottom: 24 }),
      legend: { top: 0, left: 0, textStyle: { color: INK2, fontSize: 12 }, data: ['누적 손익', '고점 대비 하락', '최대 낙폭(지금까지)'] },
      tooltip: {
        ...tooltipBase,
        trigger: 'axis',
        formatter: (ps: { dataIndex: number }[]) => {
          const x = shown[ps[0]!.dataIndex];
          if (!x) return '';
          return `${x.round}회차 · 베팅 ${money(x.stake, unit)} · 결과 ${x.outcomeId}<br/>이번 회차 ${money(x.profit, unit, { signed: true })}<br/>누적 손익 ${money(x.cumulativeProfit, unit, { signed: true })}<br/>고점 대비 ${money(-x.drawdown, unit, { signed: true })} · 최대 낙폭 ${money(x.maxDrawdownSoFar, unit)}`;
        },
      },
      xAxis: { ...baseAxis, type: 'value', min: 0, max: Math.max(1, r.endRound), name: '회차', nameLocation: 'middle', nameGap: 24, splitLine: { show: false } },
      yAxis: { ...baseAxis, type: 'value', min: lo, max: hi === lo ? lo + 1 : hi, axisLabel: { ...baseAxis.axisLabel, formatter: fmt } },
      series: [
        {
          type: 'line',
          name: '누적 손익',
          data: [[0, 0], ...shown.map((x) => [x.round, x.cumulativeProfit])],
          showSymbol: false,
          lineStyle: { width: 2, color: SERIES[0] },
          itemStyle: { color: SERIES[0] },
          markLine: {
            silent: true,
            symbol: 'none',
            label: { color: INK2, fontSize: 12, formatter: '0' },
            lineStyle: { color: MUTED, type: 'dashed', width: 1 },
            data: [{ yAxis: 0 }],
          },
          ...(ended && cur
            ? { markPoint: { symbol: 'pin', symbolSize: 34, itemStyle: { color: SERIES[1] }, label: { color: '#0b1220', fontSize: 11, formatter: '종료' }, data: [{ coord: [cur.round, cur.cumulativeProfit], name: reasonLabel }] } }
            : {}),
        },
        {
          type: 'line',
          name: '고점 대비 하락',
          data: [[0, 0], ...shown.map((x) => [x.round, -x.drawdown])],
          showSymbol: false,
          lineStyle: { width: 1, color: SERIES[1], opacity: 0.8 },
          areaStyle: { color: SERIES[1], opacity: 0.18 },
          itemStyle: { color: SERIES[1] },
        },
        {
          type: 'line',
          name: '최대 낙폭(지금까지)',
          data: [[0, 0], ...shown.map((x) => [x.round, -x.maxDrawdownSoFar])],
          showSymbol: false,
          lineStyle: { width: 1.5, color: SERIES[3], type: 'dashed' },
          itemStyle: { color: SERIES[3] },
        },
      ],
    },
    table: {
      head: ['회차', '베팅액', '결과', '회차 손익', '누적 손익', '고점 대비', '최대 낙폭'],
      rows: shown.map((x) => [x.round, money(x.stake, unit), x.outcomeId, money(x.profit, unit, { signed: true }), money(x.cumulativeProfit, unit, { signed: true }), money(-x.drawdown, unit, { signed: true }), money(x.maxDrawdownSoFar, unit)]),
      numericCols: [0, 1, 3, 4, 5, 6],
    },
  };
}

export interface SensitivityRow {
  x: number;
  method: 'exact' | 'monte-carlo';
  expectedProfit: number;
  expectedProfitLower: number;
  expectedProfitUpper: number;
  pRuin: number;
  pRuinLower: number;
  pRuinUpper: number;
  pStop: number;
  pStopLower: number;
  pStopUpper: number;
  pTarget: number;
  pTargetLower: number;
  pTargetUpper: number;
  q05: number;
  reservoir: boolean;
  sessions: number | null;
}

function bandSeries(name: string, color: string, pts: { x: number; lo: number; hi: number }[], stack: string) {
  return [
    { type: 'line', name: `${name} 하한`, data: pts.map((p) => [p.x, p.lo]), stack, stackStrategy: 'all', lineStyle: { opacity: 0 }, showSymbol: false, silent: true, tooltip: { show: false } },
    { type: 'line', name: `${name} 95% 구간`, data: pts.map((p) => [p.x, p.hi - p.lo]), stack, stackStrategy: 'all', lineStyle: { opacity: 0 }, showSymbol: false, silent: true, areaStyle: { color, opacity: 0.18 }, tooltip: { show: false } },
  ];
}

/**
 * Graph J — risk sensitivity to ONE input. Exact points are filled circles, Monte Carlo points hollow with a 95% band.
 * Two panels (money / probability) instead of a dual axis. No point is marked as "best".
 */
export function sensitivityCharts(rows: SensitivityRow[], current: number, paramLabel: string, fmtX: (v: number) => string, unit: UnitLabel, source: Pick<CalcConfidenceInput, 'data' | 'registryStatus'>): { money: Built; prob: Built } {
  const pts = [...rows].sort((a, b) => a.x - b.x);
  const sym = (r: SensitivityRow) => (r.method === 'exact' ? 'circle' : 'emptyCircle');
  const cur = { silent: true, symbol: 'none', lineStyle: { color: INK2, type: 'dashed', width: 1 }, label: { color: INK2, fontSize: 12, formatter: '현재 값' }, data: [{ xAxis: current }] };
  const xAxis = { ...baseAxis, type: 'value', scale: true, name: paramLabel, nameLocation: 'middle', nameGap: 26, splitLine: { show: false }, axisLabel: { ...baseAxis.axisLabel, formatter: fmtX } };
  const series = [
    { name: TERMINATION_RISK_METRICS.fundsExhausted.label, color: SERIES[1], value: (r: SensitivityRow) => r.pRuin, lo: (r: SensitivityRow) => r.pRuinLower, hi: (r: SensitivityRow) => r.pRuinUpper },
    { name: TERMINATION_RISK_METRICS.lossLimit.label, color: SERIES[3], value: (r: SensitivityRow) => r.pStop, lo: (r: SensitivityRow) => r.pStopLower, hi: (r: SensitivityRow) => r.pStopUpper },
    { name: '목표 도달', color: SERIES[2], value: (r: SensitivityRow) => r.pTarget, lo: (r: SensitivityRow) => r.pTargetLower, hi: (r: SensitivityRow) => r.pTargetUpper },
  ];
  const tableRows = pts.map((r) => [
    fmtX(r.x),
    CALC_CONFIDENCE_LABELS[resultConfidence(source, r.method).level].ko + (r.sessions === null ? '' : ` (n=${r.sessions.toLocaleString()})`),
    money(r.expectedProfit, unit, { signed: true }),
    r.method === 'exact' ? '—' : `${money(r.expectedProfitLower, unit, { signed: true })} ~ ${money(r.expectedProfitUpper, unit, { signed: true })}`,
    money(r.q05, unit, { signed: true }) + (r.reservoir ? ` (${CALC_CONFIDENCE_LABELS[resultConfidence(source, r.method, [RESERVOIR_LIMIT]).level].ko})` : ''),
    ...series.map(({ value, lo, hi }) => pct(value(r), 2) + (r.sessions === null ? '' : ` (95% ${pct(lo(r), 2)} ~ ${pct(hi(r), 2)})`)),
  ]);
  const table: ChartTable = { head: [paramLabel, '계산 유형', '기대손익', '95% 구간', '하위 5%', ...series.map((item) => item.name)], rows: tableRows, numericCols: [2, 3, 4, 5, 6, 7] };
  const moneyOpt: EOption = {
    grid: grid({ top: 36, bottom: 28 }),
    legend: { top: 0, left: 0, textStyle: { color: INK2, fontSize: 12 }, data: ['기대손익', '기대손익 95% 구간', '하위 5% 결과'] },
    tooltip: { ...tooltipBase, trigger: 'axis', valueFormatter: (v: number) => money(v, unit, { signed: true }) },
    xAxis,
    yAxis: { ...baseAxis, type: 'value', scale: true, axisLabel: { ...baseAxis.axisLabel, formatter: compactMoney(unit) } },
    series: [
      ...bandSeries('기대손익', SERIES[0], pts.map((r) => ({ x: r.x, lo: r.expectedProfitLower, hi: r.expectedProfitUpper })), 'ev'),
      { type: 'line', name: '기대손익', data: pts.map((r) => ({ value: [r.x, r.expectedProfit], symbol: sym(r) })), symbolSize: 8, lineStyle: { width: 2, color: SERIES[0] }, itemStyle: { color: SERIES[0] }, markLine: cur },
      { type: 'line', name: '하위 5% 결과', data: pts.map((r) => ({ value: [r.x, r.q05], symbol: sym(r) })), symbolSize: 7, lineStyle: { width: 1.5, color: SERIES[3], type: 'dashed' }, itemStyle: { color: SERIES[3] } },
    ],
  };
  const probOpt: EOption = {
    grid: grid({ top: 36, bottom: 28 }),
    legend: { top: 0, left: 0, textStyle: { color: INK2, fontSize: 12 }, data: series.map((item) => item.name) },
    tooltip: { ...tooltipBase, trigger: 'axis', valueFormatter: (v: number) => pct(v, 2) },
    xAxis,
    yAxis: { ...baseAxis, type: 'value', min: 0, max: 1, axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => pct(v, 0) } },
    series: series.flatMap(({ name, color, value, lo, hi }, i) => [
      ...bandSeries(name, color, pts.map((r) => ({ x: r.x, lo: lo(r), hi: hi(r) })), name),
      { type: 'line', name, data: pts.map((r) => ({ value: [r.x, value(r)], symbol: sym(r) })), symbolSize: 8,
        lineStyle: { width: 2, color, type: (['solid', 'dotted', 'dashed'] as const)[i] }, itemStyle: { color }, markLine: i === 0 ? cur : undefined },
    ]),
  };
  return { money: { option: moneyOpt, table }, prob: { option: probOpt, table } };
}

export interface GraphData {
  nodes: { id: number; key: string; stakeUnits: number; depth: number; stopsSession: boolean }[];
  edges: { from: number; to: number; result: 'win' | 'loss' }[];
  lossChain: { losses: number; stakeUnits: number; cumulativeLossUnits: number }[];
}

const unitsText = (u: number) => `${Number.isInteger(u) ? u : +u.toFixed(2)}u`;

/** Strategy rule graph: states (stake in units) and win/loss transitions, laid out by depth from the start state. */
export function strategyStateGraph(g: GraphData): Built {
  const byDepth = new Map<number, number[]>();
  for (const n of g.nodes) byDepth.set(n.depth, [...(byDepth.get(n.depth) ?? []), n.id]);
  const pos = new Map<number, [number, number]>();
  for (const [d, ids] of byDepth) ids.forEach((id, i) => pos.set(id, [d * 120, (i - (ids.length - 1) / 2) * 64]));
  return {
    option: {
      tooltip: {
        ...tooltipBase,
        formatter: (p: { dataType: string; data: { name?: string; value?: number; result?: string } }) =>
          p.dataType === 'edge' ? (p.data.result === 'win' ? '승리 시 이동' : '패배 시 이동') : `상태 ${p.data.name}<br/>다음 베팅 ${unitsText(p.data.value ?? 0)} (기본 단위 배수)`,
      },
      series: [
        {
          type: 'graph',
          layout: 'none',
          roam: true,
          edgeSymbol: ['none', 'arrow'],
          edgeSymbolSize: 8,
          label: { show: true, color: '#0b1220', fontSize: 12, fontFamily: 'Fira Code, monospace', formatter: (p: { value: number }) => unitsText(p.value) },
          data: g.nodes.map((n) => ({
            name: String(n.id),
            value: n.stakeUnits,
            x: pos.get(n.id)![0],
            y: pos.get(n.id)![1],
            symbol: n.stopsSession ? 'rect' : 'circle',
            symbolSize: 34,
            itemStyle: { color: n.id === 0 ? SERIES[0] : n.stopsSession ? MUTED : '#6d7fe8' },
          })),
          links: g.edges.map((e) => ({
            source: String(e.from),
            target: String(e.to),
            result: e.result,
            lineStyle: { color: e.result === 'win' ? SERIES[0] : SERIES[1], type: e.result === 'win' ? 'solid' : 'dashed', width: 1.6, curveness: e.from === e.to ? 0.6 : 0.18 },
          })),
        },
      ],
    },
    table: {
      head: ['상태', '다음 베팅 (단위)', '시작에서 최소 단계', '승리 시 →', '패배 시 →', '전략 자체 종료'],
      rows: g.nodes.map((n) => [
        n.id,
        unitsText(n.stakeUnits),
        n.depth,
        g.edges.find((e) => e.from === n.id && e.result === 'win')?.to ?? '—',
        g.edges.find((e) => e.from === n.id && e.result === 'loss')?.to ?? '—',
        n.stopsSession ? '예' : '',
      ]),
      numericCols: [0, 2],
    },
  };
}

/** Exposure along a losing streak: next stake and cumulative loss in base units. */
export function lossChainChart(chain: GraphData['lossChain']): Built {
  return {
    option: {
      grid: grid({ top: 65, bottom: 24 }),
      legend: { top: 0, left: 0, textStyle: { color: INK2, fontSize: 12 }, data: ['다음 베팅액', '누적 손실'] },
      tooltip: { ...tooltipBase, trigger: 'axis', valueFormatter: (v: number) => unitsText(v) },
      xAxis: { ...baseAxis, type: 'category', data: chain.map((c) => `${c.losses}연패`), splitLine: { show: false } },
      yAxis: { ...baseAxis, type: 'value', name: '기본 단위', axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => `${v}u` } },
      series: [
        { type: 'bar', name: '다음 베팅액', data: chain.map((c) => c.stakeUnits), itemStyle: { color: SERIES[1], ...vBar }, barMaxWidth: 22 },
        { type: 'line', name: '누적 손실', data: chain.map((c) => c.cumulativeLossUnits), lineStyle: { color: SERIES[3], width: 2 }, itemStyle: { color: SERIES[3] }, symbol: 'diamond', symbolSize: 7 },
      ],
    },
    table: { head: ['연패 수', '다음 베팅 (단위)', '누적 손실 (단위)'], rows: chain.map((c) => [c.losses, unitsText(c.stakeUnits), unitsText(c.cumulativeLossUnits)]), numericCols: [0, 1, 2] },
  };
}

// ---------------------------------------------------------------------------------------------
// Learning experiments
// ---------------------------------------------------------------------------------------------

export function streakChart(rows: { k: number; estimate: { p: number; lower: number; upper: number; n: number; k: number }; theory: number }[], targetLabel: string, streakLabel: string): Built {
  const ok = rows.filter((r) => r.estimate.n > 0);
  return {
    option: {
      grid: grid({ top: 36, bottom: 28 }),
      legend: { top: 0, left: 0, textStyle: { color: INK2, fontSize: 12 }, data: ['관측 비율', '95% 구간', '독립 시행 이론값'] },
      tooltip: {
        ...tooltipBase,
        trigger: 'axis',
        formatter: (ps: { dataIndex: number }[]) => {
          const r = ok[ps[0]!.dataIndex];
          if (!r) return '';
          return `직전 ${r.k}번 연속 ${streakLabel}<br/>다음이 ${targetLabel}: ${pct(r.estimate.p, 2)} (${r.estimate.k.toLocaleString()} / ${r.estimate.n.toLocaleString()})<br/>95% 구간 ${pct(r.estimate.lower, 2)} ~ ${pct(r.estimate.upper, 2)}<br/>이론값 ${pct(r.theory, 2)}`;
        },
      },
      xAxis: { ...baseAxis, type: 'category', data: ok.map((r) => String(r.k)), name: `직전 연속 ${streakLabel} 횟수`, nameLocation: 'middle', nameGap: 26, splitLine: { show: false } },
      yAxis: { ...baseAxis, type: 'value', min: 0, max: 1, axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => pct(v, 0) } },
      series: [
        { type: 'line', name: 'CI 하한', data: ok.map((r) => r.estimate.lower), stack: 'ci', stackStrategy: 'all', lineStyle: { opacity: 0 }, showSymbol: false, silent: true },
        { type: 'line', name: '95% 구간', data: ok.map((r) => r.estimate.upper - r.estimate.lower), stack: 'ci', stackStrategy: 'all', lineStyle: { opacity: 0 }, showSymbol: false, areaStyle: { color: SERIES[0], opacity: 0.2 }, itemStyle: { color: SERIES[0] } },
        { type: 'line', name: '관측 비율', data: ok.map((r) => r.estimate.p), symbol: 'circle', symbolSize: 8, lineStyle: { color: SERIES[0], width: 2 }, itemStyle: { color: SERIES[0] } },
        { type: 'line', name: '독립 시행 이론값', data: ok.map((r) => r.theory), showSymbol: false, lineStyle: { color: SERIES[1], width: 1.5, type: 'dashed' }, itemStyle: { color: SERIES[1] } },
      ],
    },
    table: {
      head: [`직전 연속 ${streakLabel}`, '관측 횟수 n', `다음 ${targetLabel}`, '관측 비율', '95% 구간', '이론값'],
      rows: rows.map((r) => [r.k, r.estimate.n.toLocaleString(), r.estimate.k.toLocaleString(), r.estimate.n ? pct(r.estimate.p, 2) : '—', r.estimate.n ? `${pct(r.estimate.lower, 2)} ~ ${pct(r.estimate.upper, 2)}` : '—', pct(r.theory, 2)]),
      numericCols: [0, 1, 2, 3, 5],
    },
  };
}

export function longestRunChart(count: number[], sequences: number, exactAtLeast: { L: number; p: number }[]): Built {
  const last = count.length - 1;
  let top = 0;
  count.forEach((c, i) => (c > 0 ? (top = i) : null));
  const xs = count.slice(0, Math.max(top + 1, 2));
  return {
    option: {
      grid: grid({ top: 24, bottom: 28 }),
      tooltip: { ...tooltipBase, trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (v: number) => pct(v, 2) },
      xAxis: { ...baseAxis, type: 'category', data: xs.map((_, i) => (i === last ? `${i}+` : String(i))), name: '가장 긴 연속 길이', nameLocation: 'middle', nameGap: 26, splitLine: { show: false } },
      yAxis: { ...baseAxis, type: 'value', axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => pct(v, 0) } },
      series: [{ type: 'bar', name: '수열 비율', data: xs.map((c) => c / sequences), itemStyle: { color: SERIES[2], ...vBar }, barMaxWidth: 26 }],
    },
    table: {
      head: ['가장 긴 연속', '수열 수', '비율', '이론: 이 길이 이상'],
      rows: xs.map((c, i) => [i === last ? `${i}+` : i, c.toLocaleString(), pct(c / sequences, 2), exactAtLeast.find((e) => e.L === i) ? pct(exactAtLeast.find((e) => e.L === i)!.p, 2) : '']),
      numericCols: [1, 2, 3],
    },
  };
}

export function dilutionCharts(points: { spins: number; meanShare: number; meanDeficit: number }[], p: number, theoreticalDeficit: number): { share: Built; deficit: Built } {
  const xAxis = { ...baseAxis, type: 'log', name: '연속 이후 추가 스핀 수 (로그)', nameLocation: 'middle', nameGap: 26, splitLine: { show: false }, axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => v.toLocaleString() } };
  const table: ChartTable = {
    head: ['추가 스핀', '평균 비율', '이론 확률', '평균 부족분(개)', '이론 부족분'],
    rows: points.map((x) => [x.spins.toLocaleString(), pct(x.meanShare, 2), pct(p, 2), x.meanDeficit.toFixed(2), theoreticalDeficit.toFixed(2)]),
    numericCols: [0, 1, 2, 3, 4],
  };
  return {
    share: {
      option: {
        grid: grid({ top: 36, bottom: 28 }),
        legend: { top: 0, left: 0, textStyle: { color: INK2, fontSize: 12 }, data: ['평균 비율 (연속 포함)', '이론 확률'] },
        tooltip: { ...tooltipBase, trigger: 'axis', valueFormatter: (v: number) => pct(v, 2) },
        xAxis,
        yAxis: { ...baseAxis, type: 'value', scale: true, axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => pct(v, 0) } },
        series: [
          { type: 'line', name: '평균 비율 (연속 포함)', data: points.map((x) => [x.spins, x.meanShare]), lineStyle: { color: SERIES[0], width: 2 }, itemStyle: { color: SERIES[0] }, symbolSize: 6 },
          { type: 'line', name: '이론 확률', data: points.map((x) => [x.spins, p]), showSymbol: false, lineStyle: { color: SERIES[1], type: 'dashed', width: 1.5 }, itemStyle: { color: SERIES[1] } },
        ],
      },
      table,
    },
    deficit: {
      option: {
        grid: grid({ top: 36, bottom: 28 }),
        legend: { top: 0, left: 0, textStyle: { color: INK2, fontSize: 12 }, data: ['평균 부족분', '연속 당시 부족분'] },
        tooltip: { ...tooltipBase, trigger: 'axis', valueFormatter: (v: number) => `${v.toFixed(2)}개` },
        xAxis,
        yAxis: { ...baseAxis, type: 'value', min: 0, name: '기대 대비 부족한 횟수', axisLabel: { ...baseAxis.axisLabel } },
        series: [
          { type: 'line', name: '평균 부족분', data: points.map((x) => [x.spins, x.meanDeficit]), lineStyle: { color: SERIES[2], width: 2 }, itemStyle: { color: SERIES[2] }, symbolSize: 6 },
          { type: 'line', name: '연속 당시 부족분', data: points.map((x) => [x.spins, theoreticalDeficit]), showSymbol: false, lineStyle: { color: SERIES[1], type: 'dashed', width: 1.5 }, itemStyle: { color: SERIES[1] } },
        ],
      },
      table,
    },
  };
}

export function replacementChart(rows: { k: number; withoutReplacement: number; withReplacement: number; simulated: { p: number; lower: number; upper: number; n: number } }[], decks: number): Built {
  return {
    option: {
      grid: grid({ top: 36, bottom: 28 }),
      legend: { top: 0, left: 0, textStyle: { color: INK2, fontSize: 12 }, data: ['비복원 (정확)', '복원·독립 시행', '비복원 시뮬레이션'] },
      tooltip: { ...tooltipBase, trigger: 'axis', valueFormatter: (v: number) => pct(v, 2) },
      xAxis: { ...baseAxis, type: 'category', data: rows.map((r) => String(r.k)), name: '앞서 뽑힌 검은 카드 수', nameLocation: 'middle', nameGap: 26, splitLine: { show: false } },
      yAxis: { ...baseAxis, type: 'value', scale: true, axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => pct(v, 0) } },
      series: [
        { type: 'line', name: '비복원 (정확)', data: rows.map((r) => r.withoutReplacement), lineStyle: { color: SERIES[0], width: 2 }, itemStyle: { color: SERIES[0] }, symbol: 'circle', symbolSize: 7 },
        { type: 'line', name: '복원·독립 시행', data: rows.map((r) => r.withReplacement), showSymbol: false, lineStyle: { color: SERIES[1], type: 'dashed', width: 1.5 }, itemStyle: { color: SERIES[1] } },
        { type: 'line', name: '비복원 시뮬레이션', data: rows.map((r) => r.simulated.p), lineStyle: { opacity: 0 }, itemStyle: { color: SERIES[2] }, symbol: 'emptyCircle', symbolSize: 9 },
      ],
    },
    table: {
      head: ['앞선 검은 카드', `다음이 빨강 (비복원, ${decks}덱, 정확)`, '독립 시행', '시뮬레이션', '95% 구간', 'n'],
      rows: rows.map((r) => [r.k, pct(r.withoutReplacement, 3), pct(r.withReplacement, 1), pct(r.simulated.p, 2), `${pct(r.simulated.lower, 2)} ~ ${pct(r.simulated.upper, 2)}`, r.simulated.n.toLocaleString()]),
      numericCols: [0, 1, 2, 3, 5],
    },
  };
}

export function llnCharts(e: { checkpoints: number[]; expected: number; paths: { mean: number[]; total: number[] }[]; meanBand: { lower: number[]; upper: number[] }; totalBand: { lower: number[]; upper: number[] }; aheadShare: number[] }, maxPaths = 12): { mean: Built; total: Built } {
  const cps = e.checkpoints;
  const xAxis = { ...baseAxis, type: 'log', name: '회차 (로그)', nameLocation: 'middle', nameGap: 26, splitLine: { show: false }, axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => v.toLocaleString() } };
  const paths = e.paths.slice(0, maxPaths);
  const pathSeries = (key: 'mean' | 'total') =>
    paths.map((p, i) => ({ type: 'line', name: i === 0 ? '개별 경로' : `경로 ${i + 1}`, data: cps.map((n, j) => [n, p[key][j]]), showSymbol: false, silent: true, lineStyle: { color: SERIES[2], width: 1, opacity: 0.45 }, itemStyle: { color: SERIES[2] } }));
  const band = (lo: number[], hi: number[], name: string) => [
    { type: 'line', name: `${name} 하한`, data: cps.map((n, j) => [n, lo[j]]), stack: name, stackStrategy: 'all', lineStyle: { opacity: 0 }, showSymbol: false, silent: true },
    { type: 'line', name, data: cps.map((n, j) => [n, hi[j]! - lo[j]!]), stack: name, stackStrategy: 'all', lineStyle: { opacity: 0 }, showSymbol: false, silent: true, areaStyle: { color: SERIES[0], opacity: 0.16 }, itemStyle: { color: SERIES[0] } },
  ];
  const table: ChartTable = {
    head: ['회차', '평균 결과의 이론값', '평균의 95% 범위', '누적 결과의 95% 범위 (단위)', '앞서 있는 경로 비율'],
    rows: cps.map((n, j) => [n.toLocaleString(), pct(e.expected, 2), `${pct(e.meanBand.lower[j]!, 2)} ~ ${pct(e.meanBand.upper[j]!, 2)}`, `${e.totalBand.lower[j]!.toFixed(0)} ~ ${e.totalBand.upper[j]!.toFixed(0)}`, pct(e.aheadShare[j]!, 0)]),
    numericCols: [0, 1, 4],
  };
  return {
    mean: {
      option: {
        grid: grid({ top: 36, bottom: 28 }),
        legend: { top: 0, left: 0, textStyle: { color: INK2, fontSize: 12 }, data: ['개별 경로', '이론적 95% 범위', '기대값'] },
        tooltip: { ...tooltipBase, trigger: 'axis', valueFormatter: (v: number) => pct(v, 2) },
        xAxis,
        yAxis: { ...baseAxis, type: 'value', axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => pct(v, 0) } },
        series: [
          ...band(e.meanBand.lower, e.meanBand.upper, '이론적 95% 범위'),
          ...pathSeries('mean'),
          { type: 'line', name: '기대값', data: cps.map((n) => [n, e.expected]), showSymbol: false, lineStyle: { color: SERIES[1], width: 2, type: 'dashed' }, itemStyle: { color: SERIES[1] } },
        ],
      },
      table,
    },
    total: {
      option: {
        grid: grid({ top: 36, bottom: 28 }),
        legend: { top: 0, left: 0, textStyle: { color: INK2, fontSize: 12 }, data: ['개별 경로', '이론적 95% 범위', '기대 누적 결과'] },
        tooltip: { ...tooltipBase, trigger: 'axis', valueFormatter: (v: number) => `${v.toFixed(0)} 단위` },
        xAxis,
        yAxis: { ...baseAxis, type: 'value', name: '누적 결과 (베팅 단위)' },
        series: [
          ...band(e.totalBand.lower, e.totalBand.upper, '이론적 95% 범위'),
          ...pathSeries('total'),
          { type: 'line', name: '기대 누적 결과', data: cps.map((n) => [n, n * e.expected]), showSymbol: false, lineStyle: { color: SERIES[1], width: 2, type: 'dashed' }, itemStyle: { color: SERIES[1] } },
        ],
      },
      table,
    },
  };
}
