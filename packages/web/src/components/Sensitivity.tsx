/**
 * Graph J — risk sensitivity: vary ONE input of the current configuration and recompute the risk metrics
 * (exact DP when it fits, otherwise a small Monte Carlo run with 95% intervals). Debounced, cancellable, cached.
 * It never searches for or marks a "best" value.
 */
import { TERMINATION_RISK_METRICS } from '@oddscope/content';
import type { SerializableSessionConfig } from '@oddscope/simulation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChartCard } from '../charts/ChartCard';
import { sensitivityCharts, type SensitivityRow } from '../charts/builders';
import { money, pct } from '../lib/format';
import { configCalculationSource, RESERVOIR_LIMIT, resultConfidence } from '../lib/confidence';
import { CancelledError, runCompute } from '../sim/pool';
import { useSettings, type UnitLabel } from '../state/settings';
import { Basis, Notice, Select, Stat } from './ui';

export type SensitivityParam = 'baseUnit' | 'maxRounds' | 'stopLoss' | 'targetProfit';

const PARAM_LABELS: Record<SensitivityParam, string> = {
  baseUnit: '기본 베팅 단위',
  maxRounds: '최대 회차',
  stopLoss: '손실 한도',
  targetProfit: '목표 이익',
};

const SESSIONS = 4_000;

/** Current value of the parameter in the configuration (null limits are shown at the bankroll). */
export function currentValue(cfg: SerializableSessionConfig, p: SensitivityParam): number {
  switch (p) {
    case 'baseUnit':
      return cfg.baseUnit;
    case 'maxRounds':
      return cfg.stop.maxRounds;
    case 'stopLoss':
      return cfg.stop.stopLoss ?? cfg.initialBankroll;
    case 'targetProfit':
      return cfg.stop.targetProfit ?? cfg.initialBankroll;
  }
}

export function applyParam(
  cfg: SerializableSessionConfig,
  p: SensitivityParam,
  v: number,
): SerializableSessionConfig {
  switch (p) {
    case 'baseUnit':
      return { ...cfg, baseUnit: v };
    case 'maxRounds':
      return { ...cfg, stop: { ...cfg.stop, maxRounds: v } };
    case 'stopLoss':
      return { ...cfg, stop: { ...cfg.stop, stopLoss: v } };
    case 'targetProfit':
      return { ...cfg, stop: { ...cfg.stop, targetProfit: v } };
  }
}

function roundTo(v: number, step: number) {
  return Math.max(step, Math.round(v / step) * step);
}

/** Slider range and the fixed comparison grid (a few points around the current value; never an optimiser). */
export function paramRange(
  cfg: SerializableSessionConfig,
  p: SensitivityParam,
): { min: number; max: number; step: number; grid: number[] } {
  const chip = Math.max(1, cfg.table.chip);
  const bank = cfg.initialBankroll;
  const cur = currentValue(cfg, p);
  let min: number, max: number, step: number, mult: number[];
  if (p === 'baseUnit') {
    step = chip;
    min = roundTo(Math.max(cfg.table.minBet ?? chip, cur / 4), chip);
    max = roundTo(Math.min(bank, cur * 4), chip);
    mult = [0.25, 0.5, 1, 2, 4];
  } else if (p === 'maxRounds') {
    step = 1;
    min = Math.max(1, Math.round(cur / 4));
    max = Math.max(min + 1, Math.min(2_000, cur * 4));
    mult = [0.25, 0.5, 1, 2, 4];
  } else {
    step = chip;
    min = roundTo(bank * 0.1, chip);
    max = roundTo(p === 'stopLoss' ? bank : bank * 2, chip);
    mult = p === 'stopLoss' ? [0.1, 0.25, 0.5, 0.75, 1] : [0.1, 0.25, 0.5, 1, 2];
  }
  const base = p === 'baseUnit' || p === 'maxRounds' ? cur : bank;
  const grid = [
    ...new Set([
      ...mult.map((m) => (p === 'maxRounds' ? Math.max(1, Math.round(base * m)) : roundTo(base * m, step))),
      cur,
    ]),
  ]
    .filter((v) => v >= min && v <= max)
    .sort((a, b) => a - b);
  return { min: Math.min(min, cur), max: Math.max(max, cur), step, grid };
}

