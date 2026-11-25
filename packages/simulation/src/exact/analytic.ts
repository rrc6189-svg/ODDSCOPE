/**
 * Closed-form results used as independent references for the DP solver and the simulator.
 */

export interface GamblersRuinInput {
  /** P(win) and P(loss) per round; the remainder is a push (no change). */
  pWin: number;
  pLoss: number;
  /** Starting fortune and target, in betting units (even-money unit bets). */
  start: number;
  target: number;
}

export interface GamblersRuinResult {
  pTarget: number;
  pRuin: number;
  /** Expected number of resolved (non-push) bets until absorption. */
  expectedResolvedBets: number;
  /** Expected number of rounds including pushes. */
  expectedRounds: number;
}

/**
 * Classical gambler's ruin for ±1-unit bets with absorbing barriers at 0 and `target`.
 * With r = q/p (conditional on a resolved bet):
 *   P(target) = (1 − r^i) / (1 − r^N)          (p ≠ q)
 *   E[bets]   = i/(q−p) − (N/(q−p)) · (1 − r^i)/(1 − r^N)
 */
export function gamblersRuin(x: GamblersRuinInput): GamblersRuinResult {
  const { start: i, target: N } = x;
  if (!(Number.isInteger(i) && Number.isInteger(N) && i > 0 && N > i)) {
    throw new RangeError('gamblersRuin: need integers 0 < start < target');
  }
  const resolved = x.pWin + x.pLoss;
  const p = x.pWin / resolved;
  const q = x.pLoss / resolved;
  let pTarget: number;
  let bets: number;
  if (Math.abs(p - q) < 1e-15) {
    pTarget = i / N;
    bets = i * (N - i);
  } else {
    const r = q / p;
    const ratio = (1 - Math.pow(r, i)) / (1 - Math.pow(r, N));
    pTarget = ratio;
    bets = i / (q - p) - (N / (q - p)) * ratio;
  }
  return { pTarget, pRuin: 1 - pTarget, expectedResolvedBets: bets, expectedRounds: bets / resolved };
}

export interface MartingaleCycleInput {
  pWin: number;
  pLoss: number;
  /** Number of bets the bankroll can cover: stakes 1, 2, 4, …, 2^(levels−1) units. */
  levels: number;
}

export interface MartingaleCycleResult {
  /** Probability that all `levels` bets lose (given resolved bets). */
  pFail: number;
  /** Units lost when the cycle fails: 2^levels − 1. */
  lossOnFail: number;
  /** Expected profit per cycle in units (even-money payouts). */
  evPerCycle: number;
  /** Expected units wagered per cycle: Σ_{j<k} (2q)^j. */
  expectedWageredPerCycle: number;
  /** Expected resolved bets per cycle: Σ_{j<k} q^j. */
  expectedBetsPerCycle: number;
}

/**
 * One martingale cycle on an even-money bet, ignoring pushes (they leave the state unchanged).
 * A cycle ends with +1 unit at the first win, or −(2^k − 1) units after k straight losses.
 */
export function martingaleCycle(x: MartingaleCycleInput): MartingaleCycleResult {
  const k = x.levels;
  if (!(Number.isInteger(k) && k >= 1)) throw new RangeError('levels must be an integer ≥ 1');
  const resolved = x.pWin + x.pLoss;
  const q = x.pLoss / resolved;
  const pFail = Math.pow(q, k);
  const lossOnFail = Math.pow(2, k) - 1;
  let wagered = 0;
  let bets = 0;
  for (let j = 0; j < k; j++) {
    wagered += Math.pow(2 * q, j);
    bets += Math.pow(q, j);
  }
  return {
    pFail,
    lossOnFail,
    evPerCycle: (1 - pFail) * 1 - pFail * lossOnFail,
    expectedWageredPerCycle: wagered,
    expectedBetsPerCycle: bets,
  };
}

/**
 * Probability of at least one run of `run` consecutive losses in `n` independent resolved bets with loss
 * probability q (exact recursion over the current run length).
 */
export function probLosingRunAtLeast(n: number, run: number, q: number): number {
  if (run <= 0) return 1;
  // state[j] = P(current run = j and no run of length `run` yet)
  let state = new Float64Array(run);
  state[0] = 1;
  let hit = 0;
  for (let t = 0; t < n; t++) {
    const next = new Float64Array(run);
    for (let j = 0; j < run; j++) {
      const m = state[j]!;
      if (m === 0) continue;
      next[0]! += m * (1 - q);
      if (j + 1 === run) hit += m * q;
      else next[j + 1]! += m * q;
    }
    state = next;
  }
  return hit;
}
