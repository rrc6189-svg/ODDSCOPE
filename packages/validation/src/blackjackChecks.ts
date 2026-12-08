import { RunningStats, meanInterval, sessionRng, wilsonInterval } from '@oddscope/core';
import {
  BLACKJACK_ASSUMED_S17, analyzeBet, blackjackDealerDistribution, createBlackjackPolicy,
  type BlackjackCard, type BlackjackHand, type BlackjackPolicy, type BlackjackRules, type RoundModel,
} from '@oddscope/games';

type Draw = () => BlackjackCard;

function score(cards: readonly BlackjackCard[]) {
  let points = cards.reduce<number>((total, card) => total + card, 0);
  const soft = points <= 11 && cards.includes(1);
  if (soft) points += 10;
  return { total: points, soft };
}

export function playDealer(rule: Pick<BlackjackRules, 'dealerHitsSoft17'>, upcard: BlackjackCard, second: BlackjackCard, draw: Draw): number {
  const cards = [upcard, second];
  for (;;) {
    const { total, soft } = score(cards);
    if (total > 17 || (total === 17 && (!soft || !rule.dealerHitsSoft17))) return total;
    cards.push(draw());
  }
}

/** Deal cards and settle actual hands. The only dependency on the exact solver is the selected action. */
export function dealBlackjack(rules: BlackjackRules, decide: BlackjackPolicy, draw: Draw): number {
  const first = draw();
  const upcard = draw();
  const second = draw();
  const playerNatural = first + second === 11 && (first === 1 || second === 1);
  let hole = rules.dealerPeek ? draw() : undefined;
  const dealerNatural = (other: BlackjackCard) => upcard + other === 11 && (upcard === 1 || other === 1);
  if (playerNatural) {
    return dealerNatural(hole ?? draw()) ? 0 : rules.blackjackPays[0] / rules.blackjackPays[1];
  }
  if (hole !== undefined && dealerNatural(hole)) return -1;

  const hands = [{ cards: [first, second], stake: 1, surrendered: false }];
  for (let i = 0; i < hands.length; i++) {
    const hand = hands[i]!;
    if (hand.cards.length === 1) {
      hand.cards.push(draw());
      if (hand.cards[0] === 1) continue;
    }
    for (;;) {
      const value = score(hand.cards);
      if (value.total >= 21) break;
      const twoCards = hand.cards.length === 2;
      const state: BlackjackHand = {
        ...value,
        twoCards,
        pair: twoCards && hand.cards[0] === hand.cards[1] ? hand.cards[0] : undefined,
        afterSplit: hands.length > 1,
      };
      const action = decide(upcard, state);
      if (action === 'hit') {
        hand.cards.push(draw());
        continue;
      }
      if (action === 'double') {
        hand.stake = 2;
        hand.cards.push(draw());
      } else if (action === 'split') {
        hands.push({ cards: [hand.cards.pop()!], stake: 1, surrendered: false });
        hand.cards.push(draw());
        if (hand.cards[0] !== 1) continue;
      } else if (action === 'surrender') {
        hand.surrendered = true;
      }
      break;
    }
  }

  hole ??= draw();
  if (dealerNatural(hole)) return -hands.reduce((sum, hand) => sum + hand.stake, 0);
  const dealer = playDealer(rules, upcard, hole, draw);
  return hands.reduce((sum, hand) => {
    const { total } = score(hand.cards);
    if (hand.surrendered) return sum - 0.5;
    if (total > 21) return sum - hand.stake;
    if (dealer > 21 || total > dealer) return sum + hand.stake;
    return total < dealer ? sum - hand.stake : sum;
  }, 0);
}

function createDraw(seed: number, stream: number): Draw {
  const rng = sessionRng(seed, stream);
  const limit = Math.floor(2 ** 32 / 13) * 13;
  return () => {
    let word = rng.nextU32();
    while (word >= limit) word = rng.nextU32();
    return Math.min(word % 13 + 1, 10) as BlackjackCard;
  };
}

export const BLACKJACK_CHECK_RULES = [
  { label: 'S17 · 3:2 · 피크', rules: BLACKJACK_ASSUMED_S17 },
  { label: 'H17 · 6:5 · 9–11 더블 · 레이트 서렌더 · 피크', rules: {
    ...BLACKJACK_ASSUMED_S17, dealerHitsSoft17: true, blackjackPays: [6, 5], doubleOn: '9-11', surrender: 'late',
  } },
  { label: 'S17 · 3:2 · 레이트 서렌더 · ENHC', rules: { ...BLACKJACK_ASSUMED_S17, surrender: 'late', dealerPeek: false } },
] as const satisfies readonly { label: string; rules: BlackjackRules }[];

// Each comparison uses this interval. Bonferroni gives at least 99% family coverage for up to 100 comparisons.
export const BLACKJACK_CHECK_CONFIDENCE = 1 - 0.01 / 100;

export function compareBlackjackRounds(model: RoundModel, rules: BlackjackRules, trials: number, seed: number) {
  const draw = createDraw(seed, 0);
  const choose = createBlackjackPolicy(rules);
  const stats = new RunningStats();
  const counts = new Map<number, number>();
  for (let i = 0; i < trials; i++) {
    const profit = dealBlackjack(rules, choose, draw);
    stats.add(profit);
    counts.set(profit, (counts.get(profit) ?? 0) + 1);
  }

  const payouts = model.bets[0]!.payouts;
  const rows = model.outcomes.map((outcome) => {
    const { num, den } = payouts[outcome.id]!;
    const profit = num / den;
    const hits = counts.get(profit) ?? 0;
    counts.delete(profit);
    return { profit, expected: outcome.probability, observed: hits / trials, ...wilsonInterval(hits, trials, BLACKJACK_CHECK_CONFIDENCE) };
  });
  const analysis = analyzeBet(model, 'main');
  return { rows, unexpected: [...counts.keys()], analysis, mean: meanInterval(stats, BLACKJACK_CHECK_CONFIDENCE) };
}

export function compareBlackjackDealer(dealerHitsSoft17: boolean, trials: number, seed: number) {
  const upcards = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
  return upcards.map((upcard) => {
    const draw = createDraw(seed, upcard);
    let busts = 0;
    for (let i = 0; i < trials; i++) if (playDealer({ dealerHitsSoft17 }, upcard, draw(), draw) > 21) busts++;
    const dealer = blackjackDealerDistribution(upcard, dealerHitsSoft17);
    return { upcard, dealer, expected: dealer.get('bust')!.toNumber(), observed: busts / trials, ...wilsonInterval(busts, trials, BLACKJACK_CHECK_CONFIDENCE) };
  });
}

