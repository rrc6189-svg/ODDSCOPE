/**
 * Punto Banco (standard baccarat) — exact probabilities by full enumeration of card orderings.
 *
 * Method: draw order is Player 1, Banker 1, Player 2, Banker 2, then the optional third cards. Each ordered
 * sequence of k dealt cards has weight ∏ (remaining count of the drawn value). To put hands of 4, 5 and 6 cards
 * on a common denominator, every hand is extended with all orderings of the unused card positions up to six
 * cards, i.e. multiplied by (N−k)(N−k−1)…(N−5). The total is N(N−1)…(N−5), the convention used by the
 * published combinatorial tables (Wizard of Odds), so the integer counts can be compared exactly.
 *
 * Card values: A=1, 2–9 face value, 10/J/Q/K = 0. Hand total = sum mod 10.
 *
 * Third-card rules (standard tableau):
 *  - Either hand 8 or 9 on two cards ("natural"): both stand.
 *  - Player draws on 0–5, stands on 6–7.
 *  - If the Player stood, Banker draws on 0–5 and stands on 6–7.
 *  - If the Player drew a third card with value v, Banker (two-card total B):
 *      B ≤ 2 draws; B = 3 draws unless v = 8; B = 4 draws if v ∈ 2..7; B = 5 draws if v ∈ 4..7;
 *      B = 6 draws if v ∈ 6..7; B = 7 stands.
 */
import { Rational } from '@oddscope/core';
import type { LocalizedText } from '@oddscope/shared';
import { LOSS, PUSH, pays } from './payout';
import { baccaratValue, cardRank, compositionSize } from './shoe';
import type { BetDef, OutcomeDef, RoundModel } from './types';

export interface BaccaratCompositionCounts {
  /** N(N−1)…(N−5), with N the input card count. */
  total: bigint;
  bankerWins: bigint;
  /** Banker wins with a final total of 6 (subset of bankerWins). */
  bankerWinsWithSix: bigint;
  playerWins: bigint;
  ties: bigint;
}

export interface BaccaratCounts extends BaccaratCompositionCounts {
  decks: number;
}

export function bankerDrawsAfterPlayerThird(bankerTotal: number, playerThird: number): boolean {
  switch (bankerTotal) {
    case 0:
    case 1:
    case 2:
      return true;
    case 3:
      return playerThird !== 8;
    case 4:
      return playerThird >= 2 && playerThird <= 7;
    case 5:
      return playerThird >= 4 && playerThird <= 7;
    case 6:
      return playerThird === 6 || playerThird === 7;
    default:
      return false;
  }
}

const cache = new Map<number, BaccaratCounts>();

export function baccaratCounts(decks = 8): BaccaratCounts {
  if (!Number.isInteger(decks) || decks < 1 || decks > 8) {
    throw new RangeError('baccaratCounts: decks must be an integer 1..8');
  }
  const hit = cache.get(decks);
  if (hit) return hit;

  const c = new Array<number>(10).fill(4 * decks);
  c[0] = 16 * decks;
  const result = { decks, ...baccaratCountsFromValues(c) };
  cache.set(decks, result);
  return result;
}

