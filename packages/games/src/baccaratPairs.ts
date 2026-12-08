/**
 * Baccarat with the "Either Pair" side bet (Playtech rule: pays 5 to 1 if the first two cards of the Player
 * OR of the Banker form a pair of the same rank).
 *
 * A pair needs card ranks, not just baccarat values (10 and J are both worth 0 but are not a pair), so the
 * first four cards are enumerated at rank level; third cards only matter for the main result and are enumerated
 * at value level as in `baccaratCounts`. The joint distribution of (main result × pair) is exact, so a session
 * that bets Banker and Either Pair on the same round gets the correct correlation.
 *
 * Every leaf weight is a product of at most six counts ≤ 416, i.e. < 2^53, so plain numbers are exact; the
 * totals are accumulated as bigint.
 */
import { Rational } from '@oddscope/core';
import type { LocalizedText } from '@oddscope/shared';
import { BACCARAT_OUTCOMES, bankerDrawsAfterPlayerThird, baccaratCounts, type BaccaratOutcome, type BaccaratVariant } from './baccarat';
import { LOSS, PUSH, pays } from './payout';
import { baccaratValue } from './shoe';
import type { BetDef, OutcomeDef, Payout, RoundModel } from './types';

type Main = BaccaratOutcome;
const MAINS = BACCARAT_OUTCOMES;
const MAIN_LABEL: Record<Main, LocalizedText> = {
  BANKER: { ko: '뱅커 승 (6 제외)', en: 'Banker (not on 6)' },
  BANKER_SIX: { ko: '뱅커 6으로 승', en: 'Banker with 6' },
  PLAYER: { ko: '플레이어 승', en: 'Player' },
  TIE: { ko: '타이', en: 'Tie' },
};

export interface BaccaratPairCounts {
  decks: number;
  total: bigint;
  /** counts[main][pair ? 1 : 0] */
  joint: Record<Main, [bigint, bigint]>;
}

const cache = new Map<number, BaccaratPairCounts>();
const flagsCache = new Map<number, Record<Main, bigint[]>>();

export const pairFlags = (player: boolean, banker: boolean): number => Number(player) + 2 * Number(banker);

export function baccaratPairCounts(decks = 8): BaccaratPairCounts {
  baccaratPairFlags(decks);
  return cache.get(decks)!;
}

function baccaratPairFlags(decks: number): Record<Main, bigint[]> {
  if (!Number.isInteger(decks) || decks < 1 || decks > 8) throw new RangeError('decks must be an integer 1..8');
  const hit = flagsCache.get(decks);
  if (hit) return hit;

  const rank = new Array<number>(13).fill(4 * decks);
  const val = new Array<number>(10).fill(4 * decks);
  val[0] = 16 * decks;
  const N = 52 * decks;
  const fill4 = (N - 4) * (N - 5);
  const fill5 = N - 5;
  const joint: Record<Main, [bigint, bigint]> = { BANKER: [0n, 0n], BANKER_SIX: [0n, 0n], PLAYER: [0n, 0n], TIE: [0n, 0n] };
  // N falling 6 is below 2^53, so every bucket is an exactly represented integer.
  const acc = new Float64Array(16);
  const record = (p: number, b: number, pair: number, w: number) => {
    const m = b > p ? (b === 6 ? 1 : 0) : p > b ? 2 : 3;
    acc[4 * m + pair]! += w;
  };
  const take = (r: number) => {
    rank[r]!--;
    val[baccaratValue(r)]!--;
  };
  const put = (r: number) => {
    rank[r]!++;
    val[baccaratValue(r)]!++;
  };

  for (let p1 = 0; p1 < 13; p1++) {
    const w1 = rank[p1]!;
    take(p1);
    for (let b1 = 0; b1 < 13; b1++) {
      const w2 = w1 * rank[b1]!;
      if (w2 === 0) continue;
      take(b1);
      for (let p2 = 0; p2 < 13; p2++) {
        const w3 = w2 * rank[p2]!;
        if (w3 === 0) continue;
        take(p2);
        for (let b2 = 0; b2 < 13; b2++) {
          const w4 = w3 * rank[b2]!;
          if (w4 === 0) continue;
          take(b2);
          const pair = pairFlags(p1 === p2, b1 === b2);
          const P = (baccaratValue(p1) + baccaratValue(p2)) % 10;
          const B = (baccaratValue(b1) + baccaratValue(b2)) % 10;
          if (P >= 8 || B >= 8) record(P, B, pair, w4 * fill4);
          else if (P <= 5) {
            for (let v3 = 0; v3 < 10; v3++) {
              const w5 = w4 * val[v3]!;
              if (w5 === 0) continue;
              val[v3]!--;
              const P3 = (P + v3) % 10;
              if (bankerDrawsAfterPlayerThird(B, v3)) {
                for (let u3 = 0; u3 < 10; u3++) {
                  const w6 = w5 * val[u3]!;
                  if (w6 !== 0) record(P3, (B + u3) % 10, pair, w6);
                }
              } else record(P3, B, pair, w5 * fill5);
              val[v3]!++;
            }
          } else if (B <= 5) {
            for (let u3 = 0; u3 < 10; u3++) {
              const w5 = w4 * val[u3]!;
              if (w5 !== 0) record(P, (B + u3) % 10, pair, w5 * fill5);
            }
          } else record(P, B, pair, w4 * fill4);
          put(b2);
        }
        put(p2);
      }
      put(b1);
    }
    put(p1);
  }
  const flags = {} as Record<Main, bigint[]>;
  for (const [i, m] of MAINS.entries()) {
    const buckets = Array.from(acc.slice(4 * i, 4 * i + 4), BigInt);
    flags[m] = buckets;
    joint[m] = [buckets[0]!, buckets[1]! + buckets[2]! + buckets[3]!];
  }

  let total = 1n;
  for (let i = 0; i < 6; i++) total *= BigInt(N - i);
  let sum = 0n;
  for (const m of MAINS) sum += joint[m][0] + joint[m][1];
  if (sum !== total) throw new Error('baccaratPairCounts: counts do not sum to the total');
  // The main-result marginals must agree exactly with the value-level enumeration.
  const main = baccaratCounts(decks);
  const bw = joint.BANKER[0] + joint.BANKER[1] + joint.BANKER_SIX[0] + joint.BANKER_SIX[1];
  if (bw !== main.bankerWins || joint.PLAYER[0] + joint.PLAYER[1] !== main.playerWins) {
    throw new Error('baccaratPairCounts: main-result marginals disagree with baccaratCounts');
  }
  const result: BaccaratPairCounts = { decks, total, joint };
  cache.set(decks, result);
  flagsCache.set(decks, flags);
  return flags;
}

