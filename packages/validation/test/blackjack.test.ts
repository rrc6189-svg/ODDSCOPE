import { BLACKJACK_ASSUMED_S17, buildModel, createBlackjackPolicy, type BlackjackCard, type BlackjackPolicy } from '@oddscope/games';
import { describe, expect, it } from 'vitest';
import { BLACKJACK_CHECK_RULES, compareBlackjackDealer, compareBlackjackRounds, dealBlackjack, playDealer } from '../src/blackjackChecks';

function script(...cards: BlackjackCard[]) {
  return () => {
    const card = cards.shift();
    if (card === undefined) throw new Error('unexpected draw');
    return card;
  };
}

const base = BLACKJACK_ASSUMED_S17;
const enhc = { ...base, dealerPeek: false };
const inside = (expected: number, { lower, upper }: { lower: number; upper: number }) => lower <= expected && expected <= upper;

describe('independent blackjack card simulation', () => {
  it('takes all split and double stakes under ENHC and only the original stake after a peek', () => {
    const splitAndDouble: BlackjackPolicy = (_upcard, hand) => hand.afterSplit ? 'double' : 'split';
    expect(dealBlackjack(enhc, splitAndDouble, script(8, 1, 8, 3, 10, 2, 10, 10))).toBe(-4);
    expect(dealBlackjack(base, splitAndDouble, script(8, 1, 8, 10))).toBe(-1);
    expect(dealBlackjack(enhc, () => 'double', script(5, 1, 6, 10, 10))).toBe(-2);
    expect(dealBlackjack(enhc, () => 'double', script(1, 1, 10, 10))).toBe(0);
  });

  it('settles two split aces with one card per hand and one shared dealer', () => {
    const choose: BlackjackPolicy = (_upcard, hand) => {
      if (hand.afterSplit) throw new Error('unexpected split ace decision');
      return 'split';
    };
    expect(dealBlackjack(base, choose, script(1, 6, 1, 10, 10, 7, 2))).toBe(1);
    expect(dealBlackjack(base, choose, script(1, 6, 1, 10, 10, 7, 10))).toBe(2);
  });

  it('settles late surrender against ENHC dealer blackjack as a full loss', () => {
    const rules = { ...enhc, surrender: 'late' } as const;
    const choose = createBlackjackPolicy(rules);
    expect(dealBlackjack(rules, choose, script(10, 10, 6, 1))).toBe(-1);
    expect(dealBlackjack(rules, choose, script(10, 10, 6, 8))).toBe(-0.5);
  });

  it('hits soft 17 under H17 and stands on hard 17 under either rule', () => {
    expect(playDealer(base, 1, 6, script())).toBe(17);
    const h17 = { dealerHitsSoft17: true };
    expect(playDealer(h17, 1, 6, script(2))).toBe(19);
    expect(playDealer(h17, 10, 7, script())).toBe(17);
  });

  it.each(BLACKJACK_CHECK_RULES)('matches exact EV and payout distribution within intervals for $label', ({ rules }) => {
    const model = buildModel({ game: 'blackjack', rules });
    const { rows, unexpected, analysis, mean } = compareBlackjackRounds(model, rules, 250_000, 281);
    expect(unexpected).toEqual([]);
    expect(inside(analysis.ev, mean)).toBe(true);
    for (const row of rows) expect(inside(row.expected, row), `payout ${row.profit}`).toBe(true);
  });

  it('matches simulated bust frequency for every dealer upcard under S17 and H17', () => {
    for (const h17 of [false, true]) {
      for (const row of compareBlackjackDealer(h17, 50_000, 337)) {
        expect(inside(row.expected, row), `H17=${h17}; upcard=${row.upcard}`).toBe(true);
      }
    }
  });
});
