/**
 * Interactive learning experiments (PHASE 3, STEP 5-2 and 5-3). All experiments are virtual, seeded and
 * reproducible; theoretical values are computed exactly next to every simulated estimate.
 *
 *  - gambler's fallacy: conditional frequency after a streak (independent trials)
 *  - patterns in random data: longest-run distribution
 *  - "regression to the mean" misconception: the deficit after a streak is diluted, not repaid
 *  - sampling without replacement: a real dependence (cards), unlike roulette
 *  - law of large numbers: running mean vs expected value, with the √n growth of the total deviation
 */
import { estimateProportion, sessionRng, type ProportionEstimate } from '@oddscope/core';

/** Categorical outcome for experiments, e.g. roulette red/black/green. */
export interface Category {
  id: string;
  p: number;
}

function draw(cats: readonly Category[], u: number): number {
  let c = 0;
  for (let i = 0; i < cats.length; i++) {
    c += cats[i]!.p;
    if (u < c) return i;
  }
  return cats.length - 1;
}

function checkCats(cats: readonly Category[]): void {
  const s = cats.reduce((a, c) => a + c.p, 0);
  if (cats.length < 2 || Math.abs(s - 1) > 1e-9 || cats.some((c) => !(c.p >= 0))) throw new Error('categories must have probabilities summing to 1');
}

export const ROULETTE_COLOURS: readonly Category[] = [
  { id: 'red', p: 18 / 37 },
  { id: 'black', p: 18 / 37 },
  { id: 'green', p: 1 / 37 },
];

// ------------------------------------------------------------------------------------------------
// 1. Streak → next outcome
// ------------------------------------------------------------------------------------------------

export interface StreakRow {
  /** Length k of the streak of `streakOf` immediately before the observed spin (exactly the last k). */
  k: number;
  /** Observed P(next = target | last k were streakOf) with Wilson CI and sample size. */
  estimate: ProportionEstimate;
  /** Exact probability under independence. */
  theory: number;
}

export interface StreakExperiment {
  spins: number;
  seed: number;
  rows: StreakRow[];
  /** Overall frequency of the target outcome. */
  overall: ProportionEstimate;
}

/**
 * Simulate `spins` independent spins and, for k = 0..maxK, estimate P(next spin = target | the previous k spins
 * were all `streakOf`). Under independence every row equals P(target).
 */
export function streakExperiment(args: { categories?: readonly Category[]; target: string; streakOf: string; spins: number; seed: number; maxK: number }): StreakExperiment {
  const cats = args.categories ?? ROULETTE_COLOURS;
  checkCats(cats);
  const ti = cats.findIndex((c) => c.id === args.target);
  const si = cats.findIndex((c) => c.id === args.streakOf);
  if (ti < 0 || si < 0) throw new Error('unknown category');
  if (!(args.spins >= 1 && args.spins <= 5_000_000)) throw new Error('spins must be 1..5,000,000');
  const rng = sessionRng(args.seed, 0);
  const n = new Array<number>(args.maxK + 1).fill(0);
  const hit = new Array<number>(args.maxK + 1).fill(0);
  let run = 0; // current streak length of streakOf
  let targets = 0;
  for (let t = 0; t < args.spins; t++) {
    const o = draw(cats, rng.nextFloat());
    // condition on "the previous k spins were all streakOf" for every k ≤ min(run, maxK)
    const top = Math.min(run, args.maxK);
    for (let k = 0; k <= top; k++) {
      n[k]!++;
      if (o === ti) hit[k]!++;
    }
    if (o === ti) targets++;
    run = o === si ? run + 1 : 0;
  }
  const p = cats[ti]!.p;
  return {
    spins: args.spins,
    seed: args.seed,
    rows: n.map((nk, k) => ({ k, estimate: estimateProportion(hit[k]!, nk), theory: p })),
    overall: estimateProportion(targets, args.spins),
  };
}

// ------------------------------------------------------------------------------------------------
// 2. Patterns in random data: longest run in a sequence
// ------------------------------------------------------------------------------------------------

export interface LongestRunExperiment {
  spins: number;
  sequences: number;
  /** count[L] = number of sequences whose longest run of `of` equals L (last bucket: ≥). */
  count: number[];
  /** Example sequence (first one) as category ids, for display. */
  example: string[];
  meanLongest: number;
}

