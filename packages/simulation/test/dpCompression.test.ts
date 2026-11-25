/**
 * PHASE 3 DP acceleration: the compressed DP (canonical strategy keys + merged outcomes) must give exactly the
 * same distribution as the uncompressed PHASE 2 DP, for every strategy and every stop rule that adds state.
 */
import { buildModel } from '@oddscope/games';
import { STRATEGY_DEFINITIONS } from '@oddscope/strategies';
import { describe, expect, it } from 'vitest';
import { defineSession, exactSession, simulate, type ExactSessionResult, type SessionConfig } from '../src';

function stop(o: Partial<SessionConfig['stop']>): SessionConfig['stop'] {
  return { targetProfit: null, stopLoss: null, maxRounds: 22, maxLosingStreak: null, maxWinningStreak: null, time: null, ...o };
}

function expectSame(a: ExactSessionResult, b: ExactSessionResult, label: string): void {
  expect(a.totalMass, label).toBeCloseTo(1, 12);
  expect(b.totalMass, label).toBeCloseTo(1, 12);
  const reasons = new Set([...Object.keys(a.reasonProbabilities), ...Object.keys(b.reasonProbabilities)]) as Set<keyof typeof a.reasonProbabilities>;
  for (const r of reasons) expect(a.reasonProbabilities[r] ?? 0, `${label} ${r}`).toBeCloseTo(b.reasonProbabilities[r] ?? 0, 12);
  expect(a.finalDistribution.size, label).toBe(b.finalDistribution.size);
  for (const [bank, p] of a.finalDistribution) expect(b.finalDistribution.get(bank) ?? -1, `${label} bankroll ${bank}`).toBeCloseTo(p, 12);
  expect(a.expectedWagered, label).toBeCloseTo(b.expectedWagered, 6);
  expect(a.expectedRounds, label).toBeCloseTo(b.expectedRounds, 9);
  expect(a.expectedProfitViaRoundExpectations, label).toBeCloseTo(b.expectedProfitViaRoundExpectations, 6);
  // compression never increases the state space
  expect(a.maxLiveStates, label).toBeLessThanOrEqual(b.maxLiveStates);
}

describe('compressed DP = uncompressed DP', () => {
  const baccarat = buildModel({ game: 'baccarat' });
  for (const def of STRATEGY_DEFINITIONS) {
    it(`${def.id} · baccarat banker · target + stop loss`, () => {
      const cfg = defineSession({
        model: baccarat,
        betId: 'banker',
        initialBankroll: 60_000,
        baseUnit: 1_000,
        strategy: { id: def.id },
        stop: stop({ targetProfit: 15_000, stopLoss: 40_000 }),
        policies: { insufficientFunds: 'bet-remaining' } as SessionConfig['policies'],
      });
      expectSame(exactSession(cfg), exactSession(cfg, { compress: false }), def.id);
    });
  }

  it('streak limits, trailing stop and push reset (state that compression must keep)', () => {
    const cases: SessionConfig[] = [
      defineSession({ model: baccarat, betId: 'player', strategy: { id: 'paroli' }, stop: stop({ maxLosingStreak: 4, maxWinningStreak: 3, maxRounds: 16 }) }),
      defineSession({ model: baccarat, betId: 'banker', strategy: { id: 'capped-martingale' }, stop: stop({ trailingStop: { activateAt: 2_000, giveBack: 1_500 }, maxRounds: 16 }) }),
      defineSession({ model: baccarat, betId: 'banker', strategy: { id: 'labouchere' }, stop: stop({ maxRounds: 16 }), policies: { push: 'reset' } as SessionConfig['policies'] }),
      defineSession({
        model: baccarat,
        betId: 'banker',
        strategy: { id: 'composite', params: { phases: [{ strategy: { id: 'flat' }, switchWhen: { afterRounds: 5 } }, { strategy: { id: 'oscars-grind' } }] } },
        stop: stop({ maxRounds: 16 }),
      }),
      defineSession({
        model: buildModel({ game: 'roulette', variant: 'european' }),
        betId: 'red',
        strategy: { id: 'fibonacci' },
        sideWagers: [{ betId: 'straight-17', stake: 1_000 }],
        stop: stop({ stopLoss: 30_000, maxRounds: 10 }),
      }),
      defineSession({ model: buildModel({ game: 'sic-bo', paytable: 'macau' }), betId: 'big', strategy: { id: 'dalembert' }, stop: stop({ maxRounds: 10 }) }),
    ];
    cases.forEach((cfg, i) => expectSame(exactSession(cfg), exactSession(cfg, { compress: false, maxStates: 3_000_000 }), `case ${i}`));
  });

  it('baccarat flat banker: state space shrinks from O(n³) to O(n²) (PHASE 2 bottleneck)', () => {
    const cfg = defineSession({ model: baccarat, betId: 'banker', initialBankroll: 1_000_000, baseUnit: 10_000, stop: stop({ maxRounds: 40 }) });
    const fast = exactSession(cfg);
    const slow = exactSession(cfg, { compress: false });
    expectSame(fast, slow, 'flat-40');
    // n = 40 rounds: bankroll = B + 9,500w − 10,000l with w + l ≤ 40 → at most 861 distinct values
    expect(fast.maxLiveStates).toBeLessThanOrEqual(861);
    expect(slow.maxLiveStates).toBeGreaterThan(10 * fast.maxLiveStates);
  });

  it('long exact session (300 rounds, previously Monte Carlo only) agrees with Monte Carlo', () => {
    const cfg = defineSession({
      model: baccarat,
      betId: 'banker',
      initialBankroll: 1_000_000,
      baseUnit: 10_000,
      table: { minBet: 10_000, maxBet: 5_000_000, chip: 1_000 },
      stop: stop({ maxRounds: 300, targetProfit: 200_000, stopLoss: 500_000 }),
      policies: { insufficientFunds: 'bet-remaining' } as SessionConfig['policies'],
    });
    const dp = exactSession(cfg, { maxMillis: 20_000 });
    expect(dp.totalMass).toBeCloseTo(1, 10);
    const mc = simulate({ config: cfg, sessions: 20_000, seed: 7 });
    expect(Math.abs(mc.profit.mean - dp.expectedProfit)).toBeLessThan(4.5 * mc.profit.se);
    const pt = dp.reasonProbabilities.TARGET_REACHED ?? 0;
    const se = Math.sqrt((pt * (1 - pt)) / mc.meta.sessions);
    expect(Math.abs(mc.reasons.TARGET_REACHED.k / mc.meta.sessions - pt)).toBeLessThan(4.5 * se);
  });
});
