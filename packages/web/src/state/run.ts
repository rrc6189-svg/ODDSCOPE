/**
 * Current simulation run: progress, progressive results, cancellation, exact DP alongside Monte Carlo.
 */
import { compileSession, materializeConfig, summarize, type ExactAttempt, type SerializableSessionConfig, type SimulationSummary } from '@oddscope/simulation';
import { ENGINE_VERSION } from '@oddscope/shared';
import { create } from 'zustand';
import { detectDevice } from '../sim/device';
import { runExact, runPool, type RunHandle } from '../sim/pool';
import { APP_SCHEMA_VERSION, saveRun, type ExactDigest, type SavedRun } from './db';
import { toConfig, type LabInputs } from './lab';

export type RunStatus = 'idle' | 'running' | 'done' | 'cancelled' | 'error';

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
  error: string | null;
  runId: string | null;
  start(inputs: LabInputs, opts: { workers: number; seed: number }): void;
  cancel(): void;
  loadSaved(run: SavedRun): void;
}

let handle: RunHandle | null = null;
let exactHandle: { cancel(): void } | null = null;

export function exactDigest(a: ExactAttempt | null): ExactDigest | null {
  if (!a || a.method !== 'exact') return null;
  const r = a.result;
  return {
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
  error: null,
  runId: null,

  start(inputs, opts) {
    if (get().status === 'running') return;
    const config = toConfig(inputs);
    const device = detectDevice();
    const workers = opts.workers > 0 ? opts.workers : device.workers;
    const compiled = compileSession(materializeConfig(config));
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
      error: null,
      runId: null,
    });

    const ex = runExact(config);
    exactHandle = ex;
    ex.promise.then(
      (attempt) =>
        set({
          exact: exactDigest(attempt),
          exactFallback: attempt.method === 'monte-carlo' ? attempt.reason : null,
          exactStatus: 'done',
        }),
      () => set({ exactStatus: 'error' }),
    );

    let lastCount = 0;
    let lastSummaryAt = 0;
    handle = runPool(
      {
        config,
        sessions: inputs.sessions,
        seed: opts.seed,
        workers,
        collect: { memoryLimitSessions: device.memoryLimitSessions, samplePaths: 30, bandSessions: 2000 },
      },
      (p) => {
        const patch: Partial<RunState> = { done: p.done, elapsedMs: performance.now() - startedAt };
        const now = performance.now();
        // Progressive summaries are throttled: summarizing sorts every kept value.
        if (p.snapshot && p.snapshot.count > lastCount && p.snapshot.count > 0 && now - lastSummaryAt > 400) {
          lastCount = p.snapshot.count;
          lastSummaryAt = now;
          const summary = summarize(p.snapshot, compiled);
          patch.summary = summary;
          patch.convergence = [
            ...get().convergence,
            { sessions: summary.meta.sessions, mean: summary.profit.mean, lower: summary.profit.lower, upper: summary.profit.upper },
          ];
        }
        set(patch);
      },
    );
    handle.promise.then(
      async (snapshot) => {
        const elapsedMs = performance.now() - startedAt;
        if (snapshot.count === 0) {
          set({ status: 'cancelled', elapsedMs, error: '완료된 세션이 없어 결과가 없습니다.' });
          return;
        }
        const summary = summarize(snapshot, compiled);
        const convergence = get().convergence;
        const last = convergence[convergence.length - 1];
        const conv =
          last && last.sessions === summary.meta.sessions
            ? convergence
            : [...convergence, { sessions: summary.meta.sessions, mean: summary.profit.mean, lower: summary.profit.lower, upper: summary.profit.upper }];
        const status: RunStatus = snapshot.cancelled ? 'cancelled' : 'done';
        set({ status, summary, elapsedMs, done: summary.meta.sessions, convergence: conv });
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
            cancelled: snapshot.cancelled,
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
      error: null,
      runId: run.id,
    });
  },
}));
