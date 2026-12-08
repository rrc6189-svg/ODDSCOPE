/**
 * Browser worker pool.
 *
 * The run [0, sessions) is cut into chunks that are handed to idle workers in index order. Finished chunks are
 * released as a contiguous prefix only, so every progressive result — and a cancelled result — is exactly the
 * single-threaded result for its first `count` sessions (same seed → same numbers, any worker count).
 *
 * PHASE 3: `runPoolSummarized` forwards the prefix chunks to a dedicated aggregator worker (PrefixAggregator +
 * summarize). The UI thread never merges arrays or sorts per-session values; it only receives summaries.
 * `runPool` keeps the PHASE 2 behaviour (merge on the calling thread) for tests and tools that need snapshots.
 */
import {
  mergeSnapshots,
  type AccumulatorSnapshot,
  type ComputeArgs,
  type ComputeName,
  type ComputeResult,
  type CollectOptions,
  type WorkerExactAttempt,
  type SerializableSessionConfig,
  type SimulationSummary,
  type WorkerRequest,
  type WorkerResponse,
} from '@oddscope/simulation';

export interface PoolProgress {
  done: number;
  total: number;
  /** Merged contiguous prefix (null until the first chunk finishes). */
  snapshot: AccumulatorSnapshot | null;
}

export interface RunHandle {
  promise: Promise<AccumulatorSnapshot>;
  cancel(): void;
}

let nextId = 0;
const newTask = () => `t${Date.now().toString(36)}-${(nextId++).toString(36)}`;

function spawn(): Worker {
  return new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
}

export function chunkPlan(sessions: number, workers: number): { startIndex: number; sessions: number }[] {
  const size = Math.max(500, Math.min(25_000, Math.ceil(sessions / (workers * 6))));
  const out: { startIndex: number; sessions: number }[] = [];
  for (let s = 0; s < sessions; s += size) out.push({ startIndex: s, sessions: Math.min(size, sessions - s) });
  return out;
}

interface PoolArgs {
  config: SerializableSessionConfig;
  sessions: number;
  seed: number;
  workers: number;
  collect: Partial<CollectOptions>;
}

interface ChunkRun {
  /** Resolves with (sessions in the released prefix, cancelled?) when every worker is idle. */
  promise: Promise<{ count: number; cancelled: boolean }>;
  cancel(): void;
}

/**
 * Core scheduler: runs the chunks on simulation workers and calls `onPrefix` with each chunk of the contiguous
 * prefix, in index order. A partial (cancelled) chunk closes the prefix; later chunks are dropped.
 */
function runChunks(args: PoolArgs, onPrefix: (snap: AccumulatorSnapshot) => void, onDone: (done: number) => void): ChunkRun {
  const chunks = chunkPlan(args.sessions, args.workers);
  const workers = Array.from({ length: Math.min(args.workers, chunks.length) }, spawn);
  const results = new Map<number, AccumulatorSnapshot>();
  const partial = new Map<number, number>();
  let released = 0; // sessions in the released prefix
  let releasedUpTo = 0; // chunks released
  let nextChunk = 0;
  let cancelled = false;
  let finished = false;
  let prefixClosed = false;
  const inFlight = new Map<Worker, { taskId: string; chunk: number }>();

  let resolve!: (r: { count: number; cancelled: boolean }) => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<{ count: number; cancelled: boolean }>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  const terminate = () => {
    finished = true;
    for (const w of workers) w.terminate();
  };
  const fail = (e: Error) => {
    if (finished) return;
    terminate();
    reject(e);
  };

  const doneCount = () => {
    let d = released;
    for (const r of results.values()) d += r.count;
    for (const v of partial.values()) d += v;
    return d;
  };

  const advance = () => {
    while (!prefixClosed && results.has(releasedUpTo)) {
      const snap = results.get(releasedUpTo)!;
      results.delete(releasedUpTo);
      releasedUpTo++;
      if (snap.count > 0) {
        released += snap.count;
        onPrefix(snap);
      }
      if (snap.cancelled || snap.count < snap.requested) prefixClosed = true;
    }
    if (prefixClosed) results.clear();
  };

  const finishIfIdle = () => {
    if (finished || inFlight.size > 0) return;
    if (cancelled || nextChunk >= chunks.length) {
      advance();
      terminate();
      resolve({ count: released, cancelled: cancelled || prefixClosed || released < args.sessions });
    }
  };

  const dispatch = (w: Worker) => {
    if (cancelled || nextChunk >= chunks.length) {
      finishIfIdle();
      return;
    }
    const chunk = nextChunk++;
    const c = chunks[chunk]!;
    const taskId = newTask();
    inFlight.set(w, { taskId, chunk });
    const req: WorkerRequest = {
      type: 'run',
      taskId,
      config: args.config,
      seed: args.seed,
      startIndex: c.startIndex,
      sessions: c.sessions,
      collect: args.collect,
      chunkSize: 500,
    };
    w.postMessage(req);
  };

  for (const w of workers) {
    w.onmessage = (e: MessageEvent<WorkerResponse>) => {
      try {
        const msg = e.data;
        const cur = inFlight.get(w);
        if (!cur || msg.taskId !== cur.taskId) return;
        if (msg.type === 'progress') {
          partial.set(cur.chunk, msg.done);
          onDone(doneCount());
        } else if (msg.type === 'result') {
          partial.delete(cur.chunk);
          inFlight.delete(w);
          results.set(cur.chunk, msg.snapshot);
          advance();
          onDone(doneCount());
          dispatch(w);
        } else if (msg.type === 'error') {
          fail(new Error(msg.message));
        }
      } catch (err) {
        fail(err as Error);
      }
    };
    w.onerror = (e) => fail(new Error(e.message || 'worker error'));
  }
  workers.forEach(dispatch);

  return {
    promise,
    cancel() {
      if (finished || cancelled) return;
      cancelled = true;
      for (const [w, cur] of inFlight) w.postMessage({ type: 'cancel', taskId: cur.taskId } satisfies WorkerRequest);
      finishIfIdle();
    },
  };
}

