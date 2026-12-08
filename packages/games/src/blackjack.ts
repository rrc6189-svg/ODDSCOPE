import { Rational } from '@oddscope/core';
import { pays } from './payout';
import { registrySource } from './registry';
import type { RoundModel } from './types';

export interface BlackjackRules {
  dealerHitsSoft17: boolean;
  blackjackPays: readonly [3, 2] | readonly [6, 5];
  doubleOn: 'any2' | '9-11' | '10-11';
  doubleAfterSplit: boolean;
  maxSplitHands: 2;
  splitAcesOneCard: true;
  surrender: 'none' | 'late';
  /** With no hole card, dealer blackjack takes original, split and double stakes. */
  dealerPeek: boolean;
}

export const BLACKJACK_ASSUMED_S17 = {
  dealerHitsSoft17: false,
  blackjackPays: [3, 2],
  doubleOn: 'any2',
  doubleAfterSplit: true,
  maxSplitHands: 2,
  splitAcesOneCard: true,
  surrender: 'none',
  dealerPeek: true,
} as const satisfies BlackjackRules;

const rulesReference = registrySource('onca-blackjack')!;

const CARDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
export type BlackjackCard = typeof CARDS[number];
const cardProbability = (card: BlackjackCard) => new Rational(card === 10 ? 4 : 1, 13);
const cardDraws = CARDS.map((card) => [card, cardProbability(card)] as const);
export type BlackjackDealerResult = 'blackjack' | 'bust' | 17 | 18 | 19 | 20 | 21;
type Distribution<T> = ReadonlyMap<T, Rational>;

interface Score {
  total: number;
  soft: boolean;
}

export interface BlackjackHand extends Score {
  twoCards: boolean;
  pair?: BlackjackCard;
  afterSplit: boolean;
}

export type BlackjackAction = 'stand' | 'hit' | 'double' | 'split' | 'surrender';
export type BlackjackPolicy = (upcard: BlackjackCard, hand: BlackjackHand) => BlackjackAction;

const empty: Score = { total: 0, soft: false };
function addCard(score: Score, card: BlackjackCard): Score {
  const hard = score.total - (score.soft ? 10 : 0) + card;
  const soft = (score.soft || card === 1) && hard <= 11;
  return { total: hard + (soft ? 10 : 0), soft };
}

function twoCards(first: BlackjackCard, second: BlackjackCard, afterSplit = false): BlackjackHand {
  return {
    ...addCard(addCard(empty, first), second),
    twoCards: true,
    pair: first === second ? first : undefined,
    afterSplit,
  };
}

function hit(hand: BlackjackHand, card: BlackjackCard): BlackjackHand {
  return { ...addCard(hand, card), twoCards: false, afterSplit: hand.afterSplit };
}

function weightedAdd<T>(target: Map<T, Rational>, distribution: Distribution<T>, weight: Rational): void {
  for (const [result, probability] of distribution) addMass(target, result, probability.mul(weight));
}

function addMass<T>(target: Map<T, Rational>, result: T, mass: Rational): void {
  target.set(result, (target.get(result) ?? Rational.ZERO).add(mass));
}

const pointMass = <T>(result: T): Distribution<T> => new Map([[result, Rational.ONE]]);

function createDealerSolver(hitsSoft17: boolean) {
  const cache = new Map<number, Distribution<BlackjackDealerResult>>();

  function finish(score: Score): Distribution<BlackjackDealerResult> {
    const { total, soft } = score;
    if (total > 21) return pointMass('bust');
    if (total >= 17 && !(total === 17 && soft && hitsSoft17)) return pointMass(total as BlackjackDealerResult);
    const key = total * 2 + Number(soft);
    const cached = cache.get(key);
    if (cached) return cached;
    const result = new Map<BlackjackDealerResult, Rational>();
    // The hard sum increases by at least one per draw, even when a soft total falls.
    for (const [card, p] of cardDraws) weightedAdd(result, finish(addCard(score, card)), p);
    cache.set(key, result);
    return result;
  }

  return (upcard: BlackjackCard) => {
    const result = new Map<BlackjackDealerResult, Rational>();
    for (const [second, p] of cardDraws) {
      const hand = twoCards(upcard, second);
      weightedAdd(result, hand.total === 21 ? pointMass('blackjack') : finish(hand), p);
    }
    return result;
  };
}

