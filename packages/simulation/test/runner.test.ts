/**
 * Runner behaviour: reproducibility, worker split/merge, cancellation, memory limit, common random numbers,
 * confidence-interval coverage and convergence.
 */
import { sessionRng } from '@oddscope/core';
import { describe, expect, it } from 'vitest';
import {
  checkpointRounds,
  compareStrategies,
  compileSession,
  createWorkerHandler,
  defineSession,
  exactSession,
  mergeSnapshots,
  runBatch,
  runSession,
  runSimulation,
  simulate,
  splitRange,
  summarize,
  type AccumulatorSnapshot,
  type SerializableSessionConfig,
  type SessionConfig,
  type WorkerResponse,
} from '../src';

const stop = (o: Partial<SessionConfig['stop']>): SessionConfig['stop'] => ({
  targetProfit: null, stopLoss: null, maxRounds: 100, maxLosingStreak: null, maxWinningStreak: null, time: null, ...o,
});

const serial: SerializableSessionConfig = {
  model: { game: 'baccarat' },
  betId: 'banker',
  sideWagers: [],
  initialBankroll: 50_000,
  baseUnit: 1000,
  strategy: { id: 'dalembert' },
  stop: stop({ targetProfit: 10_000, stopLoss: 30_000, maxRounds: 200 }),
  table: { minBet: 1000, maxBet: 20_000, chip: 1000 },
  policies: { insufficientFunds: 'stop', tableMax: 'cap', tableMin: 'raise', push: 'hold', stakeRounding: 'floor' },
};
const cfg = defineSession({ ...serial, model: undefined } as unknown as Partial<SessionConfig>);

describe('reproducibility', () => {
  it('same seed → identical results; different seed → different', () => {
    const a = runSimulation({ config: cfg, sessions: 3000, seed: 7 });
    const b = runSimulation({ config: cfg, sessions: 3000, seed: 7 });
    expect(Array.from(a.perSession!.profit)).toEqual(Array.from(b.perSession!.profit));
    expect(a.reasonCounts).toEqual(b.reasonCounts);
    const c = runSimulation({ config: cfg, sessions: 3000, seed: 8 });
    expect(Array.from(c.perSession!.profit)).not.toEqual(Array.from(a.perSession!.profit));
  });

  it('a session depends only on (seed, index)', () => {
    const c = compileSession(cfg);
    const full = runSimulation({ config: cfg, sessions: 50, seed: 9 });
    expect(runSession(c, sessionRng(9, 37)).profit).toBe(full.perSession!.profit[37]);
  });
});

describe('worker interface: split + merge equals a single run', () => {
  it('handler over 4 ranges merges to the single-threaded snapshot', async () => {
    const total = 4001;
    const single = runSimulation({ config: cfg, sessions: total, seed: 11, collect: { bandSessions: 1500, samplePaths: 5 } });
    const results: AccumulatorSnapshot[] = [];
    const progress: number[] = [];
    const handle = createWorkerHandler((m: WorkerResponse) => {
      if (m.type === 'result') results.push(m.snapshot);
      if (m.type === 'progress') progress.push(m.done);
      if (m.type === 'error') throw new Error(m.message);
    });
    const ranges = splitRange(total, 4);
    expect(ranges.reduce((s, r) => s + r.sessions, 0)).toBe(total);
    await Promise.all(
      ranges.map((r, i) =>
        handle({ type: 'run', taskId: `t${i}`, config: serial, seed: 11, startIndex: r.startIndex, sessions: r.sessions, collect: { bandSessions: 1500, samplePaths: 5 }, chunkSize: 250 }),
      ),
    );
    const merged = mergeSnapshots(results);
    expect(merged.count).toBe(total);
    expect(Array.from(merged.perSession!.profit)).toEqual(Array.from(single.perSession!.profit));
    expect(Array.from(merged.perSession!.rounds)).toEqual(Array.from(single.perSession!.rounds));
    expect(merged.reasonCounts).toEqual(single.reasonCounts);
    expect(Array.from(merged.bands)).toEqual(Array.from(single.bands));
    expect(merged.samplePaths).toEqual(single.samplePaths);
    expect(merged.stats.profit.mean).toBeCloseTo(single.stats.profit.mean, 8);
    expect(merged.stats.profit.m2).toBeCloseTo(single.stats.profit.m2, -2);
    expect(progress.length).toBeGreaterThan(0);
  });

  it('cancel message stops a running task and returns a partial, flagged result', async () => {
    let result: AccumulatorSnapshot | undefined;
    const handle = createWorkerHandler((m) => {
      if (m.type === 'result') result = m.snapshot;
      if (m.type === 'progress' && m.done >= 200) void handle({ type: 'cancel', taskId: 'x' });
    });
    await handle({ type: 'run', taskId: 'x', config: serial, seed: 1, startIndex: 0, sessions: 100_000, chunkSize: 100 });
    expect(result!.cancelled).toBe(true);
    expect(result!.count).toBeLessThan(100_000);
    const s = summarize(result!, compileSession(cfg));
    expect(s.meta.cancelled).toBe(true);
    expect(s.warnings.some((w) => w.startsWith('Cancelled'))).toBe(true);
  });

  it('worker reports configuration errors instead of throwing', async () => {
    const msgs: WorkerResponse[] = [];
    const handle = createWorkerHandler((m) => msgs.push(m));
    await handle({ type: 'run', taskId: 'e', config: { ...serial, betId: 'nope' }, seed: 1, startIndex: 0, sessions: 10 });
    expect(msgs[0]!.type).toBe('error');
  });
});

