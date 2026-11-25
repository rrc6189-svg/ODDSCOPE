/**
 * Roulette — European (single zero), American (double zero), French single-zero with La Partage or En Prison.
 *
 * Probabilities are exact from the wheel (every pocket equally likely). Payouts are "n to 1" from the
 * published bet table; house edges are checked against Wizard of Odds (see tests).
 *
 * En Prison: on zero, an even-money bet is imprisoned; the next spin releases it (stake back, no win) if it
 * would win, and loses it otherwise — including a second zero (the "single imprisonment" variant; some
 * casinos re-imprison instead, which is not modelled). To keep one bet = one round, the release spin is folded
 * into the same round as an independent spin: expected value and variance of the bet are exact, but the
 * extra spin is not counted as a separate round and is not shared with the next round's bets.
 */
import { Rational } from '@oddscope/core';
import type { LocalizedText } from '@oddscope/shared';
import { LOSS, PUSH, pays } from './payout';
import type { BetDef, OutcomeDef, Payout, RoundModel } from './types';

export type RouletteVariant = 'european' | 'american' | 'french-la-partage' | 'french-en-prison';

export const RED_NUMBERS: ReadonlySet<number> = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
/** Pocket 37 represents "00" on the American wheel. */
export const DOUBLE_ZERO = 37;

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

interface RouletteBetSpec {
  id: string;
  name: LocalizedText;
  group: 'inside' | 'outside';
  numbers: readonly number[];
  /** "n to 1" */
  pays: number;
  evenMoney?: boolean;
}

const BET_SPECS: RouletteBetSpec[] = [
  { id: 'straight-17', name: { ko: '스트레이트 (17번)', en: 'Straight (17)' }, group: 'inside', numbers: [17], pays: 35 },
  { id: 'split-17-18', name: { ko: '스플릿 (17·18)', en: 'Split (17/18)' }, group: 'inside', numbers: [17, 18], pays: 17 },
  { id: 'street-16-18', name: { ko: '스트리트 (16–18)', en: 'Street (16–18)' }, group: 'inside', numbers: [16, 17, 18], pays: 11 },
  { id: 'corner-17-21', name: { ko: '코너 (17·18·20·21)', en: 'Corner (17/18/20/21)' }, group: 'inside', numbers: [17, 18, 20, 21], pays: 8 },
  { id: 'line-16-21', name: { ko: '식스 라인 (16–21)', en: 'Six line (16–21)' }, group: 'inside', numbers: range(16, 21), pays: 5 },
  { id: 'dozen-2', name: { ko: '더즌 (13–24)', en: 'Dozen (13–24)' }, group: 'outside', numbers: range(13, 24), pays: 2 },
  { id: 'column-2', name: { ko: '컬럼 (2열)', en: 'Column (2nd)' }, group: 'outside', numbers: range(0, 11).map((i) => 2 + 3 * i), pays: 2 },
  { id: 'red', name: { ko: '레드', en: 'Red' }, group: 'outside', numbers: [...RED_NUMBERS], pays: 1, evenMoney: true },
  { id: 'black', name: { ko: '블랙', en: 'Black' }, group: 'outside', numbers: range(1, 36).filter((n) => !RED_NUMBERS.has(n)), pays: 1, evenMoney: true },
  { id: 'odd', name: { ko: '홀', en: 'Odd' }, group: 'outside', numbers: range(1, 36).filter((n) => n % 2 === 1), pays: 1, evenMoney: true },
  { id: 'even', name: { ko: '짝', en: 'Even' }, group: 'outside', numbers: range(1, 36).filter((n) => n % 2 === 0), pays: 1, evenMoney: true },
  { id: 'low', name: { ko: '로우 (1–18)', en: 'Low (1–18)' }, group: 'outside', numbers: range(1, 18), pays: 1, evenMoney: true },
  { id: 'high', name: { ko: '하이 (19–36)', en: 'High (19–36)' }, group: 'outside', numbers: range(19, 36), pays: 1, evenMoney: true },
];

const FIRST_FIVE: RouletteBetSpec = {
  id: 'first-five',
  name: { ko: '퍼스트 파이브 (0·00·1·2·3)', en: 'First five (0-00-1-2-3)' },
  group: 'inside',
  numbers: [0, DOUBLE_ZERO, 1, 2, 3],
  pays: 6,
};

const SOURCE = {
  title: 'Wizard of Odds — Roulette basics (bet table, French rules, imprisonment odds)',
  url: 'https://wizardofodds.com/games/roulette/basics/',
  accessed: '2026-11-24',
  note: 'House edge 1/37 = 2.70% (single zero), 1/19 = 5.26% (double zero), 7.89% first five; En Prison single −0.01387874; French (la partage) −0.01351351.',
};

const pocketLabel = (n: number) => (n === DOUBLE_ZERO ? '00' : String(n));

