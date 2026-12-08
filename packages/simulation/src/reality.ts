import {
  DiscreteDistribution, Rational, RunningStats, estimateProportion, meanInterval, sessionRng,
  type MeanEstimate, type ProportionEstimate,
} from '@oddscope/core';
import {
  buildModel, convolve, findBet, findPreset, inverseCdf, modelCalculationSource, settle,
  type ProfitMass, type RoundModel,
} from '@oddscope/games';
import { assertMoney, calcConfidence, type CalcMethod, type ExactCalcMethod } from '@oddscope/shared';
import { compileSession } from './compile';
import { tryExactSession, type ExactOptions } from './exact/dp';
import { streakExperiment } from './learning';
import { defineSession } from './models';
import { runSession } from './session';
import { shoePositionExperiment } from './shoeAnalysis';
import type { RunControl } from './runner';

export const REALITY_SEED = 43173;
export const REALITY_BASE_STAKE = 1_000;
const EXACT_OPS = 650_000;
const CONVOLUTION_LIMIT = '정확 합성곱 연산 한도 초과';
const ROULETTE = 'roulette-european';

export interface RealityStudyOptions {
  trials?: number;
  seed?: number;
}

export interface RealityDistributionOptions extends RealityStudyOptions {
  maxConvolutionOps?: number;
}

interface RealityBet {
  preset: string;
  betId: string;
  stake: number;
}

export interface RealityMeasure {
  value: number;
  interval?: { lower: number; upper: number; n: number };
}

const realityValue = (value: number): RealityMeasure => ({ value });
const proportion = ({ p, lower, upper, n }: ProportionEstimate): RealityMeasure =>
  ({ value: p, interval: { lower, upper, n } });
const mean = ({ mean: value, lower, upper, n }: MeanEstimate): RealityMeasure =>
  ({ value, interval: { lower, upper, n } });

function confidence(model: RoundModel, method: CalcMethod, exactMethod?: ExactCalcMethod) {
  return calcConfidence({
    ...modelCalculationSource(model.confidence, model.presetKey, model.paytable?.status === 'conflicting-sources'),
    method, exactMethod,
  });
}

function positiveInteger(value: number, max: number, label: string) {
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new RangeError(`${label}은(는) 1~${max.toLocaleString('ko-KR')} 사이 정수여야 합니다.`);
  }
  return value;
}

function studyOptions(options: RealityStudyOptions, defaultTrials: number) {
  const trials = positiveInteger(options.trials ?? defaultTrials, 100_000, '표본 수');
  if (trials < 100) throw new RangeError('표본 수는 100개 이상이어야 합니다.');
  const seed = options.seed ?? REALITY_SEED;
  if (!Number.isSafeInteger(seed)) throw new RangeError('시드는 안전한 정수여야 합니다.');
  return { trials, seed };
}

async function sampleStudy(trials: number, control: RunControl, sample: (i: number) => void) {
  for (let i = 0; i < trials; i++) {
    if (control.signal?.aborted) throw new Error('cancelled');
    sample(i);
    if ((i + 1) % 128 === 0 && i + 1 < trials) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }
}

function modelFor(preset: string) {
  const found = findPreset(preset);
  if (!found) throw new RangeError('등록된 게임 프리셋을 선택해 주세요.');
  return buildModel(found.spec);
}

export function realityBetOptions({ preset }: { preset: string }) {
  return modelFor(preset).bets.map(({ id, name }) => ({ id, name }));
}

export const REALITY_JACKPOTS = [
  { id: 'sicbo-macau', preset: 'sicbo-macau', betId: 'triple-1' },
  { id: 'sicbo-atlantic-city', preset: 'sicbo-atlantic-city', betId: 'triple-1' },
  { id: 'baccarat-player-pair', preset: 'baccarat-player-banker-pair', betId: 'player-pair' },
  { id: 'dragontiger-suited-tie', preset: 'dragontiger-evolution', betId: 'suited-tie' },
] as const;

function roundProfit({ preset, betId, stake }: RealityBet) {
  positiveInteger(stake, 100_000_000, '베팅액');
  const model = modelFor(preset);
  if (model.sequenceModel !== 'iid-fixed-probability' || model.confidence === 'rtp-only' ||
    model.outcomes.some((outcome) => !outcome.exact)) {
    throw new RangeError('독립 시행의 정확한 회차 분포가 있는 게임을 선택해 주세요.');
  }
  const bet = findBet(model, betId);
  const masses = new Map<number, Rational>();
  for (const outcome of model.outcomes) {
    if (outcome.exact!.num === 0n) continue;
    const profit = settle(stake, bet.payouts[outcome.id]!, bet.rounding);
    masses.set(profit, (masses.get(profit) ?? Rational.ZERO).add(outcome.exact!));
  }
  const mass = [...masses].sort(([a], [b]) => a - b).map(([profit, probability]) => ({ profit, probability }));
  const ev = mass.reduce((total, { profit, probability }) => total.add(probability.mul(new Rational(profit))), Rational.ZERO);
  return { model, mass, ev };
}