/** PHASE 2 API: merge on the calling thread and return the merged snapshot. */
export function runPool(args: PoolArgs, onProgress: (p: PoolProgress) => void): RunHandle {
  let merged: AccumulatorSnapshot | null = null;
  const run = runChunks(
    args,
    (snap) => {
      merged = merged ? mergeSnapshots([merged, snap]) : snap;
    },
    (done) => onProgress({ done, total: args.sessions, snapshot: merged }),
  );
  const promise = run.promise.then(({ cancelled }) => {
    if (!merged) throw new Error(cancelled ? 'cancelled before any session finished' : 'no result');
    const m: AccumulatorSnapshot = merged;
    return cancelled && !m.cancelled && m.count < args.sessions ? { ...m, cancelled: true, requested: args.sessions } : m;
  });
  return { promise, cancel: run.cancel };
}

export interface SummaryUpdate {
  done: number;
  total: number;
  /** Latest summary of the released prefix (null until one is available). */
  summary: SimulationSummary | null;
  /** Bytes held by the aggregator worker (per-session arrays / reservoir / bands). */
  retainedBytes: number;
  /** Time the last summarize() took inside the aggregator worker. */
  summarizeMs: number;
}

export interface SummarizedResult {
  summary: SimulationSummary | null;
  sessions: number;
  cancelled: boolean;
  retainedBytes: number;
  summarizeMs: number;
}

export interface SummarizedHandle {
  promise: Promise<SummarizedResult>;
  cancel(): void;
}

/**
 * PHASE 3: run on the pool and aggregate + summarise in a dedicated worker.
 * Progressive summaries are requested at most every `intervalMs` and never queued (one request in flight).
 * The interval adapts to the measured summarise time (≥ 5 × last summarizeMs), so interim summaries use at most
 * about 20% of one core and do not starve the simulation workers on large runs.
 */
