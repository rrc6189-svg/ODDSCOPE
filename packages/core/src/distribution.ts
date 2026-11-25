/**
 * Discrete probability distributions over a finite set of labelled outcomes.
 */
import type { UniformSource } from './rng';

export interface WeightedOutcome<T extends string = string> {
  id: T;
  probability: number;
}

export interface NormalizationCheck {
  ok: boolean;
  sum: number;
  error: number;
  problems: string[];
}

/** Default tolerance for |Σp − 1|. Probabilities derived from exact rationals sum to 1 within ~1e-15. */
export const DEFAULT_SUM_TOLERANCE = 1e-12;

export function checkNormalization(
  outcomes: readonly WeightedOutcome[],
  tolerance = DEFAULT_SUM_TOLERANCE,
): NormalizationCheck {
  const problems: string[] = [];
  const ids = new Set<string>();
  let sum = 0;
  let c = 0; // Kahan compensation
  for (const o of outcomes) {
    if (ids.has(o.id)) problems.push(`duplicate outcome id "${o.id}"`);
    ids.add(o.id);
    if (!Number.isFinite(o.probability) || o.probability < 0 || o.probability > 1) {
      problems.push(`outcome "${o.id}" has invalid probability ${o.probability}`);
    }
    const y = o.probability - c;
    const t = sum + y;
    c = t - sum - y;
    sum = t;
  }
  if (outcomes.length === 0) problems.push('distribution has no outcomes');
  const error = Math.abs(sum - 1);
  if (error > tolerance) problems.push(`probabilities sum to ${sum} (|error| ${error} > ${tolerance})`);
  return { ok: problems.length === 0, sum, error, problems };
}

export class DistributionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DistributionError';
  }
}

export class DiscreteDistribution<T extends string = string> {
  readonly outcomes: readonly WeightedOutcome<T>[];
  /** cumulative[i] = P(outcome index ≤ i); last entry forced to exactly 1. */
  private readonly cumulative: Float64Array;

  constructor(outcomes: readonly WeightedOutcome<T>[], tolerance = DEFAULT_SUM_TOLERANCE) {
    const check = checkNormalization(outcomes, tolerance);
    if (!check.ok) throw new DistributionError(check.problems.join('; '));
    this.outcomes = outcomes;
    this.cumulative = new Float64Array(outcomes.length);
    let acc = 0;
    outcomes.forEach((o, i) => {
      acc += o.probability;
      this.cumulative[i] = acc;
    });
    this.cumulative[outcomes.length - 1] = 1;
  }

  get size(): number {
    return this.outcomes.length;
  }

  probabilities(): number[] {
    return this.outcomes.map((o) => o.probability);
  }

  indexOf(id: T): number {
    const i = this.outcomes.findIndex((o) => o.id === id);
    if (i < 0) throw new DistributionError(`unknown outcome "${id}"`);
    return i;
  }

  /** Map a uniform u ∈ [0,1) to an outcome index by inverse-CDF (linear scan: outcome sets are small). */
  indexForUniform(u: number): number {
    const cum = this.cumulative;
    const last = cum.length - 1;
    for (let i = 0; i < last; i++) {
      if (u < cum[i]!) return i;
    }
    return last;
  }

  sampleIndex(rng: UniformSource): number {
    return this.indexForUniform(rng.nextFloat());
  }

  /** E[f(X)] */
  expectation(value: (id: T, index: number) => number): number {
    let s = 0;
    this.outcomes.forEach((o, i) => {
      s += o.probability * value(o.id, i);
    });
    return s;
  }

  /** Var[f(X)] */
  variance(value: (id: T, index: number) => number): number {
    const m = this.expectation(value);
    return this.expectation((id, i) => {
      const d = value(id, i) - m;
      return d * d;
    });
  }

  /** Cumulative table (for workers / hot loops). */
  cumulativeTable(): Float64Array {
    return this.cumulative.slice();
  }
}
