/**
 * Simple card games: Dragon Tiger (one card each side) and Andar Bahar (deal until the joker's rank repeats).
 * Probabilities are exact from the starting composition of the shoe / deck.
 */
import { Rational } from '@oddscope/core';
import type { LocalizedText } from '@oddscope/shared';
import { LOSS, pays } from './payout';
import { cardRank, compositionSize, deckCopies } from './shoe';
import type { BetDef, OutcomeDef, Payout, RoundModel } from './types';

const RANK_LABEL = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

// =================================================================================================
// Dragon Tiger
// =================================================================================================

export type DragonTigerVariant = 'sa-gaming' | 'deltin' | 'pragmatic' | 'evolution';

interface DragonTigerRules {
  tiePays: number;
  suitedTiePays?: number;
  provider: string;
  decks: number;
}

export const DRAGON_TIGER_RULES: Record<DragonTigerVariant, DragonTigerRules> = {
  'sa-gaming': { tiePays: 8, provider: 'SA Gaming', decks: 8 },
  deltin: { tiePays: 10, provider: 'Deltin (India)', decks: 8 },
  pragmatic: { tiePays: 11, suitedTiePays: 50, provider: 'Pragmatic Play', decks: 8 },
  evolution: { tiePays: 11, suitedTiePays: 50, provider: 'Evolution', decks: 8 },
};

export function dragonTigerOutcome(dragon: number, tiger: number): string {
  const d = cardRank(dragon) + 1;
  const t = cardRank(tiger) + 1;
  return d !== t ? `D${d}T${t}` : `TIE${d}${dragon === tiger ? 'S' : 'U'}`;
}

/** Internal exact ordered-pair counts. Four suit counts per rank preserve suited ties. */
export function dragonTigerCountsFromCards(cards: readonly number[]) {
  const n = compositionSize(cards, 52, 2);
  const byRank = Array.from({ length: 13 }, (_, r) => {
    const suits = cards.slice(r * 4, r * 4 + 4);
    return {
      count: suits.reduce((sum, k) => sum + k, 0),
      suited: suits.reduce((sum, k) => sum + k * (k - 1), 0),
    };
  });
  return { total: BigInt(n * (n - 1)), byRank };
}

export function dragonTigerProbabilities(cards: readonly number[]): ReadonlyMap<string, Rational> {
  const { total, byRank } = dragonTigerCountsFromCards(cards);
  const outcomes = new Map<string, Rational>();
  for (const [d, dragon] of byRank.entries()) {
    for (const [t, tiger] of byRank.entries()) {
      if (d !== t) outcomes.set(`D${d + 1}T${t + 1}`, new Rational(dragon.count * tiger.count, total));
    }
    outcomes.set(`TIE${d + 1}S`, new Rational(dragon.suited, total));
    outcomes.set(`TIE${d + 1}U`, new Rational(dragon.count * (dragon.count - 1) - dragon.suited, total));
  }
  return outcomes;
}

/**
 * Outcomes: `D{d}T{t}` for different ranks (1 = Ace … 13 = King), and `TIE{r}S` / `TIE{r}U` for a tie on rank r
 * that is suited (same suit, identical card) or not. Two cards drawn from a full shoe without replacement.
 */