export function longestRunExperiment(args: { categories?: readonly Category[]; of: string; spins: number; sequences: number; seed: number }): LongestRunExperiment {
  const cats = args.categories ?? ROULETTE_COLOURS;
  checkCats(cats);
  const oi = cats.findIndex((c) => c.id === args.of);
  if (oi < 0) throw new Error('unknown category');
  if (!(args.spins >= 1 && args.spins <= 10_000 && args.sequences >= 1 && args.sequences <= 100_000)) throw new Error('spins 1..10,000, sequences 1..100,000');
  const cap = 30;
  const count = new Array<number>(cap + 1).fill(0);
  const example: string[] = [];
  let sum = 0;
  for (let s = 0; s < args.sequences; s++) {
    const rng = sessionRng(args.seed, s);
    let run = 0;
    let best = 0;
    for (let t = 0; t < args.spins; t++) {
      const o = draw(cats, rng.nextFloat());
      if (s === 0) example.push(cats[o]!.id);
      run = o === oi ? run + 1 : 0;
      if (run > best) best = run;
    }
    count[Math.min(best, cap)]!++;
    sum += best;
  }
  return { spins: args.spins, sequences: args.sequences, count, example, meanLongest: sum / args.sequences };
}

/** Exact P(longest run of an event with probability p in n trials ≥ L), by DP over the current run length. */
export function probLongestRunAtLeast(p: number, n: number, L: number): number {
  if (L <= 0) return 1;
  if (L > n) return 0;
  // state: current run length 0..L-1 (absorbing when it reaches L)
  let dist = new Float64Array(L);
  dist[0] = 1;
  let absorbed = 0;
  for (let t = 0; t < n; t++) {
    const next = new Float64Array(L);
    for (let r = 0; r < L; r++) {
      const m = dist[r]!;
      if (m === 0) continue;
      next[0]! += m * (1 - p);
      if (r + 1 >= L) absorbed += m * p;
      else next[r + 1]! += m * p;
    }
    dist = next;
  }
  return absorbed;
}

// ------------------------------------------------------------------------------------------------
// 3. Dilution, not compensation
// ------------------------------------------------------------------------------------------------

export interface DilutionPoint {
  spins: number;
  /** Mean (over sequences) share of the target outcome, counting the forced streak. */
  meanShare: number;
  /** Mean (over sequences) of expected count − observed count of the target outcome. */
  meanDeficit: number;
}

/**
 * Every sequence starts with `streak` spins that were NOT the target (already happened). Afterwards spins are
 * independent. The share of the target converges to p (dilution) while the expected deficit stays exactly
 * streak × p — the past is never "paid back".
 */
export function dilutionExperiment(args: { categories?: readonly Category[]; target: string; streak: number; spins: number; sequences: number; seed: number }): {
  points: DilutionPoint[];
  p: number;
  theoreticalDeficit: number;
} {
  const cats = args.categories ?? ROULETTE_COLOURS;
  checkCats(cats);
  const ti = cats.findIndex((c) => c.id === args.target);
  if (ti < 0) throw new Error('unknown category');
  const p = cats[ti]!.p;
  const checkpoints: number[] = [];
  for (let x = 10; x <= args.spins; x = Math.ceil(x * 1.5)) checkpoints.push(x);
  if (checkpoints[checkpoints.length - 1] !== args.spins) checkpoints.push(args.spins);
  const share = new Float64Array(checkpoints.length);
  const deficit = new Float64Array(checkpoints.length);
  for (let s = 0; s < args.sequences; s++) {
    const rng = sessionRng(args.seed, s);
    let hits = 0;
    let c = 0;
    for (let t = 1; t <= args.spins; t++) {
      if (draw(cats, rng.nextFloat()) === ti) hits++;
      if (t === checkpoints[c]) {
        const total = args.streak + t;
        share[c]! += hits / total;
        deficit[c]! += total * p - hits;
        c++;
      }
    }
  }
  return {
    p,
    theoreticalDeficit: args.streak * p,
    points: checkpoints.map((x, i) => ({ spins: x, meanShare: share[i]! / args.sequences, meanDeficit: deficit[i]! / args.sequences })),
  };
}

// ------------------------------------------------------------------------------------------------
// 4. Sampling without replacement (cards) vs independent trials
// ------------------------------------------------------------------------------------------------

export interface ReplacementRow {
  k: number;
  /** Exact P(next card red | the first k cards drawn were all black), without replacement. */
  withoutReplacement: number;
  /** With replacement (or an independent game) the probability never changes. */
  withReplacement: number;
  /** Simulated estimate (without replacement) from shuffled decks. */
  simulated: ProportionEstimate;
}

