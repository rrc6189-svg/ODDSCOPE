/**
 * Template-based explanations of a simulation result. No AI service is called in PHASE 2; the
 * ExplanationProvider interface is the extension point for a later, user-approved provider.
 */
import type { SimulationSummary } from '@oddscope/simulation';
import type { ProportionEstimate } from '@oddscope/core';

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
        ? `이 설정으로 플레이하면 평균적으로 ${won(-s.profit.mean, unit)}을 잃습니다. 어떤 베팅 방식도 이 평균 손실을 이익으로 바꾸지 못합니다.`
        : `E[손익] = ${signed(s.profit.mean, unit)}${exact ? ' (정확값)' : ` ± ${won(1.96 * s.profit.se, unit)} (95% CI)`}, 베팅당 EV ${(evRound * 100).toFixed(3)}%.`,
  });
  sections.push({
    id: 'ev',
    tone: 'neutral',
    text:
      mode === 'beginner'
        ? `평균 누적 베팅액은 ${won(s.wagered.mean, unit)}이고, 그중 약 ${(s.bet.houseEdge * 100).toFixed(2)}%가 평균 손실입니다(하우스 엣지).`
        : `E[누적 베팅] = ${won(s.wagered.mean, unit)}, 실현 손익률 = ${(s.profitPerUnitWagered * 100).toFixed(3)}% (하우스 엣지 ${(s.bet.houseEdge * 100).toFixed(3)}%). 불변식 잔차 z = ${s.invariant.z.toFixed(2)} (${s.invariant.pass ? '통과' : '확인 필요'}).`,
  });
  sections.push({
    id: 'target',
    tone: 'neutral',
    text: `목표 도달: ${prop(s.probabilities.targetReached, mode, exact)}. 이익으로 끝남: ${prop(s.probabilities.profitPositive, mode, exact)}.${
      s.probabilities.targetReached.p > 0.5 && s.profit.mean < 0
        ? ' 목표 도달 확률이 높아도 평균은 손실입니다 — 실패한 경우의 손실이 더 크기 때문입니다.'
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
        ? `운이 나쁜 경우(100번 중 5번)에는 ${won(-s.profit.quantiles.p05, unit)} 이상 잃습니다.`
        : `하위 5% 분위수 ${signed(s.profit.quantiles.p05, unit)}, CVaR(5%) ${signed(s.profit.tail.cvar, unit)}, 평균 최대 낙폭 ${won(s.maxDrawdown.mean, unit)} (95번째 백분위 ${won(s.maxDrawdown.p95, unit)}).`,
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
    text: '플레이하지 않으면 손익은 정확히 0원입니다. 위 기대손익은 이 기준선보다 항상 낮습니다.',
  });
  for (const w of s.warnings) sections.push({ id: 'warning', tone: 'caution', text: w });
  return { provider: 'template', sections };
}

export const templateProvider: ExplanationProvider = {
  id: 'template',
  remote: false,
  explain: async (input) => templateExplanation(input),
};
