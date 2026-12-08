/**
 * Plain-language risk explanation (PHASE 3, STEP 3-2). Template based — no AI. Every sentence is built from engine
 * output passed in; when a number is not available the sentence is omitted rather than guessed.
 *
 * Order follows the beginner result flow: 1) headline 2) key risks 3) plain explanations.
 * Never recommends a stake, a strategy or a way to reach a target.
 */
import type { SimulationSummary } from '@oddscope/simulation';
import { CALC_CONFIDENCE_LABELS, type CalcConfidence } from '@oddscope/shared';
import { averageProfitText, LOWER_TAIL_BOUNDARY, naturalFrequency } from './explain';
import { TERMINATION_RISK_METRICS, terminationProbability, type ExactValues } from './metrics';

export interface RiskStoryInput {
  summary: SimulationSummary;
  exact: ExactValues | null;
  unit: string;
  /** Base stake (one unit) — used to put money amounts in perspective. */
  baseUnit: number;
  basis?: CalcConfidence;
}

export interface RiskPoint {
  id: string;
  title: string;
  text: string;
  tone: 'neutral' | 'caution';
}

export interface RiskStory {
  headline: string;
  keyRisks: RiskPoint[];
  explanations: RiskPoint[];
}

const won = (v: number, unit: string) => `${Math.round(v).toLocaleString('ko-KR')}${unit}`;
const signedWon = (v: number, unit: string) => (v > 0 ? `+${won(v, unit)}` : v < 0 ? `−${won(-v, unit)}` : `0${unit}`);
const pct = (p: number, d = 1) => `${(p * 100).toFixed(d)}%`;

