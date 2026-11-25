/**
 * Dice games: Sic Bo (three dice) and Bac Bo (two dice per side). Fan-Tan (bead count mod 4) is also here.
 * All outcome probabilities are exact from fair dice.
 */
import { Rational } from '@oddscope/core';
import type { LocalizedText } from '@oddscope/shared';
import { LOSS, PUSH, pays } from './payout';
import type { BetDef, OutcomeDef, Payout, RoundModel } from './types';

// =================================================================================================
// Sic Bo
// =================================================================================================

export type SicBoPaytable = 'macau' | 'atlantic-city';

interface SicBoTable {
  totals: Record<number, number>; // total → "n to 1"
  double: number;
  triple: number;
  anyTriple: number;
  domino: number;
  oddEven: boolean;
}

/** Pay tables as printed by Wizard of Odds (Sic Bo, accessed 2026-11-24). */
export const SIC_BO_TABLES: Record<SicBoPaytable, SicBoTable> = {
  macau: {
    totals: { 4: 50, 5: 18, 6: 14, 7: 12, 8: 8, 9: 6, 10: 6, 11: 6, 12: 6, 13: 8, 14: 12, 15: 14, 16: 18, 17: 50 },
    double: 8,
    triple: 150,
    anyTriple: 24,
    domino: 5,
    oddEven: true,
  },
  'atlantic-city': {
    totals: { 4: 60, 5: 30, 6: 17, 7: 12, 8: 8, 9: 6, 10: 6, 11: 6, 12: 6, 13: 8, 14: 12, 15: 17, 16: 30, 17: 60 },
    double: 10,
    triple: 180,
    anyTriple: 30,
    domino: 5,
    oddEven: false,
  },
};

interface Dice3 {
  d: [number, number, number];
  mult: number;
}

function sicBoOutcomes(): Dice3[] {
  const out: Dice3[] = [];
  for (let a = 1; a <= 6; a++)
    for (let b = a; b <= 6; b++)
      for (let c = b; c <= 6; c++) {
        const mult = a === b && b === c ? 1 : a === b || b === c ? 3 : 6;
        out.push({ d: [a, b, c], mult });
      }
  return out;
}

