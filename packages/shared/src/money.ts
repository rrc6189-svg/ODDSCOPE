/**
 * Money model.
 *
 * All amounts are integers in the smallest currency unit (e.g. 1 KRW). Floating point is never used to
 * store a balance. Every amount must stay inside Number's safe-integer range (|x| ≤ 2^53 − 1); arithmetic
 * that could exceed it falls back to BigInt.
 */
export type Money = number;

export const MAX_SAFE_MONEY = Number.MAX_SAFE_INTEGER;
export const MAX_CONFIG_MONEY = 1e12;

/**
 * Rounding applied when a payout produces a fractional amount (e.g. 5% commission on an odd stake).
 * - `floor`: toward −∞. For a win this rounds the payout down; for a partial loss it rounds the loss up.
 *   This is the house-favourable convention and the ODDSCOPE default.
 */
export type RoundingMode = 'floor' | 'ceil' | 'round';

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoneyError';
  }
}

export function isMoney(x: number): boolean {
  return Number.isSafeInteger(x);
}

export function assertMoney(x: number, label = 'amount'): asserts x is Money {
  if (!Number.isSafeInteger(x)) {
    throw new MoneyError(`${label} must be a safe integer in minor units, got ${x}`);
  }
}

function roundBigIntDiv(n: bigint, d: bigint, mode: RoundingMode): bigint {
  if (d === 0n) throw new MoneyError('division by zero');
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const q = n / d; // truncates toward zero
  const r = n % d;
  if (r === 0n) return q;
  const floorQ = n < 0n ? q - 1n : q;
  switch (mode) {
    case 'floor':
      return floorQ;
    case 'ceil':
      return floorQ + 1n;
    case 'round': {
      // half away from zero
      const twiceR = (r < 0n ? -r : r) * 2n;
      if (twiceR >= d) return n < 0n ? q - 1n : q + 1n;
      return q;
    }
  }
}

/**
 * Exact `amount × num / den` rounded with `mode`. `num/den` is a rational payout multiplier.
 * Uses Number arithmetic when the intermediate product is safe and BigInt otherwise.
 */
export function mulDiv(amount: Money, num: number, den: number, mode: RoundingMode = 'floor'): Money {
  assertMoney(amount);
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den) || den === 0) {
    throw new MoneyError(`invalid ratio ${num}/${den}`);
  }
  const product = amount * num;
  if (mode === 'floor' && den > 0 && Number.isSafeInteger(product) && Number.isSafeInteger(product + den)) {
    // Fast exact path: floor division corrected against float error with integer checks.
    let r = Math.floor(product / den);
    while (r * den > product) r--;
    while ((r + 1) * den <= product) r++;
    return r === 0 ? 0 : r; // normalise −0 (e.g. 0 × negative ratio) so amounts never display as "-0"
  }
  const out = roundBigIntDiv(BigInt(amount) * BigInt(num), BigInt(den), mode);
  const asNum = Number(out) + 0;
  assertMoney(asNum, 'mulDiv result');
  return asNum;
}

/** Round an amount to a multiple of `chip` (chip > 0). */
export function roundToChip(amount: number, chip: Money, mode: RoundingMode = 'floor'): Money {
  if (!(chip > 0) || !Number.isSafeInteger(chip)) throw new MoneyError(`invalid chip ${chip}`);
  const units = amount / chip;
  const rounded =
    mode === 'floor' ? Math.floor(units + 1e-9) : mode === 'ceil' ? Math.ceil(units - 1e-9) : Math.round(units);
  const out = rounded * chip;
  assertMoney(out, 'chip-rounded amount');
  return out;
}

/** Safe integer addition with overflow detection. */
export function addMoney(a: Money, b: Money): Money {
  const s = a + b;
  assertMoney(s, 'sum');
  return s;
}