/** Internal exact enumeration over baccarat values 0..9, independent of shoe order. */
export function baccaratCountsFromValues(counts: readonly number[]): BaccaratCompositionCounts {
  const N = compositionSize(counts, 10, 6);
  const c = [...counts];
  const fill4 = (N - 4) * (N - 5); // unused positions for a 4-card hand
  const fill5 = N - 5; // unused position for a 5-card hand

  // Even the full ordered total for 416 cards is below Number.MAX_SAFE_INTEGER.
  let banker = 0;
  let banker6 = 0;
  let player = 0;
  let tie = 0;

  const record = (p: number, b: number, w: number): void => {
    if (b > p) {
      banker += w;
      if (b === 6) banker6 += w;
    } else if (p > b) player += w;
    else tie += w;
  };

  for (let p1 = 0; p1 < 10; p1++) {
    const w1 = c[p1]!;
    if (w1 === 0) continue;
    c[p1]!--;
    for (let b1 = 0; b1 < 10; b1++) {
      const w2 = w1 * c[b1]!;
      if (w2 === 0) continue;
      c[b1]!--;
      for (let p2 = 0; p2 < 10; p2++) {
        const w3 = w2 * c[p2]!;
        if (w3 === 0) continue;
        c[p2]!--;
        for (let b2 = 0; b2 < 10; b2++) {
          const w4 = w3 * c[b2]!;
          if (w4 === 0) continue;
          c[b2]!--;
          const P = (p1 + p2) % 10;
          const B = (b1 + b2) % 10;
          if (P >= 8 || B >= 8) {
            record(P, B, w4 * fill4);
          } else if (P <= 5) {
            // Player draws a third card.
            for (let p3 = 0; p3 < 10; p3++) {
              const w5 = w4 * c[p3]!;
              if (w5 === 0) continue;
              c[p3]!--;
              const P3 = (P + p3) % 10;
              if (bankerDrawsAfterPlayerThird(B, p3)) {
                for (let b3 = 0; b3 < 10; b3++) {
                  const w6 = w5 * c[b3]!;
                  if (w6 === 0) continue;
                  record(P3, (B + b3) % 10, w6);
                }
              } else {
                record(P3, B, w5 * fill5);
              }
              c[p3]!++;
            }
          } else if (B <= 5) {
            // Player stands on 6–7; Banker draws on 0–5.
            for (let b3 = 0; b3 < 10; b3++) {
              const w5 = w4 * c[b3]!;
              if (w5 === 0) continue;
              record(P, (B + b3) % 10, w5 * fill5);
            }
          } else {
            record(P, B, w4 * fill4);
          }
          c[b2]!++;
        }
        c[p2]!++;
      }
      c[b1]!++;
    }
    c[p1]!++;
  }

  let total = 1n;
  for (let i = 0; i < 6; i++) total *= BigInt(N - i);
  const result: BaccaratCompositionCounts = {
    total,
    bankerWins: BigInt(banker),
    bankerWinsWithSix: BigInt(banker6),
    playerWins: BigInt(player),
    ties: BigInt(tie),
  };
  if (BigInt(banker + player + tie) !== total) {
    throw new Error('baccaratCounts: outcome counts do not sum to the total number of orderings');
  }
  return result;
}

/** Round outcomes. Banker wins are split by whether the Banker's final total is 6 (needed for no-commission). */
export type BaccaratOutcome = 'BANKER' | 'BANKER_SIX' | 'PLAYER' | 'TIE';
export const BACCARAT_OUTCOMES = ['BANKER', 'BANKER_SIX', 'PLAYER', 'TIE'] as const;

export function baccaratOutcome(player: number, banker: number): BaccaratOutcome {
  return banker > player ? (banker === 6 ? 'BANKER_SIX' : 'BANKER') : player > banker ? 'PLAYER' : 'TIE';
}

export function dealBaccarat(draw: () => number): { outcome: BaccaratOutcome; playerPair: boolean; bankerPair: boolean } {
  const p1 = cardRank(draw());
  const b1 = cardRank(draw());
  const p2 = cardRank(draw());
  const b2 = cardRank(draw());
  let player = (baccaratValue(p1) + baccaratValue(p2)) % 10;
  let banker = (baccaratValue(b1) + baccaratValue(b2)) % 10;
  if (player < 8 && banker < 8) {
    if (player <= 5) {
      const third = baccaratValue(cardRank(draw()));
      player = (player + third) % 10;
      if (bankerDrawsAfterPlayerThird(banker, third)) banker = (banker + baccaratValue(cardRank(draw()))) % 10;
    } else if (banker <= 5) {
      banker = (banker + baccaratValue(cardRank(draw()))) % 10;
    }
  }
  return { outcome: baccaratOutcome(player, banker), playerPair: p1 === p2, bankerPair: b1 === b2 };
}

export type BaccaratVariant = 'standard' | 'no-commission';

export interface BaccaratOptions {
  decks?: number;
  /** Tie payout "x to 1" (8 is by far the most common; 9 exists). */
  tiePays?: number;
  variant?: BaccaratVariant;
  /** Expose the verified Evolution No Commission side bet in the outcome model. */
  superSix?: boolean;
}

