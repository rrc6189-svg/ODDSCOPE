import { templateExplanation } from '@oddscope/content';
import type { SimulationSummary } from '@oddscope/simulation';
import { TERMINATION_LABELS, type TerminationReason } from '@oddscope/shared';
import { useMemo } from 'react';
import { ChartCard } from '../charts/ChartCard';
import { convergence, fanChart, finalHistogram, samplePaths, terminationBars } from '../charts/builders';
import { freq, money, pct } from '../lib/format';
import type { ExactDigest } from '../state/db';
import { useRun } from '../state/run';
import { useSettings } from '../state/settings';
import { Card, Notice, Stat, Term } from './ui';

/** Key metrics: expected value always next to risk metrics. */
export function KeyStats({ s, exact }: { s: SimulationSummary; exact: ExactDigest | null }) {
  const mode = useSettings((st) => st.mode);
  const unit = useSettings((st) => st.unit);
  const ex = exact;
  const ep = ex ? ex.expectedProfit : s.profit.mean;
  const pTarget = ex ? (ex.reasonProbabilities.TARGET_REACHED ?? 0) : s.probabilities.targetReached.p;
  const pStop = ex ? (ex.reasonProbabilities.STOP_LOSS ?? 0) + (ex.reasonProbabilities.BANKRUPT ?? 0) : s.probabilities.stopLossOrBankrupt.p;
  const pNeg = ex ? ex.pProfitNegative : s.probabilities.profitNegative.p;
  const ciText = (e: { lower: number; upper: number }) => `95% CI ${pct(e.lower)}–${pct(e.upper)}`;
  const beginner = mode === 'beginner';
  return (
    <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2 md:grid-cols-3" data-testid="key-stats">
      <Stat
        testId="stat-ev"
        label={<Term id="ev">기대손익</Term>}
        value={money(ep, unit, { signed: true })}
        tone={ep < 0 ? 'caution' : 'neutral'}
        basis={!!ex}
        sub={ex ? '플레이하지 않으면 0원' : `±${money(1.96 * s.profit.se, unit)} (95%)`}
      />
      <Stat label="목표 도달" value={beginner ? freq(pTarget) : pct(pTarget)} basis={!!ex} sub={ex ? undefined : beginner ? undefined : ciText(s.probabilities.targetReached)} testId="stat-target" text={beginner} />
      <Stat label="손실 한도·자금 소진" value={beginner ? freq(pStop) : pct(pStop)} tone="caution" basis={!!ex} sub={ex || beginner ? undefined : ciText(s.probabilities.stopLossOrBankrupt)} testId="stat-stop" text={beginner} />
      <Stat label="손실로 끝남" value={beginner ? freq(pNeg) : pct(pNeg)} tone="caution" basis={!!ex} testId="stat-neg" text={beginner} />
      <Stat label={<Term id="quantile">하위 5% 손익</Term>} value={money(s.profit.quantiles.p05, unit, { signed: true })} tone="caution" basis={false} sub={beginner ? '100번 중 5번은 이보다 나쁨' : `CVaR ${money(s.profit.tail.cvar, unit, { signed: true })}`} testId="stat-p05" />
      <Stat label="평균 누적 베팅" value={money(ex ? ex.expectedWagered : s.wagered.mean, unit, { compact: true })} basis={!!ex} sub={`평균 ${(ex ? ex.expectedRounds : s.rounds.mean).toFixed(1)}회차`} testId="stat-wagered" />
    </div>
  );
}

export function Explanation({ s, exact }: { s: SimulationSummary; exact: boolean }) {
  const mode = useSettings((st) => st.mode);
  const unit = useSettings((st) => st.unit);
  const e = useMemo(() => templateExplanation({ summary: s, mode, unit: unit === 'unit' ? '' : '원', exact: false }), [s, mode, unit]);
  return (
    <Card title="결과 해설" id="explanation" dense>
      <ul className="space-y-1.5 text-[14px] leading-relaxed" data-testid="explanation">
        {e.sections
          .filter((x) => x.id !== 'warning')
          .map((x, i) => (
            <li key={i} className={x.tone === 'caution' ? 'text-ink' : 'text-ink-2'}>
              {x.tone === 'caution' && <span className="mr-1.5 inline-block h-1.5 w-1.5 translate-y-[-2px] rounded-full bg-amber" aria-hidden />}
              {x.text}
            </li>
          ))}
      </ul>
      <p className="mt-2 text-[11px] text-muted">템플릿 기반 설명입니다(외부 AI 미사용).{exact ? ' 위 핵심 지표의 기대손익·확률은 정확 계산값이며, 해설의 수치는 시뮬레이션 추정값입니다.' : ''}</p>
    </Card>
  );
}