export function riskStory(input: RiskStoryInput): RiskStory {
  const { summary: s, exact, unit } = input;
  const n = s.meta.sessions;
  const ev = exact ? exact.expectedProfit : s.profit.mean;
  const wagered = exact ? exact.expectedWagered : s.wagered.mean;
  const rp = (k: string, est: number) => (exact ? (exact.reasonProbabilities[k] ?? 0) : est);
  const pLossEnd = exact ? exact.metrics?.pLoss ?? exact.pProfitNegative ?? null : s.probabilities.profitNegative.p;
  const pWinEnd = exact ? null : s.probabilities.profitPositive.p;
  const pStop = terminationProbability(s, exact, TERMINATION_RISK_METRICS.lossLimit.reasons).p;
  const pBust = terminationProbability(s, exact, TERMINATION_RISK_METRICS.fundsExhausted.reasons).p;
  const pTarget = rp('TARGET_REACHED', s.reasons.TARGET_REACHED.p);
  const basis = [
    exact ? '정확 계산' : `가상 세션 ${n.toLocaleString('ko-KR')}개`,
    ...(input.basis === 'UNVERIFIED' || input.basis === 'PARTIAL' ? [CALC_CONFIDENCE_LABELS[input.basis].ko] : []),
  ].join(' · ');
  const q = { ...s.profit.quantiles, p01: exact?.metrics?.q01 ?? s.profit.quantiles.p01, p05: exact?.metrics?.q05 ?? s.profit.quantiles.p05 };

  const scope = !exact && ev > 0 ? ' 현재 구현된 규칙과 정산에서 계산한 베팅의 기대값은 음수입니다. 표본평균은 신뢰구간과 함께 확인하세요.' : '';
  const headline = `(${basis}) ${averageProfitText(ev, wagered, unit, exact !== null)}${scope}`;

  const keyRisks: RiskPoint[] = [];
  if (pLossEnd !== null) {
    keyRisks.push({ id: 'loss-share', title: '손실로 끝나는 세션', tone: 'caution', text: `${naturalFrequency(pLossEnd)} (${pct(pLossEnd)}) 세션이 손실로 끝납니다.` });
  }
  if (pBust > 0) {
    keyRisks.push({
      id: 'ruin',
      title: TERMINATION_RISK_METRICS.fundsExhausted.label,
      tone: 'caution',
      text: `${naturalFrequency(pBust)} 세션이 자금 고갈로 끝납니다.`,
    });
  }
  if (pStop > 0) {
    keyRisks.push({ id: 'stop-loss', title: TERMINATION_RISK_METRICS.lossLimit.label, tone: 'caution', text: `${naturalFrequency(pStop)} 세션이 손실 한도에 도달합니다.` });
  }
  if (Number.isFinite(q.p05) && q.p05 < 0) {
    keyRisks.push({
      id: 'tail',
      title: '운이 나쁜 경우',
      tone: 'caution',
      text: `하위 5% 손익의 경계는 ${signedWon(q.p05, unit)}이고, 하위 5% 확률질량의 평균 손익은 ${signedWon(exact?.metrics?.cvar05 ?? s.profit.tail.cvar, unit)}입니다. ${LOWER_TAIL_BOUNDARY}`,
    });
  }
  if (s.maxDrawdown.p95 > 0) {
    keyRisks.push({
      id: 'drawdown',
      title: '세션 중 하락',
      tone: 'neutral',
      text: `세션 도중 최고 잔액에서 평균 ${won(s.maxDrawdown.mean, unit)} 내려갔습니다. 최대 낙폭의 95% 분위수는 ${won(s.maxDrawdown.p95, unit)}이며 경계 동률에 따라 이 값 이상과 초과의 비율은 달라집니다.`,
    });
  }

  const explanations: RiskPoint[] = [];
  explanations.push({
    id: 'meaning',
    title: '이 결과가 의미하는 것',
    tone: 'neutral',
    text: `세션당 평균 누적 베팅액은 ${won(wagered, unit)}입니다.${wagered > 0 ? ` 평균 손익을 평균 누적 베팅액으로 나눈 값은 ${pct(ev / wagered, 2)}입니다.` : ''} 메인 베팅의 이론 하우스 엣지는 ${pct(s.bet.houseEdge, 2)}이며 내림 정산과 혼합 베팅은 실효 비율에 영향을 줄 수 있습니다.`,
  });
  if (pWinEnd !== null && Number.isFinite(q.p25) && Number.isFinite(q.p75)) {
    explanations.push({
      id: 'mean-vs-individual',
      title: '평균과 실제 한 번의 결과가 다른 이유',
      tone: 'neutral',
      text: `표본평균은 ${signedWon(ev, unit)}입니다. 25%와 75% 분위수는 각각 ${signedWon(q.p25, unit)}, ${signedWon(q.p75, unit)}입니다. 양 끝값을 포함한 비율은 경계 동률에 따라 절반보다 클 수 있습니다. 표본에서 ${pct(pWinEnd)}는 이익으로 끝났습니다.`,
    });
  }
  if (Number.isFinite(q.p01)) {
    const ratio = ev < 0 ? -q.p01 / -ev : NaN;
    explanations.push({
      id: 'why-large-loss',
      title: '손실이 크게 날 수 있는 이유',
      tone: 'caution',
      text: `베팅액을 키우는 규칙(손실 추격 등)이나 긴 세션에서는 드문 나쁜 흐름이 큰 손실로 이어집니다. 이 설정의 하위 1% 결과는 ${signedWon(q.p01, unit)}${Number.isFinite(ratio) && ratio > 1.5 ? `로, 평균 손실의 약 ${ratio.toFixed(0)}배입니다` : '입니다'}. 1회 베팅 단위(${won(input.baseUnit, unit)})로는 약 ${Math.round(Math.abs(q.p01) / input.baseUnit).toLocaleString('ko-KR')}단위입니다.`,
    });
  }
  if (!exact) {
    explanations.push({
      id: 'small-sample',
      title: '표본이 적으면 결과가 왜곡되는 이유',
      tone: 'neutral',
      text: `독립 세션 ${n.toLocaleString('ko-KR')}개에서 얻은 평균의 정규 근사 95% 신뢰구간은 ${signedWon(s.profit.lower, unit)} ~ ${signedWon(s.profit.upper, unit)}입니다. 같은 절차를 반복하면 구간의 약 95%가 참평균을 포함합니다. 독립 표본의 분산이 비슷하면 표본 수를 4배로 늘릴 때 구간 폭은 약 절반이 됩니다. 작은 표본에서는 근사가 부정확할 수 있습니다.${
        Object.values(s.reasons).some((e) => e.k > 0 && e.k < 10) ? ' 10번 미만 관찰된 종료 사유는 확률 추정이 특히 불안정합니다.' : ''
      }`,
    });
  }
  if (ev < 0) {
    explanations.push({
      id: 'long-run',
      title: '기대값이 음수인 게임을 오래 하면',
      tone: 'caution',
      text: `같은 조건의 독립 세션을 100회 반복했을 때 총 기대손실은 ${exact ? '' : '표본평균 기준 약 '}${won(-ev * 100, unit)}입니다. 세션 수가 늘면 세션당 평균은 기대값에 가까워집니다.`,
    });
  }
  explanations.push({
    id: 'not-prediction',
    title: '시뮬레이션이 미래를 예측하지 못하는 이유',
    tone: 'neutral',
    text: `이 결과는 규칙이 정확히 지켜지고 각 회차가 확률 모델대로 일어난다는 가정 아래의 가상 실험입니다. 다음 판에 무엇이 나올지는 알려주지 않으며, 실제 게임의 규칙·배당이 다르면 결과도 달라집니다.${pTarget > 0 ? ` 목표 도달 확률(${pct(pTarget)})은 "이번에 달성한다"는 뜻이 아닙니다.` : ''}`,
  });
  return { headline, keyRisks, explanations };
}