export function createSicBoModel(paytable: SicBoPaytable = 'macau'): RoundModel {
  const table = SIC_BO_TABLES[paytable];
  const dice = sicBoOutcomes();
  const outcomes: OutcomeDef[] = dice.map(({ d, mult }) => {
    const exact = new Rational(mult, 216);
    return { id: d.join(''), label: { ko: d.join('·'), en: d.join('-') }, probability: exact.toNumber(), exact };
  });
  const sum = (d: number[]) => d[0]! + d[1]! + d[2]!;
  const isTriple = (d: number[]) => d[0] === d[1] && d[1] === d[2];
  const count = (d: number[], k: number) => d.filter((x) => x === k).length;

  const bets: BetDef[] = [];
  const add = (id: string, name: LocalizedText, group: string, f: (d: number[]) => Payout, description: LocalizedText) => {
    const payouts: Record<string, Payout> = {};
    dice.forEach(({ d }, i) => (payouts[outcomes[i]!.id] = f(d)));
    bets.push({ id, name, group, description, payouts, rounding: 'floor' });
  };

  add('small', { ko: '스몰 (4–10)', en: 'Small (4–10)' }, 'main', (d) => (!isTriple(d) && sum(d) <= 10 ? pays(1) : LOSS),
    { ko: '합계 4–10이면 1:1. 트리플이면 패배.', en: 'Total 4–10 pays 1 to 1; any triple loses.' });
  add('big', { ko: '빅 (11–17)', en: 'Big (11–17)' }, 'main', (d) => (!isTriple(d) && sum(d) >= 11 ? pays(1) : LOSS),
    { ko: '합계 11–17이면 1:1. 트리플이면 패배.', en: 'Total 11–17 pays 1 to 1; any triple loses.' });
  if (table.oddEven) {
    add('odd', { ko: '홀', en: 'Odd' }, 'main', (d) => (!isTriple(d) && sum(d) % 2 === 1 ? pays(1) : LOSS),
      { ko: '합계가 홀수면 1:1. 트리플이면 패배 (마카오).', en: 'Odd total pays 1 to 1; triples lose (Macau).' });
    add('even', { ko: '짝', en: 'Even' }, 'main', (d) => (!isTriple(d) && sum(d) % 2 === 0 ? pays(1) : LOSS),
      { ko: '합계가 짝수면 1:1. 트리플이면 패배 (마카오).', en: 'Even total pays 1 to 1; triples lose (Macau).' });
  }
  for (let t = 4; t <= 17; t++) {
    add(`total-${t}`, { ko: `합계 ${t}`, en: `Total ${t}` }, 'totals', (d) => (sum(d) === t ? pays(table.totals[t]!) : LOSS),
      { ko: `세 주사위의 합이 ${t}이면 ${table.totals[t]}:1.`, en: `Pays ${table.totals[t]} to 1 if the total is ${t}.` });
  }
  for (let k = 1; k <= 6; k++) {
    add(`single-${k}`, { ko: `싱글 넘버 ${k}`, en: `Single number ${k}` }, 'numbers',
      (d) => (count(d, k) === 0 ? LOSS : pays(count(d, k))),
      { ko: `${k}이(가) 1개면 1:1, 2개면 2:1, 3개면 3:1.`, en: `Pays 1, 2 or 3 to 1 for one, two or three ${k}s.` });
  }
  for (let k = 1; k <= 6; k++) {
    add(`double-${k}`, { ko: `더블 ${k}·${k}`, en: `Double ${k}` }, 'doubles', (d) => (count(d, k) >= 2 ? pays(table.double) : LOSS),
      { ko: `${k}이(가) 2개 이상이면 ${table.double}:1.`, en: `Pays ${table.double} to 1 if at least two ${k}s appear.` });
  }
  for (let k = 1; k <= 6; k++) {
    add(`triple-${k}`, { ko: `트리플 ${k}`, en: `Triple ${k}` }, 'triples', (d) => (count(d, k) === 3 ? pays(table.triple) : LOSS),
      { ko: `세 주사위가 모두 ${k}이면 ${table.triple}:1.`, en: `Pays ${table.triple} to 1 on three ${k}s.` });
  }
  add('any-triple', { ko: '애니 트리플', en: 'Any triple' }, 'triples', (d) => (isTriple(d) ? pays(table.anyTriple) : LOSS),
    { ko: `아무 트리플이면 ${table.anyTriple}:1.`, en: `Pays ${table.anyTriple} to 1 on any triple.` });
  for (let a = 1; a <= 6; a++)
    for (let b = a + 1; b <= 6; b++) {
      add(`domino-${a}-${b}`, { ko: `도미노 ${a}·${b}`, en: `Domino ${a}-${b}` }, 'dominoes',
        (d) => (count(d, a) >= 1 && count(d, b) >= 1 ? pays(table.domino) : LOSS),
        { ko: `${a}와(과) ${b}가 모두 나오면 ${table.domino}:1.`, en: `Pays ${table.domino} to 1 if both ${a} and ${b} appear.` });
    }

  const label = paytable === 'macau' ? { ko: '마카오', en: 'Macau' } : { ko: '애틀랜틱시티', en: 'Atlantic City' };
  return {
    id: `sicbo-${paytable}`,
    gameId: 'sic-bo',
    variant: paytable,
    name: { ko: `식보 (${label.ko} 배당표)`, en: `Sic Bo (${label.en} pay table)` },
    outcomes,
    bets,
    sequenceModel: 'iid-fixed-probability',
    assumptions: [{ ko: '공정한 주사위 3개: 216가지 결과가 모두 같은 확률입니다.', en: 'Three fair dice: all 216 ordered results are equally likely.' }],
    sources: [{
      title: 'Wizard of Odds — Sic Bo (Macau / Atlantic City / Australia pay tables)',
      url: 'https://wizardofodds.com/games/sic-bo/',
      accessed: '2026-11-24',
      note: 'Australia pay table not modelled: the page is internally inconsistent for its domino/double rows.',
    }],
    confidence: 'exact-computed',
    rules: [
      { ko: '주사위 3개를 던집니다. 베팅마다 이기는 조합과 배당이 다릅니다.', en: 'Three dice are rolled; each bet has its own winning combinations and payout.' },
      { ko: '빅·스몰(과 마카오의 홀·짝)은 트리플(세 주사위가 같은 수)이 나오면 집니다.', en: 'Big/Small (and Macau Odd/Even) lose on any triple.' },
    ],
    limitations: [
      { ko: '배당표는 카지노·제공사마다 다릅니다. 이 모델은 출처에 인쇄된 해당 배당표만 반영합니다. 라이브 게임의 랜덤 배수(예: 멀티플라이어)는 포함하지 않습니다.', en: 'Pay tables differ by casino/provider; only the printed table is modelled. Random multipliers in live variants are not included.' },
    ],
    verifiedOn: '2026-11-24',
    paytable: { status: 'single-source' },
    provider: label.en,
  };
}

// =================================================================================================
// Bac Bo (Evolution) — two dice per side, higher total wins.
// =================================================================================================

const TWO_DICE_WAYS = [0, 0, 1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1]; // index = total 2..12