type Entry = { row: SensitivityRow; fallback: string | null; elapsedMs: number } | { error: string };
const cache = new Map<string, Entry>();
const keyOf = (cfg: SerializableSessionConfig, seed: number) => `${seed}|${JSON.stringify(cfg)}`;

function computePoint(cfg: SerializableSessionConfig, x: number, seed: number) {
  const key = keyOf(cfg, seed);
  const hit = cache.get(key);
  // The same configuration can be reached from different inputs (e.g. the current setting); the cached result is
  // re-labelled with the caller's x so a point never carries another input's value.
  if (hit) return { promise: Promise.resolve('row' in hit ? { ...hit, row: { ...hit.row, x } } : hit), cancel() {} };
  const h = runCompute('sensitivity', {
    config: cfg,
    sessions: SESSIONS,
    seed,
    maxStates: 120_000,
    maxMillis: 1_500,
  });
  return {
    promise: h.promise.then(
      ({ value: v }): Entry => {
        const e: Entry = {
          row: {
            x,
            method: v.method,
            expectedProfit: v.expectedProfit,
            expectedProfitLower: v.expectedProfitLower,
            expectedProfitUpper: v.expectedProfitUpper,
            pRuin: v.pRuin,
            pRuinLower: v.pRuinLower,
            pRuinUpper: v.pRuinUpper,
            pStop: v.pStop,
            pStopLower: v.pStopLower,
            pStopUpper: v.pStopUpper,
            pTarget: v.pTarget,
            pTargetLower: v.pTargetLower,
            pTargetUpper: v.pTargetUpper,
            q05: v.q05,
            reservoir: v.reservoir,
            sessions: v.sessions,
          },
          fallback: v.fallback,
          elapsedMs: v.elapsedMs,
        };
        cache.set(key, e);
        return e;
      },
      (err: Error): Entry => {
        if (err instanceof CancelledError) throw err;
        const e: Entry = { error: err.message };
        cache.set(key, e);
        return e;
      },
    ),
    cancel: h.cancel,
  };
}

const fmtFor = (p: SensitivityParam, unit: UnitLabel) => (v: number) =>
  p === 'maxRounds' ? `${v.toLocaleString()}회` : money(v, unit, { compact: true });

