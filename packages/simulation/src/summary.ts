/**
 * Turn an accumulator snapshot into user-facing metrics. Every estimate carries its sample size and
 * uncertainty; nothing is reported as a bare number.
 */
import {
  RunningStats,
  estimateProportion,
  histogram,
  lowerTailRisk,
  meanInterval,
  quantileSorted,
  sortedCopy,
  type Histogram,
  type MeanEstimate,
  type ProportionEstimate,
  type TailRisk,
} from '@oddscope/core';
import { ENGINE_VERSION, REASON_INDEX, RISK_TERMINATION_REASONS, TERMINATION_REASONS, calcConfidence, type CalcConfidenceResult, type DataConfidence, type TerminationReason } from '@oddscope/shared';
import type { AccumulatorSnapshot } from './accumulator';
import type { CompiledSession } from './compile';

export interface Quantiles {
  p01: number;
  p05: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  p95: number;
  p99: number;
}

export interface InvariantCheck {
  /** Whether the fixed-probability residual identity applies. */
  applicable?: boolean;
  /** Mean of (profit − Σ E[round profit | stake]); should be 0. */
  meanResidual: number;
  se: number;
  z: number;
  /** |z| ≤ tolerance → consistent with the identity. */
  tolerance: number;
  pass: boolean;
}

export interface Bands {
  rounds: number[];
  p05: number[];
  p25: number[];
  p50: number[];
  p75: number[];
  p95: number[];
  mean: number[];
  basedOnSessions: number;
}

export interface SimulationSummary {
  meta: {
    engineVersion: string;
    modelId: string;
    modelConfidence: DataConfidence;
    calcConfidence?: CalcConfidenceResult;
    betId: string;
    strategyId: string;
    seed: number;
    sessions: number;
    requested: number;
    cancelled: boolean;
    confidence: number;
    quantileMethod: 'exact' | 'reservoir';
    quantileSamples?: number;
  };
  initialBankroll: number;
  bet: { houseEdge: number; houseEdgePerResolvedBet: number; pWin: number; pLoss: number; pPush: number };
  profit: MeanEstimate & {
    min: number; max: number; quantiles: Quantiles; histogram: Histogram;
    tail: TailRisk & { interval?: { lower: number; upper: number } };
  };
  finalBankroll: { mean: MeanEstimate; median: number };
  /** Probability of each termination reason. */
  reasons: Record<TerminationReason, ProportionEstimate>;
  probabilities: {
    targetReached: ProportionEstimate;
    stopLossOrBankrupt: ProportionEstimate;
    /** Could not continue: stop-loss/bankrupt, insufficient funds or table limit. */
    unableToContinue: ProportionEstimate;
    insufficientFunds: ProportionEstimate;
    tableLimit: ProportionEstimate;
    profitPositive: ProportionEstimate;
    profitNegative: ProportionEstimate;
  };
  rounds: MeanEstimate & { median: number };
  wagered: MeanEstimate;
  /** Mean profit ÷ mean wagered — the realised edge on money bet. */
  profitPerUnitWagered: number;
  maxDrawdown: MeanEstimate & { median?: number; p95: number; max?: number; histogram?: Histogram };
  longestLosingStreak: MeanEstimate & { p95: number; max: number };
  longestWinningStreak: MeanEstimate & { max: number };
  invariant: InvariantCheck;
  /** Baseline: not playing at all. */
  noPlay: { profit: 0; finalBankroll: number };
  bands: Bands | null;
  /** Derived distributions for charts (null when per-session values were not kept). */
  distributions: Distributions;
  samplePaths: AccumulatorSnapshot['samplePaths'];
  warnings: string[];
}

export interface Distributions {
  /** P(session still running after r rounds) = P(rounds ≥ r), at the band checkpoints. */
  survival: { rounds: number[]; p: number[]; depletion?: number[]; intervals?: ProportionEstimate[]; depletionIntervals?: ProportionEstimate[] } | null;
  /** Count of sessions by longest losing streak (index = streak length; last bucket = that length or more). */
  losingStreak: { length: number[]; count: number[] } | null;
  /** Loss exceedance P(loss ≥ x) for x on a grid from 0 to the largest observed loss. */
  lossExceedance: { loss: number[]; p: number[]; approximate: boolean };
}

