import { describe, expect, it } from 'vitest';
import { ScriptedUniform, Xoshiro128, chiSquarePValue, chiSquareStatistic, sessionRng } from '../src';

describe('xoshiro128**', () => {
  it('matches the reference algorithm for state {1,2,3,4} (values derived by hand from the spec)', () => {
    const r = new Xoshiro128(1, 2, 3, 4);
    expect(r.nextU32()).toBe(11520); // rotl(2·5, 7)·9
    expect(r.nextU32()).toBe(0);
    expect(r.nextU32()).toBe(5927040);
  });

  it('is reproducible from a seed', () => {
    const a = Xoshiro128.fromSeed(123);
    const b = Xoshiro128.fromSeed(123);
    for (let i = 0; i < 1000; i++) expect(a.nextU32()).toBe(b.nextU32());
    expect(Xoshiro128.fromSeed(124).nextU32()).not.toBe(Xoshiro128.fromSeed(123).nextU32());
  });

  it('produces floats in [0,1)', () => {
    const r = Xoshiro128.fromSeed(7);
    for (let i = 0; i < 100_000; i++) {
      const u = r.nextFloat();
      expect(u >= 0 && u < 1).toBe(true);
    }
    const v = r.nextFloat53();
    expect(v >= 0 && v < 1).toBe(true);
  });

  it('is uniform (chi-square, 20 bins, 200k draws)', () => {
    const r = Xoshiro128.fromSeed(2026);
    const bins = new Array<number>(20).fill(0);
    for (let i = 0; i < 200_000; i++) bins[Math.floor(r.nextFloat() * 20)]!++;
    const p = chiSquarePValue(chiSquareStatistic(bins, new Array(20).fill(1 / 20)), 19);
    expect(p).toBeGreaterThan(1e-4);
  });

  it('jump moves to a different, deterministic sub-stream', () => {
    const a = Xoshiro128.fromSeed(1);
    const b = a.clone();
    b.jump();
    expect(b.getState()).not.toEqual(a.getState());
    const c = Xoshiro128.fromSeed(1);
    c.jump();
    expect(c.getState()).toEqual(b.getState());
  });
});

describe('sessionRng(seed, index)', () => {
  it('depends only on (seed, index)', () => {
    expect(sessionRng(5, 17).getState()).toEqual(sessionRng(5, 17).getState());
    expect(sessionRng(5, 17).getState()).not.toEqual(sessionRng(5, 18).getState());
    expect(sessionRng(5, 17).getState()).not.toEqual(sessionRng(6, 17).getState());
  });

  it('first draws of neighbouring sessions are uncorrelated and uniform', () => {
    const n = 50_000;
    let sxy = 0, sx = 0, sy = 0, sxx = 0, syy = 0;
    const bins = new Array<number>(10).fill(0);
    for (let i = 0; i < n; i++) {
      const x = sessionRng(99, i).nextFloat();
      const y = sessionRng(99, i + 1).nextFloat();
      sx += x; sy += y; sxy += x * y; sxx += x * x; syy += y * y;
      bins[Math.floor(x * 10)]!++;
    }
    const corr = (sxy / n - (sx / n) * (sy / n)) / Math.sqrt((sxx / n - (sx / n) ** 2) * (syy / n - (sy / n) ** 2));
    expect(Math.abs(corr)).toBeLessThan(0.02);
    expect(chiSquarePValue(chiSquareStatistic(bins, new Array(10).fill(0.1)), 9)).toBeGreaterThan(1e-4);
  });

  it('ScriptedUniform replays values', () => {
    const s = new ScriptedUniform([0.1, 0.9]);
    expect([s.nextFloat(), s.nextFloat(), s.nextFloat()]).toEqual([0.1, 0.9, 0.1]);
  });
});
