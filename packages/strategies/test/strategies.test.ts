import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  STRATEGY_DEFINITIONS,
  fibonacciUnits,
  getStrategyDefinition,
  kellyFraction,
  type BetFacts,
  type BetResult,
  type Strategy,
  type StrategyContext,
  type StrategyEnv,
} from '../src';

const evenMoney: BetFacts = { pWin: 0.446247, pLoss: 0.458597, pPush: 0.095156, winPayout: 1, isBinary: true };
const env: StrategyEnv = { baseUnit: 1000, bet: evenMoney };

function ctx(over: Partial<StrategyContext> = {}): StrategyContext {
  return {
    bankroll: 100_000,
    initialBankroll: 100_000,
    available: 100_000,
    baseUnit: 1000,
    chip: 1000,
    round: 0,
    targetBankroll: null,
    ...over,
  };
}

function make(id: string, params?: Record<string, unknown>): Strategy {
  return getStrategyDefinition(id).create(params, env);
}

/** Feed a W/L script and return the stake (in units) before each result plus the one after. */
function stakes(s: Strategy, script: string, c = ctx()): number[] {
  const out: number[] = [];
  for (const ch of script) {
    const stake = s.nextStake(c);
    out.push(stake / 1000);
    const r: BetResult = ch === 'W' ? 'win' : 'loss';
    s.onResult(r, stake, r === 'win' ? stake : -stake, c);
  }
  out.push(s.nextStake(c) / 1000);
  return out;
}

describe('state transitions', () => {
  it('flat', () => expect(stakes(make('flat'), 'LLWLW')).toEqual([1, 1, 1, 1, 1, 1]));

  it('martingale doubles on loss and resets on win', () => {
    expect(stakes(make('martingale'), 'LLLW')).toEqual([1, 2, 4, 8, 1]);
  });

  it('capped martingale resets (or stops) after N consecutive losses', () => {
    expect(stakes(make('capped-martingale', { lossStreakCap: 3 }), 'LLLL')).toEqual([1, 2, 4, 1, 2]);
    const s = make('capped-martingale', { lossStreakCap: 2, onLossStreakCap: 'stop' });
    stakes(s, 'LL');
    expect(s.wantsStop).toBe(true);
  });

  it('grand martingale: ×2 + 1 unit', () => {
    expect(stakes(make('grand-martingale'), 'LLLW')).toEqual([1, 3, 7, 15, 1]);
  });

  it("d'Alembert: +1 on loss, −1 on win, never below 1", () => {
    expect(stakes(make('dalembert'), 'LLWWWL')).toEqual([1, 2, 3, 2, 1, 1, 2]);
  });

  it("contra d'Alembert", () => {
    expect(stakes(make('contra-dalembert'), 'WWLLL')).toEqual([1, 2, 3, 2, 1, 1]);
  });

  it('reverse martingale and Paroli', () => {
    expect(stakes(make('reverse-martingale'), 'WWWL')).toEqual([1, 2, 4, 8, 1]);
    expect(stakes(make('paroli'), 'WWWW')).toEqual([1, 2, 4, 1, 2]); // bank after 3 wins
    expect(stakes(make('paroli'), 'WWL')).toEqual([1, 2, 4, 1]);
  });

  it('generalized progression: +50% after a loss, reset after a win', () => {
    const s = make('progression', { onLoss: { kind: 'multiply', factor: 1.5 }, onWin: { kind: 'reset' } });
    expect(stakes(s, 'LLW')).toEqual([1, 1.5, 2.25, 1]);
  });

  it('Fibonacci: forward one on loss, back two on win', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(fibonacciUnits)).toEqual([1, 1, 2, 3, 5, 8, 13]);
    expect(stakes(make('fibonacci'), 'LLLLWW')).toEqual([1, 1, 2, 3, 5, 2, 1]);
  });

  it('Labouchere: stake first+last; win crosses off, loss appends', () => {
    // [1,2,3,4] → 5 L → [1,2,3,4,5] → 6 W → [2,3,4] → 6 W → [3] → 3 W → [] → restart [1,2,3,4] → 5
    expect(stakes(make('labouchere'), 'LWWW')).toEqual([5, 6, 6, 3, 5]);
  });

  it('reverse Labouchere: win appends, loss crosses off', () => {
    // [1,2,3,4] → 5 W → [1,2,3,4,5] → 6 L → [2,3,4] → 6 L → [3] → 3
    expect(stakes(make('reverse-labouchere'), 'WLL')).toEqual([5, 6, 6, 3]);
  });

  it('Labouchere caps runaway lists', () => {
    const s = make('labouchere', { sequence: [1], maxLength: 3, onMaxLength: 'stop' });
    stakes(s, 'LLL');
    expect(s.wantsStop).toBe(true);
  });

  it("Oscar's Grind: +1 after a win until the cycle goal, never overshoots", () => {
    const s = make('oscars-grind');
    // L(−1) L(−2) W(+1 → −1, raise to 2) W(stake min(2, needed 2)=2 → +1 goal → reset)
    expect(stakes(s, 'LLWW')).toEqual([1, 1, 1, 2, 1]);
  });

  it('getState/setState round-trips for every strategy (property)', () => {
    const ids = STRATEGY_DEFINITIONS.filter((d) => d.id !== 'bold-play').map((d) => d.id);
    fc.assert(
      fc.property(fc.constantFrom(...ids), fc.array(fc.boolean(), { maxLength: 30 }), fc.array(fc.boolean(), { maxLength: 10 }), (id, a, b) => {
        const s1 = make(id);
        const c = ctx();
        const feed = (s: Strategy, xs: boolean[]) =>
          xs.forEach((w) => {
            const st = s.nextStake(c);
            s.onResult(w ? 'win' : 'loss', st, w ? st : -st, c);
          });
        feed(s1, a);
        const s2 = make(id);
        s2.setState(s1.getState());
        feed(s1, b);
        feed(s2, b);
        expect(s2.getState()).toBe(s1.getState());
        expect(s2.nextStake(c)).toBe(s1.nextStake(c));
        s1.reset();
        expect(s1.getState()).toBe(make(id).getState());
      }),
      { numRuns: 300 },
    );
  });
});