const STREAK_BUCKETS = 40;

function computeDistributions(s: AccumulatorSnapshot, sortedProfit: Float64Array): Distributions {
  let survival: Distributions['survival'] = null;
  let losingStreak: Distributions['losingStreak'] = null;
  if (s.perSession) {
    const { rounds, reasons } = s.perSession;
    const n = rounds.length;
    const cps = s.checkpointRounds;
    const roundCounts = new Uint32Array((cps.at(-1) ?? 0) + 1);
    const depletedCounts = new Uint32Array(roundCounts.length);
    const depleted = new Set(RISK_TERMINATION_REASONS.fundsExhausted.map((reason) => REASON_INDEX[reason]));
    for (let i = 0; i < n; i++) {
      roundCounts[rounds[i]!]!++;
      if (depleted.has(reasons[i]!)) depletedCounts[rounds[i]!]!++;
    }
    const p: number[] = [];
    const depletion: number[] = [];
    let running = n;
    let exhausted = 0;
    let previous = 0;
    for (const r of cps) {
      while (previous < r) {
        running -= roundCounts[previous]!;
        exhausted += depletedCounts[previous]!;
        previous++;
      }
      p.push(n ? running / n : 0);
      depletion.push(n ? (exhausted + depletedCounts[r]!) / n : 0);
    }
    survival = {
      rounds: cps, p, depletion,
      intervals: p.map((value) => estimateProportion(Math.round(value * n), n)),
      depletionIntervals: depletion.map((value) => estimateProportion(Math.round(value * n), n)),
    };
    const ls = s.perSession.longestLosingStreak;
    let max = 0;
    for (let i = 0; i < ls.length; i++) if (ls[i]! > max) max = ls[i]!;
    const top = Math.min(max, STREAK_BUCKETS);
    const count = new Array<number>(top + 1).fill(0);
    for (let i = 0; i < ls.length; i++) count[Math.min(ls[i]!, top)]!++;
    losingStreak = { length: count.map((_, i) => i), count };
  }
  const n = sortedProfit.length;
  const maxLoss = n > 0 ? Math.max(0, -sortedProfit[0]!) : 0;
  const steps = 50;
  const loss: number[] = [];
  const pe: number[] = [];
  for (let j = 0; j <= steps; j++) {
    const x = (maxLoss * j) / steps;
    // count of profit ≤ −x  (sorted ascending → binary search for the first value > −x)
    let lo = 0;
    let hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sortedProfit[mid]! <= -x) lo = mid + 1;
      else hi = mid;
    }
    loss.push(x);
    pe.push(n > 0 ? lo / n : 0);
  }
  // x = 0 means "any loss or break-even"; use strictly-negative profit for the first point.
  if (n > 0) {
    let k = 0;
    while (k < n && sortedProfit[k]! < 0) k++;
    pe[0] = k / n;
  }
  return { survival, losingStreak, lossExceedance: { loss, p: pe, approximate: !s.perSession } };
}

function quantiles(sorted: Float64Array): Quantiles {
  return {
    p01: quantileSorted(sorted, 0.01),
    p05: quantileSorted(sorted, 0.05),
    p10: quantileSorted(sorted, 0.1),
    p25: quantileSorted(sorted, 0.25),
    p50: quantileSorted(sorted, 0.5),
    p75: quantileSorted(sorted, 0.75),
    p90: quantileSorted(sorted, 0.9),
    p95: quantileSorted(sorted, 0.95),
    p99: quantileSorted(sorted, 0.99),
  };
}

function computeBands(s: AccumulatorSnapshot): Bands | null {
  const cps = s.checkpointRounds;
  const rows = s.bandRows;
  if (rows === 0) return null;
  const out: Bands = { rounds: cps, p05: [], p25: [], p50: [], p75: [], p95: [], mean: [], basedOnSessions: rows };
  const col = new Float64Array(rows);
  for (let j = 0; j < cps.length; j++) {
    let sum = 0;
    for (let r = 0; r < rows; r++) {
      const v = s.bands[r * cps.length + j]!;
      col[r] = v;
      sum += v;
    }
    col.sort();
    out.p05.push(quantileSorted(col, 0.05));
    out.p25.push(quantileSorted(col, 0.25));
    out.p50.push(quantileSorted(col, 0.5));
    out.p75.push(quantileSorted(col, 0.75));
    out.p95.push(quantileSorted(col, 0.95));
    out.mean.push(sum / rows);
  }
  return out;
}

