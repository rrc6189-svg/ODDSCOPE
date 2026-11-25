/**
 * Chart option builders. Every builder takes engine output and returns { option, table }.
 * No builder invents data: inputs are RoundModel / BetAnalysis / SimulationSummary / pool convergence points.
 */
import { payoutValue, type RoundModel } from '@oddscope/games';
import { TERMINATION_LABELS, TERMINATION_REASONS, type TerminationReason } from '@oddscope/shared';
import type { SimulationSummary } from '@oddscope/simulation';
import { money, pct } from '../lib/format';
import type { UnitLabel } from '../state/settings';
import type { ChartTable } from './ChartCard';
import { INK2, MUTED, SERIES, baseAxis, tooltipBase, type EOption } from './EChart';

export interface Built {
  option: EOption;
  table: ChartTable;
}

const vBar = { borderRadius: [4, 4, 0, 0] };
const hBar = { borderRadius: [0, 4, 4, 0] };
const grid = (o: Partial<Record<'left' | 'right' | 'top' | 'bottom', number>> = {}) => ({ left: 8, right: 16, top: 24, bottom: 8, containLabel: true, ...o });
const compactMoney = (unit: UnitLabel) => (v: number) => money(v, unit, { compact: true });

// ---------------------------------------------------------------------------------------------
// 1. Outcome / net-payout distribution of one bet (exact)
// ---------------------------------------------------------------------------------------------
export function payoutDistribution(model: RoundModel, betId: string): Built {
  const bet = model.bets.find((b) => b.id === betId)!;
  const byValue = new Map<number, number>();
  for (const o of model.outcomes) {
    const v = payoutValue(bet.payouts[o.id]!);
    byValue.set(v, (byValue.get(v) ?? 0) + o.probability);
  }
  const rows = [...byValue.entries()].sort((a, b) => a[0] - b[0]);
  const label = (v: number) => (v === -1 ? '전액 손실' : v === 0 ? '원금 반환' : v < 0 ? `${+(v * 100).toFixed(2)}%` : `+${+v.toFixed(4)}배`);
  return {
    option: {
      grid: grid({ top: 28 }),
      tooltip: { ...tooltipBase, trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (v: number) => pct(v, 3) },
      xAxis: { ...baseAxis, type: 'category', data: rows.map(([v]) => label(v)), splitLine: { show: false }, name: '베팅 1단위당 순손익', nameLocation: 'middle', nameGap: 28 },
      yAxis: { ...baseAxis, type: 'value', axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => pct(v, 0) } },
      series: [
        {
          type: 'bar',
          name: '확률',
          data: rows.map(([, p]) => p),
          itemStyle: { color: SERIES[0], ...vBar },
          barMaxWidth: 36,
          label: { show: rows.length <= 6, position: 'top', color: INK2, fontSize: 11, formatter: (p: { value: number }) => pct(p.value, 2) },
        },
      ],
    },
    table: {
      head: ['순손익 (1단위당)', '확률'],
      rows: rows.map(([v, p]) => [label(v), pct(p, 4)]),
      numericCols: [1],
    },
  };
}

// ---------------------------------------------------------------------------------------------
// 2. House-edge comparison (exact), ranked horizontal bars
// ---------------------------------------------------------------------------------------------
export function houseEdgeBars(items: { label: string; houseEdge: number; flag?: string }[], name = '하우스 엣지'): Built {
  const rows = [...items].sort((a, b) => b.houseEdge - a.houseEdge);
  return {
    option: {
      grid: grid({ right: 56 }),
      tooltip: { ...tooltipBase, trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: (v: number) => pct(v, 3) },
      xAxis: { ...baseAxis, type: 'value', axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => pct(v, 0) } },
      yAxis: { ...baseAxis, type: 'category', data: rows.map((r) => r.label), splitLine: { show: false }, axisLabel: { ...baseAxis.axisLabel, fontFamily: 'Fira Sans, Pretendard Variable, sans-serif', color: INK2, width: 170, overflow: 'truncate' } },
      series: [
        {
          type: 'bar',
          name,
          data: rows.map((r) => r.houseEdge),
          itemStyle: { color: SERIES[0], ...hBar },
          barMaxWidth: 16,
          label: { show: true, position: 'right', color: INK2, fontSize: 11, fontFamily: 'Fira Code, monospace', formatter: (p: { value: number }) => pct(p.value, 2) },
        },
      ],
    },
    table: { head: ['항목', name, '비고'], rows: rows.map((r) => [r.label, pct(r.houseEdge, 4), r.flag ?? '']), numericCols: [1] },
  };
}

