import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { IntegerSessionStats, mergeSessionStats } from '../src/sessionStats';

describe('integer session moments', () => {
  it('preserves unit-scale variance when squares and sums exceed the safe-integer range', () => {
    const first = new IntegerSessionStats();
    first.add(Number.MAX_SAFE_INTEGER - 2);
    const second = new IntegerSessionStats();
    second.add(Number.MAX_SAFE_INTEGER);
    const combined = mergeSessionStats(first.toJSON(), second.toJSON());
    expect(combined.mean).toBe(Number.MAX_SAFE_INTEGER - 1);
    expect(combined.m2).toBe(2);
    expect(mergeSessionStats(second.toJSON(), first.toJSON())).toEqual(combined);
  });

  it('the double fast path is bit-identical to pure BigInt accumulation, including flushes near 2^53', () => {
    const reference = (values: number[]) => {
      let sum = 0n;
      let squares = 0n;
      for (const v of values) {
        sum += BigInt(v);
        squares += BigInt(v) * BigInt(v);
      }
      return { sum: String(sum), squares: String(squares) };
    };
    const value = fc.oneof(
      fc.integer({ min: -1_000_000, max: 1_000_000 }),
      fc.integer({ min: -94_906_265, max: 94_906_265 }),
      fc.integer({ min: -Number.MAX_SAFE_INTEGER, max: Number.MAX_SAFE_INTEGER }),
    );
    fc.assert(fc.property(fc.array(value, { maxLength: 400 }), (values) => {
      const stats = new IntegerSessionStats();
      for (const v of values) stats.add(v);
      expect(stats.toJSON().integerSums).toEqual(reference(values));
    }), { numRuns: 300 });
    // Many near-limit squares force repeated flushes of the fast accumulator.
    const many = Array.from({ length: 5_000 }, (_, i) => (i % 2 ? 94_906_265 : -94_906_265));
    const stats = new IntegerSessionStats();
    for (const v of many) stats.add(v);
    expect(stats.toJSON().integerSums).toEqual(reference(many));
  });
});
