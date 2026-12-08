import { Rational } from '@oddscope/core';
import { describe, expect, it } from 'vitest';
import { BLACKJACK_ASSUMED_S17, analyzeBet, blackjackDealerDistribution, buildModel, createBlackjackPolicy, payoutValue, validateRoundModel, type BlackjackRules } from '../src';

const base = BLACKJACK_ASSUMED_S17;
const build = (changes: Partial<BlackjackRules> = {}) => buildModel({ game: 'blackjack', rules: { ...base, ...changes } });
const total = (probabilities: Iterable<Rational>) => [...probabilities].reduce((a, b) => a.add(b), Rational.ZERO);

describe('assumed-rule blackjack', () => {
  it('has a normalized exact distribution and preserves the probability of a paid natural', () => {
    const model = buildModel({ game: 'blackjack' });
    expect(validateRoundModel(model)).toEqual({ ok: true, problems: [] });
    expect(total(model.outcomes.map((o) => o.exact!))).toEqual(Rational.ONE);
    expect(model.outcomes.find((o) => o.id === '3/2')?.exact).toEqual(new Rational(8 * (169 - 8), 169 ** 2));
    expect(model.bets[0]!.maxLossMultiple).toBe(4);
  });

  it('normalizes every dealer distribution and separates a natural from a drawn 21', () => {
    for (const h17 of [false, true]) {
      for (const upcard of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const) {
        const dealer = blackjackDealerDistribution(upcard, h17);
        expect(total(dealer.values())).toEqual(Rational.ONE);
        expect(dealer.get('blackjack') ?? Rational.ZERO).toEqual(new Rational(upcard === 1 ? 4 : upcard === 10 ? 1 : 0, 13));
        expect(dealer.get(21)!.compare(Rational.ZERO)).toBeGreaterThan(0);
      }
    }
  });

  it('reduces EV at 6:5, H17 and without DAS under the other default rules', () => {
    const ev = analyzeBet(build(), 'main').ev;
    const payout = analyzeBet(build({ blackjackPays: [6, 5] }), 'main').ev;
    expect(payout - ev).toBeCloseTo(-0.3 * 8 * (169 - 8) / 169 ** 2, 14);
    expect(analyzeBet(build({ dealerHitsSoft17: true }), 'main').ev).toBeLessThan(ev);
    const noDas = build({ doubleAfterSplit: false });
    expect(analyzeBet(noDas, 'main').ev).toBeLessThan(ev);
    expect(noDas.bets[0]!.maxLossMultiple).toBe(2);
    expect(Object.values(noDas.bets[0]!.payouts).every((p) => Math.abs(payoutValue(p)) <= 2)).toBe(true);
  });

  it('restricts doubles by two-card total and never offers a resplit', () => {
    const nine = { total: 9, soft: false, twoCards: true, afterSplit: false };
    const choose = createBlackjackPolicy({ ...base, doubleOn: '9-11' });
    expect(choose(6, nine)).toBe('double');
    expect(createBlackjackPolicy({ ...base, doubleOn: '10-11' })(6, nine)).toBe('hit');
    expect(choose(6, { ...nine, twoCards: false })).toBe('hit');
    expect(choose(6, { total: 16, soft: false, twoCards: true, pair: 8, afterSplit: true })).toBe('stand');
  });

  it('validates the exposure declared for multi-stake payouts', () => {
    const model = buildModel({ game: 'blackjack' });
    expect(validateRoundModel({ ...model, bets: [{ ...model.bets[0]!, maxLossMultiple: 3 }] }).problems)
      .toContain('bet "main" outcome "-4": loss exceeds reserved exposure');
    expect(validateRoundModel({ ...model, bets: [{ ...model.bets[0]!, maxLossMultiple: 1.5 }] }).problems)
      .toContain('bet "main": invalid maxLossMultiple');
  });
});
