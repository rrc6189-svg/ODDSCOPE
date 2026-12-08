import { Rational } from '@oddscope/core';
import { describe, expect, it } from 'vitest';
import {
  BAC_BO_TIE_PAYS,
  MODEL_PRESETS,
  REGISTRY_SOURCES,
  analyzeBet,
  baccaratCounts,
  baccaratPairCounts,
  buildModel,
  createAndarBaharModel,
  createBacBoModel,
  createBaccaratEitherPairModel,
  createDragonTigerModel,
  createFanTanModel,
  createRouletteModel,
  createSicBoModel,
  findBet,
  modelSpecKey,
  settle,
  validateRoundModel,
  type RoundModel,
} from '../src';

/**
 * Published reference values — Wizard of Odds, all pages checked 2026-11-24. House edges are printed to
 * 2–8 decimals; tolerances follow the printed precision.
 */
const he = (m: RoundModel, bet: string) => analyzeBet(m, bet).houseEdge;
const exactEv = (m: RoundModel, bet: string) => analyzeBet(m, bet).evExact!;

describe('all model presets', () => {
  const phase4 = new Set(['baccarat-player-banker-pair', 'baccarat-super-six', 'dragontiger-evolution']);
  const assumed = new Set(['blackjack-assumed-s17']);
  for (const preset of MODEL_PRESETS) {
    it(`${preset.key}: valid, exact probabilities sum to 1, default bet exists, negative EV for every bet`, () => {
      const m = buildModel(preset.spec);
      const v = validateRoundModel(m);
      expect(v.problems).toEqual([]);
      expect(m.outcomes.every((o) => o.exact)).toBe(true);
      expect(() => findBet(m, preset.defaultBet)).not.toThrow();
      for (const b of m.bets) {
        // No bet in any implemented model has a non-negative expectation.
        expect(analyzeBet(m, b.id).ev, `${preset.key}/${b.id}`).toBeLessThan(0);
      }
      if (assumed.has(preset.key)) {
        expect(m.sources.length).toBeGreaterThan(0);
        for (const source of m.sources) {
          expect(REGISTRY_SOURCES.some((s) => s.url === source.url && s.accessed === source.accessed), source.url).toBe(true);
        }
        expect(m.verifiedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(m.sources.some((source) => source.accessed === m.verifiedOn)).toBe(true);
        expect(m.confidence).toBe('unverified');
        expect(m.assumptions.length).toBeGreaterThan(0);
      } else {
        expect(m.sources.length).toBeGreaterThan(0);
        expect(m.verifiedOn).toBe(phase4.has(preset.key) ? '2026-12-09' : '2026-11-24');
      }
      expect(m.paytable).toBeDefined();
    });
  }

  it('model specs are cached by canonical key regardless of property order', () => {
    expect(modelSpecKey({ game: 'roulette', variant: 'american' })).toBe(modelSpecKey({ variant: 'american', game: 'roulette' } as never));
    expect(buildModel({ game: 'roulette', variant: 'american' })).toBe(buildModel({ game: 'roulette', variant: 'american' }));
  });
});

describe('roulette', () => {
  const eu = createRouletteModel('european');
  const us = createRouletteModel('american');
  const lp = createRouletteModel('french-la-partage');
  const ep = createRouletteModel('french-en-prison');

  it('every European bet has house edge exactly 1/37; every American bet (except first five) exactly 1/19', () => {
    for (const b of eu.bets) expect(exactEv(eu, b.id).equals(new Rational(-1, 37))).toBe(true);
    for (const b of us.bets) {
      if (b.id === 'first-five') continue;
      expect(exactEv(us, b.id).equals(new Rational(-1, 19))).toBe(true);
    }
  });

  it('American first five (0-00-1-2-3) pays 6:1 → house edge 3/38 = 7.89%', () => {
    expect(exactEv(us, 'first-five').equals(new Rational(-3, 38))).toBe(true);
    expect(he(us, 'first-five')).toBeCloseTo(0.0789, 4);
  });

  it('La Partage: even-money bets EV −1/74 (published −0.01351351); inside bets unchanged', () => {
    expect(exactEv(lp, 'red').equals(new Rational(-1, 74))).toBe(true);
    expect(analyzeBet(lp, 'red').ev).toBeCloseTo(-0.01351351, 8);
    expect(exactEv(lp, 'straight-17').equals(new Rational(-1, 37))).toBe(true);
  });

  it('En Prison (single imprisonment): win/push/loss and EV match the published table', () => {
    const a = analyzeBet(ep, 'red');
    expect(a.pWin).toBeCloseTo(0.48648649, 8);
    expect(a.pPush).toBeCloseTo(0.01314828, 8);
    expect(a.pLoss).toBeCloseTo(0.50036523, 8);
    expect(a.ev).toBeCloseTo(-0.01387874, 8);
    // Exactly: EV = 18/37 − 18/37 − (1/37)(19/37) = −19/1369.
    expect(exactEv(ep, 'red').equals(new Rational(-19, 1369))).toBe(true);
    // Inside bets are unaffected by the extra spin.
    expect(exactEv(ep, 'dozen-2').equals(new Rational(-1, 37))).toBe(true);
  });

  it('even-money variance: European 1 − (1/37)² ; La Partage lower', () => {
    const v = analyzeBet(eu, 'red').variance;
    expect(v).toBeCloseTo(1 - (1 / 37) ** 2, 12);
    expect(analyzeBet(lp, 'red').variance).toBeLessThan(v);
  });

  it('two bets on the same spin are settled on the same pocket (correlation is exact)', () => {
    // Red and Black never both win; on zero both lose.
    for (const o of eu.outcomes) {
      const r = findBet(eu, 'red').payouts[o.id]!;
      const b = findBet(eu, 'black').payouts[o.id]!;
      expect(r.num > 0 && b.num > 0).toBe(false);
    }
    // La Partage half loss on odd stakes rounds against the player (floor): stake 3 → −2 (not −1.5).
    expect(settle(3, findBet(lp, 'red').payouts['N0']!, 'floor')).toBe(-2);
  });
});

describe('sic bo', () => {
  const mac = createSicBoModel('macau');
  const ac = createSicBoModel('atlantic-city');

  it('216 ordered outcomes collapse to 56 sorted outcomes with exact weights', () => {
    expect(mac.outcomes).toHaveLength(56);
    const sum = mac.outcomes.reduce((s, o) => s.add(o.exact!), Rational.ZERO);
    expect(sum.equals(Rational.ONE)).toBe(true);
  });

  it('big/small house edge 2.78% (exactly 1/36)', () => {
    expect(exactEv(mac, 'big').equals(new Rational(-1, 36))).toBe(true);
    expect(exactEv(mac, 'odd').equals(new Rational(-1, 36))).toBe(true);
    expect(ac.bets.some((b) => b.id === 'odd')).toBe(false);
  });

  it('published house edges for totals, doubles, triples (Macau / Atlantic City)', () => {
    const cases: [string, number, number][] = [
      ['total-4', 0.2917, 0.1528],
      ['total-5', 0.4722, 0.1389],
      ['total-6', 0.3056, 0.1667],
      ['total-7', 0.0972, 0.0972],
      ['total-8', 0.125, 0.125],
      ['total-9', 0.1898, 0.1898],
      ['total-10', 0.125, 0.125],
      ['triple-1', 0.3009, 0.162],
      ['any-triple', 0.3056, 0.1389],
      ['double-1', 0.3333, 0.1852],
    ];
    for (const [bet, m, a] of cases) {
      expect(he(mac, bet), `macau ${bet}`).toBeCloseTo(m, 4);
      expect(he(ac, bet), `ac ${bet}`).toBeCloseTo(a, 4);
    }
  });

  it('single number 7.87% (= 17/216) and domino 16.67% (= 1/6)', () => {
    expect(exactEv(mac, 'single-3').equals(new Rational(-17, 216))).toBe(true);
    expect(exactEv(mac, 'domino-1-2').equals(new Rational(-1, 6))).toBe(true);
  });

  it('single number pays 1/2/3 to 1 — a mixed-payout bet (not binary)', () => {
    const a = analyzeBet(mac, 'single-1');
    expect(a.isBinary).toBe(false);
    expect(a.pWin).toBeCloseTo(91 / 216, 12);
  });
});

describe('bac bo', () => {
  const m = createBacBoModel();
  it('tie probability is Σ ways² / 1296 = 146/1296', () => {
    const tie = m.outcomes.filter((o) => o.id.startsWith('TIE')).reduce((s, o) => s.add(o.exact!), Rational.ZERO);
    expect(tie.equals(new Rational(146, 1296))).toBe(true);
  });
  it('player/banker house edge 1.13% (−0.011265) with 10% loss on tie', () => {
    expect(analyzeBet(m, 'player').ev).toBeCloseTo(-0.011265, 6);
    expect(analyzeBet(m, 'banker').ev).toBeCloseTo(-0.011265, 6);
  });
  it('tie (per source table 88/25/10/6/4) house edge 4.48% = 1 − 1238/1296', () => {
    expect(exactEv(m, 'tie').equals(new Rational(1238 - 1296, 1296))).toBe(true);
    expect(BAC_BO_TIE_PAYS[2]).toBe(88);
  });
  it('is flagged as conflicting-sources', () => {
    expect(m.paytable?.status).toBe('conflicting-sources');
  });
});

describe('fan-tan (5% commission on wins only)', () => {
  const m = createFanTanModel();
  it.each([
    ['fan-1', 0.0375],
    ['nim-1-2', 0.025],
    ['kwok-1-2', 0.025],
    ['nga-tan-1-2-3', 0.0125],
    ['ssh-1-2-3', 0.0125],
  ])('%s house edge %f', (bet, edge) => {
    expect(he(m, bet)).toBeCloseTo(edge, 12);
  });
  it('commission rounding on the settled amount is house-favourable (floor)', () => {
    // Fan pays 2.85× : stake 7 → 19.95 → 19.
    expect(settle(7, findBet(m, 'fan-1').payouts['F1']!, 'floor')).toBe(19);
    // A push returns the stake without commission.
    expect(settle(7, findBet(m, 'nim-1-2').payouts['F2']!, 'floor')).toBe(0);
  });
});

describe('dragon tiger', () => {
  const sa = createDragonTigerModel('sa-gaming');
  const de = createDragonTigerModel('deltin');
  const pp = createDragonTigerModel('pragmatic');

  it('dragon/tiger house edge 3.73% (half the tie probability)', () => {
    expect(he(pp, 'dragon')).toBeCloseTo(0.0373, 4);
    expect(he(pp, 'tiger')).toBeCloseTo(he(pp, 'dragon'), 15);
  });
  it('tie: 8:1 32.77%, 10:1 17.83%, 11:1 10.36%', () => {
    expect(he(sa, 'tie')).toBeCloseTo(0.3277, 4);
    expect(he(de, 'tie')).toBeCloseTo(0.1783, 4);
    expect(he(pp, 'tie')).toBeCloseTo(0.1036, 4);
  });
  it('suited tie 50:1 13.98% (Pragmatic only); big/small 7.69% (= 1/13)', () => {
    expect(he(pp, 'suited-tie')).toBeCloseTo(0.1398, 4);
    expect(sa.bets.some((b) => b.id === 'suited-tie')).toBe(false);
    expect(exactEv(pp, 'dragon-big').equals(new Rational(-1, 13))).toBe(true);
    expect(exactEv(pp, 'dragon-small').equals(new Rational(-1, 13))).toBe(true);
  });
  it('tie probability matches the closed form 13·32·31 / (416·415)', () => {
    const p = pp.outcomes.filter((o) => o.id.startsWith('TIE')).reduce((s, o) => s.add(o.exact!), Rational.ZERO);
    expect(p.equals(new Rational(13 * 32 * 31, 416 * 415))).toBe(true);
  });
});

describe('andar bahar', () => {
  const m = createAndarBaharModel();
  it('Andar wins 51.5006%, Bahar 48.4994%', () => {
    expect(analyzeBet(m, 'andar-090').pWin).toBeCloseTo(0.515006, 6);
    expect(analyzeBet(m, 'bahar-100').pWin).toBeCloseTo(0.484994, 6);
  });
  it.each([
    ['andar-090', 0.0215],
    ['andar-085', 0.0472],
    ['bahar-100', 0.03],
    ['bahar-095', 0.0543],
  ])('%s house edge %f', (bet, edge) => {
    expect(he(m, bet)).toBeCloseTo(edge, 4);
  });
  it('mean number of cards dealt is close to the published ≈13', () => {
    const mean = m.outcomes.reduce((s, o) => s + Number(o.id.slice(1)) * o.probability, 0);
    expect(mean).toBeCloseTo(13, 0);
  });
});

describe('baccarat + either pair', () => {
  it('main-result marginals equal the value-level enumeration exactly (8 and 6 decks)', () => {
    for (const d of [8, 6]) {
      const pc = baccaratPairCounts(d);
      const c = baccaratCounts(d);
      expect(pc.total).toBe(c.total);
      expect(pc.joint.TIE[0] + pc.joint.TIE[1]).toBe(c.ties);
      expect(pc.joint.BANKER_SIX[0] + pc.joint.BANKER_SIX[1]).toBe(c.bankerWinsWithSix);
    }
  });
  it('either pair 5:1 — 8 decks p 0.143817 EV −0.137099; 6 decks p 0.142439 EV −0.145365', () => {
    const m8 = createBaccaratEitherPairModel({ decks: 8 });
    expect(analyzeBet(m8, 'either-pair').pWin).toBeCloseTo(0.143817, 6);
    expect(analyzeBet(m8, 'either-pair').ev).toBeCloseTo(-0.137099, 6);
    const m6 = createBaccaratEitherPairModel({ decks: 6 });
    expect(analyzeBet(m6, 'either-pair').pWin).toBeCloseTo(0.142439, 6);
    expect(analyzeBet(m6, 'either-pair').ev).toBeCloseTo(-0.145365, 6);
  });
  it('banker EV is unchanged by splitting outcomes on the pair flag', () => {
    const m = createBaccaratEitherPairModel();
    expect(analyzeBet(m, 'banker').ev).toBeCloseTo(-0.010579, 6);
  });
  it('the pair is correlated with the main result (not independent)', () => {
    const m = createBaccaratEitherPairModel();
    const p = (id: string) => m.outcomes.find((o) => o.id === id)!.probability;
    const pPair = MAINS.reduce((s, k) => s + p(`${k}|PAIR`), 0);
    const pTie = p('TIE|PAIR') + p('TIE|NOPAIR');
    // Conditional pair rate on ties differs from the unconditional rate.
    expect(Math.abs(p('TIE|PAIR') / pTie - pPair)).toBeGreaterThan(0.001);
  });
});

const MAINS = ['BANKER', 'BANKER_SIX', 'PLAYER', 'TIE'];