/** Dealer distribution before any peek, conditional on the visible upcard. */
export function blackjackDealerDistribution(upcard: BlackjackCard, dealerHitsSoft17: boolean): Distribution<BlackjackDealerResult> {
  return createDealerSolver(dealerHitsSoft17)(upcard);
}

// Ten ticks per original stake represent halves and fifths exactly.
const TICKS = 10;
function handProfit(total: number, dealer: BlackjackDealerResult): number {
  if (dealer === 'blackjack' || total > 21) return -TICKS;
  if (dealer === 'bust') return TICKS;
  return Math.sign(total - dealer) * TICKS;
}

// ENHC late surrender is conditional on no dealer natural, as it is after a peek.
const surrenderProfit = (dealer: BlackjackDealerResult) => dealer === 'blackjack' ? -TICKS : -TICKS / 2;
const averageDraw = (value: (card: BlackjackCard) => Rational) =>
  cardDraws.reduce((sum, [card, p]) => sum.add(p.mul(value(card))), Rational.ZERO);

function createUpcardPolicy(rules: BlackjackRules, dealer: Distribution<BlackjackDealerResult>) {
  const weights = [...dealer].filter(([result]) => !rules.dealerPeek || result !== 'blackjack');
  // On a peek, the weights sum to P(no dealer blackjack). The common scaling cancels when comparing actions.
  const stand = Array.from({ length: 23 }, (_, total) => weights.reduce(
    (sum, [result, p]) => sum.add(p.mul(new Rational(handProfit(total, result)))), Rational.ZERO,
  ));
  const standValue = (total: number) => stand[Math.min(total, 22)]!;
  const surrendered = weights.reduce(
    (sum, [result, p]) => sum.add(p.mul(new Rational(surrenderProfit(result)))), Rational.ZERO,
  );
  const twice = new Rational(2);
  const cache = new Map<string, { action: BlackjackAction; value: Rational }>();

  // Model assumption: maximize expected net profit using only total, usable ace, pair and action eligibility.
  // This decision policy is used to define the model distribution and is not a betting recommendation.
  function solve(hand: BlackjackHand): { action: BlackjackAction; value: Rational } {
    const { total, soft, pair, twoCards: initial, afterSplit } = hand;
    if (total >= 21) return { action: 'stand', value: standValue(total) };
    const key = `${total}:${+soft}:${+initial}:${pair ?? 0}:${+afterSplit}`;
    const cached = cache.get(key);
    if (cached) return cached;
    let best: { action: BlackjackAction; value: Rational } = { action: 'stand', value: standValue(total) };
    const consider = (action: BlackjackAction, value: Rational) => {
      if (value.compare(best.value) > 0) best = { action, value };
    };
    consider('hit', averageDraw((card) => solve(hit(hand, card)).value));
    const canDouble = initial && (!afterSplit || rules.doubleAfterSplit) && (
      rules.doubleOn === 'any2' || (total <= 11 && total >= (rules.doubleOn === '9-11' ? 9 : 10))
    );
    if (canDouble) consider('double', averageDraw((card) => standValue(addCard(hand, card).total)).mul(twice));
    if (initial && !afterSplit && pair !== undefined) {
      // The two stakes have additive EV. Their dependence on the dealer matters for the distribution below.
      consider('split', averageDraw((card) => {
        const child = twoCards(pair, card, true);
        return pair === 1 ? standValue(child.total) : solve(child).value;
      }).mul(twice));
    }
    if (initial && !afterSplit && rules.surrender === 'late') consider('surrender', surrendered);
    cache.set(key, best);
    return best;
  }

  return (hand: BlackjackHand) => solve(hand).action;
}

