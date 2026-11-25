/**
 * PHASE 2 verification: new games inside the session engine, stop-loss modes, trailing stop, new strategies.
 * Every check compares the exact DP with Monte Carlo (same game loop) and the generalized invariant.
 */
import { ScriptedUniform, sessionRng } from '@oddscope/core';
import { MODEL_PRESETS, analyzeBet, buildModel } from '@oddscope/games';
import {
  ConfigError,
  compileSession,
  defineSession,
  exactSession,
  runSession,
  simulate,
  type SessionConfig,
} from '@oddscope/simulation';
import { CompositeStrategy, SequenceStrategy, getStrategyDefinition, type Strategy, type StrategyContext } from '@oddscope/strategies';
import { describe, expect, it } from 'vitest';
import { crossCheckStrategy, stopConfig } from '../src';

const ctx = (bankroll = 10_000): StrategyContext => ({
  bankroll,
  initialBankroll: 10_000,
  available: bankroll,
  baseUnit: 100,
  chip: 100,
  round: 0,
  targetBankroll: null,
});

describe('1-3-2-6 and custom sequence state machines', () => {
  it('1-3-2-6: win → next, loss → first, four wins → first', () => {
    const s = getStrategyDefinition('1-3-2-6').create(undefined, { baseUnit: 100, bet: { pWin: 0.5, pLoss: 0.5, pPush: 0, winPayout: 1, isBinary: true } });
    const stakes: number[] = [];
    for (const r of ['win', 'win', 'loss', 'win', 'win', 'win', 'win', 'win'] as const) {
      stakes.push(s.nextStake(ctx()));
      s.onResult(r, 0, 0, ctx());
    }
    expect(stakes).toEqual([100, 300, 200, 100, 300, 200, 600, 100]);
  });

  it('sequence onComplete "stop" sets wantsStop; state round-trips', () => {
    const s: Strategy = new SequenceStrategy('sequence', { units: [1, 2], onWin: 'reset', onLoss: 'next', onComplete: 'stop' });
    s.onResult('loss', 0, 0, ctx());
    const saved = s.getState();
    s.onResult('loss', 0, 0, ctx());
    expect(s.wantsStop).toBe(true);
    s.setState(saved);
    expect(s.wantsStop).toBe(false);
    expect(s.nextStake(ctx())).toBe(200);
  });

  it('invalid sequences are rejected', () => {
    expect(() => new SequenceStrategy('sequence', { units: [], onWin: 'next', onLoss: 'next', onComplete: 'reset' })).toThrow();
    expect(() => new SequenceStrategy('sequence', { units: [1, 0.5], onWin: 'next', onLoss: 'next', onComplete: 'reset' })).toThrow();
  });

  it('composite switches phase on the profit condition and restores state', () => {
    const env = { baseUnit: 100, bet: { pWin: 0.5, pLoss: 0.5, pPush: 0, winPayout: 1, isBinary: true } };
    const c = new CompositeStrategy('composite', { phases: [{ strategy: { id: 'flat' }, switchWhen: { profitAtMost: -200 } }, { strategy: { id: 'martingale' } }] }, env);
    c.onResult('loss', 100, -100, ctx(9_900));
    expect(c.phaseIndex).toBe(0);
    const saved = c.getState();
    c.onResult('loss', 100, -100, ctx(9_800));
    expect(c.phaseIndex).toBe(1);
    expect(c.nextStake(ctx(9_800))).toBe(100); // martingale starts fresh
    c.onResult('loss', 100, -100, ctx(9_700));
    expect(c.nextStake(ctx(9_700))).toBe(200);
    c.setState(saved);
    expect(c.phaseIndex).toBe(0);
  });
});

describe('no-play baseline', () => {
  it('never bets: profit 0, reason STRATEGY_DECLINED, DP agrees', () => {
    const cfg = defineSession({ strategy: { id: 'no-play' } });
    const s = simulate({ config: cfg, sessions: 1000, seed: 1 });
    expect(s.profit.mean).toBe(0);
    expect(s.reasons.STRATEGY_DECLINED.p).toBe(1);
    const dp = exactSession(cfg);
    expect(dp.reasonProbabilities.STRATEGY_DECLINED).toBe(1);
    expect(dp.expectedWagered).toBe(0);
  });
});

