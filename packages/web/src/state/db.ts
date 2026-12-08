/**
 * Local persistence (IndexedDB via Dexie). Nothing is sent to any server.
 *
 * Schema versioning: Dexie `version(n)` declares the stores; `APP_SCHEMA_VERSION` is stored with each record
 * so exports and future migrations know which shape they hold.
 */
import Dexie, { type Table } from 'dexie';
import type { ModelSpec } from '@oddscope/games';
import type { ExactDistributionMetrics, SerializableSessionConfig, SimulationSummary } from '@oddscope/simulation';
import { ENGINE_VERSION } from '@oddscope/shared';

export const APP_SCHEMA_VERSION = 1;

export interface KvRow {
  key: string;
  value: unknown;
}

export interface SavedRun {
  id: string;
  createdAt: number;
  schemaVersion: number;
  engineVersion: string;
  /** Model preset key and the spec it resolved to (game/model version). */
  presetKey: string;
  modelSpec: ModelSpec;
  modelId: string;
  strategyId: string;
  seed: number;
  sessions: number;
  workers: number;
  cancelled: boolean;
  /** Full input, enough to reproduce the run exactly. */
  config: SerializableSessionConfig;
  /** Summary without the bulky sample paths. */
  summary: Omit<SimulationSummary, 'samplePaths'>;
  /** Exact DP numbers when they were computed. */
  exact: ExactDigest | null;
  label?: string;
}

/** Plain-data subset of the exact DP result (no Map). */
export interface ExactDigest {
  /** Absent from runs saved before PHASE 4. */
  metrics?: ExactDistributionMetrics;
  massError?: number;
  expectedProfit: number;
  expectedWagered: number;
  expectedRounds: number;
  pProfitPositive: number;
  pProfitNegative: number;
  reasonProbabilities: Record<string, number>;
  maxLiveStates: number;
  elapsedMs: number;
}

class OddscopeDB extends Dexie {
  kv!: Table<KvRow, string>;
  runs!: Table<SavedRun, string>;
  constructor() {
    super('oddscope');
    this.version(1).stores({
      kv: 'key',
      runs: 'id, createdAt, presetKey, strategyId',
    });
  }
}

export const db = new OddscopeDB();

export async function kvGet<T>(key: string): Promise<T | undefined> {
  try {
    return (await db.kv.get(key))?.value as T | undefined;
  } catch {
    return undefined;
  }
}

export async function kvSet(key: string, value: unknown): Promise<void> {
  try {
    await db.kv.put({ key, value });
  } catch {
    /* storage unavailable (private mode): keep working in memory */
  }
}

export async function listRuns(limit = 50): Promise<SavedRun[]> {
  return db.runs.orderBy('createdAt').reverse().limit(limit).toArray();
}

export async function saveRun(run: SavedRun): Promise<void> {
  await db.runs.put(run);
}

export async function deleteRun(id: string): Promise<void> {
  await db.runs.delete(id);
}

export async function clearAll(): Promise<void> {
  await db.transaction('rw', db.kv, db.runs, async () => {
    await db.kv.clear();
    await db.runs.clear();
  });
}

/** Export everything as a versioned JSON document (foundation for later share/export features). */
export async function exportAll(): Promise<string> {
  const [kv, runs] = await Promise.all([db.kv.toArray(), db.runs.toArray()]);
  return JSON.stringify(
    { format: 'oddscope-export', schemaVersion: APP_SCHEMA_VERSION, engineVersion: ENGINE_VERSION, exportedAt: new Date().toISOString(), kv, runs },
    null,
    2,
  );
}

/** Import a document created by exportAll (same schema version only). Returns the number of runs imported. */
export async function importAll(json: string): Promise<number> {
  const doc = JSON.parse(json) as { format?: string; schemaVersion?: number; kv?: KvRow[]; runs?: SavedRun[] };
  if (doc.format !== 'oddscope-export') throw new Error('not an ODDSCOPE export file');
  if (doc.schemaVersion !== APP_SCHEMA_VERSION) throw new Error(`unsupported schema version ${String(doc.schemaVersion)}`);
  const runs = Array.isArray(doc.runs) ? doc.runs : [];
  await db.transaction('rw', db.kv, db.runs, async () => {
    if (Array.isArray(doc.kv)) await db.kv.bulkPut(doc.kv);
    await db.runs.bulkPut(runs);
  });
  return runs.length;
}

export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  if (!navigator.storage?.estimate) return null;
  const e = await navigator.storage.estimate();
  return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
}
