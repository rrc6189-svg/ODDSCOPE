/**
 * Web Worker interface. The protocol is plain data (structured-clone safe); the handler is environment
 * neutral so it runs in a browser Worker, a Node worker_thread, or directly in tests.
 *
 * A pool splits [0, sessions) into contiguous ranges, sends one `run` per worker and merges the returned
 * snapshots with `mergeSnapshots`. Because every session's random stream depends only on (seed, index),
 * the merged result equals a single-threaded run.
 */
import type { AccumulatorSnapshot, CollectOptions } from './accumulator';
import { compileSession } from './compile';
import { materializeConfig, type SerializableSessionConfig } from './models';
import { runBatchAsync } from './runner';
import { tryExactSession, type ExactAttempt } from './exact/dp';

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
  | { type: 'cancel'; taskId: string };

export type WorkerResponse =
  | { type: 'progress'; taskId: string; done: number; total: number }
  | { type: 'result'; taskId: string; snapshot: AccumulatorSnapshot }
  | { type: 'exact-result'; taskId: string; attempt: ExactAttempt }
  | { type: 'error'; taskId: string; message: string };

export function createWorkerHandler(post: (msg: WorkerResponse) => void): (msg: WorkerRequest) => Promise<void> {
  const cancelled = new Set<string>();
  return async (msg) => {
    if (msg.type === 'cancel') {
      cancelled.add(msg.taskId);
      return;
    }
    const { taskId } = msg;
    if (msg.type === 'exact') {
      try {
        const attempt = tryExactSession(materializeConfig(msg.config), {
          ...(msg.maxStates !== undefined ? { maxStates: msg.maxStates } : {}),
          ...(msg.maxMillis !== undefined ? { maxMillis: msg.maxMillis } : {}),
        });
        post({ type: 'exact-result', taskId, attempt });
      } catch (e) {
        post({ type: 'error', taskId, message: (e as Error).message });
      }
      return;
    }
    try {
      const compiled = compileSession(materializeConfig(msg.config));
      const signal = {
        get aborted() {
          return cancelled.has(taskId);
        },
      };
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
