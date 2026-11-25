import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  DiscreteDistribution,
  DistributionError,
  Rational,
  RunningStats,
  Xoshiro128,
  chiSquarePValue,
  chiSquareStatistic,
  checkNormalization,
  estimateProportion,
  lowerTailRisk,
  meanInterval,
  normalCdf,
  normalQuantile,
  quantileSorted,
  sortedCopy,
  wilsonInterval,
  zeroEventUpperBound,
} from '../src';

describe('Rational (exact arithmetic)', () => {
  it('normalises and does arithmetic exactly', () => {
    const a = new Rational(6, 8);
    expect(a.toString()).toBe('3/4');
    expect(a.add(new Rational(1, 4)).equals(Rational.ONE)).toBe(true);
    expect(new Rational(1, 3).mul(new Rational(3, 7)).toString()).toBe('1/7');
    expect(new Rational(1, 2).sub(new Rational(2, 3)).toString()).toBe('-1/6');
    expect(new Rational(2, 3).div(new Rational(4, 9)).toString()).toBe('3/2');
    expect(new Rational(1, -2).toString()).toBe('-1/2');
    expect(new Rational(1, 3).compare(new Rational(1, 2))).toBe(-1);
  });

  it('converts huge numerators/denominators to doubles accurately', () => {
    const r = new Rational(2292252566437888n, 4998398275503360n);
    expect(r.toNumber()).toBeCloseTo(0.4585974226, 10);
    const big = new Rational(10n ** 30n + 1n, 3n * 10n ** 30n);
    expect(big.toNumber()).toBeCloseTo(1 / 3, 15);
    expect(new Rational(1, 3).toFixed(6)).toBe('0.333333');
    expect(new Rational(-2, 3).toFixed(4)).toBe('-0.6667');
  });

  it('rejects zero denominators and unsafe numbers', () => {
    expect(() => new Rational(1, 0)).toThrow();
    expect(() => new Rational(0.5)).toThrow();
  });
});

describe('DiscreteDistribution', () => {
  it('requires probabilities that sum to 1', () => {
    expect(checkNormalization([{ id: 'a', probability: 0.5 }, { id: 'b', probability: 0.5 }]).ok).toBe(true);
    expect(checkNormalization([{ id: 'a', probability: 0.5 }, { id: 'b', probability: 0.4 }]).ok).toBe(false);
    expect(() => new DiscreteDistribution([{ id: 'a', probability: 1.2 }, { id: 'b', probability: -0.2 }])).toThrow(DistributionError);
    expect(() => new DiscreteDistribution([{ id: 'a', probability: 0.5 }, { id: 'a', probability: 0.5 }])).toThrow(DistributionError);
    expect(() => new DiscreteDistribution([])).toThrow(DistributionError);
  });

  it('inverse-CDF mapping covers [0,1) exactly', () => {
    const d = new DiscreteDistribution([
      { id: 'a', probability: 0.25 },
      { id: 'b', probability: 0.5 },
      { id: 'c', probability: 0.25 },
    ]);
    expect(d.indexForUniform(0)).toBe(0);
    expect(d.indexForUniform(0.2499999)).toBe(0);
    expect(d.indexForUniform(0.25)).toBe(1);
    expect(d.indexForUniform(0.75)).toBe(2);
    expect(d.indexForUniform(0.9999999999)).toBe(2);
  });

  it('samples match probabilities (chi-square)', () => {
    const probs = [0.458597, 0.446247, 0.095156];
    const d = new DiscreteDistribution(probs.map((p, i) => ({ id: String(i), probability: p })), 1e-5);
    const r = Xoshiro128.fromSeed(11);
    const counts = [0, 0, 0];
    for (let i = 0; i < 300_000; i++) counts[d.sampleIndex(r)]!++;
    const norm = probs.map((p) => p / probs.reduce((a, b) => a + b));
    expect(chiSquarePValue(chiSquareStatistic(counts, norm), 2)).toBeGreaterThan(1e-4);
  });

  it('expectation and variance', () => {
    const d = new DiscreteDistribution([{ id: 'w', probability: 0.5 }, { id: 'l', probability: 0.5 }]);
    expect(d.expectation((id) => (id === 'w' ? 1 : -1))).toBe(0);
    expect(d.variance((id) => (id === 'w' ? 1 : -1))).toBe(1);
  });
});

