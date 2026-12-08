import {
  METRIC_DEFINITIONS,
  PHASE4_TEXT,
  TERMINATION_GROUPS,
  TERMINATION_RISK_METRICS,
  metricDefinition,
  riskMetricValues,
  riskStory,
  templateExplanation,
  terminationProbability,
  type MetricValue,
} from '@oddscope/content';
import { GAME_RULE_REGISTRY, buildModel, registrySource } from '@oddscope/games';
import type { SimulationSummary } from '@oddscope/simulation';
import { TERMINATION_LABELS, type TerminationReason } from '@oddscope/shared';
import { useMemo, useState } from 'react';
import { ChartCard } from '../charts/ChartCard';
import { convergence, fanChart, finalHistogram, moneyHistogram, payoutDistribution, samplePaths, streakBars, survivalCurve, terminationBars } from '../charts/builders';
import { calculationSource, RESERVOIR_LIMIT, resultConfidence } from '../lib/confidence';
import { freq, money, ms, pct } from '../lib/format';
import type { ExactDigest } from '../state/db';
import { useRun } from '../state/run';
import { useSettings, type UnitLabel } from '../state/settings';
import { Basis, Button, Card, DataTable, Disclosure, Notice, Stat, StatusBadge, Term } from './ui';

const unitSuffix = (unit: UnitLabel) => (unit === 'unit' ? '' : '원');
function useResultSource(s: SimulationSummary) {
  const presetKey = useRun((st) => st.presetKey);
  return calculationSource(s.meta.modelConfidence, presetKey);
}

const metricConfidence = (source: ReturnType<typeof calculationSource>, v: MetricValue) => resultConfidence(
  source,
  !Number.isFinite(v.value) ? 'unavailable' : v.basis === 'exact' ? 'exact' : 'monte-carlo',
  v.reservoir ? [RESERVOIR_LIMIT] : undefined,
);

/** Key metrics: expected value always next to risk metrics. */
export function KeyStats({ s, exact }: { s: SimulationSummary; exact: ExactDigest | null }) {
  const mode = useSettings((st) => st.mode);
  const unit = useSettings((st) => st.unit);
  const source = useResultSource(s);
  const values = riskMetricValues(s, exact);
  const ep = exact?.expectedProfit ?? s.profit.mean;
  const beginner = mode === 'beginner';
  const stat = (id: MetricValue['id'], label: React.ReactNode, testId: string, tone?: 'caution') => {
    const v = values.find((value) => value.id === id)!;
    const confidence = metricConfidence(source, v);
    return (
      <Stat
        label={label}
        value={confidence.level === 'UNAVAILABLE' ? '—' : v.kind === 'probability' && beginner ? freq(v.value) : fmtMetric(v, unit)}
        tone={tone}
        basis={confidence}
        testId={testId}
        text={beginner && v.kind === 'probability'}
        sub={v.n !== null ? `${v.lower !== null ? `95% 구간 ${fmtInterval(v, unit)} · ` : ''}n=${v.n.toLocaleString()}` : undefined}
      />
    );
  };
  return (
    <div className="grid grid-cols-1 gap-2.5 min-[400px]:grid-cols-2 md:grid-cols-3" data-testid="key-stats">
      {stat('expected-profit', <Term id="ev">기대손익</Term>, 'stat-ev', ep < 0 ? 'caution' : undefined)}
      {stat('q50', '최종 손익 중앙값', 'stat-median')}
      {stat('p-loss', '손실로 끝남', 'stat-neg', 'caution')}
      {stat('p-bankrupt', TERMINATION_RISK_METRICS.fundsExhausted.label, 'stat-funds', 'caution')}
      {stat('p-stop-loss', TERMINATION_RISK_METRICS.lossLimit.label, 'stat-stop', 'caution')}
      {stat('p-target', '목표 도달', 'stat-target')}
      {stat('q01', '하위 1% 손익', 'stat-p01', 'caution')}
      {stat('q05', <Term id="quantile">하위 5% 손익</Term>, 'stat-p05', 'caution')}
      {stat('cvar05', <Term id="cvar">CVaR 5%</Term>, 'stat-cvar', 'caution')}
      <Stat
        label="평균 누적 베팅"
        value={money(exact?.expectedWagered ?? s.wagered.mean, unit, { compact: true })}
        basis={resultConfidence(source, exact ? 'exact' : 'monte-carlo')}
        sub={exact ? `평균 ${exact.expectedRounds.toFixed(1)}회차`
          : `95% 구간 ${money(s.wagered.lower, unit)} ~ ${money(s.wagered.upper, unit)} · n=${s.meta.sessions.toLocaleString()} · 평균 ${s.rounds.mean.toFixed(1)}회차 (95% ${s.rounds.lower.toFixed(1)} ~ ${s.rounds.upper.toFixed(1)})`}
        testId="stat-wagered"
      />
    </div>
  );
}

