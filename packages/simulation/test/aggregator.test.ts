/**
 * PHASE 3: the worker-side prefix aggregator must reproduce a single-threaded run exactly
 * (per-session arrays, reservoir sample, reason counts) and agree with the PHASE 2 merge.
 */
import { describe, expect, it } from 'vitest';
import { buildModel } from '@oddscope/games';
import {
  PrefixAggregator,
  compileSession,
  createWorkerHandler,
  defineSession,
  mergeSnapshots,
  runBatch,
  runSimulation,
  splitRange,
  summarize,
  type AccumulatorSnapshot,
  type SessionConfig,
  type WorkerResponse,
} from '../src';

const cfg: SessionConfig = defineSession({
  initialBankroll: 50_000,
  strategy: { id: 'martingale' },
  stop: { targetProfit: 10_000, stopLoss: null, maxRounds: 120, maxLosingStreak: null, maxWinningStreak: null, time: null },
});
const c = compileSession(cfg);

function chunks(total: number, size: number, seed: number, memoryLimitSessions: number): AccumulatorSnapshot[] {
  const out: AccumulatorSnapshot[] = [];
  for (let s = 0; s < total; s += size) {
    out.push(runBatch(c, { config: cfg, sessions: Math.min(size, total - s), seed, startIndex: s, collect: { memoryLimitSessions, samplePaths: 5, bandSessions: 900 } }));
  }
  return out;
}

describe('PrefixAggregator', () => {
  it.each([2, 7])('keeps integer moments bit-identical when splitting the verification run into %i ranges', (parts) => {
    const config = defineSession({ model: buildModel({ game: 'roulette', variant: 'european' }), betId: 'red', stop: { targetProfit: null, stopLoss: null, maxRounds: 37, maxLosingStreak: null, maxWinningStreak: null, time: null } });
    const req = { config, seed: 47091, sessions: 503 };
    const once = runSimulation(req, { chunkSize: 64 });
    const ranges = splitRange(req.sessions, parts).map((range) => runSimulation({ ...req, ...range }));
    const aggregator = new PrefixAggregator(req.seed, req.sessions);
    for (const range of ranges) aggregator.add(range);
    const compiled = compileSession(config);
    const summary = summarize(once, compiled);
    for (const merged of [aggregator.snapshot(), mergeSnapshots([...ranges].reverse())]) {
      expect(merged.perSession).toEqual(once.perSession);
      for (const [key, stats] of Object.entries(once.stats)) {
        if (key !== 'expectedProfit' && key !== 'residual') {
          expect(merged.stats[key as keyof AccumulatorSnapshot['stats']]).toEqual(stats);
        }
      }
      const result = summarize(merged, compiled);
      expect(result.profit).toEqual(summary.profit);
      expect(result.wagered).toEqual(summary.wagered);
      expect(result.invariant.meanResidual).toBeCloseTo(summary.invariant.meanResidual, 10);
    }
  });

  it('equals the single-threaded run when per-session values are kept', () => {
    const single = runBatch(c, { config: cfg, sessions: 3_000, seed: 11, collect: { samplePaths: 5, bandSessions: 900 } });
    const agg = new PrefixAggregator(11, 3_000);
    for (const s of chunks(3_000, 700, 11, 1_000_000)) agg.add(s);
    const m = agg.snapshot();
    expect(m.count).toBe(3_000);
    expect(Array.from(m.perSession!.profit)).toEqual(Array.from(single.perSession!.profit));
    expect(Array.from(m.perSession!.longestLosingStreak)).toEqual(Array.from(single.perSession!.longestLosingStreak));
    expect(m.reasonCounts).toEqual(single.reasonCounts);
    expect(Array.from(m.bands)).toEqual(Array.from(single.bands));
    expect(m.samplePaths.map((p) => p.sessionIndex)).toEqual(single.samplePaths.map((p) => p.sessionIndex));
    expect(m.stats.profit.mean).toBeCloseTo(single.stats.profit.mean, 9);
    const a = summarize(m, c);
    const b = summarize(single, c);
    expect(a.profit.quantiles).toEqual(b.profit.quantiles);
    expect(a.reasons.TARGET_REACHED.k).toBe(b.reasons.TARGET_REACHED.k);
  });

  it('rebuilds the exact single-threaded reservoir when the run exceeds the memory limit', () => {
    const limit = 800;
    const single = runBatch(c, { config: cfg, sessions: 2_500, seed: 5, collect: { memoryLimitSessions: limit, samplePaths: 0, bandSessions: 0 } });
    expect(single.perSession).toBeNull();
    const agg = new PrefixAggregator(5, 2_500, limit);
    // chunks keep per-session values (chunk ≤ limit), exactly what the browser pool sends
    for (const s of chunks(2_500, 500, 5, limit)) agg.add(s);
    const m = agg.snapshot();
    expect(m.perSession).toBeNull();
    expect(Array.from(m.profitReservoir!)).toEqual(Array.from(single.profitReservoir!));
    expect(agg.approximateReservoir).toBe(false);
    // memory bound: reservoir of `limit` doubles, not 2,500 sessions × 5 arrays
    expect(agg.retainedBytes).toBe(limit * 8 + m.bands.byteLength);
  });

  it('matches the PHASE 2 main-thread merge', () => {
    const parts = chunks(2_000, 600, 3, 1_000_000);
    const old = mergeSnapshots(parts);
    const agg = new PrefixAggregator(3, 2_000);
    for (const s of parts) agg.add(s);
    const m = agg.snapshot();
    expect(Array.from(m.perSession!.profit)).toEqual(Array.from(old.perSession!.profit));
    expect(m.stats).toEqual(old.stats);
  });

  it('rejects out-of-order chunks and appending after a cancelled chunk', () => {
    const parts = chunks(1_200, 600, 1, 1_000_000);
    const agg = new PrefixAggregator(1, 1_200);
    expect(() => agg.add(parts[1]!)).toThrow(/expected chunk at 0/);
    agg.add({ ...parts[0]!, cancelled: true });
    expect(agg.closed).toBe(true);
    expect(() => agg.add(parts[1]!)).toThrow(/cancelled/);
  });

  it('worker handler: init → chunks → summarize returns the summary of the merged prefix', async () => {
    const posted: WorkerResponse[] = [];
    const handle = createWorkerHandler((m) => posted.push(m));
    const config = { ...cfg, model: { game: 'baccarat' as const } };
    await handle({ type: 'agg-init', taskId: 'a', config, seed: 9, total: 1_000, memoryLimitSessions: 1_000_000 });
    for (const s of chunks(1_000, 400, 9, 1_000_000)) await handle({ type: 'agg-chunk', taskId: 'a', snapshot: s });
    await handle({ type: 'agg-summarize', taskId: 'a', final: true });
    const r = posted.find((m) => m.type === 'agg-summary');
    expect(r && r.type === 'agg-summary' && r.sessions).toBe(1_000);
    const single = summarize(runBatch(c, { config: cfg, sessions: 1_000, seed: 9 }), c);
    expect(r && r.type === 'agg-summary' && r.summary!.profit.quantiles).toEqual(single.profit.quantiles);
  });
});