/** Tie pay table as printed in the Wizard of Odds Bac Bo "Tie Analysis" table. */
export const BAC_BO_TIE_PAYS: Record<number, number> = { 2: 88, 12: 88, 3: 25, 11: 25, 4: 10, 10: 10, 5: 6, 9: 6, 6: 4, 7: 4, 8: 4 };

export function createBacBoModel(): RoundModel {
  const outcomes: OutcomeDef[] = [];
  let tieTotal = Rational.ZERO;
  for (let s = 2; s <= 12; s++) {
    const exact = new Rational(TWO_DICE_WAYS[s]! ** 2, 1296);
    tieTotal = tieTotal.add(exact);
    outcomes.push({ id: `TIE${s}`, label: { ko: `타이 (양쪽 ${s})`, en: `Tie on ${s}` }, probability: exact.toNumber(), exact });
  }
  const side = Rational.ONE.sub(tieTotal).div(new Rational(2));
  outcomes.unshift(
    { id: 'PLAYER', label: { ko: '플레이어 승', en: 'Player wins' }, probability: side.toNumber(), exact: side },
    { id: 'BANKER', label: { ko: '뱅커 승', en: 'Banker wins' }, probability: side.toNumber(), exact: side },
  );
  const tieLoss = pays(-1, 10);
  const sideBet = (win: 'PLAYER' | 'BANKER'): Record<string, Payout> => {
    const p: Record<string, Payout> = {};
    for (const o of outcomes) p[o.id] = o.id === win ? pays(1) : o.id.startsWith('TIE') ? tieLoss : LOSS;
    return p;
  };
  const tie: Record<string, Payout> = {};
  for (const o of outcomes) tie[o.id] = o.id.startsWith('TIE') ? pays(BAC_BO_TIE_PAYS[Number(o.id.slice(3))]!) : LOSS;

  return {
    id: 'bacbo-evolution',
    gameId: 'bac-bo',
    variant: 'evolution',
    name: { ko: '박보 (Evolution, 출처 표 기준)', en: 'Bac Bo (Evolution, per source table)' },
    outcomes,
    bets: [
      { id: 'player', name: { ko: '플레이어', en: 'Player' }, group: 'main', payouts: sideBet('PLAYER'), rounding: 'floor',
        description: { ko: '플레이어 주사위 합이 높으면 1:1. 타이면 베팅액의 10%를 잃음.', en: 'Pays 1 to 1 if Player is higher; loses 10% on a tie.' } },
      { id: 'banker', name: { ko: '뱅커', en: 'Banker' }, group: 'main', payouts: sideBet('BANKER'), rounding: 'floor',
        description: { ko: '뱅커 주사위 합이 높으면 1:1. 타이면 베팅액의 10%를 잃음.', en: 'Pays 1 to 1 if Banker is higher; loses 10% on a tie.' } },
      { id: 'tie', name: { ko: '타이', en: 'Tie' }, group: 'main', payouts: tie, rounding: 'floor',
        description: { ko: '양쪽 합이 같으면 합계에 따라 88:1(2·12), 25:1(3·11), 10:1(4·10), 6:1(5·9), 4:1(6·7·8).', en: 'Tie pays 88 (2/12), 25 (3/11), 10 (4/10), 6 (5/9), 4 (6/7/8) to 1.' } },
    ],
    sequenceModel: 'iid-fixed-probability',
    assumptions: [{ ko: '공정한 주사위 4개(양쪽 2개씩).', en: 'Four fair dice, two per side.' }],
    sources: [{
      title: 'Wizard of Odds — Bac Bo',
      url: 'https://wizardofodds.com/games/bac-bo/',
      accessed: '2026-11-24',
      note: 'Page text and its tie table disagree (text: 7:1 / 79:1; table: 88/25/10/6/4). The table matches the printed house edges (1.13% / 4.48%) and is used here.',
    }],
    confidence: 'exact-computed',
    rules: [
      { ko: '플레이어와 뱅커가 각각 주사위 2개를 던져 합이 높은 쪽이 이깁니다.', en: 'Player and Banker each roll two dice; the higher total wins.' },
    ],
    limitations: [
      { ko: '출처 페이지의 본문과 표가 서로 다른 타이 배당을 제시합니다. 이 모델은 공개 하우스 엣지와 일치하는 표를 사용하며, 실제 제공사 규칙 확인이 필요합니다.', en: 'The source page gives conflicting tie pay tables; the table consistent with the printed house edges is used. Verify against the provider’s official rules.' },
    ],
    verifiedOn: '2026-11-24',
    paytable: {
      status: 'conflicting-sources',
      note: { ko: '출처 내부 불일치 — 제공사 공식 규칙 확인 필요', en: 'Source is internally inconsistent — verify against official provider rules' },
    },
    provider: 'Evolution',
  };
}

