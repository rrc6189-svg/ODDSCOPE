import { DiscreteDistribution, Rational, estimateProportion, sessionRng } from '@oddscope/core';
import { addMoney, assertMoney, calcConfidence, type CalcConfidenceResult, type CalcMethod, type LocalizedText } from '@oddscope/shared';
import { settle, validateRoundModel } from './payout';
import type { BetDef, RoundModel } from './types';

export interface SideBetAnalysisOptions {
  sideBetId: string;
  mainBetId: string;
  /** Equal stake for each bet, in integer minor units. */
  stake?: number;
  rounds?: readonly number[];
  maxConvolutionOps?: number;
  trials?: number;
  seed?: number;
}

interface ProfitMass {
  profit: number;
  probability: Rational;
}

const unavailable = (reason: LocalizedText) => {
  const confidence = calcConfidence({ method: 'unavailable', data: 'exact-computed' });
  confidence.reasons.push(reason);
  return { confidence, reason };
};

function confidenceFor(model: RoundModel, method: CalcMethod): CalcConfidenceResult {
  return calcConfidence({
    method, data: model.confidence,
    registryStatus: model.paytable?.status === 'conflicting-sources' ? 'SOURCE_CONFLICT' : undefined,
  });
}

function profitMass(model: RoundModel, payout: (id: string) => number): ProfitMass[] {
  const masses = new Map<number, Rational>();
  for (const o of model.outcomes) {
    if (o.exact!.num === 0n) continue;
    const profit = payout(o.id);
    masses.set(profit, (masses.get(profit) ?? Rational.ZERO).add(o.exact!));
  }
  return [...masses].sort(([a], [b]) => a - b).map(([profit, probability]) => ({ profit, probability }));
}

function risk(mass: ProfitMass[], stake: number, confidence: CalcConfidenceResult) {
  let ev = Rational.ZERO;
  let second = Rational.ZERO;
  let pLoss = Rational.ZERO;
  let pHit = Rational.ZERO;
  for (const { profit, probability } of mass) {
    const amount = new Rational(profit);
    ev = ev.add(probability.mul(amount));
    second = second.add(probability.mul(amount.mul(amount)));
    if (profit < 0) pLoss = pLoss.add(probability);
    if (profit > 0) pHit = pHit.add(probability);
  }
  const variance = second.sub(ev.mul(ev));
  const max = mass.at(-1)!;
  const evPerStake = ev.div(new Rational(stake));
  return {
    confidence,
    ev: ev.toNumber(), evExact: ev.toString(),
    evPerStake: evPerStake.toNumber(), houseEdge: evPerStake.neg().toNumber(),
    variance: variance.toNumber(), varianceExact: variance.toString(), sd: Math.sqrt(variance.toNumber()),
    pLoss: pLoss.toNumber(), pHit: pHit.toNumber(), pHitExact: pHit.toString(),
    oneHitIn: pHit.num !== 0n ? Rational.ONE.div(pHit).toNumber() : null,
    worstProfit: mass[0]!.profit,
    highestPayout: max.profit > 0 ? {
      profit: max.profit, probability: max.probability.toNumber(),
      oneIn: Rational.ONE.div(max.probability).toNumber(),
    } : null,
  };
}

/** Exact convolution via integer weights sharing a common denominator. */
function convolve(mass: ProfitMass[], rounds: number, opsLimit: number) {
  const denominator = mass.reduce((den, { probability: p }) => {
    // Rational reduces den/p.den to lowest terms. Its numerator times p.den is the LCM.
    return new Rational(den, p.den).num * p.den;
  }, 1n);
  const weights = mass.map(({ profit, probability: p }) => [profit, p.num * (denominator / p.den)] as const);
  let current = new Map([[0, 1n]]);
  let remaining = opsLimit;
  for (let r = 0; r < rounds; r++) {
    remaining -= current.size * weights.length;
    if (remaining < 0) return null;
    const next = new Map<number, bigint>();
    for (const [a, aw] of current) {
      for (const [b, bw] of weights) {
        const profit = addMoney(a, b);
        next.set(profit, (next.get(profit) ?? 0n) + aw * bw);
      }
    }
    current = next;
  }
  return { denominator: denominator ** BigInt(rounds), bins: [...current].sort(([a], [b]) => a - b) };
}

function inverseCdf(bins: readonly (readonly [number, bigint])[], threshold: bigint): number {
  let cumulative = 0n;
  for (const [profit, count] of bins) {
    cumulative += count;
    if (cumulative >= threshold) return profit;
  }
  return bins.at(-1)![0];
}

const QUANTILES = [0.01, 0.05, 0.5, 0.95] as const;

