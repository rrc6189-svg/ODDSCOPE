/**
 * PHASE 3 engine features: session replay (graph I), exact distribution metrics and sensitivity points (graph J),
 * learning experiments (gambler's fallacy, without replacement, law of large numbers), strategy graph.
 */
import { buildModel } from '@oddscope/games';
import { strategyGraph } from '@oddscope/strategies';
import { describe, expect, it } from 'vitest';
import {
  ROULETTE_COLOURS,
  defineSession,
  dilutionExperiment,
  exactDistributionMetrics,
  exactSession,
  lawOfLargeNumbers,
  longestRunExperiment,
  probLongestRunAtLeast,
  replacementExperiment,
  replaySession,
  runBatch,
  compileSession,
  sensitivityPoint,
  simulate,
  streakExperiment,
  type SessionConfig,
} from '../src';

function stop(o: Partial<SessionConfig['stop']>): SessionConfig['stop'] {
  return { targetProfit: null, stopLoss: null, maxRounds: 100, maxLosingStreak: null, maxWinningStreak: null, time: null, ...o };
}

describe('session replay (graph I)', () => {
  const cfg = defineSession({ initialBankroll: 30_000, strategy: { id: 'martingale' }, stop: stop({ targetProfit: 5_000, stopLoss: 20_000, maxRounds: 150 }) });
  const c = compileSession(cfg);
  const batch = runBatch(c, { config: cfg, sessions: 50, seed: 77 });

  it('replays exactly the session that was counted in the Monte Carlo run', () => {
    for (const i of [0, 7, 31, 49]) {
      const r = replaySession(c, 77, i);
      expect(r.finalBankroll - cfg.initialBankroll).toBe(batch.perSession!.profit[i]);
      expect(r.endRound).toBe(batch.perSession!.rounds[i]);
      expect(r.rounds.length).toBe(r.endRound);
      const md = r.rounds.length ? r.rounds[r.rounds.length - 1]!.maxDrawdownSoFar : 0;
      expect(md).toBe(batch.perSession!.maxDrawdown[i]);
    }
  });

  it('per-round series are consistent (bankroll, cumulative profit, peak, drawdown)', () => {
    const r = replaySession(c, 77, 3);
    let bank = cfg.initialBankroll;
    let peak = bank;
    for (const x of r.rounds) {
      bank += x.profit;
      peak = Math.max(peak, bank);
      expect(x.bankroll).toBe(bank);
      expect(x.cumulativeProfit).toBe(bank - cfg.initialBankroll);
      expect(x.peak).toBe(peak);
      expect(x.drawdown).toBe(peak - bank);
    }
  });

  it('rejects a bad index', () => {
    expect(() => replaySession(c, 1, -1)).toThrow();
  });
});

describe('exact distribution metrics and sensitivity points (graph J)', () => {
  const cfg = defineSession({ initialBankroll: 20_000, strategy: { id: 'flat' }, stop: stop({ maxRounds: 60, stopLoss: 10_000, targetProfit: 5_000 }) });

  it('exact metrics agree with Monte Carlo within sampling error', () => {
    const dp = exactSession(cfg);
    const m = exactDistributionMetrics(dp.finalDistribution, cfg.initialBankroll);
    expect(m.mean).toBeCloseTo(dp.expectedProfit, 9);
    expect(m.pLoss).toBeCloseTo(dp.pProfitNegative, 12);
    const s = simulate({ config: cfg, sessions: 40_000, seed: 2 });
    expect(Math.abs(s.profit.sd - m.sd) / m.sd).toBeLessThan(0.03);
    expect(Math.abs(s.profit.tail.cvar - m.cvar05) / Math.abs(m.cvar05)).toBeLessThan(0.05);
    expect(s.profit.tail.interval!.lower).toBeLessThanOrEqual(m.cvar05);
    expect(s.profit.tail.interval!.upper).toBeGreaterThanOrEqual(m.cvar05);
    expect(m.cvar05).toBeLessThanOrEqual(m.q05);
  });

  it('uses the exact DP when it fits and falls back to Monte Carlo with CIs and the reason', () => {
    const e = sensitivityPoint(cfg);
    expect(e.method).toBe('exact');
    expect(e.expectedProfitLower).toBe(e.expectedProfit);
    const tiny = sensitivityPoint(cfg, { maxStates: 10, sessions: 2_000, seed: 3 });
    expect(tiny.method).toBe('monte-carlo');
    expect(tiny.fallback).toBe('state-limit');
    expect(tiny.sessions).toBe(2_000);
    expect(tiny.expectedProfitLower).toBeLessThan(tiny.expectedProfitUpper);
    // the MC point agrees with the exact point
    expect(e.expectedProfit).toBeGreaterThan(tiny.expectedProfitLower - 1e-9);
    expect(e.expectedProfit).toBeLessThan(tiny.expectedProfitUpper + 1e-9);
  });
});

