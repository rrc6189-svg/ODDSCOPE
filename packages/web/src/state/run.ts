/**
 * Current simulation run: progress, progressive results, cancellation, exact DP alongside Monte Carlo.
 */
import { type WorkerExactAttempt, type SerializableSessionConfig, type SimulationSummary } from '@oddscope/simulation';
import { ENGINE_VERSION } from '@oddscope/shared';
import { create } from 'zustand';
import { detectDevice } from '../sim/device';
import { runExact, runPoolSummarized, type SummarizedHandle } from '../sim/pool';
import { APP_SCHEMA_VERSION, saveRun, type ExactDigest, type SavedRun } from './db';
import { toConfig, type LabInputs } from './lab';

export type RunStatus = 'idle' | 'running' | 'done' | 'cancelled' | 'error';

/** Measured while the run executes (PHASE 3 performance reporting). */
export interface RunPerf {
  /** Bytes held by the aggregator worker (per-session arrays or reservoir, bands). */
  retainedBytes: number;
  /** Longest summarize() inside the aggregator worker (ms) — no longer on the UI thread. */
  maxSummarizeMs: number;
  /** Number of progressive summaries received. */
  summaries: number;
  /** Main-thread JS heap at the end (Chromium only, null elsewhere). */
  mainHeapBytes: number | null;
  memoryLimitSessions: number;
}

export interface ConvergencePoint {
  sessions: number;
  mean: number;
  lower: number;
  upper: number;
}

interface RunState {
  status: RunStatus;
  done: number;
  total: number;
  startedAt: number;
  elapsedMs: number;
  workers: number;
  summary: SimulationSummary | null;
  config: SerializableSessionConfig | null;
  presetKey: string | null;
  exact: ExactDigest | null;
  /** Why the exact DP was not used (state/time limit), or null. */
  exactFallback: string | null;
  exactStatus: 'idle' | 'running' | 'done' | 'error';
  convergence: ConvergencePoint[];
  perf: RunPerf | null;
  error: string | null;
  runId: string | null;
  start(inputs: LabInputs, opts: { workers: number; seed: number }): void;
  cancel(): void;
  loadSaved(run: SavedRun): void;
}

let handle: SummarizedHandle | null = null;
let exactHandle: { cancel(): void } | null = null;

export function exactDigest(a: WorkerExactAttempt | null): ExactDigest | null {
  if (!a || a.method !== 'exact') return null;
  const r = a.result;
  return {
    metrics: a.metrics,
    massError: Math.abs(1 - r.totalMass),
    expectedProfit: r.expectedProfit,
    expectedWagered: r.expectedWagered,
    expectedRounds: r.expectedRounds,
    pProfitPositive: r.pProfitPositive,
    pProfitNegative: r.pProfitNegative,
    reasonProbabilities: r.reasonProbabilities as Record<string, number>,
    maxLiveStates: r.maxLiveStates,
    elapsedMs: r.elapsedMs,
  };
}

