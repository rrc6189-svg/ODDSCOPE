import { sessionRng } from '@oddscope/core';
import { buildModel } from '@oddscope/games';
import { describe, expect, it } from 'vitest';
import {
  compileSession, defineSession, martingaleCycle, realityIndependence, realityJackpot, realityLongRun,
  realityMartingale, realityOpportunityCost, realitySurvivorship, runSession,
} from '../src';

const roulette = { preset: 'roulette-european', betId: 'red', stake: 1_000 };
const martingale = { rounds: 8, tableMax: 128_000, bankroll: 255_000 };

describe('Reality Lab engine', () => {
  it('convolves fixed stakes exactly against the binomial distribution', async () => {
    const result = await realityLongRun({ ...roulette, trials: 100 });
    const p = 18 / 37;
    const choose = [1, 10, 45, 120, 210, 252, 210, 120, 45, 10, 1];
    const masses = choose.map((coefficient, k) => coefficient * p ** k * (1 - p) ** (10 - k));
    const expectedPositive = masses.slice(6).reduce((a, b) => a + b, 0);
    const quantile = (q: number) => {
      let cumulative = 0;
      const k = masses.findIndex((m) => (cumulative += m) >= q);
      return (2 * k - 10) * roulette.stake;
    };
    const row = result.rows[0]!;
    expect(row.method).toBe('exact');
    expect(row.positive.value).toBeCloseTo(expectedPositive, 14);
    expect([row.q05.value, row.median.value, row.q95.value]).toEqual([quantile(0.05), quantile(0.5), quantile(0.95)]);
    expect(row.expectedProfit).toBeCloseTo(-10 * roulette.stake / 37, 12);
    expect(result.rows.at(-1)).toMatchObject({
      method: 'monte-carlo', confidence: { level: 'ESTIMATED' }, positive: { interval: { n: 100 } }, q05: { interval: { n: 100 } },
    });
    expect(result.confidence).toMatchObject({ level: 'PARTIAL', method: 'mixed' });
    expect(result.rows.map(({ confidence }) => confidence.methodLabel.ko))
      .toEqual(['정확 합성곱', '정확 합성곱', '몬테카를로', '몬테카를로']);
  });

  it('matches direct seeded session counts and means before and after selection', async () => {
    const rounds = 10;
    const trials = 256;
    const seed = 23;
    const result = await realitySurvivorship({ rounds, trials, seed });
    const cfg = defineSession({
      model: buildModel({ game: 'roulette', variant: 'european' }),
      betId: 'red', initialBankroll: rounds * 1_000, stop: { ...defineSession().stop, maxRounds: rounds },
    });
    const compiled = compileSession(cfg);
    const profits = Array.from({ length: trials }, (_, i) => runSession(compiled, sessionRng(seed, i)).profit);
    const winners = profits.filter((value) => value > 0);
    const average = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(result.allMean.value).toBeCloseTo(average(profits), 10);
    expect(result.observedMean?.value).toBeCloseTo(average(winners), 10);
    expect(result.observedMean?.interval?.n).toBe(winners.length);
    expect(result.visibleShare.value).toBe(winners.length / trials);
    expect(result.lossShare.value).toBe(profits.filter((value) => value < 0).length / trials);
    expect(result.visibleLossShare?.value).toBe(0);
  });

  it('keeps the exact dice probability flat and aggregates variable finite-shoe conditions', async () => {
    const { streak, shoe, late } = await realityIndependence({ game: 'dice' });
    expect(streak.rows.every((r) => r.theory === 1 / 2 && r.estimate.n > 0)).toBe(true);
    expect(shoe.rows[0]?.conditional?.min).toBe(shoe.rows[0]?.conditional?.max);
    expect(late.conditional!.max).toBeGreaterThan(late.conditional!.min);
    expect(late.conditional!.n).toBeLessThan(shoe.trials);
  });

  it('matches the martingale cycle formula and the optional-stopping identity', async () => {
    const r = await realityMartingale(martingale);
    const cycle = martingaleCycle({ pWin: 18 / 37, pLoss: 19 / 37, levels: 8 });
    expect(r.confidence.level).toBe('EXACT');
    expect(r.target.value).toBeCloseTo(1 - cycle.pFail, 14);
    expect(r.positive.value).toBeCloseTo(r.target.value, 14);
    expect(r.profitMean.value).toBeCloseTo(1_000 * cycle.evPerCycle, 8);
    expect(r.wagered.value).toBeCloseTo(1_000 * cycle.expectedWageredPerCycle, 10);
    expect(r.identity.value).toBeCloseTo(r.profitMean.value, 8);
    expect(r.roundExpectations.value).toBeCloseTo(r.identity.value, 10);
    expect(r.distribution[0]).toMatchObject({ profit: -1_000 * cycle.lossOnFail });
    expect(r.distribution[0]?.probability.value).toBeCloseTo(cycle.pFail, 14);
    const limited = await realityMartingale({ ...martingale, bankroll: 2_000, tableMax: 1_000 });
    expect(limited.target.value).toBeCloseTo(18 / 37, 14);
  });

  it('uses estimated results and intervals when the DP exceeds the budget', async () => {
    const r = await realityMartingale({ ...martingale, exactBudget: { maxStates: 0 }, trials: 256 });
    expect(r).toMatchObject({
      confidence: { level: 'ESTIMATED' }, method: 'monte-carlo', trials: 256, fallback: 'state-limit',
      positive: { interval: { n: 256 } }, profitMean: { interval: { n: 256 } },
    });
    expect(r.roundExpectations.value).toBeCloseTo(r.identity.value, 10);
  });

  it('uses the jackpot complement and conditional mean with the registered payouts', () => {
    const rounds = 100;
    const stake = 1_000;
    const r = realityJackpot({ id: 'sicbo-macau', rounds, stake });
    const p = 1 / 216;
    expect(r.payout).toBe(150);
    expect(r.confidence).toMatchObject({ level: 'UNVERIFIED', method: 'exact' });
    expect(r.confidence.reasons).toContainEqual(expect.objectContaining({ ko: '보조 출처 수치 하의 정확값' }));
    expect(r.p).toBe(p);
    expect(r.oneIn).toBeCloseTo(216, 10);
    expect(r.atLeastOne).toBeCloseTo(1 - (1 - p) ** rounds, 14);
    expect(r.expectation).toBeCloseTo(rounds * stake * (151 * p - 1), 9);
    expect(r.hitMean).toBeCloseTo(stake * (151 * rounds * p / r.atLeastOne - rounds), 9);
    expect(realityJackpot({ id: 'sicbo-atlantic-city', rounds, stake }).payout).toBe(180);
    expect(realityJackpot({ id: 'baccarat-player-pair', rounds, stake }).payout).toBe(11);
    expect(realityJackpot({ id: 'dragontiger-suited-tie', rounds, stake }).payout).toBe(50);
  });

  it('applies the rounded house edge to turnover and keeps the nominal principal', async () => {
    const result = await realityOpportunityCost({ ...roulette, occasions: 52, turns: 3, trials: 100 });
    expect(result.principal).toBe(52_000);
    expect(result.turnover).toBe(156_000);
    expect(result.expectedLoss).toBeCloseTo(result.houseEdge * result.turnover, 10);
    expect(result.expectedRemaining).toBeCloseTo(52_000 - result.expectedLoss, 9);
    const odd = await realityOpportunityCost({ preset: 'baccarat-standard', betId: 'banker', stake: 101, occasions: 1, turns: 1 });
    const model = buildModel({ game: 'baccarat' });
    const banker = model.outcomes.filter((o) => o.id.startsWith('BANKER')).reduce((sum, o) => sum + o.probability, 0);
    const player = model.outcomes.find((o) => o.id === 'PLAYER')!.probability;
    expect(odd.expectedLoss).toBeCloseTo(101 * player - 95 * banker, 12);
    expect([odd.q05.value, odd.median.value, odd.q95.value]).toEqual([-95, 0, 101]);
  });

  it('intercepts cancellation at a Monte Carlo batch boundary', async () => {
    const controller = new AbortController();
    const running = realitySurvivorship({ rounds: 20, trials: 1_000 }, { signal: controller.signal });
    controller.abort();
    await expect(running).rejects.toThrow('cancelled');
  });
});