describe('stop-loss: reserve (stake reduced / pre-bet stop) vs after-round (checked after the round)', () => {
  const base = (mode: 'reserve' | 'after-round', insufficientFunds: 'stop' | 'bet-remaining'): SessionConfig =>
    defineSession({
      betId: 'player',
      initialBankroll: 20_000,
      baseUnit: 1_000,
      strategy: { id: 'martingale' },
      stop: stopConfig({ stopLoss: 5_000, stopLossMode: mode, maxRounds: 40 }),
      policies: { insufficientFunds } as SessionConfig['policies'],
    });

  it('reserve mode never loses more than the stop-loss; after-round mode can overshoot it', () => {
    const reserve = exactSession(base('reserve', 'bet-remaining'));
    const after = exactSession(base('after-round', 'stop'));
    const worst = (m: Map<number, number>) => Math.min(...[...m.keys()]);
    expect(20_000 - worst(reserve.finalDistribution)).toBeLessThanOrEqual(5_000);
    expect(20_000 - worst(after.finalDistribution)).toBeGreaterThan(5_000);
  });

  it('after-round: scripted losses 1k, 2k, 4k → loss 7,000 > stop-loss 5,000, reason STOP_LOSS', () => {
    const c = compileSession(base('after-round', 'stop'));
    // Player loses when U lands in BANKER (index 0).
    const r = runSession(c, new ScriptedUniform([0.1, 0.1, 0.1]));
    expect(r.profit).toBe(-7_000);
    expect(r.reason).toBe('STOP_LOSS');
  });

  it('reserve + bet-remaining: the third stake is cut to 2,000 to respect the floor', () => {
    const c = compileSession(base('reserve', 'bet-remaining'));
    const r = runSession(c, new ScriptedUniform([0.1, 0.1, 0.1]));
    expect(r.profit).toBe(-5_000);
    expect(r.wagered).toBe(5_000);
    expect(r.reason).toBe('STOP_LOSS');
  });

  it('reserve + stop: the session ends before the third bet (INSUFFICIENT_FUNDS) at −3,000', () => {
    const c = compileSession(base('reserve', 'stop'));
    const r = runSession(c, new ScriptedUniform([0.1, 0.1, 0.1]));
    expect(r.profit).toBe(-3_000);
    expect(r.reason).toBe('INSUFFICIENT_FUNDS');
  });

  it.each(['reserve', 'after-round'] as const)('%s: DP ⇄ Monte Carlo agree', (mode) => {
    const r = crossCheckStrategy(base(mode, mode === 'reserve' ? 'bet-remaining' : 'stop'), 40_000, 11);
    expect(r.pass, JSON.stringify(r, null, 1)).toBe(true);
  });
});

describe('trailing stop', () => {
  const cfg = defineSession({
    betId: 'player',
    initialBankroll: 20_000,
    baseUnit: 1_000,
    strategy: { id: 'flat' },
    stop: stopConfig({ trailingStop: { activateAt: 3_000, giveBack: 2_000 }, stopLoss: 10_000, maxRounds: 60 }),
  });

  it('scripted: +3k peak then −2k triggers TRAILING_STOP at +1,000', () => {
    const c = compileSession(cfg);
    // Player wins when U lands in PLAYER (0.6); loses on 0.1.
    const r = runSession(c, new ScriptedUniform([0.6, 0.6, 0.6, 0.1, 0.1]));
    expect(r.reason).toBe('TRAILING_STOP');
    expect(r.profit).toBe(1_000);
    expect(r.rounds).toBe(5);
  });

  it('not armed before the activation level', () => {
    const c = compileSession(cfg);
    const r = runSession(c, new ScriptedUniform([0.6, 0.6, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1]));
    expect(r.reason).toBe('STOP_LOSS');
  });

  it('DP ⇄ Monte Carlo agree (peak is part of the DP state)', () => {
    const r = crossCheckStrategy(cfg, 40_000, 12);
    expect(r.pass, JSON.stringify(r, null, 1)).toBe(true);
    expect(exactSession(cfg).reasonProbabilities.TRAILING_STOP!).toBeGreaterThan(0.05);
  });

  it('rejects invalid trailing parameters', () => {
    expect(() => compileSession(defineSession({ stop: stopConfig({ trailingStop: { activateAt: 0, giveBack: 1 } }) }))).toThrow(ConfigError);
  });
});

