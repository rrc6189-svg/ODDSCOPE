import { RunningStats, estimateProportion, histogram, meanInterval, sessionRng, wilsonInterval, zForConfidence, type MeanEstimate } from '@oddscope/core';
import {
  BACCARAT_OUTCOMES, baccaratCountsFromValues, baccaratProbabilities, baccaratValue, buildModel,
  cardRank, createShoeRules, dealBaccarat, deckCopies, dragonTigerCountsFromCards,
  ShuffledShoe, type ShoeModelSpec, type ShoeOptions,
} from '@oddscope/games';
import { compileSession } from './compile';
import type { SerializableSessionConfig } from './models';
import type { RunControl } from './runner';
import { runSession } from './session';
import { finiteShoeConfidence, shoeStudyConfidence } from './shoeConfidence';

type ShoeGame = 'baccarat' | 'dragon-tiger';
type ShoeResult = (typeof BACCARAT_OUTCOMES)[number] | 'DRAGON' | 'TIGER' | 'SUITED_TIE' | 'UNSUITED_TIE';
const DRAGON_TIGER_OUTCOMES = ['DRAGON', 'TIGER', 'SUITED_TIE', 'UNSUITED_TIE'] as const;

export interface ShoePositionArgs {
  game: ShoeGame;
  decks?: number;
  shoe?: ShoeOptions;
  positions: readonly number[];
  trials: number;
  seed: number;
}

