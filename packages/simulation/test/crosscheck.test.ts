/**
 * Three-way agreement: closed form ⇄ exact DP ⇄ Monte Carlo, and the expected-profit identities.
 */
import { createBaccaratModel, analyzeBet } from '@oddscope/games';
import { describe, expect, it } from 'vitest';
import {
  defineSession,
  exactSession,
  gamblersRuin,
  martingaleCycle,
  probLosingRunAtLeast,
  runSimulation,
  simulate,
  type SessionConfig,
} from '../src';

const model = createBaccaratModel();
const pPlayer = model.outcomes.find((o) => o.id === 'PLAYER')!.probability;
const pBanker = model.outcomes.filter((o) => o.id.startsWith('BANKER')).reduce((s, o) => s + o.probability, 0);
const hePlayer = analyzeBet(model, 'player').houseEdge;
const heBanker = analyzeBet(model, 'banker').houseEdge;

function stop(o: Partial<SessionConfig['stop']>): SessionConfig['stop'] {
  return { targetProfit: null, stopLoss: null, maxRounds: 100, maxLosingStreak: null, maxWinningStreak: null, time: null, ...o };
}

/** |MC − exact| within z·SE (binomial). */
function expectProportionClose(k: number, n: number, exact: number, z = 4.5): void {
  const se = Math.sqrt((exact * (1 - exact)) / n) + 1e-12;
  expect(Math.abs(k / n - exact)).toBeLessThanOrEqual(z * se);
}

describe("gambler's ruin: closed form = DP = Monte Carlo", () => {
  // Flat 1,000 on Player, start 10 units, stop at 0 or 20 units. maxRounds large enough that P(MAX_ROUNDS) ≈ 0.
  const cfg = defineSession({
    model,
    betId: 'player',
    initialBankroll: 10_000,
    strategy: { id: 'flat' },
    stop: stop({ targetProfit: 10_000, maxRounds: 3000 }),
  });
  const analytic = gamblersRuin({ pWin: pPlayer, pLoss: pBanker, start: 10, target: 20 });
  const dp = exactSession(cfg);

  it('DP equals the closed form', () => {
    expect(dp.reasonProbabilities.MAX_ROUNDS ?? 0).toBeLessThan(1e-12);
    expect(dp.reasonProbabilities.TARGET_REACHED!).toBeCloseTo(analytic.pTarget, 10);
    expect(dp.reasonProbabilities.BANKRUPT!).toBeCloseTo(analytic.pRuin, 10);
    expect(dp.expectedRounds).toBeCloseTo(analytic.expectedRounds, 6);
    expect(dp.totalMass).toBeCloseTo(1, 12);
  });

  it('Monte Carlo agrees within its confidence interval', () => {
    const s = simulate({ config: cfg, sessions: 20_000, seed: 1 });
    expectProportionClose(s.reasons.TARGET_REACHED.k, s.meta.sessions, analytic.pTarget);
    expect(Math.abs(s.rounds.mean - analytic.expectedRounds)).toBeLessThan(4.5 * s.rounds.se);
    expect(s.invariant.pass).toBe(true);
  });

  it('fixed-edge identity holds exactly in the DP: E[profit] = −HE × E[wagered]', () => {
    expect(dp.expectedProfit).toBeCloseTo(-hePlayer * dp.expectedWagered, 6);
  });
});