// ---------------------------------------------------------------------------------------------
// 3. Expected profit comparison with confidence intervals (strategies)
// ---------------------------------------------------------------------------------------------
export interface CompareEntry {
  label: string;
  mean: number;
  lower: number;
  upper: number;
  exact: boolean;
  pTarget: number;
  pStop: number;
  cvar: number;
  wagered: number;
}

export function evComparison(entries: CompareEntry[], unit: UnitLabel): Built {
  const rows = entries;
  const fmt = compactMoney(unit);
  return {
    option: {
      grid: grid({ right: 24 }),
      tooltip: {
        ...tooltipBase,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (ps: { dataIndex: number }[]) => {
          const e = rows[ps[0]!.dataIndex]!;
          return `<b>${e.label}</b><br/>기대손익 ${money(e.mean, unit, { signed: true })}${e.exact ? ' (정확값)' : `<br/>95% CI ${money(e.lower, unit, { signed: true })} ~ ${money(e.upper, unit, { signed: true })}`}<br/>목표 도달 ${pct(e.pTarget)} · 손실 한도 ${pct(e.pStop)}<br/>CVaR 5% ${money(e.cvar, unit, { signed: true })}`;
        },
      },
      xAxis: { ...baseAxis, type: 'value', axisLabel: { ...baseAxis.axisLabel, formatter: fmt } },
      yAxis: { ...baseAxis, type: 'category', data: rows.map((r) => r.label), inverse: true, splitLine: { show: false }, axisLabel: { ...baseAxis.axisLabel, fontFamily: 'Fira Sans, Pretendard Variable, sans-serif', color: INK2, width: 120, overflow: 'truncate' } },
      series: [
        {
          type: 'bar',
          name: '기대손익',
          data: rows.map((r) => r.mean),
          itemStyle: { color: SERIES[0], borderRadius: 4 },
          barMaxWidth: 14,
        },
        {
          type: 'custom',
          name: '95% 신뢰구간',
          data: rows.map((r, i) => [i, r.lower, r.upper]),
          renderItem: (_params: unknown, api: { value: (i: number) => number; coord: (p: [number, number]) => [number, number]; size: (p: [number, number]) => [number, number] }) => {
            const i = api.value(0);
            const lo = api.coord([api.value(1), i]);
            const hi = api.coord([api.value(2), i]);
            const h = api.size([0, 1])[1] * 0.3;
            const style = { stroke: INK2, lineWidth: 1.5 };
            return {
              type: 'group',
              children: [
                { type: 'line', shape: { x1: lo[0], y1: lo[1], x2: hi[0], y2: hi[1] }, style },
                { type: 'line', shape: { x1: lo[0], y1: lo[1] - h / 2, x2: lo[0], y2: lo[1] + h / 2 }, style },
                { type: 'line', shape: { x1: hi[0], y1: hi[1] - h / 2, x2: hi[0], y2: hi[1] + h / 2 }, style },
              ],
            };
          },
          encode: { x: [1, 2], y: 0 },
          z: 3,
        },
      ],
    },
    table: {
      head: ['전략', '기대손익', '95% CI', '근거', '목표 도달', '손실 한도', 'CVaR 5%', '평균 누적 베팅'],
      rows: rows.map((r) => [
        r.label,
        money(r.mean, unit, { signed: true }),
        r.exact ? '—' : `${money(r.lower, unit, { signed: true })} ~ ${money(r.upper, unit, { signed: true })}`,
        r.exact ? '정확값' : '추정값',
        pct(r.pTarget),
        pct(r.pStop),
        money(r.cvar, unit, { signed: true }),
        money(r.wagered, unit),
      ]),
      numericCols: [1, 4, 5, 6, 7],
    },
  };
}