describe('new strategies: DP ⇄ Monte Carlo', () => {
  const scenario = (strategy: SessionConfig['strategy']) =>
    defineSession({
      betId: 'player',
      initialBankroll: 20_000,
      baseUnit: 1_000,
      strategy,
      stop: stopConfig({ targetProfit: 5_000, stopLoss: 15_000, maxRounds: 25 }),
      policies: { insufficientFunds: 'bet-remaining' } as SessionConfig['policies'],
    });
  it.each([
    { id: '1-3-2-6' },
    { id: 'sequence', params: { units: [1, 2, 4], onWin: 'reset', onLoss: 'next', onComplete: 'stop' } },
    { id: 'composite', params: { phases: [{ strategy: { id: 'flat' }, switchWhen: { lossStreakAtLeast: 2 } }, { strategy: { id: 'dalembert' } }] } },
  ])('$id', (strategy) => {
    const r = crossCheckStrategy(scenario(strategy), 40_000, 13);
    expect(r.pass, JSON.stringify(r, null, 1)).toBe(true);
  });
});

describe('every new game model inside the session engine', () => {
  for (const preset of MODEL_PRESETS) {
    it(`${preset.key}: flat session E[profit] = −HE × E[wagered] exactly (DP) and MC agrees`, () => {
      const model = buildModel(preset.spec);
      const unit = 100;
      const cfg = defineSession({
        model,
        betId: preset.defaultBet,
        initialBankroll: 5_000,
        baseUnit: unit,
        strategy: { id: 'flat' },
        stop: stopConfig({ maxRounds: 30 }),
        table: { minBet: unit, maxBet: null, chip: unit },
      });
      const dp = exactSession(cfg);
      const he = analyzeBet(model, preset.defaultBet).houseEdge;
      // Stake 100 settles without rounding for all payouts used here except fractions of 1/40 and 1/60 (Fan-Tan),
      // so compare with the generalized identity, which includes rounding.
      expect(Math.abs(dp.expectedProfit - dp.expectedProfitViaRoundExpectations)).toBeLessThan(1e-6);
      if (!['fantan-classic'].includes(preset.key)) {
        expect(dp.expectedProfit).toBeCloseTo(-he * dp.expectedWagered, 6);
      }
      const r = crossCheckStrategy(cfg, 20_000, 21);
      expect(r.pass, JSON.stringify(r.means)).toBe(true);
    });
  }
});

describe('multiple bets on the same round (correlated settlement)', () => {
  it('roulette red + black side bet: only zero loses both; DP ⇄ MC agree', () => {
    const model = buildModel({ game: 'roulette', variant: 'european' });
    const cfg = defineSession({
      model,
      betId: 'red',
      sideWagers: [{ betId: 'black', stake: 100 }],
      initialBankroll: 5_000,
      baseUnit: 100,
      strategy: { id: 'flat' },
      stop: stopConfig({ maxRounds: 50 }),
      table: { minBet: 100, maxBet: null, chip: 100 },
    });
    const dp = exactSession(cfg);
    // Each round: −200 with prob 1/37, else 0 → final bankroll is a multiple of 200 below 5,000.
    for (const b of dp.finalDistribution.keys()) expect((5_000 - b) % 200).toBe(0);
    expect(dp.expectedProfit).toBeCloseTo((-200 / 37) * dp.expectedRounds, 6);
    expect(crossCheckStrategy(cfg, 20_000, 22).pass).toBe(true);
  });

  it('baccarat banker + either pair: DP ⇄ MC agree and the invariant holds', () => {
    const model = buildModel({ game: 'baccarat-either-pair' });
    const cfg = defineSession({
      model,
      betId: 'banker',
      sideWagers: [{ betId: 'either-pair', stake: 100 }],
      initialBankroll: 10_000,
      baseUnit: 1_000,
      strategy: { id: 'martingale' },
      stop: stopConfig({ stopLoss: 8_000, maxRounds: 20 }),
      table: { minBet: 1_000, maxBet: null, chip: 100 },
      policies: { insufficientFunds: 'bet-remaining' } as SessionConfig['policies'],
    });
    const r = crossCheckStrategy(cfg, 30_000, 23);
    expect(r.pass, JSON.stringify(r, null, 1)).toBe(true);
  });
});