describe("gambler's fallacy experiments (independent trials)", () => {
  it('P(red | k blacks before) stays at 18/37 for every k (within CI)', () => {
    const e = streakExperiment({ target: 'red', streakOf: 'black', spins: 400_000, seed: 5, maxK: 6 });
    for (const r of e.rows) {
      expect(r.theory).toBeCloseTo(18 / 37, 12);
      expect(r.estimate.n).toBeGreaterThan(0);
      // 4.5-sigma-like check using the Wilson interval widened slightly
      const half = (r.estimate.upper - r.estimate.lower) / 2;
      expect(Math.abs(r.estimate.p - r.theory)).toBeLessThan(2.4 * half + 1e-9);
    }
    // sample sizes shrink with k (≈ (18/37)^k)
    expect(e.rows[6]!.estimate.n).toBeLessThan(e.rows[1]!.estimate.n);
  });

  it('longest-run frequencies match the exact run-length probability', () => {
    const spins = 100;
    const lr = longestRunExperiment({ of: 'black', spins, sequences: 20_000, seed: 9 });
    const atLeast6 = lr.count.slice(6).reduce((a, b) => a + b, 0) / lr.sequences;
    const exact = probLongestRunAtLeast(18 / 37, spins, 6);
    const se = Math.sqrt((exact * (1 - exact)) / lr.sequences);
    expect(Math.abs(atLeast6 - exact)).toBeLessThan(4.5 * se);
    expect(lr.example).toHaveLength(spins);
  });

  it('a past streak is diluted, not repaid: share → p while the mean deficit stays at streak × p', () => {
    const d = dilutionExperiment({ target: 'red', streak: 10, spins: 5_000, sequences: 2_000, seed: 4 });
    const last = d.points[d.points.length - 1]!;
    expect(Math.abs(last.meanShare - d.p)).toBeLessThan(0.005);
    expect(d.points[0]!.meanShare).toBeLessThan(last.meanShare);
    // deficit does not shrink towards 0: its mean stays near streak·p (sampling sd ≈ √(n p q / sequences))
    const sd = Math.sqrt((5_000 * d.p * (1 - d.p)) / 2_000);
    expect(Math.abs(last.meanDeficit - d.theoreticalDeficit)).toBeLessThan(4.5 * sd);
  });

  it('roulette colours sum to one', () => {
    expect(ROULETTE_COLOURS.reduce((a, c) => a + c.p, 0)).toBeCloseTo(1, 15);
  });
});

describe('sampling without replacement', () => {
  it('exact conditional probability rises after blacks (1 deck), simulation agrees', () => {
    const rows = replacementExperiment({ decks: 1, maxK: 5, trials: 60_000, seed: 2 });
    expect(rows[0]!.withoutReplacement).toBeCloseTo(0.5, 15);
    expect(rows[3]!.withoutReplacement).toBeCloseTo(26 / 49, 15);
    for (const r of rows) {
      const se = Math.sqrt((r.withoutReplacement * (1 - r.withoutReplacement)) / r.simulated.n);
      expect(Math.abs(r.simulated.p - r.withoutReplacement)).toBeLessThan(4.5 * se);
      expect(r.withReplacement).toBe(0.5);
    }
  });
  it('the effect shrinks with 8 decks', () => {
    const one = replacementExperiment({ decks: 1, maxK: 4, trials: 10, seed: 1 });
    const eight = replacementExperiment({ decks: 8, maxK: 4, trials: 10, seed: 1 });
    expect(eight[4]!.withoutReplacement - 0.5).toBeLessThan(one[4]!.withoutReplacement - 0.5);
  });
});

