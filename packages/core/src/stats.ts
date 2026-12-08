/**
 * Statistics used to summarise simulation output, always together with its uncertainty.
 */

// ---------------------------------------------------------------------------------------------
// Normal distribution
// ---------------------------------------------------------------------------------------------

/**
 * Inverse of the standard normal CDF (Acklam's rational approximation, |relative error| < 1.15e-9).
 */
export function normalQuantile(p: number): number {
  if (!(p > 0 && p < 1)) {
    if (p === 0) return -Infinity;
    if (p === 1) return Infinity;
    throw new RangeError(`normalQuantile: p must be in (0,1), got ${p}`);
  }
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  let q: number, r: number;
  if (p < pLow) {
    q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) /
      ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
  }
  if (p <= pHigh) {
    q = p - 0.5;
    r = q * q;
    return ((((((a[0]! * r + a[1]!) * r + a[2]!) * r + a[3]!) * r + a[4]!) * r + a[5]!) * q) /
      (((((b[0]! * r + b[1]!) * r + b[2]!) * r + b[3]!) * r + b[4]!) * r + 1);
  }
  q = Math.sqrt(-2 * Math.log(1 - p));
  return -(((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) /
    ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
}

/** Two-sided critical value z for a confidence level (e.g. 0.95 → 1.95996). */
export function zForConfidence(confidence: number): number {
  if (!(confidence > 0 && confidence < 1)) throw new RangeError('confidence must be in (0,1)');
  return normalQuantile(1 - (1 - confidence) / 2);
}

// ---------------------------------------------------------------------------------------------
// Streaming moments (Welford / Chan)
// ---------------------------------------------------------------------------------------------

export class RunningStats {
  n = 0;
  mean = 0;
  m2 = 0;
  min = Infinity;
  max = -Infinity;

  add(x: number): void {
    this.n++;
    const delta = x - this.mean;
    this.mean += delta / this.n;
    this.m2 += delta * (x - this.mean);
    if (x < this.min) this.min = x;
    if (x > this.max) this.max = x;
  }

  /** Combine with another accumulator (Chan et al. parallel algorithm). */
  merge(o: RunningStats): void {
    if (o.n === 0) return;
    if (this.n === 0) {
      this.n = o.n;
      this.mean = o.mean;
      this.m2 = o.m2;
      this.min = o.min;
      this.max = o.max;
      return;
    }
    const n = this.n + o.n;
    const delta = o.mean - this.mean;
    this.mean += (delta * o.n) / n;
    this.m2 += o.m2 + (delta * delta * this.n * o.n) / n;
    this.n = n;
    this.min = Math.min(this.min, o.min);
    this.max = Math.max(this.max, o.max);
  }

  /** Unbiased sample variance. */
  get variance(): number {
    return this.n > 1 ? this.m2 / (this.n - 1) : 0;
  }
  get sd(): number {
    return Math.sqrt(this.variance);
  }
  /** Standard error of the mean. */
  get se(): number {
    return this.n > 0 ? this.sd / Math.sqrt(this.n) : NaN;
  }

  toJSON(): RunningStatsSnapshot {
    return { n: this.n, mean: this.mean, m2: this.m2, min: this.min, max: this.max };
  }

  static from(s: RunningStatsSnapshot): RunningStats {
    const r = new RunningStats();
    r.n = s.n;
    r.mean = s.mean;
    r.m2 = s.m2;
    r.min = s.min;
    r.max = s.max;
    return r;
  }
}

export interface RunningStatsSnapshot {
  n: number;
  mean: number;
  m2: number;
  min: number;
  max: number;
}

// ---------------------------------------------------------------------------------------------
// Intervals
// ---------------------------------------------------------------------------------------------

export interface Interval {
  lower: number;
  upper: number;
}

export interface MeanEstimate extends Interval {
  mean: number;
  sd: number;
  se: number;
  n: number;
  confidence: number;
}

/** Normal-approximation CI for a mean. Valid for large n; heavy tails widen the true uncertainty. */
export function meanInterval(stats: RunningStats, confidence = 0.95): MeanEstimate {
  const z = zForConfidence(confidence);
  const se = stats.se;
  return {
    mean: stats.mean,
    sd: stats.sd,
    se,
    n: stats.n,
    confidence,
    lower: stats.mean - z * se,
    upper: stats.mean + z * se,
  };
}

/** Wilson score interval for a binomial proportion k/n. */
export function wilsonInterval(k: number, n: number, confidence = 0.95): Interval {
  if (n <= 0) return { lower: 0, upper: 1 };
  if (k < 0 || k > n) throw new RangeError(`wilsonInterval: k=${k} outside [0, ${n}]`);
  const z = zForConfidence(confidence);
  const p = k / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return { lower: Math.max(0, centre - half), upper: Math.min(1, centre + half) };
}

/**
 * Exact one-sided upper bound when no events were observed: P(0 events | p) = (1−p)^n = α
 * ⇒ p_upper = 1 − α^(1/n) (≈ 3/n for α = 0.05, the "rule of three").
 */
export function zeroEventUpperBound(n: number, confidence = 0.95): number {
  if (n <= 0) return 1;
  return 1 - Math.pow(1 - confidence, 1 / n);
}

export type EstimateReliability = 'ok' | 'low-count' | 'zero-events' | 'all-events';

export interface ProportionEstimate extends Interval {
  k: number;
  n: number;
  p: number;
  confidence: number;
  method: 'wilson' | 'zero-event-bound' | 'all-event-bound';
  /** Approximate relative standard error √((1−p)/(n·p)); Infinity when k = 0. */
  relativeError: number;
  reliability: EstimateReliability;
  /** Human-readable display, e.g. "< 0.003%" when nothing was observed. */
  display: string;
}

/** Minimum observed events before a proportion is considered reliable (rel. error ≲ 30%). */
export const MIN_RELIABLE_EVENTS = 10;

export function estimateProportion(k: number, n: number, confidence = 0.95): ProportionEstimate {
  const p = n > 0 ? k / n : NaN;
  const relativeError = k > 0 ? Math.sqrt((1 - p) / (n * p)) : Infinity;
  if (k === 0) {
    const upper = zeroEventUpperBound(n, confidence);
    return {
      k, n, p: 0, confidence, method: 'zero-event-bound', lower: 0, upper, relativeError,
      reliability: 'zero-events', display: `< ${formatPercent(upper)}`,
    };
  }
  if (k === n) {
    const lower = 1 - zeroEventUpperBound(n, confidence);
    return {
      k, n, p: 1, confidence, method: 'all-event-bound', lower, upper: 1, relativeError: 0,
      reliability: 'all-events', display: `> ${formatPercent(lower)}`,
    };
  }
  const ci = wilsonInterval(k, n, confidence);
  return {
    k, n, p, confidence, method: 'wilson', ...ci, relativeError,
    reliability: k < MIN_RELIABLE_EVENTS || n - k < MIN_RELIABLE_EVENTS ? 'low-count' : 'ok',
    display: formatPercent(p),
  };
}

export function formatPercent(x: number, digits = 3): string {
  if (x === 0) return '0%';
  const pct = x * 100;
  const d = pct >= 1 ? Math.min(digits, 2) : digits;
  return `${pct.toFixed(d)}%`;
}

// ---------------------------------------------------------------------------------------------
// Quantiles, tail risk, histograms
// ---------------------------------------------------------------------------------------------

/** Sort a copy ascending. */
export function sortedCopy(values: ArrayLike<number>): Float64Array {
  const a = Float64Array.from(values as ArrayLike<number>);
  a.sort();
  return a;
}

/** Quantile of an ascending-sorted sample (Hyndman–Fan type 7, linear interpolation). */
export function quantileSorted(sorted: ArrayLike<number>, p: number): number {
  const n = sorted.length;
  if (n === 0) return NaN;
  if (p <= 0) return sorted[0]!;
  if (p >= 1) return sorted[n - 1]!;
  const h = (n - 1) * p;
  const lo = Math.floor(h);
  const hi = Math.min(n - 1, lo + 1);
  return sorted[lo]! + (h - lo) * (sorted[hi]! - sorted[lo]!);
}

export interface TailRisk {
  alpha: number;
  /** Value-at-Risk style quantile: the α-quantile of profit (e.g. 5% worst threshold). */
  quantile: number;
  /** Expected Shortfall: mean of the lowest α probability mass, weighting the boundary sample. */
  cvar: number;
  tailCount: number;
}

/** Lower-tail risk of an ascending-sorted profit sample. */
export function lowerTailRisk(sorted: ArrayLike<number>, alpha = 0.05): TailRisk {
  const n = sorted.length;
  if (n === 0) return { alpha, quantile: NaN, cvar: NaN, tailCount: 0 };
  const mass = alpha * n;
  if (!(mass > 0 && alpha <= 1)) throw new RangeError('alpha must be in (0, 1]');
  const k = Math.ceil(mass);
  let s = 0;
  for (let i = 0; i < k - 1; i++) s += sorted[i]!;
  s += sorted[k - 1]! * (mass - (k - 1));
  return { alpha, quantile: quantileSorted(sorted, alpha), cvar: s / mass, tailCount: k };
}

export interface Histogram {
  edges: number[];
  counts: number[];
  total: number;
}

/** Equal-width histogram over [min, max]. Integer-valued data get bins aligned to integers when possible. */
export function histogram(values: ArrayLike<number>, bins = 40, range?: [number, number]): Histogram {
  const n = values.length;
  let lo = range ? range[0] : Infinity;
  let hi = range ? range[1] : -Infinity;
  if (!range) {
    for (let i = 0; i < n; i++) {
      const v = values[i]!;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  if (n === 0 || !Number.isFinite(lo)) return { edges: [], counts: [], total: 0 };
  if (hi === lo) hi = lo + 1;
  const width = (hi - lo) / bins;
  const edges = Array.from({ length: bins + 1 }, (_, i) => lo + i * width);
  const counts = new Array<number>(bins).fill(0);
  for (let i = 0; i < n; i++) {
    const v = values[i]!;
    let b = Math.floor((v - lo) / width);
    if (b >= bins) b = bins - 1;
    if (b < 0) b = 0;
    counts[b]!++;
  }
  return { edges, counts, total: n };
}

// ---------------------------------------------------------------------------------------------
// Goodness of fit (used by RNG and sampler tests)
// ---------------------------------------------------------------------------------------------

/** Pearson chi-square statistic for observed counts vs expected probabilities. */
export function chiSquareStatistic(observed: readonly number[], probabilities: readonly number[]): number {
  const n = observed.reduce((a, b) => a + b, 0);
  let chi = 0;
  observed.forEach((o, i) => {
    const e = n * probabilities[i]!;
    chi += ((o - e) * (o - e)) / e;
  });
  return chi;
}

/**
 * Upper-tail p-value of the chi-square distribution with k degrees of freedom
 * (Wilson–Hilferty normal approximation, adequate for k ≥ 3 in tests).
 */
export function chiSquarePValue(chi: number, k: number): number {
  const z = (Math.cbrt(chi / k) - (1 - 2 / (9 * k))) / Math.sqrt(2 / (9 * k));
  return 1 - normalCdf(z);
}

/** Standard normal CDF (Abramowitz–Stegun 7.1.26 erf approximation, |error| < 1.5e-7). */
export function normalCdf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x / Math.SQRT2));
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}
