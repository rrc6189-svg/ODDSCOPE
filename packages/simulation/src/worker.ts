/**
 * Web Worker interface. The protocol is plain data (structured-clone safe); the handler is environment
 * neutral so it runs in a browser Worker, a Node worker_thread, or directly in tests.
 *
 * A pool splits [0, sessions) into contiguous ranges, sends one `run` per worker and merges the returned
 * snapshots with `mergeSnapshots`. Because every session's random stream depends only on (seed, index),
 * the merged result equals a single-threaded run.
 */
import { analyzeSideBet, buildModel, type ModelSpec, type SideBetAnalysisOptions } from '@oddscope/games';
import type { AccumulatorSnapshot, CollectOptions } from './accumulator';
import { compileSession } from './compile';
import { materializeConfig, type SerializableSessionConfig } from './models';
import { runBatchAsync, type RunControl } from './runner';
import { tryExactSession, type ExactAttempt } from './exact/dp';
import { exactDistributionMetrics, type ExactDistributionMetrics } from './exact/distribution';
import { PrefixAggregator } from './aggregator';
import { summarize, type SimulationSummary } from './summary';
import type { CompiledSession } from './compile';
import { replaySession } from './replay';
import { sensitivityPoint } from './sensitivity';
import { dilutionExperiment, lawOfLargeNumbers, longestRunExperiment, probLongestRunAtLeast, replacementExperiment, streakExperiment } from './learning';
import { shoePositionExperiment, shoeVsIid } from './shoeAnalysis';
import {
  realityBetOptions, realityIndependence, realityJackpot, realityLongRun,
  realityMartingale, realityOpportunityCost, realitySurvivorship,
} from './reality';

/**
 * Pure computations that may take long enough to stall a UI thread (PHASE 3): replay, sensitivity point and the
 * learning experiments. Arguments and results are structured-clone safe; configs travel as SerializableSessionConfig.
 */
export const COMPUTE_FUNCTIONS = {
  replay: (a: { config: SerializableSessionConfig; seed: number; sessionIndex: number }) => replaySession(materializeConfig(a.config), a.seed, a.sessionIndex),
  sensitivity: (a: { config: SerializableSessionConfig; sessions?: number; seed?: number; maxStates?: number; maxMillis?: number }) =>
    sensitivityPoint(materializeConfig(a.config), { sessions: a.sessions, seed: a.seed, maxStates: a.maxStates, maxMillis: a.maxMillis }),
  streak: (a: Parameters<typeof streakExperiment>[0]) => streakExperiment(a),
  longestRun: (a: Parameters<typeof longestRunExperiment>[0] & { p: number; thresholds: number[] }) => ({
    ...longestRunExperiment(a),
    exactAtLeast: a.thresholds.map((L) => ({ L, p: probLongestRunAtLeast(a.p, a.spins, L) })),
  }),
  dilution: (a: Parameters<typeof dilutionExperiment>[0]) => dilutionExperiment(a),
  replacement: (a: Parameters<typeof replacementExperiment>[0]) => replacementExperiment(a),
  lln: (a: Parameters<typeof lawOfLargeNumbers>[0]) => lawOfLargeNumbers(a),
  'shoe-position': shoePositionExperiment,
  'shoe-vs-iid': shoeVsIid,
  'reality-bets': realityBetOptions,
  'reality-long-run': realityLongRun,
  'reality-survivorship': realitySurvivorship,
  'reality-independence': realityIndependence,
  'reality-martingale': realityMartingale,
  'reality-jackpot': realityJackpot,
  'reality-opportunity-cost': realityOpportunityCost,
  'side-bet': (a: { model: ModelSpec; options: SideBetAnalysisOptions }) => analyzeSideBet(buildModel(a.model), a.options),
} as const;
export type ComputeName = keyof typeof COMPUTE_FUNCTIONS;
export type ComputeArgs<K extends ComputeName> = Parameters<(typeof COMPUTE_FUNCTIONS)[K]>[0];
export type ComputeResult<K extends ComputeName> = Awaited<ReturnType<(typeof COMPUTE_FUNCTIONS)[K]>>;

export type WorkerExactAttempt =
  | (Extract<ExactAttempt, { method: 'exact' }> & { metrics: ExactDistributionMetrics })
  | Extract<ExactAttempt, { method: 'monte-carlo' }>;

export type WorkerRequest =
  | {
      type: 'run';
      taskId: string;
      config: SerializableSessionConfig;
      seed: number;
      startIndex: number;
      sessions: number;
      collect?: Partial<CollectOptions>;
      chunkSize?: number;
    }
  | { type: 'exact'; taskId: string; config: SerializableSessionConfig; maxStates?: number; maxMillis?: number }
  | { type: 'cancel'; taskId: string }
  /** Aggregator role (PHASE 3): merge chunk snapshots in order and summarise off the UI thread. */
  | { type: 'agg-init'; taskId: string; config: SerializableSessionConfig; seed: number; total: number; memoryLimitSessions: number }
  | { type: 'agg-chunk'; taskId: string; snapshot: AccumulatorSnapshot }
  | { type: 'agg-summarize'; taskId: string; final: boolean; /** The pool stopped early (marks a boundary-aligned partial run). */ cancelled?: boolean }
  | { type: 'agg-dispose'; taskId: string }
  | { type: 'compute'; taskId: string; fn: ComputeName; args: unknown; progress?: boolean };