export const useRun = create<RunState>((set, get) => ({
  status: 'idle',
  done: 0,
  total: 0,
  startedAt: 0,
  elapsedMs: 0,
  workers: 0,
  summary: null,
  config: null,
  presetKey: null,
  exact: null,
  exactFallback: null,
  exactStatus: 'idle',
  convergence: [],
  perf: null,
  error: null,
  runId: null,

  start(inputs, opts) {
    if (get().status === 'running') return;
    const config = toConfig(inputs);
    const device = detectDevice();
    const workers = opts.workers > 0 ? opts.workers : device.workers;
    const startedAt = performance.now();
    set({
      status: 'running',
      done: 0,
      total: inputs.sessions,
      startedAt,
      elapsedMs: 0,
      workers,
      summary: null,
      config,
      presetKey: inputs.presetKey,
      exact: null,
      exactFallback: null,
      exactStatus: 'running',
      convergence: [],
      perf: null,
      error: null,
      runId: null,
    });

    const ex = runExact(config);
    exactHandle = ex;
    ex.promise.then(
      (attempt) => {
        if (get().config !== config) return;
        set({
          exact: exactDigest(attempt),
          exactFallback: attempt.method === 'monte-carlo' ? attempt.reason : null,
          exactStatus: 'done',
        });
      },
      () => {
        if (get().config === config) set({ exactStatus: 'error' });
      },
    );

    let maxSummarizeMs = 0;
    let summaries = 0;
    const point = (sm: SimulationSummary): ConvergencePoint => ({ sessions: sm.meta.sessions, mean: sm.profit.mean, lower: sm.profit.lower, upper: sm.profit.upper });
    handle = runPoolSummarized(
      {
        config,
        sessions: inputs.sessions,
        seed: opts.seed,
        workers,
        memoryLimitSessions: device.memoryLimitSessions,
        collect: { memoryLimitSessions: device.memoryLimitSessions, samplePaths: 30, bandSessions: 2000 },
      },
      (u) => {
        const patch: Partial<RunState> = { done: u.done, elapsedMs: performance.now() - startedAt };
        const prev = get().summary;
        if (u.summary && u.summary !== prev && (!prev || u.summary.meta.sessions > prev.meta.sessions)) {
          summaries++;
          maxSummarizeMs = Math.max(maxSummarizeMs, u.summarizeMs);
          patch.summary = u.summary;
          patch.convergence = [...get().convergence, point(u.summary)];
        }
        set(patch);
      },
    );
    handle.promise.then(
      async (res) => {
        const elapsedMs = performance.now() - startedAt;
        maxSummarizeMs = Math.max(maxSummarizeMs, res.summarizeMs);
        const heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? null;
        const perf: RunPerf = { retainedBytes: res.retainedBytes, maxSummarizeMs, summaries: summaries + 1, mainHeapBytes: heap, memoryLimitSessions: device.memoryLimitSessions };
        if (!res.summary || res.sessions === 0) {
          set({ status: 'cancelled', elapsedMs, perf, error: '완료된 세션이 없어 결과가 없습니다.' });
          return;
        }
        const summary = res.summary;
        const convergence = get().convergence;
        const last = convergence[convergence.length - 1];
        const conv = last && last.sessions === summary.meta.sessions ? convergence : [...convergence, point(summary)];
        const status: RunStatus = res.cancelled ? 'cancelled' : 'done';
        set({ status, summary, elapsedMs, done: summary.meta.sessions, convergence: conv, perf });
        // Wait briefly for the exact DP so the saved record includes it when available.
        const exact = await Promise.race([ex.promise.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 6500))]);
        const id = `run-${Date.now().toString(36)}`;
        const { samplePaths: _paths, ...rest } = summary;
        try {
          await saveRun({
            id,
            createdAt: Date.now(),
            schemaVersion: APP_SCHEMA_VERSION,
            engineVersion: ENGINE_VERSION,
            presetKey: inputs.presetKey,
            modelSpec: config.model,
            modelId: summary.meta.modelId,
            strategyId: config.strategy.id,
            seed: opts.seed,
            sessions: summary.meta.sessions,
            workers,
            cancelled: res.cancelled,
            config,
            summary: rest,
            exact: exactDigest(exact),
          });
          set({ runId: id });
        } catch {
          /* storage unavailable */
        }
      },
      (e: Error) => set({ status: 'error', error: e.message, elapsedMs: performance.now() - startedAt }),
    );
  },

  cancel() {
    handle?.cancel();
    exactHandle?.cancel();
    if (get().exactStatus === 'running') set({ exactStatus: 'idle' });
  },

  loadSaved(run) {
    set({
      status: run.cancelled ? 'cancelled' : 'done',
      done: run.sessions,
      total: run.sessions,
      elapsedMs: 0,
      workers: run.workers,
      summary: { ...run.summary, samplePaths: [] },
      config: run.config,
      presetKey: run.presetKey,
      exact: run.exact,
      exactFallback: null,
      exactStatus: run.exact ? 'done' : 'idle',
      convergence: [],
      perf: null,
      error: null,
      runId: run.id,
    });
  },
}));
