import { Rational } from '@oddscope/core';
import { describe, expect, it } from 'vitest';
import {
  analyzeBet,
  baccaratCounts,
  bankerDrawsAfterPlayerThird,
  createBaccaratModel,
  expectedSettledProfit,
  settle,
  settleWagers,
  validateRoundModel,
  type RoundModel,
} from '../src';

/**
 * Published reference values (Wizard of Odds, checked 2026-11-23):
 *  - https://wizardofodds.com/games/baccarat/basics/  — "Eight-Deck Analysis"
 *  - https://wizardofodds.com/games/baccarat/appendix/6/ — banker wins with six (8 decks)
 */
const PUBLISHED_8D = {
  total: 4998398275503360n,
  bankerWins: 2292252566437888n,
  playerWins: 2230518282592256n,
  ties: 475627426473216n,
  bankerWinsWithSix: 269232304455680n,
  probBanker: 0.458597,
  probPlayer: 0.446247,
  probTie: 0.095156,
  edgeBanker: 0.010579, // printed total return −0.010579 (1.06%)
  edgePlayer: 0.012351, // −0.012351 (1.24%)
  edgeTie8: 0.143596, // −0.143596 (14.36%)
  edgeNoCommission: 0.014581, // −0.014581 (1.46%)
};

describe('baccarat exact enumeration (8 decks)', () => {
  const c = baccaratCounts(8);

  it('integer combination counts equal the published table exactly', () => {
    expect(c.total).toBe(PUBLISHED_8D.total);
    expect(c.bankerWins).toBe(PUBLISHED_8D.bankerWins);
    expect(c.playerWins).toBe(PUBLISHED_8D.playerWins);
    expect(c.ties).toBe(PUBLISHED_8D.ties);
    expect(c.bankerWinsWithSix).toBe(PUBLISHED_8D.bankerWinsWithSix);
    expect(c.bankerWins + c.playerWins + c.ties).toBe(c.total);
  });

  it('total = N(N−1)…(N−5) with N = 416', () => {
    let t = 1n;
    for (let i = 0; i < 6; i++) t *= BigInt(416 - i);
    expect(c.total).toBe(t);
  });

  it('probabilities and house edges match the published 6-decimal values', () => {
    const m = createBaccaratModel();
    const p = (id: string) => m.outcomes.filter((o) => o.id.startsWith(id)).reduce((s, o) => s + o.probability, 0);
    expect(p('BANKER')).toBeCloseTo(PUBLISHED_8D.probBanker, 6);
    expect(p('PLAYER')).toBeCloseTo(PUBLISHED_8D.probPlayer, 6);
    expect(p('TIE')).toBeCloseTo(PUBLISHED_8D.probTie, 6);
    expect(analyzeBet(m, 'banker').houseEdge).toBeCloseTo(PUBLISHED_8D.edgeBanker, 6);
    expect(analyzeBet(m, 'player').houseEdge).toBeCloseTo(PUBLISHED_8D.edgePlayer, 6);
    expect(analyzeBet(m, 'tie').houseEdge).toBeCloseTo(PUBLISHED_8D.edgeTie8, 6);
    const nc = createBaccaratModel({ variant: 'no-commission' });
    expect(analyzeBet(nc, 'banker').houseEdge).toBeCloseTo(PUBLISHED_8D.edgeNoCommission, 6);
  });

  it('exact EVs are rationals derived from the counts', () => {
    const m = createBaccaratModel();
    const ev = analyzeBet(m, 'player').evExact!;
    expect(ev.equals(new Rational(c.playerWins - c.bankerWins, c.total))).toBe(true);
    const sum = m.outcomes.reduce((a, o) => a.add(o.exact!), Rational.ZERO);
    expect(sum.equals(Rational.ONE)).toBe(true);
  });

  it('other deck counts are internally consistent and close to the 8-deck values', () => {
    for (const d of [1, 6]) {
      const k = baccaratCounts(d);
      expect(k.bankerWins + k.playerWins + k.ties).toBe(k.total);
      const pb = new Rational(k.bankerWins, k.total).toNumber();
      expect(Math.abs(pb - 0.4586)).toBeLessThan(0.002);
    }
    expect(() => baccaratCounts(0)).toThrow();
  });

  it('tie paying 9 to 1 changes only the tie bet', () => {
    const m9 = createBaccaratModel({ tiePays: 9 });
    const pt = m9.outcomes.find((o) => o.id === 'TIE')!.probability;
    expect(analyzeBet(m9, 'tie').houseEdge).toBeCloseTo(1 - 10 * pt, 12);
    expect(analyzeBet(m9, 'banker').houseEdge).toBeCloseTo(PUBLISHED_8D.edgeBanker, 6);
  });
});