function createAnalysis(rules: BlackjackRules) {
  if (rules.maxSplitHands !== 2 || rules.splitAcesOneCard !== true) throw new RangeError('Blackjack requires two split hands and one card to split aces');
  const solveDealer = createDealerSolver(rules.dealerHitsSoft17);
  return new Map(CARDS.map((upcard) => {
    const dealer = solveDealer(upcard);
    return [upcard, { dealer, decide: createUpcardPolicy(rules, dealer) }] as const;
  }));
}

export function createBlackjackPolicy(rules: BlackjackRules): BlackjackPolicy {
  const analysis = createAnalysis(rules);
  return (upcard, hand) => analysis.get(upcard)!.decide(hand);
}

function createProfitSolver(dealer: BlackjackDealerResult, decide: (hand: BlackjackHand) => BlackjackAction) {
  const hitCache = new Map<number, Distribution<number>>();

  function mixDraws(distribution: (card: BlackjackCard) => Distribution<number>): Distribution<number> {
    const mixed = new Map<number, Rational>();
    for (const [card, p] of cardDraws) weightedAdd(mixed, distribution(card), p);
    return mixed;
  }

  function finish(hand: BlackjackHand): Distribution<number> {
    if (hand.total > 21) return pointMass(-TICKS);
    switch (decide(hand)) {
      case 'stand': return pointMass(handProfit(hand.total, dealer));
      case 'surrender': return pointMass(surrenderProfit(dealer));
      case 'double': return mixDraws((card) => pointMass(2 * handProfit(addCard(hand, card).total, dealer)));
      case 'hit': {
        const key = hand.total * 2 + Number(hand.soft);
        const cached = hitCache.get(key);
        if (cached) return cached;
        // After drawing, pair, double and surrender eligibility are gone. The hard sum strictly grows.
        const result = mixDraws((card) => finish(hit(hand, card)));
        hitCache.set(key, result);
        return result;
      }
      case 'split': {
        const pair = hand.pair!;
        const child = mixDraws((card) => {
          const splitHand = twoCards(pair, card, true);
          return pair === 1 ? pointMass(handProfit(splitHand.total, dealer)) : finish(splitHand);
        });
        const combined = new Map<number, Rational>();
        // Replacement makes the two player draws independent *conditional on this same dealer result*.
        for (const [a, p] of child) for (const [b, q] of child) addMass(combined, a + b, p.mul(q));
        return combined;
      }
    }
  }

  return finish;
}