describe('martingale cycle: closed form = DP = Monte Carlo', () => {
  // 127 units cover 7 levels (1+2+…+64). Target +1 unit = one cycle. Cap 7 → stop.
  const cfg = defineSession({
    model,
    betId: 'player',
    initialBankroll: 127_000,
    strategy: { id: 'capped-martingale', params: { lossStreakCap: 7, onLossStreakCap: 'stop' } },
    stop: stop({ targetProfit: 1000, maxRounds: 10_000 }),
  });
  const a = martingaleCycle({ pWin: pPlayer, pLoss: pBanker, levels: 7 });
  const dp = exactSession(cfg);

  it('P(cycle fails) = q^7 and expected wager per cycle', () => {
    expect(dp.reasonProbabilities.BANKRUPT!).toBeCloseTo(a.pFail, 12);
    expect(dp.reasonProbabilities.TARGET_REACHED!).toBeCloseTo(1 - a.pFail, 12);
    // The closed form counts resolved bets only. The engine also counts stakes placed in push (tie) rounds,
    // which repeat each level a geometric number of times: E[wagered] = closed form / (1 − P(tie)).
    const pTie = 1 - pPlayer - pBanker;
    expect(dp.expectedWagered / 1000).toBeCloseTo(a.expectedWageredPerCycle / (1 - pTie), 9);
    expect(dp.expectedProfit / 1000).toBeCloseTo(a.evPerCycle, 9);
    // the review report's hand calculation: 0.859% failure, −0.0997 units per cycle
    expect(a.pFail).toBeCloseTo(0.00859, 5);
    expect(a.evPerCycle).toBeCloseTo(-0.0996, 3);
  });

  it('Monte Carlo agrees', () => {
    const s = simulate({ config: cfg, sessions: 50_000, seed: 2 });
    expectProportionClose(s.reasons.BANKRUPT.k, s.meta.sessions, a.pFail);
    expect(s.invariant.pass).toBe(true);
  });
});

describe('target probability vs expected value: the +20-unit martingale example', () => {
  const cfg = defineSession({
    model,
    betId: 'player',
    initialBankroll: 127_000,
    strategy: { id: 'capped-martingale', params: { lossStreakCap: 7, onLossStreakCap: 'stop' } },
    stop: stop({ targetProfit: 20_000, maxRounds: 600 }),
  });
  it('high chance of reaching the target, negative expected profit (DP exact)', () => {
    const dp = exactSession(cfg);
    expect(dp.reasonProbabilities.TARGET_REACHED!).toBeGreaterThan(0.83);
    expect(dp.expectedProfit).toBeLessThan(0);
    expect(dp.expectedProfit).toBeCloseTo(-hePlayer * dp.expectedWagered, 6);
  });
});

describe('every P1 strategy: DP = Monte Carlo, generalized identity', () => {
  // Banker bet (0.95 payout + rounding), short sessions so every strategy is solvable exactly.
  const strategies: SessionConfig['strategy'][] = [
    { id: 'flat' },
    { id: 'fixed-fraction', params: { fraction: 0.1 } },
    { id: 'kelly' },
    { id: 'martingale' },
    { id: 'capped-martingale', params: { lossStreakCap: 3 } },
    { id: 'grand-martingale' },
    { id: 'dalembert' },
    { id: 'contra-dalembert' },
    { id: 'fibonacci' },
    { id: 'labouchere' },
    { id: 'reverse-labouchere' },
    { id: 'oscars-grind' },
    { id: 'reverse-martingale' },
    { id: 'paroli' },
    { id: 'progression', params: { onLoss: { kind: 'multiply', factor: 1.5 }, onWin: { kind: 'reset' } } },
    { id: 'bold-play' },
  ];
  for (const strategy of strategies) {
    it(strategy.id, () => {
      const cfg = defineSession({
        model,
        betId: 'banker',
        initialBankroll: 20_000,
        baseUnit: 1000,
        strategy,
        stop: stop({ targetProfit: 5000, stopLoss: 15_000, maxRounds: 25 }),
        policies: { insufficientFunds: 'bet-remaining' } as SessionConfig['policies'],
      });
      const dp = exactSession(cfg);
      expect(dp.totalMass).toBeCloseTo(1, 10);
      const s = simulate({ config: cfg, sessions: 20_000, seed: 3 });
      const n = s.meta.sessions;
      for (const [reason, p] of Object.entries(dp.reasonProbabilities)) {
        expectProportionClose(s.reasons[reason as keyof typeof s.reasons].k, n, p);
      }
      expect(Math.abs(s.profit.mean - dp.expectedProfit)).toBeLessThanOrEqual(4.5 * s.profit.se + 1e-9);
      expect(Math.abs(s.wagered.mean - dp.expectedWagered)).toBeLessThanOrEqual(4.5 * s.wagered.se + 1e-9);
      // generalized identity (Monte Carlo, statistical tolerance)
      expect(s.invariant.pass).toBe(true);
      // stop-loss floor: no session loses more than 15,000
      expect(s.profit.min).toBeGreaterThanOrEqual(-15_000);
    });
  }
});

