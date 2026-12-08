/**
 * Plain-language risk explanation (PHASE 3, STEP 3-2). Template based — no AI. Every sentence is built from engine
 * output passed in; when a number is not available the sentence is omitted rather than guessed.
 *
 * Order follows the beginner result flow: 1) headline 2) key risks 3) plain explanations.
 * Never recommends a stake, a strategy or a way to reach a target.
 */
import type { SimulationSummary } from '@oddscope/simulation';
import { CALC_CONFIDENCE_LABELS, type CalcConfidence } from '@oddscope/shared';
import { naturalFrequency } from './explain';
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
  const basis = input.basis === 'UNVERIFIED' ? CALC_CONFIDENCE_LABELS.UNVERIFIED.ko
    : exact ? '정확 계산' : `가상 세션 ${n.toLocaleString('ko-KR')}개의 추정`;
  const q = { ...s.profit.quantiles, p01: exact?.metrics?.q01 ?? s.profit.quantiles.p01, p05: exact?.metrics?.q05 ?? s.profit.quantiles.p05 };

  const headline =
    ev < 0
      ? `이 설정으로 한 세션을 하면 평균 ${won(-ev, unit)}을 잃습니다(${basis}). 플레이하지 않으면 손익은 0${unit}입니다.`
      : ev === 0
        ? `이 설정의 평균 손익은 0${unit}입니다(베팅하지 않는 설정).`
        : `이 추정에서는 평균 손익이 ${signedWon(ev, unit)}로 나왔지만, 모든 카지노 베팅의 기대값은 음수입니다. 표본 오차일 가능성이 높으니 신뢰구간을 확인하세요.`;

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
      text: `하위 5% 손익의 경계는 ${signedWon(q.p05, unit)}이고, 하위 5% 확률질량의 평균 손익은 ${signedWon(exact?.metrics?.cvar05 ?? s.profit.tail.cvar, unit)}입니다.`,
    });
  }
  if (s.maxDrawdown.p95 > 0) {
    keyRisks.push({
      id: 'drawdown',
      title: '세션 중 하락',
      tone: 'neutral',
      text: `세션 도중 최고 잔액에서 평균 ${won(s.maxDrawdown.mean, unit)} 내려갔고, 20번 중 1번은 ${won(s.maxDrawdown.p95, unit)} 이상 내려갔습니다. 최종 결과가 같아도 중간 과정은 훨씬 거칠 수 있습니다.`,
    });
  }

  const explanations: RiskPoint[] = [];
  explanations.push({
    id: 'meaning',
    title: '이 결과가 의미하는 것',
    tone: 'neutral',
    text: `같은 조건으로 세션을 아주 많이 반복했을 때의 평균과 퍼짐을 보여줍니다. 세션 하나당 평균 ${won(wagered, unit)}을 테이블에 올리고, 그중 ${wagered > 0 ? pct(-ev / wagered, 2) : '0%'}를 평균적으로 잃습니다(하우스 엣지 ${pct(s.bet.houseEdge, 2)}).`,
  });
  if (pWinEnd !== null && Number.isFinite(q.p25) && Number.isFinite(q.p75)) {
    explanations.push({
      id: 'mean-vs-individual',
      title: '평균과 실제 한 번의 결과가 다른 이유',
      tone: 'neutral',
      text: `평균은 ${signedWon(ev, unit)}이지만 실제 세션은 가운데 절반이 ${signedWon(q.p25, unit)} ~ ${signedWon(q.p75, unit)} 사이에 흩어져 있고, ${pct(pWinEnd)}는 이익으로 끝났습니다. 평균은 "많이 반복했을 때"의 값이라 한 세션의 결과를 알려주지 않습니다.`,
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
    const half = 1.96 * s.profit.se;
    explanations.push({
      id: 'small-sample',
      title: '표본이 적으면 결과가 왜곡되는 이유',
      tone: 'neutral',
      text: `세션 ${n.toLocaleString('ko-KR')}개로 얻은 평균은 참값에서 약 ±${won(half, unit)}(95% 신뢰구간 반폭) 벗어날 수 있습니다. 세션 수를 4배로 늘리면 이 폭은 약 절반이 됩니다. 실제로 몇 번 해본 결과(예: 10세션)는 이보다 훨씬 크게 흔들리므로 "해보니 땄다"는 경험으로 전략을 판단할 수 없습니다.${
        Object.values(s.reasons).some((e) => e.k > 0 && e.k < 10) ? ' 10번 미만 관찰된 종료 사유는 확률 추정이 특히 불안정합니다.' : ''
      }`,
    });
  }
  if (ev < 0) {
    explanations.push({
      id: 'long-run',
      title: '기대값이 음수인 게임을 오래 하면',
      tone: 'caution',
      text: `세션을 100번 반복하면 평균 손실의 합은 약 ${won(-ev * 100, unit)}입니다. 반복할수록 평균은 이 방향으로 모이고(큰 수의 법칙), 운으로 생긴 이익은 반복 속에서 희석됩니다. 손실을 만회하려고 계속하는 것은 이 평균 손실을 더 키웁니다.`,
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