const quantiles = (get: (p: number) => RealityMeasure) => ({ q05: get(5), median: get(50), q95: get(95) });

async function cumulative(
  mass: readonly ProfitMass[], rounds: number, options: RealityDistributionOptions, control: RunControl,
) {
  if (control.signal?.aborted) throw new Error('cancelled');
  const min = mass[0]!.profit * rounds;
  const max = mass.at(-1)!.profit * rounds;
  assertMoney(min, 'minimum cumulative outcome');
  assertMoney(max, 'maximum cumulative outcome');
  const budget = options.maxConvolutionOps ?? EXACT_OPS;
  if (!Number.isSafeInteger(budget) || budget < 0 || budget > EXACT_OPS) {
    throw new RangeError('정확 합성곱 연산 한도를 확인해 주세요.');
  }
  const exact = convolve(mass, rounds, budget);
  if (exact) {
    const { denominator, bins } = exact;
    const positiveWeight = bins.reduce((sum, [profit, weight]) => profit > 0 ? sum + weight : sum, 0n);
    return {
      method: 'exact' as const, trials: null, seed: null, fallback: null,
      positive: realityValue(new Rational(positiveWeight, denominator).toNumber()),
      ...quantiles((p) => realityValue(inverseCdf(bins, (denominator * BigInt(p) + 99n) / 100n))),
    };
  }
  const { trials, seed } = studyOptions(options, 4_000);
  if (trials * rounds > 100_000_000) throw new RangeError('몬테카를로 회차 한도를 초과했습니다.');
  const dist = new DiscreteDistribution(mass.map(({ profit, probability }) => ({ id: String(profit), probability: probability.toNumber() })));
  const histogram = new Map<number, number>();
  let positive = 0;
  // Sample sums of independent settled profits. There is no bankroll or stopping rule in this distribution.
  await sampleStudy(trials, control, (i) => {
    const rng = sessionRng(seed, i);
    let sum = 0;
    // The extrema of every prefix are safe integers, by the bounds checked above.
    for (let r = 0; r < rounds; r++) sum += mass[dist.sampleIndex(rng)]!.profit;
    histogram.set(sum, (histogram.get(sum) ?? 0) + 1);
    if (sum > 0) positive++;
  });
  const bins = [...histogram].sort(([a], [b]) => a - b).map(([profit, count]) => [profit, BigInt(count)] as const);
  const epsilon = Math.sqrt(Math.log(2 / 0.05) / (2 * trials));
  const quantile = (p: number) => inverseCdf(bins, BigInt(Math.ceil(p * trials)));
  return {
    method: 'monte-carlo' as const, trials, seed, fallback: CONVOLUTION_LIMIT,
    positive: proportion(estimateProportion(positive, trials)),
    ...quantiles((pct) => {
      const p = pct / 100;
      return {
        value: quantile(p),
        interval: {
          n: trials,
          lower: p <= epsilon ? min : quantile(p - epsilon),
          upper: p + epsilon >= 1 ? max : quantile(p + epsilon),
        },
      };
    }),
  };
}

const averagePerRound = ({ value, interval }: RealityMeasure, rounds: number): RealityMeasure => ({
  value: value / rounds,
  ...(interval && { interval: { n: interval.n, lower: interval.lower / rounds, upper: interval.upper / rounds } }),
});

export async function realityLongRun(args: RealityBet & RealityDistributionOptions, control: RunControl = {}) {
  const { model, mass, ev } = roundProfit(args);
  const rows = [];
  for (const rounds of [10, 100, 1_000, 10_000]) {
    const dist = await cumulative(mass, rounds, args, control);
    rows.push({
      rounds, ...dist, confidence: confidence(model, dist.method, 'convolution'), expectedProfit: ev.mul(new Rational(rounds)).toNumber(),
      average: {
        q05: averagePerRound(dist.q05, rounds),
        median: averagePerRound(dist.median, rounds),
        q95: averagePerRound(dist.q95, rounds),
      },
    });
  }
  const methods = new Set(rows.map((row) => row.method));
  return {
    rows, expectedPerRound: ev.toNumber(), positivePossible: mass.at(-1)!.profit > 0,
    confidence: confidence(model, methods.size > 1 ? 'mixed' : rows[0]!.method, 'convolution'),
    sources: model.sources, assumptions: model.assumptions,
  };
}