/** z tolerance for the residual identity: |z| > 4 happens by chance with probability ≈ 6e-5. */
export const INVARIANT_Z_TOLERANCE = 4;

/** Integrate a DKW quantile envelope. The engine never risks more than available funds. */
function tailInterval(sortedProfit: Float64Array, alpha: number, floor: number, confidence: number) {
  const epsilon = Math.sqrt(Math.log(2 / (1 - confidence)) / (2 * sortedProfit.length));
  if (alpha + epsilon > 1) return undefined;
  const integral = (p: number) => p > 0 ? p * lowerTailRisk(sortedProfit, p).cvar : 0;
  return {
    lower: (Math.min(alpha, epsilon) * floor + integral(alpha - epsilon)) / alpha,
    upper: (integral(alpha + epsilon) - integral(epsilon)) / alpha,
  };
}

export function summarize(s: AccumulatorSnapshot, c: CompiledSession, confidence = 0.95): SimulationSummary {
  const n = s.count;
  if (n === 0) throw new Error('summarize: no completed sessions');
  const st = (k: keyof AccumulatorSnapshot['stats']): RunningStats => RunningStats.from(s.stats[k]);
  const profitStats = st('profit');
  const profitSample = s.perSession ? s.perSession.profit : (s.profitReservoir ?? new Float64Array(0));
  const sortedProfit = sortedCopy(profitSample);
  const est = (k: number): ProportionEstimate => estimateProportion(k, n, confidence);
  const reasonCount = (r: TerminationReason): number => s.reasonCounts[REASON_INDEX[r]]!;

  const reasons = Object.fromEntries(TERMINATION_REASONS.map((r) => [r, est(reasonCount(r))])) as Record<
    TerminationReason,
    ProportionEstimate
  >;
  const stopOrBust = reasonCount('STOP_LOSS') + reasonCount('BANKRUPT');
  const unable = [...RISK_TERMINATION_REASONS.lossLimit, ...RISK_TERMINATION_REASONS.fundsExhausted, 'TABLE_LIMIT' as const]
    .reduce((sum, reason) => sum + reasonCount(reason), 0);

  const residual = st('residual');
  const z = residual.se > 0 ? residual.mean / residual.se : residual.mean === 0 ? 0 : Infinity;

  const roundsStats = st('rounds');
  const ddStats = st('maxDrawdown');
  const lossStreak = st('longestLosingStreak');
  const winStreak = st('longestWinningStreak');
  const wageredStats = st('wagered');

  const roundsMedian = s.perSession ? quantileSorted(sortedCopy(s.perSession.rounds), 0.5) : NaN;
  const dd = s.perSession ? sortedCopy(s.perSession.maxDrawdown) : [];
  const lsP95 = s.perSession ? quantileSorted(sortedCopy(s.perSession.longestLosingStreak), 0.95) : NaN;

  const warnings = [...c.warnings];
  const finiteShoe = c.config.model.sequenceModel === 'finite-shoe';
  if (finiteShoe) warnings.push('유한 슈의 이론 손익 기준은 새 슈 확률을 실제 베팅액에 적용한 비교값입니다. 독립 시행의 잔차 검증은 적용되지 않습니다.');
  if (s.cancelled) warnings.push(`Cancelled after ${n} of ${s.requested} sessions; estimates use the completed sessions only.`);
  if (!s.perSession) warnings.push('Quantiles are approximate (reservoir sample) because the run exceeded the memory limit.');
  for (const r of TERMINATION_REASONS) {
    const e = reasons[r];
    if (e.k > 0 && e.reliability === 'low-count') {
      warnings.push(`"${r}" was observed only ${e.k} times; its probability has a large relative error (≈${(e.relativeError * 100).toFixed(0)}%).`);
    }
  }
  const profitCI = meanInterval(profitStats, confidence);
  if (Math.abs(profitCI.mean) > 0 && (profitCI.upper - profitCI.lower) / 2 > Math.abs(profitCI.mean)) {
    warnings.push('The confidence interval of the mean profit is wider than the mean itself; increase the number of sessions for a stable mean (heavy-tailed strategies need many more).');
  }

  const bet = c.bet;
  const tail = lowerTailRisk(sortedProfit, 0.05);
  const interval = s.perSession ? tailInterval(sortedProfit, tail.alpha, -s.initialBankroll, confidence) : undefined;
  return {
    meta: {
      engineVersion: ENGINE_VERSION,
      modelId: c.config.model.id,
      modelConfidence: c.config.model.confidence,
      ...(finiteShoe ? { calcConfidence: calcConfidence({
        method: 'monte-carlo', data: c.config.model.confidence,
        registryStatus: c.config.model.paytable?.status === 'conflicting-sources' ? 'SOURCE_CONFLICT' : undefined,
      }) } : {}),
      betId: c.config.betId,
      strategyId: c.config.strategy.id,
      seed: s.seed,
      sessions: n,
      requested: s.requested,
      cancelled: s.cancelled,
      confidence,
      quantileMethod: s.perSession ? 'exact' : 'reservoir',
      quantileSamples: sortedProfit.length,
    },
    initialBankroll: s.initialBankroll,
    bet: {
      houseEdge: bet.houseEdge,
      houseEdgePerResolvedBet: bet.houseEdgePerResolvedBet,
      pWin: bet.pWin,
      pLoss: bet.pLoss,
      pPush: bet.pPush,
    },
    profit: {
      ...profitCI,
      min: profitStats.min,
      max: profitStats.max,
      quantiles: quantiles(sortedProfit),
      tail: { ...tail, ...(interval && { interval }) },
      histogram: histogram(sortedProfit, 40),
    },
    finalBankroll: {
      mean: meanInterval(
        RunningStats.from({
          ...s.stats.profit,
          mean: s.stats.profit.mean + s.initialBankroll,
          min: s.stats.profit.min + s.initialBankroll,
          max: s.stats.profit.max + s.initialBankroll,
        }),
        confidence,
      ),
      median: quantileSorted(sortedProfit, 0.5) + s.initialBankroll,
    },
    reasons,
    probabilities: {
      targetReached: reasons.TARGET_REACHED,
      stopLossOrBankrupt: est(stopOrBust),
      unableToContinue: est(unable),
      insufficientFunds: reasons.INSUFFICIENT_FUNDS,
      tableLimit: reasons.TABLE_LIMIT,
      profitPositive: est(s.profitPositive),
      profitNegative: est(s.profitNegative),
    },
    rounds: { ...meanInterval(roundsStats, confidence), median: roundsMedian },
    wagered: meanInterval(wageredStats, confidence),
    profitPerUnitWagered: wageredStats.mean > 0 ? profitStats.mean / wageredStats.mean : 0,
    maxDrawdown: { ...meanInterval(ddStats, confidence), median: quantileSorted(dd, 0.5), p95: quantileSorted(dd, 0.95), max: ddStats.max,
      ...(dd.length ? { histogram: histogram(dd, 40) } : {}) },
    longestLosingStreak: { ...meanInterval(lossStreak, confidence), p95: lsP95, max: lossStreak.max },
    longestWinningStreak: { ...meanInterval(winStreak, confidence), max: winStreak.max },
    invariant: {
      ...(finiteShoe ? { applicable: false } : {}),
      meanResidual: residual.mean,
      se: residual.se,
      z,
      tolerance: INVARIANT_Z_TOLERANCE,
      pass: !finiteShoe && Math.abs(z) <= INVARIANT_Z_TOLERANCE,
    },
    noPlay: { profit: 0, finalBankroll: s.initialBankroll },
    bands: computeBands(s),
    distributions: computeDistributions(s, sortedProfit),
    samplePaths: s.samplePaths,
    warnings,
  };
}