describe('statistics', () => {
  it('RunningStats matches the two-pass computation and merges (Chan)', () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: -1e6, max: 1e6, noNaN: true }), { minLength: 2, maxLength: 200 }), fc.nat(), (xs, cut) => {
        const k = cut % xs.length;
        const all = new RunningStats();
        xs.forEach((x) => all.add(x));
        const a = new RunningStats();
        const b = new RunningStats();
        xs.slice(0, k).forEach((x) => a.add(x));
        xs.slice(k).forEach((x) => b.add(x));
        a.merge(b);
        const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
        const v = xs.reduce((s, x) => s + (x - mean) ** 2, 0) / (xs.length - 1);
        const tol = 1e-7 * (1 + Math.abs(v));
        expect(Math.abs(all.mean - mean)).toBeLessThan(1e-6 * (1 + Math.abs(mean)));
        expect(Math.abs(all.variance - v)).toBeLessThan(tol);
        expect(Math.abs(a.variance - v)).toBeLessThan(tol);
        expect(a.n).toBe(xs.length);
      }),
    );
  });

  it('normal quantile and CDF', () => {
    expect(normalQuantile(0.975)).toBeCloseTo(1.959964, 5);
    expect(normalQuantile(0.995)).toBeCloseTo(2.575829, 5);
    expect(normalQuantile(0.5)).toBeCloseTo(0, 9);
    expect(normalCdf(1.959964)).toBeCloseTo(0.975, 6);
  });

  it('Wilson interval matches a published example (k=5, n=10 → [0.2366, 0.7634])', () => {
    const ci = wilsonInterval(5, 10);
    expect(ci.lower).toBeCloseTo(0.2366, 4);
    expect(ci.upper).toBeCloseTo(0.7634, 4);
    const edge = wilsonInterval(0, 100);
    expect(edge.lower).toBe(0);
    expect(edge.upper).toBeGreaterThan(0);
  });

  it('rare events: zero observations give an upper bound (≈ 3/n), not 0%', () => {
    expect(zeroEventUpperBound(1000)).toBeCloseTo(0.0029914, 6);
    const e = estimateProportion(0, 10_000);
    expect(e.reliability).toBe('zero-events');
    expect(e.upper).toBeCloseTo(3 / 10_000, 4);
    expect(e.display.startsWith('<')).toBe(true);
    const few = estimateProportion(3, 10_000);
    expect(few.reliability).toBe('low-count');
    expect(few.relativeError).toBeGreaterThan(0.5);
    expect(estimateProportion(5000, 10_000).reliability).toBe('ok');
    expect(estimateProportion(10, 10).reliability).toBe('all-events');
  });

  it('quantiles (type 7) and CVaR', () => {
    const s = sortedCopy([5, 1, 4, 2, 3]);
    expect(quantileSorted(s, 0)).toBe(1);
    expect(quantileSorted(s, 0.5)).toBe(3);
    expect(quantileSorted(s, 0.25)).toBe(2);
    expect(quantileSorted(s, 1)).toBe(5);
    const xs = sortedCopy(Array.from({ length: 100 }, (_, i) => i + 1));
    const t = lowerTailRisk(xs, 0.05);
    expect(t.tailCount).toBe(5);
    expect(t.cvar).toBe(3); // mean of 1..5
    expect(t.cvar).toBeLessThanOrEqual(t.quantile);
  });

  it('mean interval uses the standard error', () => {
    const r = new RunningStats();
    [1, 2, 3, 4, 5].forEach((x) => r.add(x));
    const ci = meanInterval(r);
    expect(ci.mean).toBe(3);
    expect(ci.se).toBeCloseTo(Math.sqrt(2.5 / 5), 12);
    expect(ci.upper - ci.mean).toBeCloseTo(1.959964 * ci.se, 5);
  });
});
