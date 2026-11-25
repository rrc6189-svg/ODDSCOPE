/**
 * Monte Carlo runner: sessions are independent, each driven by sessionRng(seed, index).
 */
import { sessionRng } from '@oddscope/core';
import { SimulationAccumulator, type AccumulatorSnapshot, type CollectOptions } from './accumulator';
import { compileSession, type CompiledSession } from './compile';
import { runSession } from './session';
import type { StopRule } from './stopRules';
import { summarize, type SimulationSummary } from './summary';
import type { SessionConfig, StrategySpec } from './types';

export interface AbortSignalLike {
  readonly aborted: boolean;
}

export interface RunControl {
  signal?: AbortSignalLike;
  onProgress?: (done: number, total: number) => void;
  /** Sessions between cancellation checks / progress callbacks. */
  chunkSize?: number;
}

export interface SimulationRequest {
  config: SessionConfig;
  sessions: number;
  seed: number;
  /** First global session index (for splitting work). Default 0. */
  startIndex?: number;
  collect?: Partial<CollectOptions>;
  customStopRules?: StopRule[];
}

/** Preset sample sizes offered to users. */
export const SAMPLE_PRESETS = {
  quick: 1_000,
  standard: 10_000,
  precise: 100_000,
} as const;

function checkRequest(req: SimulationRequest): void {
  if (!(Number.isInteger(req.sessions) && req.sessions >= 1)) throw new Error('sessions must be an integer ≥ 1');
  if (!Number.isInteger(req.seed)) throw new Error('seed must be an integer');
}

/** Synchronous batch over [startIndex, startIndex + count). */
export function runBatch(c: CompiledSession, req: SimulationRequest, control: RunControl = {}): AccumulatorSnapshot {
  checkRequest(req);
  const start = req.startIndex ?? 0;
  const total = req.sessions;
  const chunk = Math.max(1, control.chunkSize ?? 1000);
  const acc = new SimulationAccumulator(c, req.seed, start, total, req.collect);
  let cancelled = false;
  for (let i = 0; i < total; i++) {
    if (i % chunk === 0) {
      if (control.signal?.aborted) {
        cancelled = true;
        break;
      }
      if (i > 0) control.onProgress?.(i, total);
    }
    const idx = start + i;
    const rec = acc.recorderFor(idx);
    acc.add(idx, runSession(c, sessionRng(req.seed, idx), rec), rec);
  }
  if (!cancelled) control.onProgress?.(total, total);
  return acc.snapshot(cancelled);
}

const yieldToEventLoop = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/** Same as runBatch but yields to the event loop between chunks so a worker can receive "cancel". */
export async function runBatchAsync(
  c: CompiledSession,
  req: SimulationRequest,
  control: RunControl = {},
): Promise<AccumulatorSnapshot> {
  checkRequest(req);
  const start = req.startIndex ?? 0;
  const total = req.sessions;
  const chunk = Math.max(1, control.chunkSize ?? 1000);
  const acc = new SimulationAccumulator(c, req.seed, start, total, req.collect);
  let cancelled = false;
  for (let i = 0; i < total; i++) {
    if (i % chunk === 0 && i > 0) {
      control.onProgress?.(i, total);
      await yieldToEventLoop();
    }
    if (i % chunk === 0 && control.signal?.aborted) {
      cancelled = true;
      break;
    }
    const idx = start + i;
    const rec = acc.recorderFor(idx);
    acc.add(idx, runSession(c, sessionRng(req.seed, idx), rec), rec);
  }
  if (!cancelled) control.onProgress?.(total, total);
  return acc.snapshot(cancelled);
}

export function runSimulation(req: SimulationRequest, control?: RunControl): AccumulatorSnapshot {
  return runBatch(compileSession(req.config, req.customStopRules), req, control);
}

/** Run and summarise. */
export function simulate(req: SimulationRequest, control?: RunControl, confidence = 0.95): SimulationSummary {
  const c = compileSession(req.config, req.customStopRules);
  return summarize(runBatch(c, req, control), c, confidence);
}

export interface StrategyComparisonEntry {
  strategy: StrategySpec;
  summary: SimulationSummary;
}

/**
 * Compare strategies under identical conditions with common random numbers: session i of every strategy
 * sees the same sequence of round outcomes (same seed, same index). Differences between strategies are
 * therefore caused by the strategies, not by luck of the draw.
 */
export function compareStrategies(
  base: SessionConfig,
  strategies: readonly StrategySpec[],
  sessions: number,
  seed: number,
  collect?: Partial<CollectOptions>,
  control?: RunControl,
): StrategyComparisonEntry[] {
  return strategies.map((strategy) => ({
    strategy,
    summary: simulate({ config: { ...base, strategy }, sessions, seed, ...(collect ? { collect } : {}) }, control),
  }));
}