export function createRouletteModel(variant: RouletteVariant = 'european'): RoundModel {
  const american = variant === 'american';
  const enPrison = variant === 'french-en-prison';
  const laPartage = variant === 'french-la-partage';
  const pockets = american ? [...range(0, 36), DOUBLE_ZERO] : range(0, 36);
  const n = pockets.length;

  // Outcomes: one per pocket; for En Prison the zero pocket is split by the release spin.
  type Outcome = OutcomeDef & { first: number; second: number | null };
  const outcomes: Outcome[] = [];
  for (const p of pockets) {
    if (enPrison && p === 0) {
      for (const q of pockets) {
        const exact = new Rational(1, n * n);
        outcomes.push({
          id: `Z>${pocketLabel(q)}`,
          label: { ko: `0 → 다음 스핀 ${pocketLabel(q)}`, en: `0 then ${pocketLabel(q)}` },
          probability: exact.toNumber(),
          exact,
          first: 0,
          second: q,
        });
      }
    } else {
      const exact = new Rational(1, n);
      outcomes.push({ id: `N${pocketLabel(p)}`, label: { ko: pocketLabel(p), en: pocketLabel(p) }, probability: exact.toNumber(), exact, first: p, second: null });
    }
  }

  const specs = american ? [...BET_SPECS, FIRST_FIVE] : BET_SPECS;
  const bets: BetDef[] = specs.map((spec) => {
    const covered = new Set(spec.numbers);
    const payouts: Record<string, Payout> = {};
    for (const o of outcomes) {
      if (covered.has(o.first)) payouts[o.id] = pays(spec.pays);
      else if (o.first === 0 && spec.evenMoney && laPartage) payouts[o.id] = pays(-1, 2);
      else if (o.first === 0 && spec.evenMoney && enPrison) payouts[o.id] = o.second !== null && covered.has(o.second) ? PUSH : LOSS;
      else payouts[o.id] = LOSS;
    }
    let description: LocalizedText = {
      ko: `${spec.numbers.length}개 번호 중 하나가 나오면 ${spec.pays}:1 지급, 그 외에는 패배.`,
      en: `Pays ${spec.pays} to 1 if one of ${spec.numbers.length} numbers comes up; otherwise loses.`,
    };
    if (spec.evenMoney && laPartage) {
      description = { ko: '1:1 지급. 0이 나오면 베팅액의 절반을 돌려받음(La Partage).', en: 'Pays 1 to 1. On zero, half the bet is returned (La Partage).' };
    } else if (spec.evenMoney && enPrison) {
      description = {
        ko: '1:1 지급. 0이 나오면 베팅이 수감되고, 다음 스핀에서 이기면 원금만 반환, 지거나 다시 0이면 패배(단일 수감).',
        en: 'Pays 1 to 1. On zero the bet is imprisoned; the next spin returns the stake if it would win, otherwise (including a second zero) it loses.',
      };
    }
    return { id: spec.id, name: spec.name, group: spec.group, description, payouts, rounding: 'floor' };
  });

  const names: Record<RouletteVariant, LocalizedText> = {
    european: { ko: '유럽식 룰렛 (싱글 제로)', en: 'European roulette (single zero)' },
    american: { ko: '미국식 룰렛 (더블 제로)', en: 'American roulette (double zero)' },
    'french-la-partage': { ko: '프랑스식 룰렛 — La Partage', en: 'French roulette — La Partage' },
    'french-en-prison': { ko: '프랑스식 룰렛 — En Prison (단일 수감)', en: 'French roulette — En Prison (single imprisonment)' },
  };

  const rules: LocalizedText[] = [
    {
      ko: `휠에는 ${american ? '0, 00, 1–36의 38칸' : '0, 1–36의 37칸'}이 있고 공은 각 칸에 같은 확률로 들어갑니다.`,
      en: `The wheel has ${american ? '38 pockets (0, 00, 1–36)' : '37 pockets (0, 1–36)'}; each is equally likely.`,
    },
    { ko: '배당은 "n:1"입니다. 0(과 00)은 모든 외부 베팅에서 패배입니다.', en: 'Bets pay "n to 1". Zero (and 00) loses all outside bets.' },
  ];
  if (laPartage) rules.push({ ko: 'La Partage: 0이 나오면 짝·홀·레드·블랙·로우·하이 베팅의 절반을 돌려줍니다.', en: 'La Partage: on zero, even-money bets lose only half.' });
  if (enPrison) rules.push({ ko: 'En Prison: 0이 나오면 짝·홀·레드·블랙·로우·하이 베팅을 다음 스핀까지 수감합니다. 이 모델은 두 번째 0에서 패배하는 단일 수감 규칙입니다.', en: 'En Prison: on zero even-money bets are imprisoned for the next spin; this model loses the bet on a second zero (single imprisonment).' });

  const limitations: LocalizedText[] = [
    { ko: '대표 번호에 대한 베팅만 제공합니다. 같은 종류의 베팅은 번호가 달라도 확률과 기대값이 같습니다.', en: 'Bets are shown on representative numbers; same-type bets on other numbers have identical probabilities.' },
  ];
  if (enPrison) {
    limitations.push({
      ko: '수감 베팅의 해제 스핀을 같은 라운드 안의 독립 스핀으로 처리합니다. 베팅의 기대값·분산은 정확하지만, 해제 스핀은 별도 회차로 세지 않습니다. 두 번째 0에서 다시 수감하는 카지노 규칙은 반영하지 않습니다.',
      en: 'The release spin is folded into the same round as an independent spin: EV and variance are exact, but it is not counted as an extra round. Re-imprisonment on a second zero is not modelled.',
    });
  }

  return {
    id: `roulette-${variant}`,
    gameId: 'roulette',
    variant,
    name: names[variant],
    outcomes: outcomes.map(({ first: _f, second: _s, ...o }) => o),
    bets,
    sequenceModel: 'iid-fixed-probability',
    assumptions: [{ ko: '공정한 휠: 모든 칸의 확률이 같고 스핀은 서로 독립입니다.', en: 'Fair wheel: all pockets equally likely, spins independent.' }],
    sources: [SOURCE],
    confidence: 'exact-computed',
    rules,
    limitations,
    verifiedOn: '2026-11-24',
    paytable: { status: 'single-source', note: { ko: '배당은 표준 n:1 규칙이며 공개 하우스 엣지와 정확히 일치합니다.', en: 'Standard n-to-1 payouts; house edges match the published values exactly.' } },
    provider: variant.startsWith('french') ? 'French rules' : undefined,
  };
}
