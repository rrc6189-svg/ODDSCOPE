/**
 * ECharts wrapper (tree-shaken core). Charts are rendered from engine data only.
 * Dark chart surface tokens; series colours validated for CVD on #111a2c (see styles.css).
 */
import { BarChart, CustomChart, GraphChart, LineChart, RadarChart, ScatterChart } from 'echarts/charts';
import { AriaComponent, GridComponent, LegendComponent, MarkLineComponent, MarkPointComponent, RadarComponent, TooltipComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import { useEffect, useRef, useState } from 'react';
import { useSettings } from '../state/settings';

echarts.use([BarChart, LineChart, CustomChart, RadarChart, GraphChart, ScatterChart, GridComponent, TooltipComponent, LegendComponent, MarkLineComponent, MarkPointComponent, RadarComponent, AriaComponent, CanvasRenderer]);

export type EOption = echarts.EChartsCoreOption;

export const SERIES = ['#199e9a', '#c98500', '#6d7fe8', '#d55181', '#3987e5'] as const;
export const INK = '#e6edf7';
export const INK2 = '#b9c5d8';
export const MUTED = '#9aa8bf';
export const LINE = '#24324d';
export const GRID = '#1c2a48';
export const SURFACE = '#111a2c';

export const baseAxis = {
  axisLine: { lineStyle: { color: LINE, width: 1 } },
  axisTick: { show: false },
  axisLabel: { color: MUTED, fontSize: 12, fontFamily: 'Fira Code, monospace', hideOverlap: true },
  splitLine: { lineStyle: { color: GRID, width: 1, type: 'solid' as const } },
  nameTextStyle: { color: MUTED, fontSize: 12 },
};

export const tooltipBase = {
  backgroundColor: '#1c2a48',
  borderColor: '#34466a',
  borderWidth: 1,
  textStyle: { color: INK, fontSize: 13, fontFamily: 'Fira Sans, Pretendard Variable, sans-serif' },
  extraCssText: 'border-radius:6px;box-shadow:0 4px 16px rgba(0,0,0,.35);',
  confine: true,
};

/**
 * Chart initialisation is spread over frames (PHASE 3 responsiveness): a chart near the viewport initialises at
 * once; others wait in a queue drained one chart per idle period, and charts inside closed disclosures
 * (display: none) wait until they become visible. This keeps a results page with many charts from blocking
 * the UI thread in one long task.
 */
const queue: (() => void)[] = [];
let pumping = false;
const idle = (cb: () => void) => {
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(cb, { timeout: 500 });
  else window.setTimeout(cb, 32);
};
function pump() {
  if (pumping) return;
  pumping = true;
  idle(() => {
    pumping = false;
    queue.shift()?.();
    if (queue.length) pump();
  });
}

export function EChart(props: { option: EOption; height?: number; ariaLabel: string; testId?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const [ready, setReady] = useState(false);
  const reduced = useSettings((s) => s.reducedMotion);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let done = false;
    const start = () => {
      if (done) return;
      done = true;
      io.disconnect();
      const i = queue.indexOf(start);
      if (i >= 0) queue.splice(i, 1);
      const c = echarts.init(el, undefined, { renderer: 'canvas' });
      chart.current = c;
      ro.observe(el);
      setReady(true);
    };
    const ro = new ResizeObserver(() => chart.current?.resize());
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) start();
      },
      { rootMargin: '200px 0px' },
    );
    io.observe(el);
    // Rendered but off-screen: initialise in a later idle period. Hidden (display: none): wait for visibility.
    if (el.offsetParent !== null) {
      queue.push(start);
      pump();
    }
    return () => {
      done = true;
      const i = queue.indexOf(start);
      if (i >= 0) queue.splice(i, 1);
      io.disconnect();
      ro.disconnect();
      chart.current?.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const prefersReduced = reduced || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    chart.current?.setOption(
      {
        animation: !prefersReduced,
        animationDuration: 250,
        textStyle: { fontFamily: 'Fira Sans, Pretendard Variable, sans-serif' },
        aria: { enabled: true, label: { description: props.ariaLabel } },
        ...props.option,
      },
      { notMerge: true },
    );
  }, [ready, props.option, props.ariaLabel, reduced]);

  return <div ref={ref} role="img" aria-label={props.ariaLabel} data-testid={props.testId} data-chart="echarts" style={{ height: props.height ?? 260, width: '100%' }} />;
}