export function createDragonTigerModel(variant: DragonTigerVariant = 'pragmatic'): RoundModel {
  const rules = DRAGON_TIGER_RULES[variant];
  const probabilities = dragonTigerProbabilities(deckCopies(rules.decks));
  const outcomes: (OutcomeDef & { d: number; t: number; suited: boolean })[] = [];
  for (let d = 1; d <= 13; d++)
    for (let t = 1; t <= 13; t++) {
      if (d !== t) {
        const exact = probabilities.get(`D${d}T${t}`)!;
        outcomes.push({ id: `D${d}T${t}`, label: { ko: `드래곤 ${RANK_LABEL[d - 1]} · 타이거 ${RANK_LABEL[t - 1]}`, en: `Dragon ${RANK_LABEL[d - 1]} · Tiger ${RANK_LABEL[t - 1]}` }, probability: exact.toNumber(), exact, d, t, suited: false });
      } else {
        const suited = probabilities.get(`TIE${d}S`)!;
        const unsuited = probabilities.get(`TIE${d}U`)!;
        const r = RANK_LABEL[d - 1];
        outcomes.push({ id: `TIE${d}S`, label: { ko: `타이 ${r} (같은 무늬)`, en: `Tie ${r} (suited)` }, probability: suited.toNumber(), exact: suited, d, t, suited: true });
        outcomes.push({ id: `TIE${d}U`, label: { ko: `타이 ${r} (다른 무늬)`, en: `Tie ${r} (unsuited)` }, probability: unsuited.toNumber(), exact: unsuited, d, t, suited: false });
      }
    }
  const bet = (id: string, name: LocalizedText, group: string, f: (o: { d: number; t: number; suited: boolean }) => Payout, description: LocalizedText): BetDef => {
    const payouts: Record<string, Payout> = {};
    for (const o of outcomes) payouts[o.id] = f(o);
    return { id, name, group, description, payouts, rounding: 'floor' };
  };
  const halfLoss = pays(-1, 2);
  const bets: BetDef[] = [
    bet('dragon', { ko: '드래곤', en: 'Dragon' }, 'main', (o) => (o.d === o.t ? halfLoss : o.d > o.t ? pays(1) : LOSS),
      { ko: '드래곤 카드가 높으면 1:1. 타이면 베팅액의 절반을 잃음. A가 가장 낮음.', en: 'Pays 1 to 1 if Dragon is higher; loses half on a tie. Ace is low.' }),
    bet('tiger', { ko: '타이거', en: 'Tiger' }, 'main', (o) => (o.d === o.t ? halfLoss : o.t > o.d ? pays(1) : LOSS),
      { ko: '타이거 카드가 높으면 1:1. 타이면 베팅액의 절반을 잃음.', en: 'Pays 1 to 1 if Tiger is higher; loses half on a tie.' }),
    bet('tie', { ko: `타이 (${rules.tiePays}:1)`, en: `Tie (${rules.tiePays} to 1)` }, 'main', (o) => (o.d === o.t ? pays(rules.tiePays) : LOSS),
      { ko: `두 카드의 랭크가 같으면 ${rules.tiePays}:1.`, en: `Pays ${rules.tiePays} to 1 if both ranks are equal.` }),
    bet('dragon-big', { ko: '드래곤 빅 (8–K)', en: 'Dragon Big (8–K)' }, 'side', (o) => (o.d >= 8 ? pays(1) : LOSS),
      { ko: '드래곤 카드가 8–K이면 1:1. 7은 패배.', en: 'Pays 1 to 1 if Dragon is 8–K; a 7 loses.' }),
    bet('dragon-small', { ko: '드래곤 스몰 (A–6)', en: 'Dragon Small (A–6)' }, 'side', (o) => (o.d <= 6 ? pays(1) : LOSS),
      { ko: '드래곤 카드가 A–6이면 1:1. 7은 패배.', en: 'Pays 1 to 1 if Dragon is A–6; a 7 loses.' }),
  ];
  if (variant === 'evolution') bets.splice(3);
  if (rules.suitedTiePays) {
    const st = rules.suitedTiePays;
    bets.push(bet('suited-tie', { ko: `수티드 타이 (${st}:1)`, en: `Suited Tie (${st} to 1)` }, 'side', (o) => (o.suited ? pays(st) : LOSS),
      { ko: `두 카드가 랭크와 무늬까지 같으면 ${st}:1.`, en: `Pays ${st} to 1 if both cards have the same rank and suit.` }));
  }

  return {
    id: `dragontiger-${variant}`,
    gameId: 'dragon-tiger',
    variant,
    name: { ko: `드래곤 타이거 (${rules.provider} 규칙, 타이 ${rules.tiePays}:1)`, en: `Dragon Tiger (${rules.provider} rules, tie ${rules.tiePays} to 1)` },
    outcomes: outcomes.map(({ d: _d, t: _t, suited: _s, ...o }) => o),
    bets,
    sequenceModel: 'iid-fixed-probability',
    assumptions: [
      { ko: `${rules.decks}덱 슈에서 두 장을 뽑는 고정 확률(새 슈 기준)의 독립 시행으로 모델링합니다.`, en: `Two cards from a fresh ${rules.decks}-deck shoe; rounds independent.` },
      { ko: 'A가 가장 낮고 K가 가장 높습니다.', en: 'Ace is low, King is high.' },
      ...(variant === 'evolution' ? [{ ko: 'Evolution 배당을 사용하며 8덱은 모델 가정입니다.', en: 'Evolution payouts are used with an assumed eight decks.' }] : []),
    ],
    sources: [...(variant === 'evolution' ? [{
      title: 'Evolution — Dragon Tiger',
      url: 'https://games.evolution.com/live-casino/dragon-tiger/',
      accessed: '2026-12-09',
      note: 'Tie 11:1 and Suited Tie 50:1.',
    }, {
      title: 'Evolution Services — Game Rules',
      url: 'https://lottostar.co.za/terms-and-conditions/evolution-services.pdf#page=23',
      accessed: '2026-12-09',
      note: 'Dragon/Tiger 1:1; half the stake is returned on ties.',
    }] : []), {
      title: 'Wizard of Odds — Dragon Tiger',
      url: 'https://wizardofodds.com/games/dragon-tiger/',
      accessed: '2026-11-24',
      note: 'Dragon/Tiger 3.73%; tie 8:1 32.77%, 10:1 17.83%, 11:1 10.36%; suited tie 50:1 13.98%; big/small 7.69%.',
    }],
    confidence: 'exact-computed',
    rules: [
      { ko: '드래곤과 타이거에 카드 한 장씩을 놓고 높은 쪽이 이깁니다.', en: 'One card each to Dragon and Tiger; the higher rank wins.' },
    ],
    limitations: [
      { ko: '홀·짝 등 제공사마다 규칙이 다른 베팅은 포함하지 않습니다. 일부 제공사는 슈 후반부에 사이드 베팅을 제한합니다(예: 슈당 일정 회차 이후 금지). 카드 제거 효과는 반영하지 않습니다.', en: 'Provider-specific bets (odd/even) are excluded. Some providers restrict side bets late in the shoe. Card removal is not modelled.' },
    ],
    verifiedOn: variant === 'evolution' ? '2026-12-09' : '2026-11-24',
    paytable: { status: 'single-source', note: { ko: `${rules.provider} 배당은 출처의 제공사별 표에 근거합니다.`, en: `${rules.provider} pay table as attributed by the source.` } },
    provider: rules.provider,
  };
}

