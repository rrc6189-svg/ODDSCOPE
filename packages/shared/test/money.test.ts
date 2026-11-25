import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  MoneyError,
  POST_ROUND_PRIORITY,
  REASON_INDEX,
  TERMINATION_REASONS,
  addMoney,
  assertMoney,
  mulDiv,
  roundToChip,
  roundsForTime,
} from '../src';

function bigFloorDiv(n: bigint, d: bigint): bigint {
  const q = n / d;
  return (n % d !== 0n && (n < 0n) !== (d < 0n)) ? q - 1n : q;
}

describe('money: integer minor units', () => {
  it('mulDiv(floor) equals exact BigInt floor division for all safe inputs', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -1e12, max: 1e12 }),
        fc.integer({ min: -1000, max: 1000 }),
        fc.integer({ min: 1, max: 1000 }),
        (amount, num, den) => {
          const expected = Number(bigFloorDiv(BigInt(amount) * BigInt(num), BigInt(den)));
          expect(mulDiv(amount, num, den, 'floor')).toBe(expected);
        },
      ),
      { numRuns: 2000 },
    );
  });

  it('banker commission: 0.95 × stake rounds down', () => {
    expect(mulDiv(1000, 19, 20)).toBe(950);
    expect(mulDiv(1001, 19, 20)).toBe(950); // 950.95 → 950
    expect(mulDiv(1019, 19, 20)).toBe(968); // 968.05 → 968
    expect(mulDiv(-3, 1, 2)).toBe(-2); // a half loss of 3 rounds the loss up (house-favourable)
  });

  it('falls back to BigInt when the product exceeds 2^53', () => {
    const big = 2 ** 52;
    expect(mulDiv(big, 19, 20)).toBe(Number((BigInt(big) * 19n) / 20n));
    expect(() => mulDiv(Number.MAX_SAFE_INTEGER, 3, 1)).toThrow(MoneyError);
  });

  it('round and ceil modes', () => {
    expect(mulDiv(5, 1, 2, 'ceil')).toBe(3);
    expect(mulDiv(5, 1, 2, 'round')).toBe(3);
    expect(mulDiv(-5, 1, 2, 'round')).toBe(-3);
    expect(mulDiv(4, 1, 3, 'round')).toBe(1);
  });

  it('rejects non-integer and unsafe amounts', () => {
    expect(() => assertMoney(1.5)).toThrow(MoneyError);
    expect(() => assertMoney(2 ** 53)).toThrow(MoneyError);
    expect(() => addMoney(Number.MAX_SAFE_INTEGER, 1)).toThrow(MoneyError);
    expect(() => mulDiv(1.5, 1, 1)).toThrow(MoneyError);
  });

  it('roundToChip', () => {
    expect(roundToChip(2499, 1000)).toBe(2000);
    expect(roundToChip(2499, 1000, 'ceil')).toBe(3000);
    expect(roundToChip(2500, 1000, 'round')).toBe(3000);
    expect(roundToChip(3000.0000000001, 1000, 'ceil')).toBe(3000); // float noise does not add a chip
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1e9, noNaN: true }), fc.integer({ min: 1, max: 10000 }), (x, chip) => {
        const r = roundToChip(x, chip);
        expect(r % chip).toBe(0);
        expect(r).toBeLessThanOrEqual(x + 1e-6 * chip);
        expect(r).toBeGreaterThan(x - chip - 1e-6 * chip);
      }),
    );
  });
});

describe('termination reasons', () => {
  it('every reason has an index and post-round reasons have a priority', () => {
    TERMINATION_REASONS.forEach((r, i) => expect(REASON_INDEX[r]).toBe(i));
    expect(POST_ROUND_PRIORITY.STOP_LOSS).toBeLessThan(POST_ROUND_PRIORITY.TARGET_REACHED!);
    expect(POST_ROUND_PRIORITY.TARGET_REACHED).toBeLessThan(POST_ROUND_PRIORITY.MAX_ROUNDS!);
  });

  it('time model converts minutes to rounds with an explicit rounds-per-hour assumption', () => {
    expect(roundsForTime({ roundsPerHour: 60, maxMinutes: 90 })).toBe(90);
    expect(roundsForTime({ roundsPerHour: 70, maxMinutes: 30 })).toBe(35);
    expect(() => roundsForTime({ roundsPerHour: 0, maxMinutes: 30 })).toThrow();
  });
});