describe('rare events', () => {
  it('Dragon Tiger suited tie (p ≈ 1.69%): MC proportion within its Wilson interval of the exact value', () => {
    const model = buildModel({ game: 'dragon-tiger', variant: 'pragmatic' });
    const p = analyzeBet(model, 'suited-tie').pWin;
    const cfg = defineSession({
      model,
      betId: 'suited-tie',
      initialBankroll: 100,
      baseUnit: 100,
      strategy: { id: 'flat' },
      stop: stopConfig({ maxRounds: 1 }),
      table: { minBet: 100, maxBet: null, chip: 100 },
    });
    const s = simulate({ config: cfg, sessions: 50_000, seed: 31 });
    const e = s.probabilities.profitPositive;
    expect(e.lower).toBeLessThanOrEqual(p);
    expect(e.upper).toBeGreaterThanOrEqual(p);
  });

  it('a zero-event estimate reports a one-sided upper bound instead of 0%', () => {
    // Specific triple 6 in Sic Bo (p = 1/216) over 50 single-round sessions: usually 0 or very few events.
    const model = buildModel({ game: 'sic-bo', paytable: 'macau' });
    const cfg = defineSession({
      model,
      betId: 'triple-6',
      initialBankroll: 100,
      baseUnit: 100,
      strategy: { id: 'flat' },
      stop: stopConfig({ maxRounds: 1 }),
      table: { minBet: 100, maxBet: null, chip: 100 },
    });
    const s = simulate({ config: cfg, sessions: 50, seed: 3 });
    const e = s.probabilities.profitPositive;
    expect(e.reliability === 'zero-events' || e.reliability === 'low-count').toBe(true);
    expect(e.upper).toBeGreaterThan(0);
  });
});

describe('safe input ranges', () => {
  it('rejects absurd values', () => {
    expect(() => compileSession(defineSession({ initialBankroll: 1e13 }))).toThrow(ConfigError);
    expect(() => compileSession(defineSession({ stop: stopConfig({ maxRounds: 1_000_000 }) }))).toThrow(ConfigError);
    expect(() => compileSession(defineSession({ initialBankroll: 1e11, baseUnit: 1_000 }))).toThrow(ConfigError);
  });
});

describe('reproducibility with new games', () => {
  it('same seed → identical results; split ranges reproduce the whole', () => {
    const cfg = defineSession({
      model: buildModel({ game: 'sic-bo', paytable: 'macau' }),
      betId: 'big',
      initialBankroll: 5_000,
      baseUnit: 100,
      strategy: { id: 'fibonacci' },
      stop: stopConfig({ maxRounds: 40 }),
      table: { minBet: 100, maxBet: null, chip: 100 },
    });
    const c = compileSession(cfg);
    const a = runSession(c, sessionRng(99, 7));
    const b = runSession(c, sessionRng(99, 7));
    expect(a).toEqual(b);
  });
});

describe('exact DP budget and Monte Carlo fallback', () => {
  it('small configurations are solved exactly; huge ones fall back with a reason', async () => {
    const { tryExactSession } = await import('@oddscope/simulation');
    const small = tryExactSession(defineSession({ strategy: { id: 'flat' }, stop: stopConfig({ maxRounds: 20 }) }));
    expect(small.method).toBe('exact');
    if (small.method === 'exact') expect(small.result.stateGrowth.length).toBeGreaterThan(0);
    const big = tryExactSession(
      defineSession({ strategy: { id: 'labouchere' }, initialBankroll: 1_000_000, stop: stopConfig({ maxRounds: 2_000 }) }),
      { maxStates: 5_000 },
    );
    expect(big.method).toBe('monte-carlo');
  });
});