export function runPoolSummarized(
  args: PoolArgs & { memoryLimitSessions: number; intervalMs?: number },
  onUpdate: (u: SummaryUpdate) => void,
): SummarizedHandle {
  const agg = spawn();
  const taskId = newTask();
  const baseInterval = args.intervalMs ?? 400;
  let interval = baseInterval;
  let latest: SummaryUpdate = { done: 0, total: args.sessions, summary: null, retainedBytes: 0, summarizeMs: 0 };
  let inFlight = false;
  let lastAsk = 0;
  let pendingPrefix = false;
  let finalResolve: ((r: SummarizedResult) => void) | null = null;
  let failed: ((e: Error) => void) | null = null;

  agg.onmessage = (e: MessageEvent<WorkerResponse>) => {
    const msg = e.data;
    if (msg.taskId !== taskId) return;
    if (msg.type === 'error') {
      failed?.(new Error(msg.message));
      return;
    }
    if (msg.type !== 'agg-summary') return;
    latest = { ...latest, summary: msg.summary ?? latest.summary, retainedBytes: msg.retainedBytes, summarizeMs: msg.summarizeMs };
    if (msg.final) {
      agg.terminate();
      finalResolve?.({ summary: msg.summary, sessions: msg.sessions, cancelled: msg.cancelled, retainedBytes: msg.retainedBytes, summarizeMs: msg.summarizeMs });
      return;
    }
    inFlight = false;
    interval = Math.max(baseInterval, 5 * msg.summarizeMs);
    onUpdate(latest);
  };
  agg.onerror = (e) => failed?.(new Error(e.message || 'aggregator error'));
  agg.postMessage({
    type: 'agg-init',
    taskId,
    config: args.config,
    seed: args.seed,
    total: args.sessions,
    memoryLimitSessions: args.memoryLimitSessions,
  } satisfies WorkerRequest);

  const maybeAsk = () => {
    const now = performance.now();
    if (!pendingPrefix || inFlight || now - lastAsk < interval) return;
    inFlight = true;
    pendingPrefix = false;
    lastAsk = now;
    agg.postMessage({ type: 'agg-summarize', taskId, final: false } satisfies WorkerRequest);
  };

  const run = runChunks(
    args,
    (snap) => {
      // Transfer the typed arrays: the UI thread keeps no copy.
      const transfer: Transferable[] = [snap.bands.buffer];
      if (snap.perSession) for (const a of Object.values(snap.perSession)) transfer.push(a.buffer);
      if (snap.profitReservoir) transfer.push(snap.profitReservoir.buffer);
      agg.postMessage({ type: 'agg-chunk', taskId, snapshot: snap } satisfies WorkerRequest, transfer);
      pendingPrefix = true;
      maybeAsk();
    },
    (done) => {
      latest = { ...latest, done };
      onUpdate(latest);
      maybeAsk();
    },
  );

  const promise = new Promise<SummarizedResult>((resolve, reject) => {
    failed = (e) => {
      agg.terminate();
      run.cancel();
      reject(e);
    };
    run.promise.then(
      ({ cancelled }) => {
        finalResolve = resolve;
        agg.postMessage({ type: 'agg-summarize', taskId, final: true, cancelled } satisfies WorkerRequest);
      },
      (e: Error) => failed?.(e),
    );
  });
  return { promise, cancel: run.cancel };
}

/** Run the exact DP in a worker (never on the main thread). */
export function runExact(config: SerializableSessionConfig, maxStates = 150_000, maxMillis = 6_000): { promise: Promise<WorkerExactAttempt>; cancel(): void } {
  const w = spawn();
  const taskId = newTask();
  let done = false;
  const promise = new Promise<WorkerExactAttempt>((resolve, reject) => {
    w.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data;
      if (msg.taskId !== taskId) return;
      done = true;
      w.terminate();
      if (msg.type === 'exact-result') resolve(msg.attempt);
      else if (msg.type === 'error') reject(new Error(msg.message));
    };
    w.onerror = (e) => {
      done = true;
      w.terminate();
      reject(new Error(e.message || 'worker error'));
    };
    w.postMessage({ type: 'exact', taskId, config, maxStates, maxMillis } satisfies WorkerRequest);
  });
  return {
    promise,
    cancel() {
      if (!done) w.terminate();
    },
  };
}

/**
 * Run one pure computation (replay, sensitivity point, learning experiment) in a fresh worker.
 * `cancel()` terminates the worker immediately — used by debounced inputs so stale requests never finish.
 */
export function runCompute<K extends ComputeName>(fn: K, args: ComputeArgs<K>): { promise: Promise<{ value: ComputeResult<K>; elapsedMs: number }>; cancel(): void } {
  const w = spawn();
  const taskId = newTask();
  let done = false;
  let rejectFn: ((e: Error) => void) | null = null;
  const promise = new Promise<{ value: ComputeResult<K>; elapsedMs: number }>((resolve, reject) => {
    rejectFn = reject;
    w.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data;
      if (msg.taskId !== taskId) return;
      done = true;
      w.terminate();
      if (msg.type === 'compute-result') resolve({ value: msg.value as ComputeResult<K>, elapsedMs: msg.elapsedMs });
      else if (msg.type === 'error') reject(new Error(msg.message));
    };
    w.onerror = (e) => {
      done = true;
      w.terminate();
      reject(new Error(e.message || 'worker error'));
    };
    w.postMessage({ type: 'compute', taskId, fn, args } satisfies WorkerRequest);
  });
  return {
    promise,
    cancel() {
      if (done) return;
      done = true;
      w.terminate();
      rejectFn?.(new CancelledError());
    },
  };
}

export class CancelledError extends Error {
  constructor() {
    super('cancelled');
    this.name = 'CancelledError';
  }
}