describe('law of large numbers', () => {
  const red = [
    { value: 1, p: 18 / 37 },
    { value: -1, p: 19 / 37 },
  ];
  const e = lawOfLargeNumbers({ outcomes: red, rounds: 50_000, paths: 40, seed: 8 });
  it('expected value and sd are exact', () => {
    expect(e.expected).toBeCloseTo(-1 / 37, 15);
    expect(e.sd).toBeCloseTo(Math.sqrt(1 - (1 / 37) ** 2), 12);
  });
  it('running means converge into the 1/√n band; the total keeps spreading as √n', () => {
    const last = e.checkpoints.length - 1;
    const inside = e.paths.filter((p) => p.mean[last]! >= e.meanBand.lower[last]! && p.mean[last]! <= e.meanBand.upper[last]!).length;
    expect(inside).toBeGreaterThanOrEqual(34); // ~95% of 40
    const width = (i: number) => e.totalBand.upper[i]! - e.totalBand.lower[i]!;
    expect(width(last)).toBeGreaterThan(width(0));
    // most paths are behind after 50,000 spins
    expect(e.aheadShare[last]!).toBeLessThan(0.2);
  });
});

describe('strategy graph (rule visualisation)', () => {
  const env = { baseUnit: 1_000, bet: { pWin: 0.4462, pLoss: 0.4586, pPush: 0.0952, winPayout: 1, isBinary: true } };
  it('martingale: loss chain doubles and the win edge returns to the start', () => {
    const g = strategyGraph('martingale', undefined, env, { maxNodes: 12, maxDepth: 8 });
    expect(g.stateful).toBe(true);
    expect(g.lossChain.slice(0, 5).map((x) => x.stakeUnits)).toEqual([1, 2, 4, 8, 16]);
    expect(g.lossChain[4]!.cumulativeLossUnits).toBe(1 + 2 + 4 + 8);
    const start = g.nodes[0]!;
    for (const e of g.edges.filter((x) => x.result === 'win')) expect(g.nodes[e.to]!.key).toBe(start.key);
  });
  it('flat has one state (streak counters are not behaviour)', () => {
    const g = strategyGraph('flat', undefined, env);
    expect(g.nodes).toHaveLength(1);
    expect(g.truncated).toBe(false);
  });
  it('1-3-2-6 cycles through four states', () => {
    const g = strategyGraph('1-3-2-6', undefined, env);
    expect(g.nodes.map((n) => n.stakeUnits).sort()).toEqual([1, 2, 3, 6]);
  });
  it('capped martingale stops growing at its cap', () => {
    const g = strategyGraph('capped-martingale', undefined, env, { chain: 10 });
    expect(Math.max(...g.lossChain.map((x) => x.stakeUnits))).toBe(32);
  });
  it('proportional strategies are reported as state-free', () => {
    expect(strategyGraph('fixed-fraction', undefined, env).stateful).toBe(false);
  });
  it('every strategy produces a graph without throwing', async () => {
    const { STRATEGY_DEFINITIONS } = await import('@oddscope/strategies');
    for (const d of STRATEGY_DEFINITIONS) {
      if (d.requires?.target) continue;
      expect(() => strategyGraph(d.id, undefined, env), d.id).not.toThrow();
    }
  });
});

describe('models used by learning views', () => {
  it('roulette red payout values are ±1', () => {
    const m = buildModel({ game: 'roulette', variant: 'european' });
    const bet = m.bets.find((b) => b.id === 'red')!;
    const values = new Set(Object.values(bet.payouts).map((p) => p.num / p.den));
    expect([...values].sort()).toEqual([-1, 1]);
  });
});
