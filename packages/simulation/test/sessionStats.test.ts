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
});