export function replacementExperiment(args: { decks: number; maxK: number; trials: number; seed: number }): ReplacementRow[] {
  const red = 26 * args.decks;
  const total = 52 * args.decks;
  if (!(args.maxK >= 0 && args.maxK <= Math.min(20, red))) throw new Error('maxK 0..20');
  const rows: ReplacementRow[] = [];
  for (let k = 0; k <= args.maxK; k++) {
    // simulate: draw until k blacks in a row from the top or fail; then look at the next card
    let n = 0;
    let hits = 0;
    const rng = sessionRng(args.seed, k);
    for (let t = 0; t < args.trials; t++) {
      const r = red; // only black cards were removed before the observed draw
      let b = total - red;
      let ok = true;
      for (let j = 0; j < k; j++) {
        const isRed = rng.nextFloat() < r / (r + b);
        if (isRed) {
          ok = false;
          break;
        }
        b--;
      }
      if (!ok) continue;
      n++;
      if (rng.nextFloat() < r / (r + b)) hits++;
    }
    rows.push({ k, withoutReplacement: red / (total - k), withReplacement: 0.5, simulated: estimateProportion(hits, n) });
  }
  return rows;
}

// ------------------------------------------------------------------------------------------------
// 5. Law of large numbers
// ------------------------------------------------------------------------------------------------

export interface LLNPath {
  /** Running mean of the net result per unit stake at each checkpoint. */
  mean: number[];
  /** Cumulative net result (units) at each checkpoint. */
  total: number[];
}

export interface LLNExperiment {
  checkpoints: number[];
  expected: number;
  sd: number;
  paths: LLNPath[];
  /** 95% band of the running mean: expected ± 1.96·sd/√n. */
  meanBand: { lower: number[]; upper: number[] };
  /** 95% band of the cumulative result: n·expected ± 1.96·sd·√n. */
  totalBand: { lower: number[]; upper: number[] };
  /** Share of paths still ahead (total > 0) at each checkpoint. */
  aheadShare: number[];
}

/** `outcomes`: net result per unit stake and its probability (e.g. roulette red: +1 w.p. 18/37, −1 w.p. 19/37). */
export function lawOfLargeNumbers(args: { outcomes: readonly { value: number; p: number }[]; rounds: number; paths: number; seed: number }): LLNExperiment {
  const sp = args.outcomes.reduce((a, o) => a + o.p, 0);
  if (Math.abs(sp - 1) > 1e-9) throw new Error('outcome probabilities must sum to 1');
  if (!(args.rounds >= 10 && args.rounds <= 1_000_000 && args.paths >= 1 && args.paths <= 200)) throw new Error('rounds 10..1,000,000, paths 1..200');
  const expected = args.outcomes.reduce((a, o) => a + o.p * o.value, 0);
  const sd = Math.sqrt(args.outcomes.reduce((a, o) => a + o.p * (o.value - expected) ** 2, 0));
  const checkpoints: number[] = [];
  for (let x = 10; x < args.rounds; x = Math.ceil(x * 1.25)) checkpoints.push(x);
  checkpoints.push(args.rounds);
  const cum: number[] = [];
  let acc = 0;
  for (const o of args.outcomes) cum.push((acc += o.p));
  const paths: LLNPath[] = [];
  const ahead = new Array<number>(checkpoints.length).fill(0);
  for (let i = 0; i < args.paths; i++) {
    const rng = sessionRng(args.seed, i);
    let total = 0;
    let c = 0;
    const mean: number[] = [];
    const tot: number[] = [];
    for (let t = 1; t <= args.rounds; t++) {
      const u = rng.nextFloat();
      let j = 0;
      while (j < cum.length - 1 && u >= cum[j]!) j++;
      total += args.outcomes[j]!.value;
      if (t === checkpoints[c]) {
        mean.push(total / t);
        tot.push(total);
        if (total > 0) ahead[c]!++;
        c++;
      }
    }
    paths.push({ mean, total: tot });
  }
  const z = 1.959963984540054;
  return {
    checkpoints,
    expected,
    sd,
    paths,
    meanBand: { lower: checkpoints.map((n) => expected - (z * sd) / Math.sqrt(n)), upper: checkpoints.map((n) => expected + (z * sd) / Math.sqrt(n)) },
    totalBand: { lower: checkpoints.map((n) => n * expected - z * sd * Math.sqrt(n)), upper: checkpoints.map((n) => n * expected + z * sd * Math.sqrt(n)) },
    aheadShare: ahead.map((a) => a / args.paths),
  };
}