describe('cancellation and memory limits (synchronous runner)', () => {
  it('abort signal stops between chunks', () => {
    let calls = 0;
    const signal = { get aborted() { return ++calls > 3; } };
    const snap = runBatch(compileSession(cfg), { config: cfg, sessions: 50_000, seed: 1 }, { signal, chunkSize: 100 });
    expect(snap.cancelled).toBe(true);
    expect(snap.count).toBe(300);
  });

  it('beyond the memory limit only a reservoir sample is kept and quantiles are flagged approximate', () => {
    const s = simulate({ config: cfg, sessions: 5000, seed: 2, collect: { memoryLimitSessions: 1000 } });
    expect(s.meta.quantileMethod).toBe('reservoir');
    expect(s.warnings.some((w) => w.includes('approximate'))).toBe(true);
    const exact = simulate({ config: cfg, sessions: 5000, seed: 2 });
    expect(s.profit.mean).toBe(exact.profit.mean); // streaming moments are unaffected
    expect(Math.abs(s.profit.quantiles.p50 - exact.profit.quantiles.p50)).toBeLessThan(3000);
  });

  it('bands and sample paths', () => {
    const s = simulate({ config: cfg, sessions: 2000, seed: 3, collect: { checkpoints: 11, samplePaths: 3 } });
    expect(s.bands!.rounds).toEqual(checkpointRounds(200, 11));
    expect(s.bands!.p50[0]).toBe(50_000);
    expect(s.samplePaths).toHaveLength(3);
    for (let j = 0; j < s.bands!.rounds.length; j++) {
      expect(s.bands!.p05[j]!).toBeLessThanOrEqual(s.bands!.p50[j]!);
      expect(s.bands!.p50[j]!).toBeLessThanOrEqual(s.bands!.p95[j]!);
    }
    const p = s.samplePaths[0]!;
    expect(p.bankrolls[0]).toBe(50_000);
    expect(p.rounds[p.rounds.length - 1]).toBeLessThanOrEqual(200);
  });
});

describe('common random numbers', () => {
  it('session i of every strategy sees the same outcome sequence', () => {
    const outcomes = (strategy: SessionConfig['strategy']) => {
      const seq: number[] = [];
      runSession(compileSession({ ...cfg, strategy }), sessionRng(5, 12), { onRound: (_r, _b, _s, oi) => seq.push(oi) });
      return seq;
    };
    const a = outcomes({ id: 'flat' });
    const b = outcomes({ id: 'martingale' });
    const k = Math.min(a.length, b.length);
    expect(k).toBeGreaterThan(0);
    expect(a.slice(0, k)).toEqual(b.slice(0, k));
  });

  it('compareStrategies runs all strategies on the same seed', () => {
    const res = compareStrategies(cfg, [{ id: 'flat' }, { id: 'flat' }, { id: 'paroli' }], 1000, 21);
    expect(res[0]!.summary.profit.mean).toBe(res[1]!.summary.profit.mean);
    expect(res[2]!.summary.meta.strategyId).toBe('paroli');
  });
});

describe('statistical convergence and interval coverage', () => {
  const small = defineSession({
    betId: 'banker',
    initialBankroll: 10_000,
    strategy: { id: 'martingale' },
    stop: stop({ targetProfit: 3000, maxRounds: 30 }),
  });
  const exact = exactSession(small).reasonProbabilities.TARGET_REACHED!;

  it('95% Wilson intervals contain the exact value about 95% of the time (200 independent runs)', () => {
    let covered = 0;
    const runs = 200;
    for (let i = 0; i < runs; i++) {
      const s = simulate({ config: small, sessions: 400, seed: 1000 + i, collect: { bandSessions: 0, samplePaths: 0 } });
      const e = s.reasons.TARGET_REACHED;
      if (e.lower <= exact && exact <= e.upper) covered++;
    }
    // Binomial(200, 0.95): 99.9% of outcomes fall in [181, 197].
    expect(covered).toBeGreaterThanOrEqual(181);
    expect(covered).toBeLessThanOrEqual(199);
  });

  it('error shrinks roughly like 1/√n', () => {
    const err = (n: number) => {
      let sq = 0;
      for (let i = 0; i < 20; i++) {
        const s = simulate({ config: small, sessions: n, seed: 5000 + i, collect: { bandSessions: 0, samplePaths: 0 } });
        sq += (s.reasons.TARGET_REACHED.p - exact) ** 2;
      }
      return Math.sqrt(sq / 20);
    };
    const e1 = err(250);
    const e2 = err(4000);
    // 16× sessions → 4× smaller RMSE in theory; allow wide sampling variability
    expect(e1 / e2).toBeGreaterThan(2);
    expect(e1 / e2).toBeLessThan(8);
  });
});

describe('derived distributions for charts', () => {
  it('survival starts at 1 and is non-increasing; streak counts sum to sessions; exceedance is non-increasing', async () => {
    const { defineSession: ds, simulate: sim } = await import('../src');
    const s = sim({ config: ds({ strategy: { id: 'martingale' }, stop: { targetProfit: 5_000, stopLoss: 30_000, maxRounds: 80, maxLosingStreak: null, maxWinningStreak: null, time: null } }), sessions: 3_000, seed: 8 });
    const d = s.distributions;
    expect(d.survival!.p[0]).toBe(1);
    for (let i = 1; i < d.survival!.p.length; i++) expect(d.survival!.p[i]!).toBeLessThanOrEqual(d.survival!.p[i - 1]!);
    expect(d.losingStreak!.count.reduce((a, b) => a + b, 0)).toBe(3_000);
    for (let i = 1; i < d.lossExceedance.p.length; i++) expect(d.lossExceedance.p[i]!).toBeLessThanOrEqual(d.lossExceedance.p[i - 1]!);
    expect(d.lossExceedance.p[0]).toBeCloseTo(s.probabilities.profitNegative.p, 12);
  });
});