export interface BaccaratPairOptions {
  decks?: number;
  variant?: BaccaratVariant;
  /** Either Pair payout "x to 1" (Playtech: 5). */
  eitherPairPays?: number;
}

/** Evolution Player/Banker Pair share the same rank enumerator as Either Pair. */
export function createBaccaratPlayerBankerPairModel(decks = 8): RoundModel {
  const base = createBaccaratEitherPairModel({ decks });
  const flags = baccaratPairFlags(decks);
  const { total } = baccaratPairCounts(decks);
  const outcomes = MAINS.flatMap((main) => flags[main].map((count, mask): OutcomeDef => {
    const label = MAIN_LABEL[main];
    const exact = new Rational(count, total);
    return {
      id: `${main}|${mask}`,
      label: {
        ko: `${label.ko} · 플레이어 페어 ${mask & 1 ? '있음' : '없음'} · 뱅커 페어 ${mask & 2 ? '있음' : '없음'}`,
        en: `${label.en} · Player pair ${mask & 1 ? 'yes' : 'no'} · Banker pair ${mask & 2 ? 'yes' : 'no'}`,
      },
      probability: exact.toNumber(),
      exact,
    };
  }));
  const bets = base.bets.filter((bet) => bet.group === 'main').map((bet) => ({
    ...bet,
    payouts: Object.fromEntries(outcomes.map((o) => [o.id, bet.payouts[`${o.id.split('|')[0]}|NOPAIR`]!])),
  }));
  for (const [id, ko, en, bit] of [
    ['player-pair', '플레이어 페어', 'Player Pair', 1],
    ['banker-pair', '뱅커 페어', 'Banker Pair', 2],
  ] as const) {
    bets.push({
      id,
      name: { ko: `${ko} (11:1)`, en: `${en} (11 to 1)` },
      group: 'side',
      payouts: Object.fromEntries(outcomes.map((o) => [o.id, Number(o.id.split('|')[1]) & bit ? pays(11) : LOSS])),
      rounding: 'floor',
    });
  }
  return {
    ...base,
    id: `baccarat-${decks}d-player-banker-pair`,
    variant: 'standard+player-banker-pair',
    name: { ko: `바카라 ${decks}덱 · 플레이어/뱅커 페어`, en: `Baccarat ${decks}-deck · Player/Banker Pair` },
    outcomes,
    bets,
    assumptions: [
      base.assumptions[0]!,
      { ko: '각 페어는 해당 핸드의 첫 두 장이 같은 랭크일 때 성립합니다. 덱 수는 모델 가정입니다.', en: 'Each pair requires matching ranks on that hand’s first two cards. Deck count is a model assumption.' },
    ],
    sources: [
      { title: 'Evolution — Live Baccarat', url: 'https://games.evolution.com/live-casino/live-baccarat/', accessed: '2026-12-09' },
      { title: 'Wizard of Odds — Baccarat, Pair Bets (8 Decks)', url: 'https://wizardofodds.com/games/baccarat/basics/', accessed: '2026-12-09' },
    ],
    verifiedOn: '2026-12-09',
    provider: 'Evolution',
  };
}