// ---------------------------------------------------------------------------------------------
// 4. Bankroll sample paths (A)
// ---------------------------------------------------------------------------------------------
export function samplePaths(s: SimulationSummary, unit: UnitLabel): Built {
  const paths = s.samplePaths.slice(0, 30);
  const fmt = compactMoney(unit);
  return {
    option: {
      grid: grid({ top: 16 }),
      tooltip: { ...tooltipBase, trigger: 'item', formatter: (p: { seriesName: string; value: [number, number] }) => `${p.seriesName}<br/>${p.value[0]}회차 · ${money(p.value[1], unit)}` },
      xAxis: { ...baseAxis, type: 'value', name: '회차', nameLocation: 'middle', nameGap: 26, splitLine: { show: false } },
      yAxis: { ...baseAxis, type: 'value', scale: true, axisLabel: { ...baseAxis.axisLabel, formatter: fmt } },
      series: paths.map((p, i) => ({
        type: 'line',
        name: `세션 #${p.sessionIndex + 1}`,
        data: p.rounds.map((r, j) => [r, p.bankrolls[j]]),
        showSymbol: false,
        lineStyle: { width: 1.25, color: SERIES[0], opacity: 0.55 },
        emphasis: { focus: 'series', lineStyle: { width: 2.5, opacity: 1, color: SERIES[1] } },
        z: i,
        ...(i === 0 ? { markLine: { silent: true, symbol: 'none', lineStyle: { color: MUTED, width: 1, type: 'solid' }, label: { color: MUTED, formatter: '초기 자금', fontSize: 11, position: 'insideEndTop' }, data: [{ yAxis: s.initialBankroll }] } } : {}),
      })),
    },
    table: {
      head: ['세션', '회차 수', '최종 자금', '최저 자금'],
      rows: paths.map((p) => [`#${p.sessionIndex + 1}`, p.rounds[p.rounds.length - 1] ?? 0, money(p.bankrolls[p.bankrolls.length - 1] ?? 0, unit), money(Math.min(...p.bankrolls), unit)]),
      numericCols: [1, 2, 3],
    },
  };
}

// ---------------------------------------------------------------------------------------------
// 5. Final bankroll histogram (F)
// ---------------------------------------------------------------------------------------------
export function finalHistogram(s: SimulationSummary, unit: UnitLabel): Built {
  const h = s.profit.histogram;
  const n = s.meta.sessions;
  const mids = h.counts.map((_, i) => (h.edges[i]! + h.edges[i + 1]!) / 2 + s.initialBankroll);
  const fmt = compactMoney(unit);
  const lab = (i: number) => `${money(h.edges[i]! + s.initialBankroll, unit, { compact: true })} ~ ${money(h.edges[i + 1]! + s.initialBankroll, unit, { compact: true })}`;
  return {
    option: {
      grid: grid({ top: 28 }),
      tooltip: {
        ...tooltipBase,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (ps: { dataIndex: number; value: number }[]) => `${lab(ps[0]!.dataIndex)}<br/>${pct(ps[0]!.value)} (${h.counts[ps[0]!.dataIndex]!.toLocaleString()}세션)`,
      },
      xAxis: { ...baseAxis, type: 'category', data: mids.map((m) => fmt(m)), splitLine: { show: false }, name: '최종 자금', nameLocation: 'middle', nameGap: 26 },
      yAxis: { ...baseAxis, type: 'value', axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => pct(v, 0) } },
      series: [
        {
          type: 'bar',
          name: '세션 비율',
          data: h.counts.map((c) => c / n),
          itemStyle: { color: SERIES[0], ...vBar },
          barCategoryGap: '8%',
          markLine: {
            silent: true,
            symbol: 'none',
            lineStyle: { color: SERIES[1], width: 1.5, type: 'solid' },
            label: { color: INK2, fontSize: 11, formatter: '초기 자금' },
            data: [{ xAxis: nearestIndex(mids, s.initialBankroll) }],
          },
        },
      ],
    },
    table: { head: ['최종 자금 구간', '세션 수', '비율'], rows: h.counts.map((c, i) => [lab(i), c, pct(c / n, 2)]), numericCols: [1, 2] },
  };
}

function nearestIndex(xs: number[], x: number): number {
  let best = 0;
  for (let i = 1; i < xs.length; i++) if (Math.abs(xs[i]! - x) < Math.abs(xs[best]! - x)) best = i;
  return best;
}

