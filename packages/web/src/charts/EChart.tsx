/**
 * ECharts wrapper (tree-shaken core). Charts are rendered from engine data only.
 * Dark chart surface tokens; series colours validated for CVD on #111a2c (see styles.css).
 */
import { BarChart, CustomChart, LineChart } from 'echarts/charts';
import { AriaComponent, GridComponent, LegendComponent, MarkLineComponent, TooltipComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import { useEffect, useRef } from 'react';
import { useSettings } from '../state/settings';

echarts.use([BarChart, LineChart, CustomChart, GridComponent, TooltipComponent, LegendComponent, MarkLineComponent, AriaComponent, CanvasRenderer]);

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
  axisLabel: { color: MUTED, fontSize: 11, fontFamily: 'Fira Code, monospace', hideOverlap: true },
  splitLine: { lineStyle: { color: GRID, width: 1, type: 'solid' as const } },
  nameTextStyle: { color: MUTED, fontSize: 11 },
};

export const tooltipBase = {
  backgroundColor: '#1c2a48',
  borderColor: '#34466a',
  borderWidth: 1,
  textStyle: { color: INK, fontSize: 12, fontFamily: 'Fira Sans, Pretendard Variable, sans-serif' },
  extraCssText: 'border-radius:6px;box-shadow:0 4px 16px rgba(0,0,0,.35);',
  confine: true,
};

export function EChart(props: { option: EOption; height?: number; ariaLabel: string; testId?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const reduced = useSettings((s) => s.reducedMotion);

  useEffect(() => {
    if (!ref.current) return;
    const c = echarts.init(ref.current, undefined, { renderer: 'canvas' });
    chart.current = c;
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(ref.current);
    return () => {
      ro.disconnect();
      c.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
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
  }, [props.option, props.ariaLabel, reduced]);

  return <div ref={ref} role="img" aria-label={props.ariaLabel} data-testid={props.testId} data-chart="echarts" style={{ height: props.height ?? 260, width: '100%' }} />;
}
