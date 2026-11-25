/**
 * Browser worker pool.
 *
 * The run [0, sessions) is cut into chunks that are handed to idle workers in index order. Finished chunks are
 * merged as a contiguous prefix only, so every progressive result — and a cancelled result — is exactly the
 * single-threaded result for its first `count` sessions (same seed → same numbers, any worker count).
 */
import {
  mergeSnapshots,
  type AccumulatorSnapshot,
  type CollectOptions,
  type ExactAttempt,
  type SerializableSessionConfig,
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

export function runPool(
  args: {
    config: SerializableSessionConfig;
    sessions: number;
    seed: number;
    workers: number;
    collect: Partial<CollectOptions>;
  },
  onProgress: (p: PoolProgress) => void,
): RunHandle {
  const chunks = chunkPlan(args.sessions, args.workers);
  const workers = Array.from({ length: Math.min(args.workers, chunks.length) }, spawn);
  const results = new Map<number, AccumulatorSnapshot>();
  const partial = new Map<number, number>();
  let merged: AccumulatorSnapshot | null = null;
  let mergedUpTo = 0; // number of chunks merged
  let nextChunk = 0;
  let cancelled = false;
  let finished = false;
  /** Set once a partially completed (cancelled) chunk is merged: nothing may be appended after it. */
  let prefixClosed = false;
  const inFlight = new Map<Worker, { taskId: string; chunk: number }>();

  let resolve!: (s: AccumulatorSnapshot) => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<AccumulatorSnapshot>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  const terminate = () => {
    finished = true;
    for (const w of workers) w.terminate();
  };

  const doneCount = () => {
    let d = merged?.count ?? 0;
    for (const r of results.values()) d += r.count;
    for (const v of partial.values()) d += v;
    return d;
  };

  const advance = () => {
    while (!prefixClosed && results.has(mergedUpTo)) {
      const snap = results.get(mergedUpTo)!;
      results.delete(mergedUpTo);
      mergedUpTo++;
      if (snap.count > 0) merged = merged ? mergeSnapshots([merged, snap]) : snap;
      if (snap.cancelled || snap.count < snap.requested) prefixClosed = true;
    }
    // Chunks after a closed prefix can never be merged; drop them.
    if (prefixClosed) results.clear();
  };

  const finishIfIdle = () => {
    if (finished || inFlight.size > 0) return;
    if (cancelled || nextChunk >= chunks.length) {
      advance();
      terminate();
      if (merged && cancelled && !merged.cancelled && merged.count < args.sessions) merged = { ...merged, cancelled: true, requested: args.sessions };
      if (merged) resolve(merged);
      else reject(new Error(cancelled ? 'cancelled before any session finished' : 'no result'));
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
        handleMessage(w, e.data);
      } catch (err) {
        terminate();
        reject(err as Error);
      }
    };
    w.onerror = (e) => {
      terminate();
      reject(new Error(e.message || 'worker error'));
    };
  }

  function handleMessage(w: Worker, msg: WorkerResponse) {
    {
      const cur = inFlight.get(w);
      if (!cur || msg.taskId !== cur.taskId) return;
      if (msg.type === 'progress') {
        partial.set(cur.chunk, msg.done);
        onProgress({ done: doneCount(), total: args.sessions, snapshot: merged });
      } else if (msg.type === 'result') {
        partial.delete(cur.chunk);
        inFlight.delete(w);
        results.set(cur.chunk, msg.snapshot);
        advance();
        onProgress({ done: doneCount(), total: args.sessions, snapshot: merged });
        dispatch(w);
      } else if (msg.type === 'error') {
        terminate();
        reject(new Error(msg.message));
      }
    }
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

/** Run the exact DP in a worker (never on the main thread). */
export function runExact(config: SerializableSessionConfig, maxStates = 150_000, maxMillis = 6_000): { promise: Promise<ExactAttempt>; cancel(): void } {
  const w = spawn();
  const taskId = newTask();
  let done = false;
  const promise = new Promise<ExactAttempt>((resolve, reject) => {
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