export function ResultCharts({ s }: { s: SimulationSummary }) {
  const unit = useSettings((st) => st.unit);
  const conv = useRun((st) => st.convergence);
  const exact = useRun((st) => st.exact);
  const paths = useMemo(() => (s.samplePaths.length ? samplePaths(s, unit) : null), [s, unit]);
  const hist = useMemo(() => finalHistogram(s, unit), [s, unit]);
  const fan = useMemo(() => fanChart(s, unit), [s, unit]);
  const term = useMemo(() => terminationBars(s, exact?.reasonProbabilities ?? null), [s, exact]);
  const cv = useMemo(() => (conv.length > 1 ? convergence(conv, unit, exact?.expectedProfit ?? null) : null), [conv, unit, exact]);
  return (
    <div className="grid gap-3 xl:grid-cols-2">
      {paths && <ChartCard id="chart-paths" code="A" title="자금 변화 (표본 세션)" option={paths.option} table={paths.table} exact={false} note={`처음 ${s.samplePaths.length}개 세션의 실제 경로입니다. 선에 마우스를 올리면 강조됩니다.`} />}
      {fan && <ChartCard id="chart-fan" title="회차별 자금 분위수 (팬 차트)" option={fan.option} table={fan.table} exact={false} note={`처음 ${s.bands!.basedOnSessions.toLocaleString()}세션 기준. 종료된 세션은 최종 자금을 유지합니다.`} />}
      <ChartCard id="chart-hist" code="F" title="최종 자금 분포" option={hist.option} table={hist.table} exact={false} />
      <ChartCard id="chart-reasons" code="D" title="종료 사유 분포" option={term.option} table={term.table} exact={!!exact} note={exact ? '막대는 정확값, 표에 추정값과 신뢰구간을 함께 표시합니다.' : undefined} />
      {cv && <ChartCard id="chart-convergence" title="시뮬레이션 수렴 (평균 손익)" option={cv.option} table={cv.table} exact={false} note={exact ? '주황 기준선은 정확 계산값입니다. 세션이 늘수록 신뢰구간이 좁아집니다.' : '세션이 늘수록 신뢰구간이 좁아집니다.'} className="xl:col-span-2" />}
    </div>
  );
}

export function Warnings({ s }: { s: SimulationSummary }) {
  if (!s.warnings.length) return null;
  return (
    <Notice tone="caution" title="해석 시 주의">
      <ul className="list-disc space-y-0.5 pl-4">
        {s.warnings.map((w, i) => (
          <li key={i}>{translateWarning(w)}</li>
        ))}
      </ul>
    </Notice>
  );
}

function translateWarning(w: string): string {
  let m = /^Cancelled after (\d+) of (\d+) sessions/.exec(w);
  if (m) return `${Number(m[1]).toLocaleString()} / ${Number(m[2]).toLocaleString()} 세션에서 취소되었습니다. 완료된 세션만으로 추정했습니다.`;
  if (w.startsWith('Quantiles are approximate')) return '메모리 한도를 넘어 분위수는 표본(저수지) 기반 근사값입니다.';
  m = /^"(\w+)" was observed only (\d+) times.*≈(\d+)%/.exec(w);
  if (m) return `‘${TERMINATION_LABELS[m[1] as TerminationReason]?.ko ?? m[1]}’ 종료는 ${m[2]}번만 관찰되어 확률의 상대 오차가 큽니다(약 ${m[3]}%).`;
  if (w.startsWith('The confidence interval of the mean profit is wider')) return '평균 손익의 신뢰구간이 평균보다 넓습니다. 꼬리가 두꺼운 전략은 세션 수를 늘려야 안정적인 평균을 얻을 수 있습니다.';
  return w;
}