// ---------------------------------------------------------------------------------------------
// 6. Quantile fan chart (bankroll percentiles over rounds)
// ---------------------------------------------------------------------------------------------
export function fanChart(s: SimulationSummary, unit: UnitLabel): Built | null {
  const b = s.bands;
  if (!b) return null;
  const fmt = compactMoney(unit);
  const band = (lo: number[], hi: number[], name: string, opacity: number) => [
    { type: 'line', name, data: b.rounds.map((r, i) => [r, lo[i]]), stack: name, stackStrategy: 'all', lineStyle: { opacity: 0 }, showSymbol: false, silent: true, tooltip: { show: false } },
    { type: 'line', name, data: b.rounds.map((r, i) => [r, hi[i]! - lo[i]!]), stack: name, stackStrategy: 'all', lineStyle: { opacity: 0 }, showSymbol: false, areaStyle: { color: SERIES[0], opacity }, silent: true, tooltip: { show: false } },
  ];
  return {
    option: {
      grid: grid({ top: 36 }),
      legend: { top: 0, left: 0, textStyle: { color: INK2, fontSize: 11 }, itemWidth: 14, itemHeight: 8, data: ['5–95% 구간', '25–75% 구간', '중앙값', '평균'] },
      tooltip: {
        ...tooltipBase,
        trigger: 'axis',
        formatter: (ps: { dataIndex: number }[]) => {
          const i = ps[0]!.dataIndex;
          return `${b.rounds[i]}회차<br/>95%: ${money(b.p95[i]!, unit)}<br/>75%: ${money(b.p75[i]!, unit)}<br/>중앙값: ${money(b.p50[i]!, unit)}<br/>25%: ${money(b.p25[i]!, unit)}<br/>5%: ${money(b.p05[i]!, unit)}<br/>평균: ${money(b.mean[i]!, unit)}`;
        },
      },
      xAxis: { ...baseAxis, type: 'value', name: '회차', nameLocation: 'middle', nameGap: 26, splitLine: { show: false }, max: 'dataMax' },
      yAxis: { ...baseAxis, type: 'value', scale: true, axisLabel: { ...baseAxis.axisLabel, formatter: fmt } },
      series: [
        ...band(b.p05, b.p95, '5–95% 구간', 0.18),
        ...band(b.p25, b.p75, '25–75% 구간', 0.32),
        { type: 'line', name: '중앙값', data: b.rounds.map((r, i) => [r, b.p50[i]]), showSymbol: false, lineStyle: { width: 2, color: SERIES[0] }, itemStyle: { color: SERIES[0] } },
        { type: 'line', name: '평균', data: b.rounds.map((r, i) => [r, b.mean[i]]), showSymbol: false, lineStyle: { width: 2, color: SERIES[1] }, itemStyle: { color: SERIES[1] } },
      ],
    },
    table: {
      head: ['회차', '5%', '25%', '중앙값', '75%', '95%', '평균'],
      rows: b.rounds.map((r, i) => [r, money(b.p05[i]!, unit), money(b.p25[i]!, unit), money(b.p50[i]!, unit), money(b.p75[i]!, unit), money(b.p95[i]!, unit), money(b.mean[i]!, unit)]),
      numericCols: [0, 1, 2, 3, 4, 5, 6],
    },
  };
}

// ---------------------------------------------------------------------------------------------
// 7. Loss exceedance curve (E)
// ---------------------------------------------------------------------------------------------
export function lossExceedance(s: SimulationSummary, unit: UnitLabel): Built {
  const d = s.distributions.lossExceedance;
  const fmt = compactMoney(unit);
  return {
    option: {
      grid: grid({ top: 16 }),
      tooltip: { ...tooltipBase, trigger: 'axis', formatter: (ps: { value: [number, number] }[]) => `${money(ps[0]!.value[0], unit)} 이상 손실<br/>확률 ${pct(ps[0]!.value[1], 2)}` },
      xAxis: { ...baseAxis, type: 'value', name: '손실 금액 (이상)', nameLocation: 'middle', nameGap: 26, axisLabel: { ...baseAxis.axisLabel, formatter: fmt } },
      yAxis: { ...baseAxis, type: 'value', max: 1, axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => pct(v, 0) } },
      series: [{ type: 'line', name: 'P(손실 ≥ x)', step: 'end', data: d.loss.map((x, i) => [x, d.p[i]]), showSymbol: false, lineStyle: { width: 2, color: SERIES[0] }, areaStyle: { color: SERIES[0], opacity: 0.12 } }],
    },
    table: { head: ['손실 금액 이상', '확률'], rows: d.loss.filter((_, i) => i % 5 === 0).map((x, k) => [money(x, unit), pct(d.p[k * 5]!, 2)]), numericCols: [0, 1] },
  };
}

