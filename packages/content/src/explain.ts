/**
 * Template-based explanations of a simulation result. No AI service is called in PHASE 2; the
 * ExplanationProvider interface is the extension point for a later, user-approved provider.
 */
import type { SimulationSummary } from '@oddscope/simulation';
import type { ProportionEstimate } from '@oddscope/core';
import { TERMINATION_LABELS, type TerminationReason } from '@oddscope/shared';

export type ExplanationMode = 'beginner' | 'expert';

export interface ExplanationInput {
  summary: SimulationSummary;
  mode: ExplanationMode;
  /** Display unit label, e.g. "원". */
  unit: string;
  /** Whether the numbers come from the exact DP rather than Monte Carlo. */
  exact?: boolean;
}

export interface ExplanationSection {
  id: 'headline' | 'ev' | 'target' | 'loss' | 'tail' | 'uncertainty' | 'baseline' | 'warning';
  text: string;
  tone: 'neutral' | 'caution';
}

export interface Explanation {
  provider: string;
  sections: ExplanationSection[];
}

/** Future AI providers must implement this and must receive only aggregated, non-personal numbers. */
export interface ExplanationProvider {
  readonly id: string;
  readonly remote: boolean;
  explain(input: ExplanationInput): Promise<Explanation>;
}

const won = (v: number, unit: string) => `${Math.round(v).toLocaleString('ko-KR')}${unit}`;
const signed = (v: number, unit: string) => (v > 0 ? `+${won(v, unit)}` : v < 0 ? `−${won(-v, unit)}` : `0${unit}`);
const pct = (p: number) => (p === 0 ? '0%' : p < 0.001 ? `${(p * 100).toFixed(3)}%` : `${(p * 100).toFixed(1)}%`);

export function averageProfitText(value: number, wagered: number, unit: string, exact: boolean): string {
  const subject = exact ? '기대손익' : '표본평균 손익';
  if (wagered === 0) return `베팅액이 0${unit}이므로 ${subject}은 0${unit}입니다.`;
  if (value < 0) return `${subject}은 ${signed(value, unit)}이며 평균적으로 손실입니다.`;
  if (value > 0) return `${subject}은 ${signed(value, unit)}이며 평균적으로 이익입니다.`;
  return `베팅이 이루어졌으며 ${subject}은 0${unit}입니다.`;
}

/** Engine summary warnings are written in English; this renders them in Korean for every user-facing surface. */
export function translateWarning(w: string): string {
  let m = /^Cancelled after (\d+) of (\d+) sessions/.exec(w);
  if (m)
    return `${Number(m[1]).toLocaleString('ko-KR')} / ${Number(m[2]).toLocaleString('ko-KR')} 세션에서 취소되었습니다. 완료된 세션만으로 추정했습니다(부분 결과).`;
  if (w.startsWith('Quantiles are approximate')) return '메모리 한도를 넘어 분위수는 표본(저수지) 기반 근사값입니다.';
  if (w.startsWith('Profit reservoir merged')) return '분위수 표본을 조각별 표본에서 합쳐 근사했습니다.';
  m = /^"(\w+)" was observed only (\d+) times.*≈(\d+)%/.exec(w);
  if (m)
    return `‘${TERMINATION_LABELS[m[1] as TerminationReason]?.ko ?? m[1]}’ 종료는 ${m[2]}번만 관찰되어 확률의 상대 오차가 큽니다(약 ${m[3]}%).`;
  if (w.startsWith('The confidence interval of the mean profit is wider'))
    return '평균 손익의 신뢰구간이 평균보다 넓습니다. 꼬리가 두꺼운 전략은 세션 수를 늘려야 안정적인 평균을 얻을 수 있습니다.';
  return w;
}

export const LOWER_TAIL_BOUNDARY = '경계와 같은 결과가 여럿이면 미만과 이하의 비율은 달라집니다. CVaR는 경계값을 하위 5% 질량을 채우는 만큼 포함합니다.';

/** "100번 중 약 n번" — natural frequency for beginners. */
export function naturalFrequency(p: number): string {
  if (p <= 0) return '거의 일어나지 않음';
  if (p >= 0.995) return '거의 항상';
  if (p >= 0.01) return `100번 중 약 ${Math.round(p * 100)}번`;
  if (p >= 0.001) return `1,000번 중 약 ${Math.round(p * 1000)}번`;
  return `10,000번 중 약 ${Math.max(1, Math.round(p * 10000))}번`;
}