export function createBlackjackModel(rules: BlackjackRules = BLACKJACK_ASSUMED_S17): RoundModel {
  const result = new Map<number, Rational>();
  const naturalPays = TICKS * rules.blackjackPays[0] / rules.blackjackPays[1];
  for (const [upcard, { dealer, decide }] of createAnalysis(rules)) {
    for (const [dealerResult, p] of dealer) {
      const finish = createProfitSolver(dealerResult, decide);
      const dealerMass = cardProbability(upcard).mul(p);
      const dealerNatural = dealerResult === 'blackjack';
      for (const [first, q] of cardDraws) {
        for (const [second, r] of cardDraws) {
          const hand = twoCards(first, second);
          const distribution = hand.total === 21 ? pointMass(dealerNatural ? 0 : naturalPays)
            : dealerNatural && rules.dealerPeek ? pointMass(-TICKS) : finish(hand);
          weightedAdd(result, distribution, dealerMass.mul(q).mul(r));
        }
      }
    }
  }
  const profit = [...result].sort(([a], [b]) => a - b).map(([ticks, exact]) => ({ ratio: new Rational(ticks, TICKS), exact }));
  const [num, den] = rules.blackjackPays;
  const soft17 = rules.dealerHitsSoft17 ? 'H17' : 'S17';
  const holeCard = rules.dealerPeek ? 'peek' : 'ENHC';
  const maxLossMultiple = rules.maxSplitHands * (rules.doubleAfterSplit ? 2 : 1);

  return {
    id: `blackjack-${soft17}-${num}-${den}-${rules.doubleOn}-${Number(rules.doubleAfterSplit)}-${rules.surrender}-${holeCard}`,
    gameId: 'blackjack',
    variant: `${soft17} · ${holeCard}`,
    name: { ko: `블랙잭 가정 규칙 (${soft17} · ${holeCard})`, en: `Assumed-rule blackjack (${soft17} · ${holeCard})` },
    sequenceModel: 'iid-fixed-probability',
    outcomes: profit.map(({ ratio, exact }) => ({
      id: ratio.toString(),
      label: { ko: `${ratio.toNumber()}배`, en: `${ratio.toNumber()}×` },
      probability: exact.toNumber(),
      exact,
    })),
    bets: [{
      id: 'main', group: 'main', name: { ko: '블랙잭 메인', en: 'Blackjack main' },
      maxLossMultiple,
      payouts: Object.fromEntries(profit.map(({ ratio }) => [ratio.toString(), pays(Number(ratio.num), Number(ratio.den))])),
      rounding: 'floor',
    }],
    confidence: 'unverified',
    paytable: {
      status: 'conflicting-sources',
      note: { ko: '제공사 조사에서 딜러 블랙잭 정산 표기가 일치하지 않아 이 모델은 명시한 가정으로 계산합니다.', en: 'Reported dealer blackjack settlements disagree. This model follows the stated assumptions.' },
    },
    sources: [{
      title: rulesReference.title,
      url: rulesReference.url,
      accessed: rulesReference.accessed,
      note: '보조 조사 출처. 딜러 블랙잭 정산 설명이 불일치하며 이 가정 규칙의 계산값을 검증하지 않습니다.',
    }],
    verifiedOn: rulesReference.accessed,
    assumptions: [
      { ko: '가정 규칙 하의 정확값(무한 덱). A와 2~9는 각각 1/13, 10값 카드는 4/13로 매번 독립 추출합니다.', en: 'Exact under assumed rules (infinite deck). Each draw is independent: ace and 2–9 each 1/13, ten-valued cards 4/13.' },
      { ko: '플레이어가 합계에 따라 기대손익이 가장 큰 행동을 택한다고 가정합니다. 베팅 추천과 무관한 계산 가정입니다.', en: 'The model assumes the player chooses the action with the greatest expected net return based on the hand total and eligible actions. This assumption describes the calculation only.' },
      { ko: `원 베팅액의 ${maxLossMultiple}배에 해당하는 최대 손실을 감당할 수 있을 때 라운드를 시작합니다.`, en: `A session starts a round only when it can cover the maximum loss of ${maxLossMultiple} times the initial stake.` },
    ],
    rules: [
      { ko: `${soft17}, 블랙잭 ${num}:${den}, 두 장 더블 ${rules.doubleOn}, 스플릿 후 더블 ${rules.doubleAfterSplit ? '허용' : '불가'}, 서렌더 ${rules.surrender === 'late' ? '레이트' : '없음'}.`, en: `${soft17}, blackjack ${num}:${den}, two-card doubling ${rules.doubleOn}, double after split ${rules.doubleAfterSplit ? 'allowed' : 'disabled'}, surrender ${rules.surrender}.` },
      { ko: '같은 카드 값만 스플릿할 수 있습니다. 최대 두 손, 스플릿 A는 한 장씩, 스플릿 후 21은 일반 21입니다.', en: 'Split only equal card values, to at most two hands. Split aces get one card each. A 21 after splitting is an ordinary 21.' },
      rules.dealerPeek
        ? { ko: '딜러 A 또는 10값 업카드에서 플레이어 행동 전에 블랙잭을 확인합니다.', en: 'With an ace or ten-valued upcard, the dealer checks for blackjack before player decisions.' }
        : { ko: 'ENHC에서는 딜러 블랙잭이 원 베팅·더블·스플릿 추가분을 모두 가져갑니다. 레이트 서렌더도 딜러 블랙잭이면 전액 손실입니다.', en: 'Under ENHC, dealer blackjack takes the original stake and all doubles and splits. Late surrender also loses the full stake against dealer blackjack.' },
    ],
    limitations: [
      { ko: '유한 덱 구성 의존 효과, 제공사별 변형과 인슈어런스·사이드 베팅은 범위 밖입니다.', en: 'Finite-deck composition effects, provider-specific variants, insurance and side bets are outside the model.' },
    ],
  };
}