// =================================================================================================
// Andar Bahar
// =================================================================================================

/**
 * Single 52-card deck. A middle ("joker") card is shown; cards are dealt alternately starting with Andar until
 * a card of the joker's rank appears. 51 cards remain with 3 matches, so the first match is at position k with
 * probability C(51−k, 2) / C(51, 3). Odd k → Andar wins.
 *
 * Outcomes `K{k}` (k = 1..49) record how many cards were dealt, which is shown as a distribution.
 */
export function createAndarBaharModel(): RoundModel {
  const C3 = (51 * 50 * 49) / 6;
  const outcomes: OutcomeDef[] = [];
  for (let k = 1; k <= 49; k++) {
    const m = 51 - k;
    const exact = new Rational((m * (m - 1)) / 2, C3);
    const side = k % 2 === 1 ? { ko: '안다르', en: 'Andar' } : { ko: '바하르', en: 'Bahar' };
    outcomes.push({ id: `K${k}`, label: { ko: `${k}번째 카드에서 일치 (${side.ko})`, en: `Match on card ${k} (${side.en})` }, probability: exact.toNumber(), exact });
  }
  const bet = (id: string, name: LocalizedText, andar: boolean, win: Payout, description: LocalizedText): BetDef => {
    const payouts: Record<string, Payout> = {};
    for (let k = 1; k <= 49; k++) payouts[`K${k}`] = (k % 2 === 1) === andar ? win : LOSS;
    return { id, name, group: 'main', description, payouts, rounding: 'floor' };
  };
  return {
    id: 'andarbahar-classic',
    gameId: 'andar-bahar',
    variant: 'classic',
    name: { ko: '안다르 바하르 (1덱, 안다르 선딜)', en: 'Andar Bahar (single deck, Andar first)' },
    outcomes,
    bets: [
      bet('andar-090', { ko: '안다르 (0.9:1)', en: 'Andar (0.9 to 1)' }, true, pays(9, 10), { ko: '안다르에 먼저 일치 카드가 나오면 0.9:1.', en: 'Pays 0.9 to 1 if the match lands on Andar.' }),
      bet('andar-085', { ko: '안다르 (0.85:1)', en: 'Andar (0.85 to 1)' }, true, pays(17, 20), { ko: '0.85:1 배당 규칙의 안다르.', en: 'Andar under a 0.85 to 1 pay rule.' }),
      bet('bahar-100', { ko: '바하르 (1:1)', en: 'Bahar (1 to 1)' }, false, pays(1), { ko: '바하르에 먼저 일치 카드가 나오면 1:1.', en: 'Pays 1 to 1 if the match lands on Bahar.' }),
      bet('bahar-095', { ko: '바하르 (0.95:1)', en: 'Bahar (0.95 to 1)' }, false, pays(19, 20), { ko: '0.95:1 배당 규칙의 바하르.', en: 'Bahar under a 0.95 to 1 pay rule.' }),
    ],
    sequenceModel: 'iid-fixed-probability',
    assumptions: [
      { ko: '매 라운드 1덱을 새로 섞고, 첫 카드는 안다르 쪽에 놓는다고 가정합니다.', en: 'A freshly shuffled single deck each round; the first card goes to Andar.' },
    ],
    sources: [{
      title: 'Wizard of Odds — Andar Bahar',
      url: 'https://wizardofodds.com/games/andar-bahar/',
      accessed: '2026-11-24',
      note: 'Andar 51.5006%, Bahar 48.4994%; HE Andar 0.9:1 2.15%, 0.85:1 4.72%; Bahar 1:1 3.00%, 0.95:1 5.43%.',
    }],
    confidence: 'exact-computed',
    rules: [
      { ko: '가운데에 카드 한 장(조커)을 놓고, 안다르와 바하르에 번갈아 카드를 놓아 조커와 같은 랭크가 먼저 나온 쪽이 이깁니다.', en: 'A middle card is shown; cards are dealt alternately to Andar and Bahar until one matches its rank.' },
    ],
    limitations: [
      { ko: '첫 카드를 어느 쪽에 놓는지는 카지노마다 다를 수 있고, 첫 카드 일치 시 배당을 줄이는 규칙도 있습니다. 카드 수 맞히기 등 사이드 베팅은 포함하지 않습니다. 출처 본문의 일부 배당 표기(안다르 0.95)는 기대값이 양수가 되어 표와 모순되므로 사용하지 않았습니다.', en: 'Which side gets the first card and reduced pays on a first-card match vary by casino. Side bets are excluded. The source text’s "Andar 0.95" is inconsistent with its table (it would be +EV) and is not used.' },
    ],
    verifiedOn: '2026-11-24',
    paytable: { status: 'single-source', note: { ko: '한 모델 안에 두 가지 배당 규칙을 별도 베팅으로 제공합니다.', en: 'Two pay rules are provided as separate bets.' } },
  };
}
