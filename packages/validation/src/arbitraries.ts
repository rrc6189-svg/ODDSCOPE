/**
 * fast-check generators for random — but valid — session configurations.
 */
import fc from 'fast-check';
import { createBaccaratModel, type RoundModel } from '@oddscope/games';
import { DEFAULT_POLICIES, type SessionConfig, type StrategySpec } from '@oddscope/simulation';

const MODELS: RoundModel[] = [createBaccaratModel(), createBaccaratModel({ variant: 'no-commission' }), createBaccaratModel({ tiePays: 9 })];

export const strategyArb: fc.Arbitrary<StrategySpec> = fc.oneof(
  fc.constant({ id: 'flat' }),
  fc.record({ id: fc.constant('fixed-fraction'), params: fc.record({ fraction: fc.double({ min: 0.01, max: 0.5, noNaN: true }) }) }),
  fc.constant({ id: 'kelly' }),
  fc.constant({ id: 'fractional-kelly' }),
  fc.constant({ id: 'martingale' }),
  fc.record({
    id: fc.constant('capped-martingale'),
    params: fc.record({ lossStreakCap: fc.integer({ min: 1, max: 8 }), onLossStreakCap: fc.constantFrom('reset', 'stop') }),
  }),
  fc.constant({ id: 'grand-martingale' }),
  fc.constant({ id: 'dalembert' }),
  fc.constant({ id: 'contra-dalembert' }),
  fc.record({ id: fc.constant('fibonacci'), params: fc.record({ maxIndex: fc.option(fc.integer({ min: 1, max: 12 })), onCap: fc.constantFrom('reset', 'stop') }) }),
  fc.record({
    id: fc.constant('labouchere'),
    params: fc.record({ sequence: fc.array(fc.integer({ min: 1, max: 4 }), { minLength: 1, maxLength: 5 }), maxLength: fc.integer({ min: 5, max: 20 }), onComplete: fc.constantFrom('restart', 'stop') }),
  }),
  fc.constant({ id: 'reverse-labouchere' }),
  fc.constant({ id: 'oscars-grind' }),
  fc.constant({ id: 'reverse-martingale' }),
  fc.record({ id: fc.constant('paroli'), params: fc.record({ winStreakCap: fc.integer({ min: 1, max: 5 }) }) }),
  fc.record({
    id: fc.constant('progression'),
    params: fc.record({
      onLoss: fc.oneof(
        fc.record({ kind: fc.constant('multiply' as const), factor: fc.double({ min: 1, max: 3, noNaN: true }) }),
        fc.record({ kind: fc.constant('add' as const), units: fc.integer({ min: -2, max: 3 }) }),
        fc.constant({ kind: 'reset' as const }),
        fc.constant({ kind: 'same' as const }),
      ),
      onWin: fc.oneof(fc.constant({ kind: 'reset' as const }), fc.constant({ kind: 'same' as const }), fc.record({ kind: fc.constant('add' as const), units: fc.integer({ min: -2, max: 2 }) })),
      maxUnits: fc.option(fc.integer({ min: 1, max: 50 })),
    }),
  }),
);

/** Random valid configuration on a baccarat model. */
export const sessionConfigArb: fc.Arbitrary<SessionConfig> = fc
  .record({
    modelIndex: fc.integer({ min: 0, max: MODELS.length - 1 }),
    betId: fc.constantFrom('banker', 'player', 'tie'),
    chip: fc.constantFrom(100, 500, 1000),
    unitChips: fc.integer({ min: 1, max: 5 }),
    minChips: fc.integer({ min: 1, max: 3 }),
    maxBetChips: fc.option(fc.integer({ min: 3, max: 200 })),
    initialUnits: fc.integer({ min: 1, max: 300 }),
    stopLossFrac: fc.option(fc.double({ min: 0.05, max: 1, noNaN: true })),
    targetUnits: fc.option(fc.integer({ min: 1, max: 100 })),
    maxRounds: fc.integer({ min: 1, max: 150 }),
    maxLosingStreak: fc.option(fc.integer({ min: 1, max: 10 })),
    maxWinningStreak: fc.option(fc.integer({ min: 1, max: 10 })),
    time: fc.option(fc.record({ roundsPerHour: fc.integer({ min: 30, max: 90 }), maxMinutes: fc.integer({ min: 1, max: 120 }) })),
    side: fc.option(fc.record({ betId: fc.constantFrom('tie', 'player'), chips: fc.integer({ min: 1, max: 2 }) })),
    strategy: strategyArb,
    insufficientFunds: fc.constantFrom('stop', 'bet-remaining'),
    tableMax: fc.constantFrom('stop', 'cap'),
    tableMin: fc.constantFrom('raise', 'stop'),
    push: fc.constantFrom('hold', 'reset'),
  })
  .map((r) => {
    const model = MODELS[r.modelIndex]!;
    const baseUnit = r.chip * r.unitChips;
    const minBet = r.chip * r.minChips;
    const initialBankroll = baseUnit * r.initialUnits;
    const stopLoss = r.stopLossFrac === null ? null : Math.max(1, Math.round(initialBankroll * r.stopLossFrac));
    const binary = model.variant === 'standard' || r.betId !== 'banker';
    let strategy = r.strategy;
    if (!binary && (strategy.id === 'kelly' || strategy.id === 'fractional-kelly')) strategy = { id: 'flat' };
    const cfg: SessionConfig = {
      model,
      betId: r.betId,
      sideWagers: r.side && r.side.betId !== r.betId ? [{ betId: r.side.betId, stake: r.side.chips * r.chip }] : [],
      initialBankroll,
      baseUnit,
      strategy,
      stop: {
        targetProfit: r.targetUnits === null ? null : r.targetUnits * baseUnit,
        stopLoss,
        maxRounds: r.maxRounds,
        maxLosingStreak: r.maxLosingStreak,
        maxWinningStreak: r.maxWinningStreak,
        // a valid time limit allows at least one round
        time: r.time && r.time.roundsPerHour * r.time.maxMinutes >= 60 ? r.time : null,
      },
      table: { minBet, maxBet: r.maxBetChips === null ? null : Math.max(minBet, r.maxBetChips * r.chip), chip: r.chip },
      policies: {
        ...DEFAULT_POLICIES,
        insufficientFunds: r.insufficientFunds,
        tableMax: r.tableMax,
        tableMin: r.tableMin,
        push: r.push,
      },
    };
    return cfg;
  });