describe('expected-profit identities in exact arithmetic (DP)', () => {
  it('banker bet with stakes that are multiples of 20: E[profit] = −HE × E[wagered]', () => {
    const cfg = defineSession({
      model,
      betId: 'banker',
      initialBankroll: 20_000,
      baseUnit: 1000,
      strategy: { id: 'dalembert' },
      stop: stop({ targetProfit: 5000, maxRounds: 30 }),
    });
    const dp = exactSession(cfg);
    expect(dp.expectedProfit).toBeCloseTo(-heBanker * dp.expectedWagered, 6);
  });

  it('mixed bets (banker main + tie side bet): Σ of each bet’s conditional expectation', () => {
    const cfg = defineSession({
      model,
      betId: 'banker',
      sideWagers: [{ betId: 'tie', stake: 1000 }],
      initialBankroll: 30_000,
      baseUnit: 1000,
      strategy: { id: 'martingale' },
      stop: stop({ targetProfit: 5000, maxRounds: 20 }),
    });
    const dp = exactSession(cfg);
    const heTie = analyzeBet(model, 'tie').houseEdge;
    // E[profit] = −HE_banker·E[banker wagered] − HE_tie·E[tie wagered]; E[tie wagered] = 1000·E[rounds]
    const tieWagered = 1000 * dp.expectedRounds;
    const bankerWagered = dp.expectedWagered - tieWagered;
    expect(dp.expectedProfit).toBeCloseTo(-heBanker * bankerWagered - heTie * tieWagered, 6);
    // a single "average edge" would be wrong here:
    expect(Math.abs(dp.expectedProfit - -heBanker * dp.expectedWagered)).toBeGreaterThan(100);
  });
});

describe('streak statistics', () => {
  it('P(longest losing streak ≥ 5 in 50 rounds) matches the exact run-length recursion', () => {
    const n = 50;
    const run = 5;
    const cfg = defineSession({ model, betId: 'player', initialBankroll: 1_000_000, stop: stop({ maxRounds: n }) });
    // Exact: state = current losing run; a win resets it, a push (tie) leaves it unchanged.
    let state = new Float64Array(run);
    state[0] = 1;
    let hit = 0;
    const pPush = 1 - pPlayer - pBanker;
    for (let t = 0; t < n; t++) {
      const next = new Float64Array(run);
      for (let j = 0; j < run; j++) {
        const m = state[j]!;
        next[0]! += m * pPlayer;
        next[j]! += m * pPush;
        if (j + 1 === run) hit += m * pBanker;
        else next[j + 1]! += m * pBanker;
      }
      state = next;
    }
    const snap = runSimulation({ config: cfg, sessions: 20_000, seed: 4 });
    const k = snap.perSession!.longestLosingStreak.filter((x) => x >= run).length;
    expectProportionClose(k, snap.count, hit);
    // the no-push helper is the special case pPush = 0
    expect(probLosingRunAtLeast(n, run, 0.5)).toBeCloseTo(
      (() => {
        let st = new Float64Array(run);
        st[0] = 1;
        let h = 0;
        for (let t = 0; t < n; t++) {
          const nx = new Float64Array(run);
          for (let j = 0; j < run; j++) {
            nx[0]! += st[j]! * 0.5;
            if (j + 1 === run) h += st[j]! * 0.5;
            else nx[j + 1]! += st[j]! * 0.5;
          }
          st = nx;
        }
        return h;
      })(),
      12,
    );
  });
});