const SOURCES = [
  {
    title: 'Wizard of Odds — Baccarat basics, Eight-Deck Analysis',
    url: 'https://wizardofodds.com/games/baccarat/basics/',
    accessed: '2026-11-23',
    note: 'Combination counts for Banker/Player/Tie; house edges 1.06% / 1.24% / 14.36% (tie 8:1).',
  },
  {
    title: 'Wizard of Odds — Baccarat appendix 6 (Nepal / commission-free / Super 6)',
    url: 'https://wizardofodds.com/games/baccarat/appendix/6/',
    accessed: '2026-11-23',
    note: 'Banker win with six: 269,232,304,455,680 of 4,998,398,275,503,360; banker edge 1.46% when 6 pays 1:2.',
  },
];

const ASSUMPTIONS: LocalizedText[] = [
  {
    ko: '각 라운드는 새로 섞은 슈에서 딜링한 것과 같은 고정 확률을 가진 독립 시행으로 모델링합니다.',
    en: 'Each round is modelled as an independent trial with the fixed probabilities of a freshly shuffled shoe.',
  },
  {
    ko: '타이가 나오면 뱅커·플레이어 베팅은 push(원금 반환)입니다.',
    en: 'On a tie, Banker and Player bets push (stake returned).',
  },
  {
    ko: '커미션이 있는 뱅커 승리는 원금의 0.95배를 지급하며, 1원 미만은 내림(하우스 유리) 처리합니다.',
    en: 'A Banker win with commission pays 0.95× the stake; fractions of the minor unit are rounded down (house-favourable).',
  },
];

export function baccaratProbabilities(counts: BaccaratCompositionCounts): Record<BaccaratOutcome, Rational> {
  return {
    BANKER: new Rational(counts.bankerWins - counts.bankerWinsWithSix, counts.total),
    BANKER_SIX: new Rational(counts.bankerWinsWithSix, counts.total),
    PLAYER: new Rational(counts.playerWins, counts.total),
    TIE: new Rational(counts.ties, counts.total),
  };
}