describe('baccarat third-card rule (banker after player third card)', () => {
  const table: Record<number, number[]> = {
    // banker total → player third-card values on which banker draws
    0: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    1: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    2: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    3: [0, 1, 2, 3, 4, 5, 6, 7, 9],
    4: [2, 3, 4, 5, 6, 7],
    5: [4, 5, 6, 7],
    6: [6, 7],
    7: [],
  };
  it('matches the standard tableau', () => {
    for (let b = 0; b <= 7; b++) {
      for (let v = 0; v <= 9; v++) {
        expect(bankerDrawsAfterPlayerThird(b, v)).toBe(table[b]!.includes(v));
      }
    }
  });
});

describe('payout functions and settlement', () => {
  const m = createBaccaratModel();

  it('model validates; bad models are rejected', () => {
    expect(validateRoundModel(m)).toEqual({ ok: true, problems: [] });
    const bad: RoundModel = {
      ...m,
      outcomes: m.outcomes.map((o) => ({ ...o, probability: o.probability * 0.9, exact: undefined })) as RoundModel['outcomes'],
    };
    expect(validateRoundModel(bad).ok).toBe(false);
  });

  it('tie is a push for banker and player bets', () => {
    const banker = m.bets.find((b) => b.id === 'banker')!;
    expect(settle(1000, banker.payouts.TIE)).toBe(0);
    expect(settle(1000, banker.payouts.BANKER)).toBe(950);
    expect(settle(1000, banker.payouts.PLAYER)).toBe(-1000);
    expect(settle(1010, banker.payouts.BANKER)).toBe(959); // 959.5 → 959 (floor)
  });

  it('several bets on one round are settled against the same outcome', () => {
    const wagers = [
      { betId: 'banker', stake: 1000 },
      { betId: 'tie', stake: 100 },
    ];
    expect(settleWagers(m, wagers, 'TIE')).toBe(0 + 800);
    expect(settleWagers(m, wagers, 'BANKER')).toBe(950 - 100);
    expect(settleWagers(m, wagers, 'PLAYER')).toBe(-1000 - 100);
  });

  it('expected settled profit includes rounding effects', () => {
    const he = analyzeBet(m, 'banker').houseEdge;
    expect(expectedSettledProfit(m, 'banker', 2000)).toBeCloseTo(-he * 2000, 9); // 2000 × 0.95 exact
    // 1010 × 0.95 = 959.5 → 959: rounding costs the player 0.5 on each banker win
    const pb = m.outcomes.filter((o) => o.id.startsWith('BANKER')).reduce((s, o) => s + o.probability, 0);
    expect(expectedSettledProfit(m, 'banker', 1010)).toBeCloseTo(-he * 1010 - 0.5 * pb, 9);
  });

  it('bet analysis: probabilities, binary flag, variance', () => {
    const a = analyzeBet(m, 'player');
    expect(a.pWin + a.pLoss + a.pPush).toBeCloseTo(1, 14);
    expect(a.isBinary).toBe(true);
    expect(a.winPayout).toEqual({ num: 1, den: 1 });
    expect(a.variance).toBeCloseTo(a.pWin + a.pLoss - a.ev ** 2, 12);
    const nc = analyzeBet(createBaccaratModel({ variant: 'no-commission' }), 'banker');
    expect(nc.isBinary).toBe(false); // two different win payouts (1 and 1/2)
  });
});