function cumulative(model: RoundModel, mass: ProfitMass[], rounds: number, opts: Required<Pick<SideBetAnalysisOptions, 'maxConvolutionOps' | 'trials' | 'seed'>>) {
  const min = mass[0]!.profit * rounds;
  const max = mass.at(-1)!.profit * rounds;
  assertMoney(min, 'minimum cumulative profit');
  assertMoney(max, 'maximum cumulative profit');
  const exact = convolve(mass, rounds, opts.maxConvolutionOps);
  if (exact) {
    const losses = exact.bins.reduce((sum, [profit, weight]) => sum + (profit < 0 ? weight : 0n), 0n);
    const pLoss = new Rational(losses, exact.denominator);
    return {
      rounds, method: 'exact' as const, confidence: confidenceFor(model, 'exact'),
      denominator: String(exact.denominator),
      distribution: exact.bins.map(([profit, weight]) => ({ profit, weight: String(weight) })),
      pLoss: pLoss.toNumber(), pLossExact: pLoss.toString(),
      quantiles: QUANTILES.map((p) => ({
        p, value: inverseCdf(exact.bins, (exact.denominator * BigInt(p * 100) + 99n) / 100n),
      })),
    };
  }
  if (rounds * opts.trials > 100_000_000) throw new RangeError('side bet simulation requires at most 100,000,000 deals per horizon');
  const dist = new DiscreteDistribution(mass.map((o) => ({ id: String(o.profit), probability: o.probability.toNumber() })));
  let losses = 0;
  const histogram = new Map<number, number>();
  for (let i = 0; i < opts.trials; i++) {
    const rng = sessionRng(opts.seed, i);
    let total = 0;
    for (let r = 0; r < rounds; r++) total = addMoney(total, mass[dist.sampleIndex(rng)]!.profit);
    if (total < 0) losses++;
    histogram.set(total, (histogram.get(total) ?? 0) + 1);
  }
  const bins = [...histogram].sort(([a], [b]) => a - b);
  const empirical = bins.map(([profit, count]) => [profit, BigInt(count)] as const);
  // Invert a 95% DKW simultaneous CDF band to bound each discrete quantile.
  const epsilon = Math.sqrt(Math.log(2 / 0.05) / (2 * opts.trials));
  const quantile = (p: number) => inverseCdf(empirical, BigInt(Math.ceil(p * opts.trials)));
  return {
    rounds, method: 'monte-carlo' as const, confidence: confidenceFor(model, 'monte-carlo'),
    trials: opts.trials, seed: opts.seed,
    fallback: '정확 합성곱 연산 한도를 초과했습니다.',
    distribution: bins.map(([profit, count]) => ({ profit, probability: estimateProportion(count, opts.trials) })),
    pLoss: estimateProportion(losses, opts.trials),
    quantiles: QUANTILES.map((p) => ({
      p, value: quantile(p), confidence: 0.95,
      lower: p <= epsilon ? min : quantile(p - epsilon),
      upper: p + epsilon >= 1 ? max : quantile(p + epsilon),
    })),
  };
}

export function analyzeSideBet(model: RoundModel, options: SideBetAnalysisOptions) {
  const {
    stake = 100, rounds = [10, 100, 1_000], trials = 20_000, seed = 1,
    maxConvolutionOps = 20_000, sideBetId, mainBetId,
  } = options;
  assertMoney(stake, 'stake');
  if (stake <= 0 || !Number.isInteger(maxConvolutionOps) || maxConvolutionOps < 0 || maxConvolutionOps > 250_000 ||
    !Number.isInteger(trials) || trials < 100 || trials > 1_000_000 || !Number.isSafeInteger(seed) ||
    rounds.some((n) => !Number.isInteger(n) || n < 1 || n > 10_000)) {
    throw new RangeError('invalid side-bet study limits');
  }
  const side = model.bets.find((b) => b.id === sideBetId && b.group === 'side');
  const main = model.bets.find((b) => b.id === mainBetId && b.group !== 'side');
  const hasProbabilities = model.confidence !== 'rtp-only' && model.outcomes.length > 0 && model.outcomes.every((o) => o.exact !== undefined);
  if (!side || !hasProbabilities || !validateRoundModel({ ...model, bets: [side] }).ok) {
    return { available: false as const, ...unavailable({
      ko: '사이드 베팅의 검증 가능한 배당표 또는 정확한 결과 확률이 없습니다.',
      en: 'The side bet lacks a verifiable paytable or exact outcome probabilities.',
    }) };
  }
  const confidence = confidenceFor(model, 'exact');
  const settled = (bet: BetDef, id: string) => settle(stake, bet.payouts[id]!, bet.rounding);
  const sideMass = profitMass(model, (id) => settled(side, id));
  const sideRisk = risk(sideMass, stake, confidence);
  const comparison = !main || !validateRoundModel({ ...model, bets: [main] }).ok ? { available: false as const, ...unavailable({
    ko: '같은 라운드에서 메인과 사이드를 정산하는 정확 결합분포가 없습니다.',
    en: 'No exact joint distribution settles the main and side bet on the same round.',
  }) } : (() => {
    const mainMass = profitMass(model, (id) => settled(main, id));
    const mainRisk = risk(mainMass, stake, confidence);
    const combinedRisk = risk(profitMass(model, (id) => addMoney(settled(main, id), settled(side, id))), addMoney(stake, stake), confidence);
    let cross = Rational.ZERO;
    for (const o of model.outcomes) {
      cross = cross.add(o.exact!.mul(new Rational(settled(main, o.id))).mul(new Rational(settled(side, o.id))));
    }
    const ev = (m: ProfitMass[]) => m.reduce((s, o) => s.add(o.probability.mul(new Rational(o.profit))), Rational.ZERO);
    const covariance = cross.sub(ev(mainMass).mul(ev(sideMass)));
    return {
      available: true as const, confidence, main: mainRisk, combined: combinedRisk,
      covariance: covariance.toNumber(), covarianceExact: covariance.toString(),
      correlation: mainRisk.sd > 0 && sideRisk.sd > 0 ? covariance.toNumber() / (mainRisk.sd * sideRisk.sd) : null,
    };
  })();
  return {
    available: true as const, confidence, stake, assumptions: model.assumptions, side: sideRisk, comparison,
    cumulative: model.sequenceModel === 'finite-shoe' ? { available: false as const, ...unavailable({
      ko: '유한 슈의 여러 판은 같은 슈를 공유합니다. 독립 시행 누적 분포는 이 모델에 적용할 수 없습니다.',
      en: 'Rounds share the finite shoe. An IID cumulative distribution does not apply to this model.',
    }) } : {
      available: true as const, horizons: rounds.map((n) => cumulative(model, sideMass, n, { trials, seed, maxConvolutionOps })),
    },
  };
}