export function SensitivityPanel({ config, seed }: { config: SerializableSessionConfig; seed: number }) {
  const unit = useSettings((s) => s.unit);
  const [param, setParam] = useState<SensitivityParam>('baseUnit');
  const range = useMemo(() => paramRange(config, param), [config, param]);
  const cur = currentValue(config, param);
  const [value, setValue] = useState(cur);
  // The debounced value and the computed point are tagged with their parameter so a value of one input is never
  // applied to (or plotted on the axis of) another input after a switch.
  const [debounced, setDebounced] = useState<{ p: SensitivityParam; v: number }>({ p: param, v: cur });
  const [grid, setGrid] = useState<Record<number, Entry>>({});
  const [tagged, setTagged] = useState<{ p: SensitivityParam; cfg: SerializableSessionConfig; e: Entry } | null>(null);
  const [busy, setBusy] = useState(false);
  const gridRun = useRef(0);

  // Reset when the parameter or the base configuration changes.
  useEffect(() => {
    setValue(cur);
    setDebounced({ p: param, v: cur });
  }, [param, config, cur]);

  // Comparison grid, computed one point at a time (each cached).
  useEffect(() => {
    const run = ++gridRun.current;
    setGrid({});
    let handle: { cancel(): void } | null = null;
    (async () => {
      for (const x of range.grid) {
        if (run !== gridRun.current) return;
        const h = computePoint(applyParam(config, param, x), x, seed);
        handle = h;
        try {
          const e = await h.promise;
          if (run !== gridRun.current) return;
          setGrid((g) => ({ ...g, [x]: e }));
        } catch {
          return;
        }
      }
    })();
    return () => {
      gridRun.current++;
      handle?.cancel();
    };
  }, [config, param, range, seed]);

  // Debounce the slider (350 ms) and cancel the previous what-if computation.
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced({ p: param, v: value }), 350);
    return () => window.clearTimeout(t);
  }, [value]);
  useEffect(() => {
    if (debounced.p !== param) return;
    setBusy(true);
    const h = computePoint(applyParam(config, param, debounced.v), debounced.v, seed);
    let live = true;
    h.promise.then(
      (e) => {
        if (!live) return;
        setTagged({ p: param, cfg: config, e });
        setBusy(false);
      },
      () => undefined,
    );
    return () => {
      live = false;
      h.cancel();
    };
  }, [config, param, debounced, seed]);

  const point = tagged && tagged.p === param && tagged.cfg === config ? tagged.e : null;
  const fmtX = fmtFor(param, unit);
  const source = useMemo(() => configCalculationSource(config.model), [config.model]);
  const rows = useMemo(() => {
    const out = new Map<number, SensitivityRow>();
    for (const [x, e] of Object.entries(grid)) if ('row' in e) out.set(Number(x), e.row);
    if (point && 'row' in point) out.set(point.row.x, point.row);
    return [...out.values()];
  }, [grid, point]);
  const charts = useMemo(
    () => (rows.length >= 2 ? sensitivityCharts(rows, cur, PARAM_LABELS[param], fmtX, unit, source) : null),
    [rows, cur, param, fmtX, unit, source],
  );
  const errors = Object.entries(grid).filter(([, e]) => 'error' in e);
  const pending = range.grid.length - Object.keys(grid).length;
  const pr = point && 'row' in point ? point : null;
  const confidence = pr ? resultConfidence(source, pr.row.method) : undefined;
  const chartMethod = rows.every((r) => r.method === 'exact') ? 'exact' : 'monte-carlo';
  const probabilityInterval = (lo: number, hi: number) => pr?.row.sessions
    ? `95% ${pct(lo, 1)}–${pct(hi, 1)} · n=${pr.row.sessions.toLocaleString()}`
    : undefined;

  return (
    <div className="space-y-3" data-testid="sensitivity-panel">
      <div className="grid gap-3 sm:grid-cols-[220px_minmax(0,1fr)] sm:items-end">
        <label className="block">
          <span className="mb-1.5 block text-[14px] font-medium text-ink-2">바꿔 볼 입력값</span>
          <Select
            id="sens-param"
            value={param}
            onChange={setParam}
            testId="sens-param"
            options={(Object.keys(PARAM_LABELS) as SensitivityParam[]).map((k) => ({
              value: k,
              label: PARAM_LABELS[k],
            }))}
          />
        </label>
        <label className="block">
          <span className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2 text-[14px] font-medium text-ink-2">
            <span>
              {PARAM_LABELS[param]}:{' '}
              <span className="num text-ink" data-testid="sens-value">
                {fmtX(value)}
              </span>
            </span>
            <span className="text-[13px] font-normal text-muted">현재 설정 {fmtX(cur)}</span>
          </span>
          <input
            type="range"
            min={range.min}
            max={range.max}
            step={range.step}
            value={value}
            onChange={(e) => setValue(Number(e.target.value))}
            className="h-11 w-full cursor-pointer accent-[#2dd4bf]"
            aria-valuetext={fmtX(value)}
            data-testid="sens-slider"
          />
        </label>
      </div>

      <div aria-live="polite" className="grid grid-cols-2 gap-2 md:grid-cols-4" data-testid="sens-point">
        {pr ? (
          <>
            <Stat
              label="기대손익"
              value={money(pr.row.expectedProfit, unit, { signed: true })}
              tone="caution"
              basis={confidence}
              sub={
                pr.row.method === 'exact'
                  ? undefined
                  : `95% ${money(pr.row.expectedProfitLower, unit, { signed: true })} ~ ${money(pr.row.expectedProfitUpper, unit, { signed: true })} · n=${pr.row.sessions?.toLocaleString()}`
              }
            />
            <Stat
              label={TERMINATION_RISK_METRICS.fundsExhausted.label}
              value={pct(pr.row.pRuin, 1)}
              tone="caution"
              basis={confidence}
              sub={probabilityInterval(pr.row.pRuinLower, pr.row.pRuinUpper)}
            />
            <Stat
              label={TERMINATION_RISK_METRICS.lossLimit.label}
              value={pct(pr.row.pStop, 1)}
              tone="caution"
              basis={confidence}
              sub={probabilityInterval(pr.row.pStopLower, pr.row.pStopUpper)}
            />
            <Stat
              label="목표 도달"
              value={pct(pr.row.pTarget, 1)}
              basis={confidence}
              sub={probabilityInterval(pr.row.pTargetLower, pr.row.pTargetUpper)}
            />
            <Stat
              label="하위 5% 손익"
              value={money(pr.row.q05, unit, { signed: true })}
              tone="caution"
              basis={resultConfidence(source, pr.row.method, pr.row.reservoir ? [RESERVOIR_LIMIT] : undefined)}
              sub={pr.row.sessions ? `n=${pr.row.sessions.toLocaleString()}` : undefined}
            />
          </>
        ) : point && 'error' in point ? (
          <div className="col-span-full">
            <Notice tone="caution">이 값으로는 계산할 수 없습니다: {point.error}</Notice>
          </div>
        ) : (
          <p className="col-span-full text-[14px] text-muted">계산 중…</p>
        )}
      </div>
      <p className="flex flex-wrap items-center gap-2 text-[13px] text-muted" data-testid="sens-status">
        {busy ? (
          '계산 중… (값을 바꾸면 이전 계산은 취소됩니다)'
        ) : pr ? (
          pr.row.method === 'exact' ? (
            <>
              <Basis confidence={confidence} /> 정확 계산(동적 계획법)
            </>
          ) : (
            <>
              <Basis confidence={confidence} /> 몬테카를로 {SESSIONS.toLocaleString()}세션 (시드 {seed}) — 정확 계산
              생략 사유:{' '}
              {pr.fallback === 'state-limit'
                ? '상태 수 한도'
                : pr.fallback === 'time-limit'
                  ? '시간 한도'
                  : (pr.fallback ?? '—')}
            </>
          )
        ) : null}
        {pending > 0 ? ` · 비교 지점 ${range.grid.length - pending}/${range.grid.length} 계산됨` : ''}
      </p>
      {errors.length > 0 && (
        <Notice tone="caution">
          일부 비교 지점은 입력 제약(칩 단위·테이블 한도 등) 때문에 계산하지 않았습니다:{' '}
          {errors.map(([x]) => fmtX(Number(x))).join(', ')}
        </Notice>
      )}
      {charts && (
        <div className="grid gap-3 xl:grid-cols-2">
          <ChartCard
            id="chart-sens-money"
            code="J"
            title={`${PARAM_LABELS[param]}에 따른 기대손익·하위 5%`}
            option={charts.money.option}
            table={charts.money.table}
            confidence={resultConfidence(source, chartMethod, rows.some((r) => r.reservoir) ? [RESERVOIR_LIMIT] : undefined)}
            note="채운 점은 DP, 빈 점은 몬테카를로이며 음영은 95% 신뢰구간입니다. 세로 점선은 현재 설정입니다."
          />
          <ChartCard
            id="chart-sens-prob"
            code="J"
            title={`${PARAM_LABELS[param]}에 따른 종료 확률`}
            option={charts.prob.option}
            table={charts.prob.table}
            confidence={resultConfidence(source, chartMethod)}
          />
        </div>
      )}
      <Notice>
        한 번에 한 입력값만 바꾸고 나머지 조건은 그대로 둔 비교입니다. 어떤 값도 “최적”이나 “추천”이 아니며,
        기대손익이 음수인 게임에서는 어떤 설정도 장기 기대손익을 양수로 만들지 못합니다.
      </Notice>
    </div>
  );
}