export async function realitySurvivorship(args: { rounds: number } & RealityStudyOptions, control: RunControl = {}) {
  const rounds = positiveInteger(args.rounds, 500, '세션당 회차');
  const { trials, seed } = studyOptions(args, 10_000);
  const model = modelFor(ROULETTE);
  const stake = REALITY_BASE_STAKE;
  const cfg = defineSession({
    model, betId: 'red', baseUnit: stake, initialBankroll: stake * rounds,
    stop: { ...defineSession().stop, maxRounds: rounds },
  });
  const compiled = compileSession(cfg);
  const all = new RunningStats();
  const winners = new RunningStats();
  let losses = 0;
  await sampleStudy(trials, control, (i) => {
    const { profit } = runSession(compiled, sessionRng(seed, i));
    all.add(profit);
    if (profit > 0) winners.add(profit);
    if (profit < 0) losses++;
  });
  // With a single winner the possible positive outcomes give a conservative interval.
  const observedMean = winners.n === 0 ? null : winners.n === 1
    ? { value: winners.mean, interval: { lower: stake, upper: stake * rounds, n: winners.n } }
    : mean(meanInterval(winners));
  return {
    trials, seed, stake, rounds,
    allMean: mean(meanInterval(all)), allShare: realityValue(1), observedMean,
    lossShare: proportion(estimateProportion(losses, trials)),
    visibleShare: proportion(estimateProportion(winners.n, trials)),
    visibleLossShare: winners.n ? realityValue(0) : null,
    confidence: confidence(model, 'monte-carlo'), sources: model.sources, assumptions: model.assumptions,
  };
}

export async function realityIndependence({ game }: { game: 'roulette' | 'dice' }, control: RunControl = {}) {
  const streak = game === 'dice'
    ? streakExperiment({
      categories: [{ id: 'even', p: 1 / 2 }, { id: 'odd', p: 1 / 2 }],
      target: 'even', streakOf: 'odd', maxK: 6, spins: 250_000, seed: REALITY_SEED,
    })
    : streakExperiment({ target: 'black', streakOf: 'red', maxK: 6, spins: 250_000, seed: REALITY_SEED });
  const shoeModel = modelFor('dragontiger-evolution');
  const shoe = await shoePositionExperiment({
    game: 'dragon-tiger', positions: [1, 50, 100, 150, 190], trials: 4_096, seed: REALITY_SEED,
  }, control);
  const positions = shoe.rows.map(({ position, outcomes }) => ({
    position, ...outcomes.find((outcome) => outcome.outcome === 'DRAGON')!,
  }));
  const late = positions.at(-1)!;
  return {
    game, streak, shoe: { ...shoe, rows: positions }, late, confidence: shoe.confidence,
    sources: [...(game === 'roulette' ? modelFor(ROULETTE).sources : []), ...shoeModel.sources],
  };
}

export interface RealityMartingaleArgs extends RealityStudyOptions {
  rounds: number;
  tableMax: number;
  bankroll: number;
  exactBudget?: Pick<ExactOptions, 'maxStates' | 'maxMillis'>;
}