export type WorkerResponse =
  | { type: 'progress'; taskId: string; done: number; total: number }
  | { type: 'result'; taskId: string; snapshot: AccumulatorSnapshot }
  | { type: 'exact-result'; taskId: string; attempt: WorkerExactAttempt }
  | {
      type: 'agg-summary';
      taskId: string;
      final: boolean;
      summary: SimulationSummary | null;
      sessions: number;
      cancelled: boolean;
      /** Bytes of per-session arrays / reservoir / bands held by the aggregator. */
      retainedBytes: number;
      /** Time spent in summarize() inside the worker. */
      summarizeMs: number;
    }
  | { type: 'compute-result'; taskId: string; value: unknown; elapsedMs: number }
  | { type: 'error'; taskId: string; message: string };

export function createWorkerHandler(post: (msg: WorkerResponse) => void): (msg: WorkerRequest) => Promise<void> {
  const cancelled = new Set<string>();
  const aggs = new Map<string, { agg: PrefixAggregator; compiled: CompiledSession }>();
  return async (msg) => {
    if (msg.type === 'cancel') {
      cancelled.add(msg.taskId);
      return;
    }
    const { taskId } = msg;
    const signal = { get aborted() { return cancelled.has(taskId); } };
    if (msg.type === 'compute') {
      try {
        const t0 = performance.now();
        const f = COMPUTE_FUNCTIONS[msg.fn] as (a: unknown, control: RunControl) => unknown;
        if (!f) throw new Error(`unknown compute function ${msg.fn}`);
        const value = await f(msg.args, {
          signal,
          onProgress: msg.progress ? (done, total) => post({ type: 'progress', taskId, done, total }) : undefined,
        });
        if (signal.aborted) throw new Error('cancelled');
        post({ type: 'compute-result', taskId, value, elapsedMs: performance.now() - t0 });
      } catch (e) {
        post({ type: 'error', taskId, message: (e as Error).message });
      } finally {
        cancelled.delete(taskId);
      }
      return;
    }
    if (msg.type === 'agg-init' || msg.type === 'agg-chunk' || msg.type === 'agg-summarize' || msg.type === 'agg-dispose') {
      try {
        if (msg.type === 'agg-init') {
          aggs.set(taskId, { agg: new PrefixAggregator(msg.seed, msg.total, msg.memoryLimitSessions), compiled: compileSession(materializeConfig(msg.config)) });
          return;
        }
        if (msg.type === 'agg-dispose') {
          aggs.delete(taskId);
          return;
        }
        const a = aggs.get(taskId);
        if (!a) throw new Error(`aggregator ${taskId} not initialised`);
        if (msg.type === 'agg-chunk') {
          a.agg.add(msg.snapshot);
          return;
        }
        const t0 = performance.now();
        let summary: SimulationSummary | null = null;
        if (a.agg.sessions > 0) {
          let snap = a.agg.snapshot();
          if (msg.cancelled && snap.count < a.agg.total) snap = { ...snap, cancelled: true, requested: a.agg.total };
          summary = summarize(snap, a.compiled);
          if (a.agg.approximateReservoir) summary.warnings.push('Profit reservoir merged from chunk reservoirs (approximate).');
        }
        post({
          type: 'agg-summary',
          taskId,
          final: msg.final,
          summary,
          sessions: a.agg.sessions,
          cancelled: a.agg.closed || (!!msg.cancelled && a.agg.sessions < a.agg.total),
          retainedBytes: a.agg.retainedBytes,
          summarizeMs: performance.now() - t0,
        });
        if (msg.final) aggs.delete(taskId);
      } catch (e) {
        post({ type: 'error', taskId, message: (e as Error).message });
      }
      return;
    }
    if (msg.type === 'exact') {
      try {
        const attempt = tryExactSession(materializeConfig(msg.config), {
          ...(msg.maxStates !== undefined ? { maxStates: msg.maxStates } : {}),
          ...(msg.maxMillis !== undefined ? { maxMillis: msg.maxMillis } : {}),
        });
        post({
          type: 'exact-result', taskId,
          attempt: attempt.method === 'exact'
            ? { ...attempt, metrics: exactDistributionMetrics(attempt.result.finalDistribution, msg.config.initialBankroll) }
            : attempt,
        });
      } catch (e) {
        post({ type: 'error', taskId, message: (e as Error).message });
      }
      return;
    }
    try {
      const compiled = compileSession(materializeConfig(msg.config));
      const snapshot = await runBatchAsync(
        compiled,
        {
          config: compiled.config,
          sessions: msg.sessions,
          seed: msg.seed,
          startIndex: msg.startIndex,
          ...(msg.collect ? { collect: msg.collect } : {}),
        },
        {
          signal,
          chunkSize: msg.chunkSize ?? 1000,
          onProgress: (done, total) => post({ type: 'progress', taskId, done, total }),
        },
      );
      post({ type: 'result', taskId, snapshot });
    } catch (e) {
      post({ type: 'error', taskId, message: (e as Error).message });
    } finally {
      cancelled.delete(taskId);
    }
  };
}

/** Split `sessions` into `parts` contiguous ranges. */
export function splitRange(sessions: number, parts: number): { startIndex: number; sessions: number }[] {
  const k = Math.max(1, Math.min(parts, sessions));
  const base = Math.floor(sessions / k);
  const extra = sessions % k;
  const out: { startIndex: number; sessions: number }[] = [];
  let start = 0;
  for (let i = 0; i < k; i++) {
    const n = base + (i < extra ? 1 : 0);
    out.push({ startIndex: start, sessions: n });
    start += n;
  }
  return out;
}
