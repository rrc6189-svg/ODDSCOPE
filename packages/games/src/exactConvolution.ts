import { Rational } from '@oddscope/core';
import { addMoney } from '@oddscope/shared';

export interface ProfitMass {
  profit: number;
  probability: Rational;
}

/** Exact convolution via integer weights sharing a common denominator. */
export function convolve(mass: readonly ProfitMass[], rounds: number, opsLimit: number) {
  const denominator = mass.reduce((den, { probability: p }) => {
    // Rational reduces den/p.den to lowest terms. Its numerator times p.den is the LCM.
    return new Rational(den, p.den).num * p.den;
  }, 1n);
  const weights = mass.map(({ profit, probability: p }) => [profit, p.num * (denominator / p.den)] as const);
  let current = new Map([[0, 1n]]);
  let remaining = opsLimit;
  for (let r = 0; r < rounds; r++) {
    remaining -= current.size * weights.length;
    if (remaining < 0) return null;
    const next = new Map<number, bigint>();
    for (const [a, aw] of current) {
      for (const [b, bw] of weights) {
        const profit = addMoney(a, b);
        next.set(profit, (next.get(profit) ?? 0n) + aw * bw);
      }
    }
    current = next;
  }
  return { denominator: denominator ** BigInt(rounds), bins: [...current].sort(([a], [b]) => a - b) };
}

export function inverseCdf(bins: readonly (readonly [number, bigint])[], threshold: bigint): number {
  let cumulative = 0n;
  for (const [profit, count] of bins) {
    cumulative += count;
    if (cumulative >= threshold) return profit;
  }
  return bins.at(-1)![0];
}