// ---------------------------------------------------------------------------------------------
// 8. Termination reasons (ranked bars, with CI in table)
// ---------------------------------------------------------------------------------------------
export function terminationBars(s: SimulationSummary, exactReasons?: Record<string, number> | null): Built {
  const rows = (TERMINATION_REASONS as readonly TerminationReason[])
    .map((r) => ({ r, e: s.reasons[r], exact: exactReasons?.[r] }))
    .filter((x) => x.e.k > 0 || (x.exact ?? 0) > 0)
    .sort((a, b) => (b.exact ?? b.e.p) - (a.exact ?? a.e.p));
  return {
    option: {
      grid: grid({ right: 56 }),
      tooltip: {
        ...tooltipBase,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (ps: { dataIndex: number }[]) => {
          const x = rows[ps[0]!.dataIndex]!;
          return `<b>${TERMINATION_LABELS[x.r].ko}</b><br/>${x.exact !== undefined ? `정확값 ${pct(x.exact, 2)}<br/>` : ''}추정 ${x.e.display} (95% CI ${pct(x.e.lower, 2)}–${pct(x.e.upper, 2)})`;
        },
      },
      xAxis: { ...baseAxis, type: 'value', max: 1, axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => pct(v, 0) } },
      yAxis: { ...baseAxis, type: 'category', inverse: true, data: rows.map((x) => TERMINATION_LABELS[x.r].ko), splitLine: { show: false }, axisLabel: { ...baseAxis.axisLabel, fontFamily: 'Fira Sans, Pretendard Variable, sans-serif', color: INK2, width: 140, overflow: 'truncate' } },
      series: [
        {
          type: 'bar',
          name: '비율',
          data: rows.map((x) => x.exact ?? x.e.p),
          itemStyle: { color: SERIES[0], ...hBar },
          barMaxWidth: 16,
          label: { show: true, position: 'right', color: INK2, fontSize: 11, fontFamily: 'Fira Code, monospace', formatter: (p: { value: number }) => pct(p.value) },
        },
      ],
    },
    table: {
      head: ['종료 사유', '정확값', '추정값', '95% CI', '관찰 수'],
      rows: rows.map((x) => [TERMINATION_LABELS[x.r].ko, x.exact !== undefined ? pct(x.exact, 3) : '—', x.e.display, `${pct(x.e.lower, 2)} – ${pct(x.e.upper, 2)}`, x.e.k]),
      numericCols: [1, 2, 4],
    },
  };
}

// ---------------------------------------------------------------------------------------------
// 9. Longest losing streak distribution (G)
// ---------------------------------------------------------------------------------------------
export function streakBars(s: SimulationSummary): Built | null {
  const d = s.distributions.losingStreak;
  if (!d) return null;
  const n = s.meta.sessions;
  const last = d.length.length - 1;
  const lab = (i: number) => (i === last && i >= 40 ? `${i}+` : String(i));
  return {
    option: {
      grid: grid({ top: 16 }),
      tooltip: { ...tooltipBase, trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: (ps: { dataIndex: number; value: number }[]) => `최장 연패 ${lab(ps[0]!.dataIndex)}회<br/>${pct(ps[0]!.value, 2)} (${d.count[ps[0]!.dataIndex]}세션)` },
      xAxis: { ...baseAxis, type: 'category', data: d.length.map((_, i) => lab(i)), name: '세션 중 최장 연패', nameLocation: 'middle', nameGap: 26, splitLine: { show: false } },
      yAxis: { ...baseAxis, type: 'value', axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => pct(v, 0) } },
      series: [{ type: 'bar', name: '세션 비율', data: d.count.map((c) => c / n), itemStyle: { color: SERIES[0], ...vBar }, barCategoryGap: '20%' }],
    },
    table: { head: ['최장 연패', '세션 수', '비율'], rows: d.count.map((c, i) => [lab(i), c, pct(c / n, 2)]), numericCols: [1, 2] },
  };
}