const prop = (e: ProportionEstimate, mode: ExplanationMode, exact: boolean) =>
  mode === 'beginner'
    ? naturalFrequency(e.p)
    : exact
      ? `${pct(e.p)} (정확값)`
      : `${e.display} (95% CI ${pct(e.lower)}–${pct(e.upper)}, n=${e.n.toLocaleString('ko-KR')})`;

export function templateExplanation(input: ExplanationInput): Explanation {
  const { summary: s, mode, unit } = input;
  const exact = input.exact ?? false;
  const sections: ExplanationSection[] = [];
  const evRound = -s.bet.houseEdge;

  sections.push({
    id: 'headline',
    tone: 'caution',
    text:
      mode === 'beginner'
        ? averageProfitText(s.profit.mean, s.wagered.mean, unit, exact)
        : `${exact ? 'E[손익]' : '표본평균 손익'} = ${signed(s.profit.mean, unit)}${exact ? ' (정확 계산)' : ` (근사 95% CI ${signed(s.profit.lower, unit)} ~ ${signed(s.profit.upper, unit)})`}, 메인 베팅 EV ${(evRound * 100).toFixed(3)}%.`,
  });
  sections.push({
    id: 'ev',
    tone: 'neutral',
    text:
      mode === 'beginner'
        ? `평균 누적 베팅액은 ${won(s.wagered.mean, unit)}입니다. 실효 하우스 엣지가 일정하면 기대손익은 기대 누적 베팅액에 −HE를 곱한 값입니다. 내림 정산이나 혼합 베팅을 반영하려면 회차별 조건부 기대손익을 평균 내어 더합니다.`
        : `E[누적 베팅] = ${won(s.wagered.mean, unit)}, 실현 손익률 = ${(s.profitPerUnitWagered * 100).toFixed(3)}% (하우스 엣지 ${(s.bet.houseEdge * 100).toFixed(3)}%). 불변식 잔차 z = ${s.invariant.z.toFixed(2)} (${s.invariant.pass ? '통과' : '확인 필요'}).`,
  });
  sections.push({
    id: 'target',
    tone: 'neutral',
    text: `목표 도달: ${prop(s.probabilities.targetReached, mode, exact)}. 이익으로 끝남: ${prop(s.probabilities.profitPositive, mode, exact)}.${
      s.probabilities.targetReached.p > 0.5 && s.profit.mean < 0
        ? ` 목표 도달 확률이 높아도 ${exact ? '기대손익' : '이번 표본의 평균 손익'}은 음수입니다.`
        : ''
    }`,
  });
  sections.push({
    id: 'loss',
    tone: 'caution',
    text: `손실 한도 도달 또는 자금 소진: ${prop(s.probabilities.stopLossOrBankrupt, mode, exact)}. 손실로 끝남: ${prop(s.probabilities.profitNegative, mode, exact)}.`,
  });
  sections.push({
    id: 'tail',
    tone: 'caution',
    text:
      mode === 'beginner'
        ? `하위 5% 손익의 경계는 ${signed(s.profit.quantiles.p05, unit)}입니다. ${LOWER_TAIL_BOUNDARY}`
        : `하위 5% 분위수 ${signed(s.profit.quantiles.p05, unit)}, CVaR(5%) ${signed(s.profit.tail.cvar, unit)}, 평균 최대 낙폭 ${won(s.maxDrawdown.mean, unit)} (95번째 백분위 ${won(s.maxDrawdown.p95, unit)}). ${LOWER_TAIL_BOUNDARY}`,
  });
  if (!exact) {
    sections.push({
      id: 'uncertainty',
      tone: 'neutral',
      text:
        mode === 'beginner'
          ? `이 숫자들은 ${s.meta.sessions.toLocaleString('ko-KR')}번의 가상 세션으로 얻은 추정값입니다.`
          : `몬테카를로 추정 ${s.meta.sessions.toLocaleString('ko-KR')}세션, 시드 ${s.meta.seed}, 분위수 ${s.meta.quantileMethod === 'exact' ? '정확(전수)' : '저수지 표본 근사'}.`,
    });
  }
  sections.push({
    id: 'baseline',
    tone: 'neutral',
    text: `무베팅 기준선의 손익은 0${unit}입니다. 유한한 회차 한도에서 실제로 거는 베팅마다 조건부 실효 하우스 엣지가 양수이고 베팅할 가능성이 있으면 기대손익은 0${unit}보다 낮습니다.`,
  });
  for (const w of s.warnings) sections.push({ id: 'warning', tone: 'caution', text: translateWarning(w) });
  return { provider: 'template', sections };
}

export const templateProvider: ExplanationProvider = {
  id: 'template',
  remote: false,
  explain: async (input) => templateExplanation(input),
};