export function createBaccaratEitherPairModel(options: BaccaratPairOptions = {}): RoundModel {
  const decks = options.decks ?? 8;
  const variant = options.variant ?? 'standard';
  const epPays = options.eitherPairPays ?? 5;
  const counts = baccaratPairCounts(decks);
  const outcomes: OutcomeDef[] = [];
  for (const m of MAINS)
    for (const pair of [0, 1] as const) {
      const exact = new Rational(counts.joint[m][pair], counts.total);
      outcomes.push({
        id: `${m}|${pair ? 'PAIR' : 'NOPAIR'}`,
        label: { ko: `${MAIN_LABEL[m].ko} · ${pair ? '페어 있음' : '페어 없음'}`, en: `${MAIN_LABEL[m].en} · ${pair ? 'pair' : 'no pair'}` },
        probability: exact.toNumber(),
        exact,
      });
    }
  const byMain = (f: (m: Main) => Payout) => {
    const p: Record<string, Payout> = {};
    for (const o of outcomes) p[o.id] = f(o.id.split('|')[0] as Main);
    return p;
  };
  const bankerWin = variant === 'standard' ? pays(19, 20) : pays(1);
  const bankerSix = variant === 'standard' ? pays(19, 20) : pays(1, 2);
  const eitherPair: Record<string, Payout> = {};
  for (const o of outcomes) eitherPair[o.id] = o.id.endsWith('|PAIR') ? pays(epPays) : LOSS;

  const bets: BetDef[] = [
    {
      id: 'banker',
      name: variant === 'standard' ? { ko: '뱅커 (5% 커미션)', en: 'Banker (5% commission)' } : { ko: '뱅커 (노커미션)', en: 'Banker (no commission)' },
      group: 'main',
      payouts: byMain((m) => (m === 'BANKER' ? bankerWin : m === 'BANKER_SIX' ? bankerSix : m === 'TIE' ? PUSH : LOSS)),
      rounding: 'floor',
      commission: variant === 'standard' ? 0.05 : undefined,
    },
    { id: 'player', name: { ko: '플레이어', en: 'Player' }, group: 'main', payouts: byMain((m) => (m === 'PLAYER' ? pays(1) : m === 'TIE' ? PUSH : LOSS)), rounding: 'floor' },
    { id: 'tie', name: { ko: '타이 (8:1)', en: 'Tie (8 to 1)' }, group: 'main', payouts: byMain((m) => (m === 'TIE' ? pays(8) : LOSS)), rounding: 'floor' },
    {
      id: 'either-pair',
      name: { ko: `이더 페어 (${epPays}:1)`, en: `Either Pair (${epPays} to 1)` },
      group: 'side',
      description: { ko: '플레이어 또는 뱅커의 처음 두 장이 같은 랭크(예: 7·7, K·K)면 당첨. 10과 J처럼 값만 같은 카드는 페어가 아님.', en: 'Wins if the first two cards of Player or Banker are the same rank (10 and J are not a pair).' },
      payouts: eitherPair,
      rounding: 'floor',
    },
  ];

  return {
    id: `baccarat-${decks}d-${variant}-eitherpair${epPays}`,
    gameId: 'baccarat',
    variant: `${variant}+either-pair`,
    name: { ko: `바카라 ${decks}덱 + 이더 페어 사이드 베팅`, en: `Baccarat ${decks}-deck + Either Pair side bet` },
    outcomes,
    bets,
    sequenceModel: 'iid-fixed-probability',
    assumptions: [
      { ko: '각 라운드는 새로 섞은 슈와 같은 고정 확률의 독립 시행입니다(카드 제거 효과 미반영).', en: 'Each round is an independent trial with fresh-shoe probabilities (no card removal).' },
      { ko: '이더 페어는 Playtech 규칙(5:1)을 따릅니다. 다른 카지노의 "플레이어 페어/뱅커 페어" 배당은 표준이 없어 포함하지 않습니다.', en: 'Either Pair follows the Playtech rule (5 to 1). Player/Banker Pair pays vary by casino and are not included.' },
    ],
    sources: [
      {
        title: 'Wizard of Odds — Baccarat side bets (Either Pair, Playtech)',
        url: 'https://wizardofodds.com/games/baccarat/side-bets/',
        accessed: '2026-11-24',
        note: 'Either Pair 5:1 — 8 decks: probability 0.143817, EV −0.137099; 6 decks: 0.142439, −0.145365.',
      },
    ],
    confidence: 'exact-computed',
    rules: [
      { ko: '메인 베팅 규칙은 표준 바카라와 같습니다. 사이드 베팅은 메인 결과와 같은 카드로 정산되므로 서로 상관관계가 있습니다.', en: 'Main bets follow standard baccarat. The side bet is settled on the same cards, so it is correlated with the main result.' },
    ],
    limitations: [{ ko: '퍼펙트 페어 등 무늬가 필요한 사이드 베팅은 포함하지 않습니다.', en: 'Suit-dependent side bets (e.g. Perfect Pair) are not included.' }],
    verifiedOn: '2026-11-24',
    paytable: { status: 'single-source' },
    provider: 'Playtech (Either Pair)',
  };
}