export function createBaccaratModel(options: BaccaratOptions = {}): RoundModel<BaccaratOutcome> {
  const decks = options.decks ?? 8;
  const tiePays = options.tiePays ?? 8;
  const variant = options.variant ?? 'standard';
  if (!Number.isInteger(tiePays) || tiePays < 1) throw new RangeError('tiePays must be a positive integer');
  const counts = baccaratCounts(decks);
  const exact = baccaratProbabilities(counts);
  if (options.superSix && variant !== 'no-commission') throw new RangeError('Super 6 requires no-commission Baccarat');

  const outcomes: OutcomeDef<BaccaratOutcome>[] = [
    { id: 'BANKER', label: { ko: '뱅커 승 (6 제외)', en: 'Banker wins (not on 6)' }, probability: exact.BANKER.toNumber(), exact: exact.BANKER },
    { id: 'BANKER_SIX', label: { ko: '뱅커 6으로 승', en: 'Banker wins with 6' }, probability: exact.BANKER_SIX.toNumber(), exact: exact.BANKER_SIX },
    { id: 'PLAYER', label: { ko: '플레이어 승', en: 'Player wins' }, probability: exact.PLAYER.toNumber(), exact: exact.PLAYER },
    { id: 'TIE', label: { ko: '타이', en: 'Tie' }, probability: exact.TIE.toNumber(), exact: exact.TIE },
  ];
  const bankerBet: BetDef<BaccaratOutcome> =
    variant === 'standard'
      ? {
          id: 'banker',
          name: { ko: '뱅커 (5% 커미션)', en: 'Banker (5% commission)' },
          group: 'main',
          description: { ko: '뱅커가 이기면 베팅액의 0.95배(5% 커미션) 지급, 타이면 원금 반환.', en: 'Pays 0.95 to 1 (5% commission) if Banker wins; pushes on a tie.' },
          commission: 0.05,
          payouts: { BANKER: pays(19, 20), BANKER_SIX: pays(19, 20), PLAYER: LOSS, TIE: PUSH },
          rounding: 'floor',
        }
      : {
          id: 'banker',
          name: { ko: '뱅커 (노커미션, 6으로 승리 시 1:2)', en: 'Banker (no commission, wins on 6 pay 1:2)' },
          group: 'main',
          description: { ko: '뱅커가 이기면 1:1, 단 뱅커가 6으로 이기면 1:2(절반) 지급. 타이면 원금 반환.', en: 'Pays 1 to 1, but only 1 to 2 when Banker wins with 6; pushes on a tie.' },
          payouts: { BANKER: pays(1), BANKER_SIX: pays(1, 2), PLAYER: LOSS, TIE: PUSH },
          rounding: 'floor',
        };

  const bets: BetDef<BaccaratOutcome>[] = [
    bankerBet,
    {
      id: 'player',
      name: { ko: '플레이어', en: 'Player' },
      group: 'main',
      description: { ko: '플레이어가 이기면 1:1, 타이면 원금 반환.', en: 'Pays 1 to 1 if Player wins; pushes on a tie.' },
      payouts: { BANKER: LOSS, BANKER_SIX: LOSS, PLAYER: pays(1), TIE: PUSH },
      rounding: 'floor',
    },
    {
      id: 'tie',
      name: { ko: `타이 (${tiePays}:1)`, en: `Tie (${tiePays} to 1)` },
      group: 'main',
      description: { ko: `두 핸드가 같으면 ${tiePays}:1.`, en: `Pays ${tiePays} to 1 on a tie.` },
      payouts: { BANKER: LOSS, BANKER_SIX: LOSS, PLAYER: LOSS, TIE: pays(tiePays) },
      rounding: 'floor',
    },
  ];

  if (options.superSix) {
    bets.push({
      id: 'super-six',
      name: { ko: '슈퍼 6 (15:1)', en: 'Super 6 (15 to 1)' },
      group: 'side',
      payouts: { BANKER: LOSS, BANKER_SIX: pays(15), PLAYER: LOSS, TIE: LOSS },
      rounding: 'floor',
    });
  }

  return {
    id: `baccarat-${decks}d-${variant}-tie${tiePays}${options.superSix ? '-super-six' : ''}`,
    gameId: 'baccarat',
    variant,
    name: {
      ko: `바카라 ${decks}덱 (${variant === 'standard' ? '표준' : '노커미션'})`,
      en: `Baccarat ${decks}-deck (${variant === 'standard' ? 'standard' : 'no commission'})`,
    },
    outcomes,
    bets,
    sequenceModel: 'iid-fixed-probability',
    assumptions: ASSUMPTIONS,
    sources: options.superSix ? [...SOURCES, {
      title: 'Evolution — No Commission Baccarat',
      url: 'https://games.evolution.com/live-casino/live-baccarat/no-commission-baccarat/',
      accessed: '2026-12-09',
    }] : SOURCES,
    confidence: 'exact-computed',
    rules: [
      { ko: '플레이어와 뱅커에 두 장씩 나누고, 정해진 규칙(타블로)에 따라 세 번째 카드를 받습니다. 합의 일의 자리가 9에 가까운 쪽이 이깁니다.', en: 'Player and Banker get two cards each and draw a third by a fixed tableau; the total closest to 9 (mod 10) wins.' },
      { ko: 'A=1, 2–9는 숫자 그대로, 10·J·Q·K는 0으로 셉니다.', en: 'A = 1, 2–9 face value, 10/J/Q/K = 0.' },
      ...(variant === 'no-commission'
        ? [{ ko: '노커미션 변형: 뱅커 승리에 커미션이 없지만, 뱅커가 6으로 이기면 절반만 지급합니다. 하우스 엣지는 이 규칙에 따른 값입니다(다른 노커미션 규칙은 값이 다름).', en: 'No-commission variant: no commission on Banker wins, but a Banker win with 6 pays half. The house edge is specific to this rule; other no-commission rules differ.' }]
        : []),
    ],
    limitations: [
      { ko: '확률표는 새 슈 기준입니다. 페어 베팅은 별도 모델에서 제공합니다.', en: 'The probability table describes a fresh shoe. Pair bets are available in separate models.' },
    ],
    verifiedOn: options.superSix ? '2026-12-09' : '2026-11-24',
    paytable: { status: 'single-source', note: { ko: '조합 수가 출처의 정수 값과 정확히 일치합니다.', en: 'Combination counts match the source integers exactly.' } },
  };
}