/** Beginner flow steps 1–3: headline, key risks, plain-language explanation (engine numbers only). */
export function RiskStoryView({
  s,
  exact,
  baseUnit,
}: {
  s: SimulationSummary;
  exact: ExactDigest | null;
  baseUnit: number;
}) {
  const unit = useSettings((st) => st.unit);
  const source = useResultSource(s);
  const basis = resultConfidence(source, exact ? 'exact' : 'monte-carlo');
  const story = useMemo(
    () => riskStory({ summary: s, exact, unit: unitSuffix(unit), baseUnit, basis: basis.level }),
    [s, exact, unit, baseUnit, basis.level],
  );
  return (
    <>
      <section
        aria-labelledby="headline-h"
        className="rounded-xl border border-amber/40 bg-amber/5 p-4 sm:p-5"
        data-testid="result-headline"
      >
        <h2 id="headline-h" className="flex items-center gap-2 text-[13px] font-semibold tracking-wide text-amber">
          핵심 결과 <Basis confidence={basis} />
        </h2>
        <p className="mt-1 text-[18px] leading-snug font-semibold text-ink sm:text-[20px]">
          {story.headline}
        </p>
      </section>
      {story.keyRisks.length > 0 && (
        <Card title="주요 위험 요소" id="key-risks">
          <ul className="grid gap-2.5 sm:grid-cols-2" data-testid="key-risks">
            {story.keyRisks.map((r) => (
              <li key={r.id} className="rounded-lg border border-line bg-surface-2 p-3">
                <p
                  className={`text-[14px] font-semibold ${r.tone === 'caution' ? 'text-amber' : 'text-ink'}`}
                >
                  {r.title}
                </p>
                <p className="mt-1 text-[15px] leading-relaxed text-ink-2">{r.text}</p>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card title="쉬운 설명" id="plain-explanation">
        <dl className="prose-measure space-y-3.5" data-testid="plain-explanation">
          {story.explanations.map((x) => (
            <div key={x.id}>
              <dt
                className={`text-[15px] font-semibold ${x.tone === 'caution' ? 'text-amber' : 'text-teal'}`}
              >
                {x.title}
              </dt>
              <dd className="mt-1 text-[15px] leading-relaxed text-ink-2">{x.text}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-[13px] text-muted">
          엔진 결과로 만든 템플릿 설명입니다(외부 AI 미사용). 특정 베팅액·전략·목표 달성 방법을 추천하지
          않습니다.
        </p>
      </Card>
    </>
  );
}

export function Explanation({ s, exact }: { s: SimulationSummary; exact: boolean }) {
  const mode = useSettings((st) => st.mode);
  const unit = useSettings((st) => st.unit);
  const source = useResultSource(s);
  const e = useMemo(
    () => templateExplanation({ summary: s, mode, unit: unitSuffix(unit), exact: false }),
    [s, mode, unit],
  );
  return (
    <Card title={mode === 'beginner' ? '결과 해설 (요약)' : '결과 해설'}
      actions={<Basis confidence={resultConfidence(source, 'monte-carlo', s.meta.quantileMethod === 'reservoir' ? [RESERVOIR_LIMIT] : undefined)} />}
      id="explanation" dense>
      <ul className="space-y-2 text-[15px] leading-relaxed" data-testid="explanation">
        {e.sections
          .filter((x) => x.id !== 'warning')
          .map((x, i) => (
            <li key={i} className={x.tone === 'caution' ? 'text-ink' : 'text-ink-2'}>
              {x.tone === 'caution' && (
                <span
                  className="mr-1.5 inline-block h-1.5 w-1.5 translate-y-[-2px] rounded-full bg-amber"
                  aria-hidden
                />
              )}
              {x.text}
            </li>
          ))}
      </ul>
      <p className="mt-2 text-[13px] text-muted">
        템플릿 기반 설명입니다(외부 AI 미사용).
        {exact
          ? ' 핵심 지표의 기대손익·확률은 DP 결과이며, 이 해설의 수치는 몬테카를로 요약에서 가져왔습니다.'
          : ''}
      </p>
    </Card>
  );
}

/** Charts. `which` = 'key' shows the two charts beginners see first; 'rest' the remaining; 'all' everything. */
export function ResultCharts({ s, which = 'all' }: { s: SimulationSummary; which?: 'key' | 'rest' | 'all' }) {
  const unit = useSettings((st) => st.unit);
  const source = useResultSource(s);
  const conv = useRun((st) => st.convergence);
  const exact = useRun((st) => st.exact);
  const paths = useMemo(() => (s.samplePaths.length ? samplePaths(s, unit) : null), [s, unit]);
  const hist = useMemo(() => finalHistogram(s, unit), [s, unit]);
  const fan = useMemo(() => fanChart(s, unit), [s, unit]);
  const streak = useMemo(() => streakBars(s), [s]);
  const term = useMemo(() => terminationBars(s, exact?.reasonProbabilities ?? null), [s, exact]);
  const cv = useMemo(
    () => (conv.length ? convergence(conv, unit, exact?.expectedProfit ?? null) : null),
    [conv, unit, exact],
  );
  const mdd = useMemo(() => s.maxDrawdown.histogram ? moneyHistogram(unit,
    [{ name: '세션 수', histogram: s.maxDrawdown.histogram }], { axis: '최대 낙폭' }) : null, [s, unit]);
  const tail = useMemo(() => (s.profit.histogram.edges[0] ?? 0) < 0 ? moneyHistogram(unit,
    [{ name: '세션 수', histogram: s.profit.histogram }], {
      axis: '최종 순손익 (하위 꼬리 확대)', max: Math.min(0, s.profit.quantiles.p05),
      reference: { name: 'CVaR 5%', value: s.profit.tail.cvar },
    }) : null, [s, unit]);
  const survival = useMemo(() => survivalCurve(s), [s]);
  const tailInterval = s.profit.tail.interval;
  const sampled = resultConfidence(source, 'monte-carlo', s.meta.quantileMethod === 'reservoir' ? [RESERVOIR_LIMIT] : undefined);
  const key = which !== 'rest';
  const rest = which !== 'key';
  return (
    <div className="grid gap-3 xl:grid-cols-2">
      {key && (
        <ChartCard
          id="chart-hist"
          code="F"
          title="최종 손익 분포 — 세션이 어떻게 끝났나"
          option={hist.option}
          table={hist.table}
          confidence={sampled}
          note={`몬테카를로 · ${s.profit.histogram.total.toLocaleString()}세션의 최종 손익 집계`}
        />
      )}
      {key && (
        <ChartCard
          id="chart-reasons"
          code="D"
          title="종료 사유 분포"
          option={term.option}
          table={term.table}
          confidence={resultConfidence(source, exact ? 'exact' : 'monte-carlo')}
          note={
            exact
              ? '막대는 DP 결과이며 표에 몬테카를로 추정값과 신뢰구간을 함께 표시합니다.'
              : '손실 한도·자금 고갈, 목표 도달, 시간·회차 종료는 서로 다른 사건입니다.'
          }
        />
      )}
      {key && paths && (
        <ChartCard
          id="chart-paths"
          code="A"
          title="누적 손익 경로 (표본 세션)"
          option={paths.option}
          table={paths.table}
          confidence={resultConfidence(source, 'monte-carlo')}
          note={`처음 ${s.samplePaths.length}개 세션의 실제 경로입니다.`}
        />
      )}
      {rest && fan && (
        <ChartCard
          id="chart-fan"
          title="회차별 누적 손익 분위수 (팬 차트)"
          option={fan.option}
          table={fan.table}
          confidence={resultConfidence(source, 'monte-carlo', s.bands!.basedOnSessions < s.meta.sessions
            ? [{ ko: '처음 일부 세션의 경로를 사용했습니다.', en: 'Only the first subset of session paths was used.' }]
            : undefined)}
          note={`처음 ${s.bands!.basedOnSessions.toLocaleString()}세션 기준. 종료된 세션은 최종 손익을 유지합니다.`}
        />
      )}
      {rest && cv && (
        <ChartCard
          id="chart-convergence"
          title="시뮬레이션 수렴 (누적 손익과 이론선)"
          option={cv.option}
          table={cv.table}
          confidence={resultConfidence(source, 'monte-carlo')}
          note={
            exact
              ? '이론선은 완료 세션 수에 세션당 DP 기대손익을 곱했습니다. 표에 세션당 평균도 표시합니다.'
              : '시뮬레이션 누적 손익과 95% 구간입니다. 세션당 정확 기대손익이 계산되면 이론선을 표시합니다.'
          }
          className={fan ? 'xl:col-span-2' : undefined}
        />
      )}
      {rest && survival && <ChartCard id="chart-result-survival" title="회차 도달과 자금 고갈" {...survival}
        confidence={resultConfidence(source, 'monte-carlo')} note={`몬테카를로 ${s.meta.sessions.toLocaleString()}세션 · 표에 점별 95% 구간`} />}
      {rest && mdd && <ChartCard id="chart-mdd" title="세션별 최대 낙폭 분포" {...mdd}
        confidence={sampled} note={`몬테카를로 ${s.maxDrawdown.histogram!.total.toLocaleString()}세션`} />}
      {rest && tail && <ChartCard id="chart-tail" title="극단적 손실 분포 (하위 꼬리)" {...tail}
        confidence={sampled} note={`${PHASE4_TEXT.tailZoom} CVaR 5% ${money(s.profit.tail.cvar, unit, { signed: true })} · ${s.profit.tail.tailCount.toLocaleString()}개 하위 표본 / 전체 ${s.profit.histogram.total.toLocaleString()}세션${tailInterval
          ? ` · 95% 구간 ${money(tailInterval.lower, unit)} ~ ${money(tailInterval.upper, unit)} (DKW)`
          : ' · 95% 구간 자료 부족'}`} />}
      {rest && streak && (
        <ChartCard id="chart-results-streak" title="세션 중 최장 연패 분포"
          option={streak.option} table={streak.table} confidence={resultConfidence(source, 'monte-carlo')} />
      )}
    </div>
  );
}

/**
 * Convergence status from the 95% CI half-width of the mean profit, relative to one base stake:
 * ≤ 5% stable, ≤ 25% moderate, otherwise unstable. (Exact DP results need no convergence.)
 */
export function convergenceStatus(
  s: SimulationSummary,
  baseUnit: number,
): { level: 'stable' | 'moderate' | 'unstable'; halfWidth: number; ratio: number } {
  const halfWidth = 1.96 * s.profit.se;
  const ratio = baseUnit > 0 ? halfWidth / baseUnit : Infinity;
  return { level: ratio <= 0.05 ? 'stable' : ratio <= 0.25 ? 'moderate' : 'unstable', halfWidth, ratio };
}

function fmtMetric(v: MetricValue, unit: UnitLabel): string {
  if (v.kind === 'money')
    return money(v.value, unit, {
      signed: v.id === 'expected-profit' || v.id === 'q50' || v.id === 'q01' || v.id === 'q05' || v.id === 'cvar05',
    });
  if (v.kind === 'probability' || v.kind === 'ratio') return pct(v.value, v.kind === 'ratio' ? 3 : 2);
  return v.value.toFixed(2);
}
function fmtInterval(v: MetricValue, unit: UnitLabel): string {
  if (v.lower === null || v.upper === null) return '—';
  const f = (x: number) =>
    v.kind === 'money' ? money(x, unit, { signed: true }) : v.kind === 'count' ? x.toFixed(2) : pct(x, 2);
  return `${f(v.lower)} ~ ${f(v.upper)}`;
}

/** Step 5: detailed statistics with definitions (per round vs per session kept apart). */
export function DetailedStats({ s, exact }: { s: SimulationSummary; exact: ExactDigest | null }) {
  const unit = useSettings((st) => st.unit);
  const source = useResultSource(s);
  const values = useMemo(() => riskMetricValues(s, exact), [s, exact]);
  const row = (v: MetricValue) => {
    const d = metricDefinition(v.id);
    const confidence = metricConfidence(source, v);
    return [
      <span key="n" className="font-medium text-ink">
        {d.name}
      </span>,
      d.scope === 'round' ? '회차' : '세션',
      confidence.level === 'UNAVAILABLE' ? '—' : fmtMetric(v, unit),
      fmtInterval(v, unit),
      <Basis key="b" confidence={confidence} />,
      v.n !== null && confidence.level !== 'UNAVAILABLE' ? v.n.toLocaleString() : '—',
    ];
  };
  const observed = Object.values(s.reasons).filter((e) => e.k > 0).length;
  return (
    <div className="space-y-4" data-testid="detailed-stats">
      <DataTable
        caption="위험 지표"
        testId="metric-table"
        head={['지표', '기준', '값', '95% 구간', '계산', '표본 n']}
        numericCols={[2, 5]}
        rows={values.map(row)}
      />
      <div>
        <h3 className="mb-2 text-[15px] font-semibold text-ink">종료 조건별 비율</h3>
        <DataTable
          caption="종료 사유 그룹"
          testId="termination-groups"
          head={['그룹', '의미', '사유', '비율', '95% 구간', '계산', '표본 n']}
          numericCols={[3]}
          rows={TERMINATION_GROUPS.map((g) => {
            const p = terminationProbability(s, exact, g.reasons);
            return [
              g.label,
              g.meaning,
              g.reasons.map((r) => TERMINATION_LABELS[r].ko).join(', '),
              pct(p.p, 2),
              p.lower !== null && p.upper !== null ? `${pct(p.lower, 2)} ~ ${pct(p.upper, 2)}` : '—',
              <Basis key="basis" confidence={resultConfidence(source, exact ? 'exact' : 'monte-carlo')} />,
              exact ? '—' : s.meta.sessions.toLocaleString(),
            ];
          })}
        />
        <p className="mt-1.5 text-[13px] text-muted">
          시뮬레이션에서 관찰된 종료 사유 {observed}종.
        </p>
      </div>
      <Disclosure
        title="지표 정의·계산 방법·한계"
        summary="각 지표가 무엇을 뜻하고 어디까지 믿을 수 있는지"
        testId="metric-definitions"
      >
        <dl className="space-y-3">
          {METRIC_DEFINITIONS.map((d) => (
            <div key={d.id} className="rounded-lg border border-line bg-surface-2 p-3">
              <dt className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ink">
                {d.name}
                <span className="rounded border border-line-strong px-1.5 text-[12px] font-normal text-muted">
                  {d.scope === 'round' ? '회차 기준' : '세션 기준'}
                </span>
              </dt>
              <dd className="mt-1 space-y-1 text-[14px] leading-relaxed text-ink-2">
                <p>{d.definition}</p>
                <p>
                  <span className="text-muted">계산식 </span>
                  <code className="num text-[13px] text-ink">{d.formula}</code>{' '}
                  <span className="text-muted">· 단위 {d.unit}</span>
                </p>
                <p>
                  <span className="text-muted">방법 </span>
                  {d.method}
                </p>
                <p className="text-amber/90">
                  <span className="text-muted">한계 </span>
                  {d.limits}
                </p>
              </dd>
            </div>
          ))}
        </dl>
      </Disclosure>
    </div>
  );
}

/** Step 6: how it was computed and where the rules come from. */
export function MethodAndSources({
  s,
  exact,
  baseUnit,
  presetKey,
}: {
  s: SimulationSummary;
  exact: ExactDigest | null;
  baseUnit: number;
  presetKey: string | null;
}) {
  const unit = useSettings((st) => st.unit);
  const run = useRun();
  const [copied, setCopied] = useState('');
  const config = run.config;
  const model = useMemo(() => config && buildModel(config.model), [config]);
  const distribution = useMemo(() => model && config && payoutDistribution(model, config.betId), [config, model]);
  const json = config && JSON.stringify({
    seed: s.meta.seed, engineVersion: s.meta.engineVersion, modelId: s.meta.modelId, presetKey,
    requestedSessions: s.meta.requested, completedSessions: s.meta.sessions, cancelled: s.meta.cancelled,
    workers: run.workers, quantileMethod: s.meta.quantileMethod, quantileSamples: s.meta.quantileSamples, config,
  }, null, 2);
  const conv = convergenceStatus(s, baseUnit);
  const record = GAME_RULE_REGISTRY.find((r) => presetKey && r.presets.includes(presetKey));
  const convLabel = { stable: '안정', moderate: '보통', unstable: '불안정' }[conv.level];
  return (
    <div className="space-y-4 text-[15px] leading-relaxed text-ink-2" data-testid="method-sources">
      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        <div>
          <dt className="text-[13px] text-muted">계산 방법</dt>
          <dd>
            {exact ? '동적 계획법 + 몬테카를로(세션 경로·최대 낙폭 등)' : '몬테카를로 시뮬레이션'}
          </dd>
        </div>
        <div>
          <dt className="text-[13px] text-muted">세션 수 · 시드</dt>
          <dd className="num">
            {s.meta.sessions.toLocaleString()} / {s.meta.requested.toLocaleString()} · {s.meta.seed}
          </dd>
        </div>
        <div>
          <dt className="text-[13px] text-muted">수렴 상태</dt>
          <dd data-testid="convergence-status">
            {exact
              ? '동적 계획법 — 표본 수렴 판단 불필요'
              : `${convLabel} — 평균 손익 95% 구간 반폭 ${money(conv.halfWidth, unit)} (1회 베팅 단위의 ${pct(conv.ratio, 1)})`}
          </dd>
        </div>
        <div>
          <dt className="text-[13px] text-muted">분위수 계산</dt>
          <dd>
            {s.meta.quantileMethod === 'exact' ? '세션별 값 전수 정렬' : '저수지 표본 근사(메모리 한도 초과)'}
          </dd>
        </div>
        {exact?.massError !== undefined && (
          <div>
            <dt className="text-[13px] text-muted">DP 확률 질량 절대 오차</dt>
            <dd className="num">{exact.massError.toExponential(3)}</dd>
          </div>
        )}
        <div>
          <dt className="text-[13px] text-muted">기대값 항등식 검사</dt>
          <dd>
            z = {s.invariant.z.toFixed(2)} ({s.invariant.pass ? '통과' : '확인 필요'}) — E[손익] = Σ 회차별
            기대손익
          </dd>
        </div>
        <div>
          <dt className="text-[13px] text-muted">엔진 버전 · 모델</dt>
          <dd className="num text-[14px]">
            {s.meta.engineVersion} · {s.meta.modelId} ({s.meta.modelConfidence})
          </dd>
        </div>
        {run.perf && (
          <div className="sm:col-span-2">
            <dt className="text-[13px] text-muted">성능 측정 (이 실행)</dt>
            <dd className="num text-[14px]" data-testid="perf-line">
              {ms(run.elapsedMs)} · Worker {run.workers}개 + 집계 Worker 1개 · 집계 메모리{' '}
              {(run.perf.retainedBytes / 1048576).toFixed(1)} MB · 요약 계산 최대{' '}
              {ms(run.perf.maxSummarizeMs)} (Worker 안)
              {run.perf.mainHeapBytes !== null
                ? ` · 화면 스레드 힙 ${(run.perf.mainHeapBytes / 1048576).toFixed(1)} MB`
                : ''}
            </dd>
          </div>
        )}
      </dl>
      {json && config && (
        <Disclosure title={PHASE4_TEXT.reproduce} testId="repro-settings">
          <Button testId="copy-repro-config" onClick={() => {
            void (async () => {
              try {
                await navigator.clipboard.writeText(json);
                setCopied(PHASE4_TEXT.copied);
              } catch {
                setCopied(PHASE4_TEXT.copyFailed);
              }
            })();
          }}>{PHASE4_TEXT.copyConfig}</Button>
          <p className="mt-2 text-sm text-muted" role="status">{copied}</p>
          <pre data-testid="repro-json" className="mt-2 max-h-64 overflow-auto rounded border border-line p-3 text-xs">{json}</pre>
        </Disclosure>
      )}
      {distribution && model && (
        <Disclosure title={PHASE4_TEXT.modelDistribution} testId="method-distribution">
          <ul className="mb-3 list-disc space-y-1 pl-4">
            {model.assumptions.map((a) => <li key={a.ko}>{a.ko}</li>)}
          </ul>
          <DataTable caption="베팅 1단위 기준의 모델 확률 분포" {...distribution.table} />
        </Disclosure>
      )}
      {record && (
        <div className="rounded-lg border border-line bg-surface-2 p-3">
          <p className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ink">
            게임 규칙 출처 · {record.nameKo} <StatusBadge status={record.status} />
          </p>
          <p className="mt-1 text-[14px]">{record.mathNote}</p>
          <ul className="mt-2 list-disc space-y-0.5 pl-5 text-[13px]">
            {[...record.officialSources, ...record.secondarySources].map((id) => {
              const src = registrySource(id);
              return src ? (
                <li key={id}>
                  {src.kind === 'official' ? '공식' : src.kind === 'secondary' ? '보조' : '수학 자료'} ·{' '}
                  {src.title} ({src.accessed} 확인)
                </li>
              ) : null;
            })}
          </ul>
          <p className="mt-2 text-[12px] text-muted">
            외부 사이트는 개발 중 규칙 확인용 참고 자료이며, 이용을 권하는 링크가 아닙니다.
          </p>
        </div>
      )}
      <p className="text-[14px]">
        가정: 각 회차는 확률 모델대로 독립적으로 일어나며(바카라는 매 라운드 새 슈 기준), 지급액은 내림
        정산합니다. 시뮬레이션은 미래의 실제 결과를 예측하지 않습니다.
      </p>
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
  if (m)
    return `${Number(m[1]).toLocaleString()} / ${Number(m[2]).toLocaleString()} 세션에서 취소되었습니다. 완료된 세션만으로 추정했습니다(부분 결과).`;
  if (w.startsWith('Quantiles are approximate'))
    return '메모리 한도를 넘어 분위수는 표본(저수지) 기반 근사값입니다.';
  if (w.startsWith('Profit reservoir merged')) return '분위수 표본을 조각별 표본에서 합쳐 근사했습니다.';
  m = /^"(\w+)" was observed only (\d+) times.*≈(\d+)%/.exec(w);
  if (m)
    return `‘${TERMINATION_LABELS[m[1] as TerminationReason]?.ko ?? m[1]}’ 종료는 ${m[2]}번만 관찰되어 확률의 상대 오차가 큽니다(약 ${m[3]}%).`;
  if (w.startsWith('The confidence interval of the mean profit is wider'))
    return '평균 손익의 신뢰구간이 평균보다 넓습니다. 꼬리가 두꺼운 전략은 세션 수를 늘려야 안정적인 평균을 얻을 수 있습니다.';
  return w;
}