/** Batch across independent shoes/sessions and yield to the worker message queue. */
async function sampleMany(n: number, seed: number, control: RunControl, sample: (i: number) => void): Promise<void> {
  if (!Number.isInteger(n) || n < 100 || n > 1_000_000 || !Number.isSafeInteger(seed)) {
    throw new RangeError('research experiments require 100..1,000,000 samples and an integer seed');
  }
  const chunk = Math.max(1, Math.min(64, control.chunkSize ?? 64));
  for (let i = 0; i < n; i++) {
    if (control.signal?.aborted) throw new Error('cancelled');
    sample(i);
    if ((i + 1) % chunk === 0 && i + 1 < n) {
      control.onProgress?.(i + 1, n);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }
  control.onProgress?.(n, n);
}

function outcomeProbabilities(game: ShoeGame, cards: readonly number[]): Map<ShoeResult, number> {
  if (game === 'baccarat') {
    const values = new Array<number>(10).fill(0);
    cards.forEach((count, card) => { values[baccaratValue(cardRank(card))]! += count; });
    const exact = baccaratProbabilities(baccaratCountsFromValues(values));
    return new Map(BACCARAT_OUTCOMES.map((key) => [key, exact[key].toNumber()]));
  }
  const { total, byRank } = dragonTigerCountsFromCards(cards);
  let below = 0;
  let wins = 0;
  let suited = 0;
  let unsuited = 0;
  for (const r of byRank) {
    wins += below * r.count;
    below += r.count;
    suited += r.suited;
    unsuited += r.count * (r.count - 1) - r.suited;
  }
  return new Map(DRAGON_TIGER_OUTCOMES.map((key, i) => [key, [wins, wins, suited, unsuited][i]! / Number(total)]));
}

function dealStudyRound(game: ShoeGame, draw: () => number): ShoeResult {
  if (game === 'baccarat') return dealBaccarat(draw).outcome;
  const dragon = draw();
  const tiger = draw();
  if (dragon === tiger) return 'SUITED_TIE';
  const d = cardRank(dragon);
  const t = cardRank(tiger);
  return d > t ? 'DRAGON' : d < t ? 'TIGER' : 'UNSUITED_TIE';
}

/** One first shoe per trial. Later positions are conditioned on that shoe reaching the position. */
export async function shoePositionExperiment(args: ShoePositionArgs, control: RunControl = {}) {
  const { game, decks = 8, trials, seed } = args;
  if (game !== 'baccarat' && game !== 'dragon-tiger') throw new RangeError('unsupported shoe game');
  const rules = createShoeRules(decks, game, args.shoe);
  const study = {
    ko: `유한 슈 연구 가정 · ${rules.decks}덱, 컷 뒤 ${rules.cutRemaining}장, 번 카드 ${rules.burn ? '사용' : '생략'}.`,
    en: `Finite-shoe study assumptions: ${rules.decks} decks, cut ${rules.cutRemaining} cards from the end, burn ${rules.burn ? 'enabled' : 'disabled'}.`,
  };
  const outcomes = game === 'baccarat' ? BACCARAT_OUTCOMES : DRAGON_TIGER_OUTCOMES;
  const positions = [...new Set(args.positions)].sort((a, b) => a - b);
  const limit = Math.floor((52 * decks) / (game === 'baccarat' ? 4 : 2));
  if (positions.length === 0 || positions.some((p) => !Number.isInteger(p) || p < 1 || p > limit)) {
    throw new RangeError(`positions must be integers in 1..${limit}`);
  }
  const bins = new Map(positions.map((p) => [p, {
    reached: 0,
    hits: new Map<ShoeResult, number>(),
    conditional: new Map<ShoeResult, RunningStats>(outcomes.map((o) => [o, new RunningStats()])),
  }]));
  const fresh = outcomeProbabilities(game, deckCopies(decks));
  // Sample a fixed, evenly spaced subset of shoes for the costlier exact conditional enumeration.
  const conditionalBudget = Math.min(trials, Math.max(24, Math.min(128, Math.floor(1_536 / positions.length))));
  await sampleMany(trials, seed, control, (i) => {
    const shoe = new ShuffledShoe(rules, sessionRng(seed, i));
    const draw = () => shoe.draw();
    const trackComposition = Math.floor((i + 1) * conditionalBudget / trials) > Math.floor(i * conditionalBudget / trials);
    for (let p = 1; p <= positions.at(-1)! && shoe.canStartRound; p++) {
      const bin = bins.get(p);
      if (bin && trackComposition) {
        for (const [key, probability] of outcomeProbabilities(game, shoe.composition())) bin.conditional.get(key)!.add(probability);
      }
      const outcome = dealStudyRound(game, draw);
      if (bin) {
        bin.reached++;
        bin.hits.set(outcome, (bin.hits.get(outcome) ?? 0) + 1);
      }
    }
  });
  return {
    game, rules, trials, seed,
    confidence: shoeStudyConfidence(game, study, 'monte-carlo'),
    referenceConfidence: shoeStudyConfidence(game, study, 'exact'),
    rows: [...bins].map(([position, b]) => ({
      position,
      reached: estimateProportion(b.reached, trials),
      outcomes: outcomes.map((outcome) => {
        const stats = b.conditional.get(outcome)!;
        const estimate = b.reached >= 20 ? estimateProportion(b.hits.get(outcome) ?? 0, b.reached) : null;
        const reference = fresh.get(outcome)!;
        return {
          outcome, freshProbability: reference, estimate,
          referenceInsideInterval: estimate === null ? null : estimate.lower <= reference && reference <= estimate.upper,
          conditional: stats.n >= 20 ? { ...meanInterval(stats), min: stats.min, max: stats.max } : null,
        };
      }),
    })),
  };
}

export interface ShoeComparisonArgs {
  config: Omit<SerializableSessionConfig, 'model'> & { model: ShoeModelSpec };
  shoe?: ShoeOptions;
  sessions: number;
  seed: number;
}

function varianceInterval(sampleVariance: number, influence: MeanEstimate, nonnegative = false) {
  const z = zForConfidence(influence.confidence);
  const lower = sampleVariance - z * influence.se;
  return {
    value: sampleVariance, n: influence.n, confidence: influence.confidence,
    lower: nonnegative ? Math.max(0, lower) : lower, upper: sampleVariance + z * influence.se,
  };
}

/** Same config and paired seeds. Difference intervals account for the pairing. */
export async function shoeVsIid(args: ShoeComparisonArgs, control: RunControl = {}) {
  const { config, seed, sessions } = args;
  const spec = config.model;
  const iid = compileSession({ ...config, model: buildModel({ ...spec, shoe: undefined }) });
  const finite = compileSession({ ...config, model: buildModel({ ...spec, shoe: args.shoe ?? spec.shoe ?? {} }) });
  if (finite.config.model.sequenceModel !== 'finite-shoe') throw new RangeError('unsupported shoe game');
  const iidMean = new RunningStats();
  const shoeMean = new RunningStats();
  const meanDelta = new RunningStats();
  const iidProfits: number[] = [];
  const shoeProfits: number[] = [];
  let iidLosses = 0;
  let shoeLosses = 0;
  let shoeOnlyLoss = 0;
  let iidOnlyLoss = 0;
  await sampleMany(sessions, seed, control, (i) => {
    const a = runSession(iid, sessionRng(seed, i)).profit;
    const b = runSession(finite, sessionRng(seed, i)).profit;
    iidMean.add(a);
    shoeMean.add(b);
    meanDelta.add(b - a);
    iidProfits.push(a);
    shoeProfits.push(b);
    if (a < 0) iidLosses++;
    if (b < 0) shoeLosses++;
    if (a >= 0 && b < 0) shoeOnlyLoss++;
    if (b >= 0 && a < 0) iidOnlyLoss++;
  });
  const iidSquared = new RunningStats();
  const shoeSquared = new RunningStats();
  const squaredDelta = new RunningStats();
  for (let i = 0; i < sessions; i++) {
    const a = (iidProfits[i]! - iidMean.mean) ** 2;
    const b = (shoeProfits[i]! - shoeMean.mean) ** 2;
    iidSquared.add(a);
    shoeSquared.add(b);
    squaredDelta.add(b - a);
  }
  // Bonferroni bounds for the two discordant-pair probabilities yield a conservative difference interval.
  const gain = wilsonInterval(shoeOnlyLoss, sessions, 0.975);
  const loss = wilsonInterval(iidOnlyLoss, sessions, 0.975);
  const range: [number, number] = [Math.min(iidMean.min, shoeMean.min), Math.max(iidMean.max, shoeMean.max)];
  return {
    sessions, seed, assumptions: finite.config.model.assumptions,
    confidence: finiteShoeConfidence(finite.config.model),
    iid: {
      mean: meanInterval(iidMean), variance: varianceInterval(iidMean.variance, meanInterval(iidSquared), true),
      loss: estimateProportion(iidLosses, sessions),
      histogram: histogram(iidProfits, 40, range),
    },
    finiteShoe: {
      mean: meanInterval(shoeMean), variance: varianceInterval(shoeMean.variance, meanInterval(shoeSquared), true),
      loss: estimateProportion(shoeLosses, sessions),
      histogram: histogram(shoeProfits, 40, range),
    },
    difference: {
      mean: meanInterval(meanDelta), variance: varianceInterval(shoeMean.variance - iidMean.variance, meanInterval(squaredDelta)),
      loss: {
        value: (shoeOnlyLoss - iidOnlyLoss) / sessions, n: sessions, confidence: 0.95,
        lower: gain.lower - loss.upper, upper: gain.upper - loss.lower,
      },
    },
  };
}
