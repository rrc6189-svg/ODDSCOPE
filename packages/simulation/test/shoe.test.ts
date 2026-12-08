import { sessionRng } from '@oddscope/core';
import { buildModel } from '@oddscope/games';
import { describe, expect, it } from 'vitest';
import {
  compileSession, createWorkerHandler, defineSession, materializeConfig, mergeSnapshots, replaySession,
  finiteShoeConfidence, runBatch, runSession, shoePositionExperiment, shoeVsIid, splitRange, summarize, tryExactSession,
  type AccumulatorSnapshot, type ShoeComparisonArgs, type WorkerResponse,
} from '../src';

const base = defineSession({
  initialBankroll: 1_000_000, sideWagers: [{ betId: 'player-pair', stake: 500 }],
  table: { minBet: 500, maxBet: null, chip: 500 },
});
base.stop.maxRounds = 30;
const config: ShoeComparisonArgs['config'] = {
  ...base, model: { game: 'baccarat-player-banker-pair', decks: 1, shoe: { cutRemaining: 14 } },
};
const cfg = materializeConfig(config);

describe('finite-shoe sessions', () => {
  it('reproduces the same session, including after reshuffles, and skips exact DP', () => {
    const compiled = compileSession(cfg);
    const a = runSession(compiled, sessionRng(63, 12));
    expect(a).toEqual(runSession(compiled, sessionRng(63, 12)));
    expect(a.rounds).toBe(30);
    expect(tryExactSession(compiled)).toEqual({
      method: 'monte-carlo', reason: 'finite-shoe', message: '유한 슈: 상태 공간이 남은 카드 구성 전체라 정확 DP 불가',
    });
    expect(() => replaySession(compiled, 63, 12)).toThrow('집계');
  });

  it('settles Dragon Tiger in the same loop with a private shoe per session', () => {
    const model = buildModel({ game: 'dragon-tiger', variant: 'evolution', shoe: { cutRemaining: 360 } });
    const c = compileSession({
      ...cfg, model, betId: 'dragon', sideWagers: [{ betId: 'suited-tie', stake: 500 }],
    });
    const r = runSession(c, sessionRng(22, 0));
    expect(r.rounds).toBe(30);
    expect(r.wagered).toBe(45_000);
    expect(r.wins + r.losses + r.pushes).toBe(r.rounds);
    expect(Number.isSafeInteger(r.finalBankroll)).toBe(true);
  });

  it('matches an unchunked run across Worker partitions with no individual paths', async () => {
    const compiled = compileSession(cfg);
    const single = runBatch(compiled, { config: cfg, sessions: 251, seed: 9, collect: { samplePaths: 4 } });
    const results: AccumulatorSnapshot[] = [];
    const handle = createWorkerHandler((msg) => {
      if (msg.type === 'result') results.push(msg.snapshot);
      if (msg.type === 'error') throw new Error(msg.message);
    });
    await Promise.all(splitRange(251, 3).map((range, i) => handle({
      type: 'run', taskId: String(i), config, seed: 9, ...range, chunkSize: 11, collect: { samplePaths: 4 },
    })));
    const merged = mergeSnapshots(results);
    expect(merged.perSession).toEqual(single.perSession);
    expect(merged.reasonCounts).toEqual(single.reasonCounts);
    expect(merged.bands).toEqual(single.bands);
    expect(merged.samplePaths).toEqual([]);
    const summary = summarize(merged, compiled);
    expect(summary.invariant.applicable).toBe(false);
    // A 1-deck pair variant has no verification record: inputs are unverified, never "officially verified".
    expect(summary.meta.calcConfidence?.level).toBe('UNVERIFIED');
  });

  it('returns structured-clone-safe aggregates for both research tasks', async () => {
    const position = { game: 'dragon-tiger', decks: 1, positions: [1, 12], trials: 500, seed: 18 } as const;
    const comparison = { config, sessions: 500, seed: 5 };
    const messages: WorkerResponse[] = [];
    const handle = createWorkerHandler((m) => messages.push(m));
    await handle({ type: 'compute', taskId: 'p', fn: 'shoe-position', args: position });
    await handle({ type: 'compute', taskId: 'c', fn: 'shoe-vs-iid', args: comparison });
    const out = messages.filter((m) => m.type === 'compute-result');
    const p = await shoePositionExperiment(position);
    const c = await shoeVsIid(comparison);
    expect(messages.map((m) => m.type)).toEqual(['compute-result', 'compute-result']);
    expect(out.map((m) => structuredClone(m.value))).toEqual([p, c]);
    expect(p.rows[0]!.outcomes.every((x) => x.conditional!.min === x.conditional!.max)).toBe(true);
    expect(p.rows[1]!.outcomes.some((x) => x.conditional!.sd > 0)).toBe(true);
    expect(c.confidence.level).toBe('UNVERIFIED');
    expect(c.iid.histogram.edges).toEqual(c.finiteShoe.histogram.edges);
    expect(c.finiteShoe.histogram.counts.reduce((sum, n) => sum + n, 0)).toBe(c.sessions);
    expect(c.difference.loss.lower).toBeLessThan(c.difference.loss.value);
    expect(c.difference.loss.upper).toBeGreaterThan(c.difference.loss.value);
  });

  it.each([
    ['shoe-position', { game: 'dragon-tiger', positions: [10], trials: 1_000, seed: 1 }],
    ['shoe-vs-iid', { config, sessions: 1_000, seed: 1 }],
  ] as const)('cancels %s during execution without returning partial estimates', async (fn, args) => {
    const messages: WorkerResponse[] = [];
    const handle = createWorkerHandler((m) => {
      messages.push(m);
      if (m.type === 'progress') void handle({ type: 'cancel', taskId: m.taskId });
    });
    await handle({ type: 'compute', taskId: 'stop', fn, args, progress: true });
    expect(messages.map((m) => m.type)).toEqual(['progress', 'error']);
    expect(messages[1]).toMatchObject({ message: 'cancelled' });
  });
});

describe('finite-shoe confidence', () => {
  it('preset shoes are PARTIAL with assumed inputs, never officially verified', async () => {
    const preset = materializeConfig({ ...base, sideWagers: [], model: { game: 'baccarat', shoe: {} } });
    const compiled = compileSession(preset);
    const r = finiteShoeConfidence(compiled.config.model);
    expect(r.level).toBe('PARTIAL');
    expect(r.dataLabel.ko).toBe('일부 가정');
    expect(r.reasons.map((x) => x.ko).join(' ')).toMatch(/유한 슈 연구 가정 · 8덱/);
    const c = await shoeVsIid({ config: { ...base, sideWagers: [], model: { game: 'baccarat', shoe: {} } }, sessions: 200, seed: 3 });
    expect(c.confidence.level).toBe('PARTIAL');
    for (const game of ['baccarat', 'dragon-tiger'] as const) {
      const p = await shoePositionExperiment({ game, positions: [1], trials: 100, seed: 1 });
      expect([p.confidence.level, p.referenceConfidence.level], game).toEqual(['PARTIAL', 'PARTIAL']);
      expect(p.confidence.dataLabel.ko, game).toBe('일부 가정');
      expect(p.referenceConfidence.methodLabel.ko, game).toBe('정확 열거');
    }
  });
});