// =================================================================================================
// Fan-Tan (classic, Venetian Macau rule booklet as described by Wizard of Odds)
// =================================================================================================

export function createFanTanModel(): RoundModel {
  const exact = new Rational(1, 4);
  const outcomes: OutcomeDef[] = [1, 2, 3, 4].map((k) => ({ id: `F${k}`, label: { ko: String(k), en: String(k) }, probability: exact.toNumber(), exact }));
  const bet = (id: string, name: LocalizedText, win: number[], push: number[], payout: Payout, description: LocalizedText): BetDef => {
    const payouts: Record<string, Payout> = {};
    for (let k = 1; k <= 4; k++) payouts[`F${k}`] = win.includes(k) ? payout : push.includes(k) ? PUSH : LOSS;
    return { id, name, group: 'main', description, payouts, rounding: 'floor', commission: 0.05 };
  };
  const bets: BetDef[] = [
    ...[1, 2, 3, 4].map((k) =>
      bet(`fan-${k}`, { ko: `판 ${k}`, en: `Fan ${k}` }, [k], [], pays(57, 20),
        { ko: `${k}이면 3:1에서 5% 커미션을 뗀 2.85배.`, en: `Pays 3 to 1 less 5% (2.85) on ${k}.` })),
    bet('nim-1-2', { ko: '님 1 (2 무승부)', en: 'Nim 1 (2 pushes)' }, [1], [2], pays(19, 10),
      { ko: '1이면 2:1에서 5%를 뗀 1.9배, 2면 무승부, 그 외 패배.', en: '1 pays 2 to 1 less 5% (1.9); 2 pushes; otherwise loses.' }),
    bet('kwok-1-2', { ko: '곽 1·2', en: 'Kwok 1-2' }, [1, 2], [], pays(19, 20),
      { ko: '1 또는 2면 1:1에서 5%를 뗀 0.95배.', en: '1 or 2 pays 1 to 1 less 5% (0.95).' }),
    bet('nga-tan-1-2-3', { ko: '응아 탄 1·2 (3 무승부)', en: 'Nga Tan 1-2 (3 pushes)' }, [1, 2], [3], pays(19, 40),
      { ko: '1 또는 2면 1:2에서 5%를 뗀 0.475배, 3이면 무승부.', en: '1 or 2 pays 1 to 2 less 5% (0.475); 3 pushes.' }),
    bet('ssh-1-2-3', { ko: '세삼홍 1·2·3', en: 'Sheh-Sam-Hong 1-2-3' }, [1, 2, 3], [], pays(19, 60),
      { ko: '1, 2, 3 중 하나면 1:3에서 5%를 뗀 약 0.3167배.', en: '1, 2 or 3 pays 1 to 3 less 5% (19/60).' }),
  ];
  return {
    id: 'fantan-classic',
    gameId: 'fan-tan',
    variant: 'classic-macau',
    name: { ko: '판탄 (클래식, 마카오 규칙)', en: 'Fan-Tan (classic Macau rules)' },
    outcomes,
    bets,
    sequenceModel: 'iid-fixed-probability',
    assumptions: [{ ko: '구슬 수를 4로 나눈 나머지(1–4)가 각각 1/4 확률로 나온다고 가정합니다.', en: 'Each remainder 1–4 is assumed to occur with probability 1/4.' }],
    sources: [{
      title: 'Wizard of Odds — Fan Tan',
      url: 'https://wizardofodds.com/games/fan-tan/',
      accessed: '2026-11-24',
      note: 'Fan 3.75%, Nim 2.50%, Kwok 2.50%, Nga Tan 1.25%, Sheh-Sam-Hong 1.25%; 5% commission on wins, not on pushes.',
    }],
    confidence: 'exact-computed',
    rules: [
      { ko: '딜러가 컵으로 덮은 구슬을 4개씩 덜어내고, 마지막에 남은 개수(1–4)로 결과를 정합니다.', en: 'The dealer counts covered beads off in fours; the remainder 1–4 is the result.' },
      { ko: '모든 당첨금에서 5% 커미션을 떼며, 무승부에는 커미션이 없습니다.', en: 'All wins pay less a 5% commission; pushes are commission-free.' },
    ],
    limitations: [
      { ko: '나머지 1–4가 정확히 균등하다는 가정은 구슬 수의 실제 분포에 따라 미세하게 다를 수 있습니다. 대표 번호 조합만 제공하며 같은 종류의 다른 조합은 확률이 같습니다.', en: 'Uniform remainders are an assumption. Bets are shown on representative numbers; other combinations of the same type are equivalent.' },
    ],
    verifiedOn: '2026-11-24',
    paytable: { status: 'single-source' },
    provider: 'Venetian Macau (classic)',
  };
}