export async function realityMartingale(args: RealityMartingaleArgs, control: RunControl = {}) {
  const rounds = positiveInteger(args.rounds, 500, '최대 회차');
  const bankroll = positiveInteger(args.bankroll, 100_000_000, '시작 자금');
  const tableMax = positiveInteger(args.tableMax, 100_000_000, '테이블 한도');
  const stake = REALITY_BASE_STAKE;
  if (bankroll < stake || tableMax < stake) throw new RangeError('시작 자금과 테이블 한도는 기본 베팅액 이상이어야 합니다.');
  const { model, ev } = roundProfit({ preset: ROULETTE, betId: 'red', stake });
  const houseEdge = ev.neg().div(new Rational(stake)).toNumber();
  const cfg = defineSession({
    model, betId: 'red', baseUnit: stake, initialBankroll: bankroll,
    strategy: { id: 'martingale' },
    stop: { ...defineSession().stop, maxRounds: rounds, targetProfit: stake },
    table: { minBet: stake, maxBet: tableMax, chip: stake },
  });
  const compiled = compileSession(cfg);
  const attempt = tryExactSession(compiled, { maxStates: 120_000, maxMillis: 1_500, ...args.exactBudget });
  const common = { stake, houseEdge, sources: model.sources, assumptions: model.assumptions };
  if (attempt.method === 'exact') {
    const result = attempt.result;
    return {
      ...common, method: 'exact' as const, confidence: confidence(model, 'exact', 'dp'),
      trials: null, seed: null, fallback: null,
      profitMean: realityValue(result.expectedProfit), wagered: realityValue(result.expectedWagered),
      identity: realityValue(-houseEdge * result.expectedWagered),
      roundExpectations: realityValue(result.expectedProfitViaRoundExpectations),
      positive: realityValue(result.pProfitPositive),
      target: realityValue(result.reasonProbabilities.TARGET_REACHED ?? 0),
      distribution: [...result.finalDistribution].map(([balance, p]) => ({
        profit: balance - bankroll, probability: realityValue(p),
      })).sort((a, b) => a.profit - b.profit),
    };
  }
  const { trials, seed } = studyOptions(args, 12_000);
  const profits = new RunningStats();
  const turnover = new RunningStats();
  const identity = new RunningStats();
  const expected = new RunningStats();
  const bins = new Map<number, number>();
  let targets = 0;
  let positives = 0;
  await sampleStudy(trials, control, (i) => {
    const result = runSession(compiled, sessionRng(seed, i));
    profits.add(result.profit);
    turnover.add(result.wagered);
    identity.add(-houseEdge * result.wagered);
    expected.add(result.expectedProfitSum);
    bins.set(result.profit, (bins.get(result.profit) ?? 0) + 1);
    if (result.reason === 'TARGET_REACHED') targets++;
    if (result.profit > 0) positives++;
  });
  return {
    ...common, method: 'monte-carlo' as const, confidence: confidence(model, 'monte-carlo'),
    trials, seed, fallback: attempt.reason,
    profitMean: mean(meanInterval(profits)), wagered: mean(meanInterval(turnover)),
    identity: mean(meanInterval(identity)), roundExpectations: mean(meanInterval(expected)),
    positive: proportion(estimateProportion(positives, trials)),
    target: proportion(estimateProportion(targets, trials)),
    distribution: [...bins].sort(([a], [b]) => a - b).map(([profit, count]) => ({
      profit, probability: proportion(estimateProportion(count, trials)),
    })),
  };
}

export function realityJackpot(args: { id: string; rounds: number; stake: number }) {
  const option = REALITY_JACKPOTS.find(({ id }) => id === args.id);
  if (!option) throw new RangeError('등록된 고배당 사례를 선택해 주세요.');
  const rounds = positiveInteger(args.rounds, 10_000, '회차');
  const { model, mass, ev } = roundProfit({ ...option, stake: args.stake });
  const hit = mass.at(-1)!;
  if (mass.length !== 2 || mass[0]!.profit !== -args.stake || hit.profit <= 0) {
    throw new RangeError('전액 손실 또는 고정 지급의 두 결과가 필요한 실험입니다.');
  }
  const p = hit.probability.toNumber();
  const atLeastOne = -Math.expm1(rounds * Math.log1p(-p));
  const turnover = args.stake * rounds;
  return {
    rounds, p, atLeastOne, oneIn: 1 / p, payout: hit.profit / args.stake,
    expectation: ev.mul(new Rational(rounds)).toNumber(),
    expectedLoss: ev.neg().mul(new Rational(rounds)).toNumber(),
    // E[hits | hits ≥ 1] = E[hits] / P(hits ≥ 1).
    hitMean: (hit.profit + args.stake) * rounds * p / atLeastOne - turnover,
    confidence: confidence(model, 'exact'), sources: model.sources, assumptions: model.assumptions,
  };
}

export async function realityOpportunityCost(
  args: RealityBet & { occasions: number; turns: number } & RealityDistributionOptions,
  control: RunControl = {},
) {
  const occasions = positiveInteger(args.occasions, 1_000, '지출 횟수');
  const turns = positiveInteger(args.turns, 10, '회당 베팅 횟수');
  const rounds = occasions * turns;
  const { model, ev, mass } = roundProfit(args);
  const principal = args.stake * occasions;
  const turnover = args.stake * rounds;
  const loss = ev.neg().mul(new Rational(rounds));
  const lossMass = mass.map(({ profit, probability }) => ({ profit: -profit + 0, probability })).reverse();
  const { positive: lossShare, ...dist } = await cumulative(lossMass, rounds, args, control);
  return {
    ...dist, lossShare, principal, turnover, rounds, expectedLoss: loss.toNumber(),
    expectedRemaining: new Rational(principal).sub(loss).toNumber(),
    houseEdge: ev.neg().div(new Rational(args.stake)).toNumber(),
    confidence: confidence(model, dist.method, 'convolution'), expectationConfidence: confidence(model, 'exact'),
    sources: model.sources, assumptions: model.assumptions,
  };
}