// ---------------------------------------------------------------------------------------------
// 10. Survival curve (C) — P(still playing after r rounds)
// ---------------------------------------------------------------------------------------------
export function survivalCurve(s: SimulationSummary): Built | null {
  const d = s.distributions.survival;
  if (!d) return null;
  return {
    option: {
      grid: grid({ top: 16 }),
      tooltip: { ...tooltipBase, trigger: 'axis', formatter: (ps: { value: [number, number] }[]) => `${ps[0]!.value[0]}회차까지 진행<br/>${pct(ps[0]!.value[1])}` },
      xAxis: { ...baseAxis, type: 'value', name: '회차', nameLocation: 'middle', nameGap: 26, splitLine: { show: false }, max: 'dataMax' },
      yAxis: { ...baseAxis, type: 'value', max: 1, min: 0, axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => pct(v, 0) } },
      series: [{ type: 'line', name: '진행 중인 세션 비율', step: 'end', data: d.rounds.map((r, i) => [r, d.p[i]]), showSymbol: false, lineStyle: { width: 2, color: SERIES[0] } }],
    },
    table: { head: ['회차', '아직 진행 중'], rows: d.rounds.map((r, i) => [r, pct(d.p[i]!, 2)]), numericCols: [0, 1] },
  };
}

// ---------------------------------------------------------------------------------------------
// 11. Convergence of the mean (progressive results)
// ---------------------------------------------------------------------------------------------
export function convergence(points: { sessions: number; mean: number; lower: number; upper: number }[], unit: UnitLabel, exactMean: number | null): Built {
  const fmt = compactMoney(unit);
  const series: unknown[] = [
    { type: 'line', name: 'CI 하한', data: points.map((p) => [p.sessions, p.lower]), stack: 'ci', stackStrategy: 'all', lineStyle: { opacity: 0 }, showSymbol: false, silent: true },
    { type: 'line', name: '95% 신뢰구간', data: points.map((p) => [p.sessions, p.upper - p.lower]), stack: 'ci', stackStrategy: 'all', lineStyle: { opacity: 0 }, showSymbol: false, areaStyle: { color: SERIES[0], opacity: 0.22 }, itemStyle: { color: SERIES[0] } },
    {
      type: 'line',
      name: '누적 평균 손익',
      data: points.map((p) => [p.sessions, p.mean]),
      showSymbol: points.length < 30,
      symbolSize: 6,
      lineStyle: { width: 2, color: SERIES[0] },
      itemStyle: { color: SERIES[0] },
      ...(exactMean !== null
        ? { markLine: { silent: true, symbol: 'none', lineStyle: { color: SERIES[1], width: 1.5, type: 'solid' }, label: { color: INK2, fontSize: 11, formatter: '정확값' }, data: [{ yAxis: exactMean }] } }
        : {}),
    },
  ];
  return {
    option: {
      grid: grid({ top: 36 }),
      legend: { top: 0, left: 0, textStyle: { color: INK2, fontSize: 11 }, data: ['누적 평균 손익', '95% 신뢰구간'] },
      tooltip: {
        ...tooltipBase,
        trigger: 'axis',
        formatter: (ps: { dataIndex: number }[]) => {
          const p = points[ps[0]!.dataIndex]!;
          return `${p.sessions.toLocaleString()}세션<br/>평균 ${money(p.mean, unit, { signed: true })}<br/>95% CI ${money(p.lower, unit, { signed: true })} ~ ${money(p.upper, unit, { signed: true })}`;
        },
      },
      xAxis: { ...baseAxis, type: 'value', name: '완료 세션 수', nameLocation: 'middle', nameGap: 26, splitLine: { show: false }, axisLabel: { ...baseAxis.axisLabel, formatter: (v: number) => v.toLocaleString() } },
      yAxis: { ...baseAxis, type: 'value', scale: true, axisLabel: { ...baseAxis.axisLabel, formatter: fmt } },
      series,
    },
    table: {
      head: ['완료 세션', '평균 손익', 'CI 하한', 'CI 상한'],
      rows: points.map((p) => [p.sessions.toLocaleString(), money(p.mean, unit, { signed: true }), money(p.lower, unit, { signed: true }), money(p.upper, unit, { signed: true })]),
      numericCols: [0, 1, 2, 3],
    },
  };
}