describe('Kelly criterion', () => {
  it('optimal fraction is 0 (no bet) for every negative-EV casino bet', () => {
    expect(kellyFraction(evenMoney)).toBeLessThan(0);
    const banker: BetFacts = { pWin: 0.458597, pLoss: 0.446247, pPush: 0.095156, winPayout: 0.95, isBinary: true };
    expect(kellyFraction(banker)).toBeLessThan(0);
    for (const id of ['kelly', 'fractional-kelly']) {
      expect(make(id).nextStake(ctx())).toBe(0);
      expect(getStrategyDefinition(id).create(undefined, { baseUnit: 1000, bet: banker }).nextStake(ctx())).toBe(0);
    }
  });

  it('textbook positive-edge case (hypothetical): p=0.6 even money → f* = 0.2; half Kelly = 0.1', () => {
    const fav: BetFacts = { pWin: 0.6, pLoss: 0.4, pPush: 0, winPayout: 1, isBinary: true };
    expect(kellyFraction(fav)).toBeCloseTo(0.2, 12);
    const half = getStrategyDefinition('fractional-kelly').create(undefined, { baseUnit: 1000, bet: fav });
    expect(half.nextStake(ctx())).toBeCloseTo(10_000, 6);
  });

  it('pushes do not change the Kelly fraction (conditioning on resolved bets)', () => {
    const withPush: BetFacts = { pWin: 0.54, pLoss: 0.36, pPush: 0.1, winPayout: 1, isBinary: true };
    expect(kellyFraction(withPush)).toBeCloseTo(0.2, 12);
  });

  it('rejects non-binary bets', () => {
    expect(() => kellyFraction({ ...evenMoney, isBinary: false, winPayout: null })).toThrow();
  });
});

describe('proportional strategies', () => {
  it('fixed fraction stakes a share of the current bankroll', () => {
    const s = make('fixed-fraction', { fraction: 0.05 });
    expect(s.nextStake(ctx({ bankroll: 40_000 }))).toBe(2000);
    expect(() => make('fixed-fraction', { fraction: 1.5 })).toThrow();
  });

  it('bold play stakes what reaches the target, capped by what is available', () => {
    const s = make('bold-play');
    expect(s.nextStake(ctx({ bankroll: 30_000, available: 30_000, targetBankroll: 100_000 }))).toBe(30_000);
    expect(s.nextStake(ctx({ bankroll: 80_000, available: 80_000, targetBankroll: 100_000 }))).toBe(20_000);
    const banker = getStrategyDefinition('bold-play').create(undefined, { baseUnit: 1000, bet: { ...evenMoney, winPayout: 0.95 } });
    // need 20,000 at 0.95 → 21,052.6 → rounded up to the chip: 22,000
    expect(banker.nextStake(ctx({ bankroll: 80_000, available: 80_000, targetBankroll: 100_000 }))).toBe(22_000);
  });
});

describe('registry', () => {
  it('every definition has bilingual metadata and creates a working strategy', () => {
    for (const d of STRATEGY_DEFINITIONS) {
      expect(d.name.ko && d.name.en && d.summary.ko && d.summary.en).toBeTruthy();
      const s = d.create(undefined, env);
      expect(typeof s.nextStake(ctx({ targetBankroll: 120_000 }))).toBe('number');
    }
    expect(() => getStrategyDefinition('nope')).toThrow();
  });

  it('invalid parameters are rejected', () => {
    expect(() => make('progression', { initialUnits: 0 })).toThrow();
    expect(() => make('progression', { onLoss: { kind: 'multiply', factor: -1 } })).toThrow();
    expect(() => make('labouchere', { sequence: [] })).toThrow();
  });
});
