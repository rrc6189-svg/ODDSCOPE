/**
 * Risk metrics of an exact final-bankroll distribution (from the DP). These are exact for the model — no sampling
 * error — so they need no confidence interval. Quantile convention: the lower quantile
 * Q(p) = min{x : P(profit ≤ x) ≥ p} (Monte Carlo summaries use linear interpolation between order statistics).
 */
export interface ExactDistributionMetrics {
  mean: number;
  sd: number;
  q01: number;
  q05: number;
  q50: number;
  /** Mean of the worst 5% probability mass (fractional atom at the boundary included proportionally). */
  cvar05: number;
  pLoss: number;
  pProfit: number;
}

export function exactDistributionMetrics(finalDistribution: Map<number, number>, initialBankroll: number): ExactDistributionMetrics {
  const pts = [...finalDistribution.entries()].map(([b, p]) => ({ x: b - initialBankroll, p })).sort((a, b) => a.x - b.x);
  const total = pts.reduce((a, t) => a + t.p, 0);
  let mean = 0;
  for (const t of pts) mean += (t.x * t.p) / total;
  let v = 0;
  for (const t of pts) v += ((t.x - mean) ** 2 * t.p) / total;
  const q = (p: number): number => {
    let c = 0;
    for (const t of pts) {
      c += t.p / total;
      if (c >= p - 1e-12) return t.x;
    }
    return pts[pts.length - 1]?.x ?? 0;
  };
  // CVaR: average over the lowest 5% of probability mass
  const alpha = 0.05;
  let mass = 0;
  let acc = 0;
  for (const t of pts) {
    const w = Math.min(t.p / total, alpha - mass);
    if (w <= 0) break;
    acc += w * t.x;
    mass += w;
  }
  let pLoss = 0;
  let pProfit = 0;
  for (const t of pts) {
    if (t.x < 0) pLoss += t.p / total;
    else if (t.x > 0) pProfit += t.p / total;
  }
  return { mean, sd: Math.sqrt(v), q01: q(0.01), q05: q(0.05), q50: q(0.5), cvar05: mass > 0 ? acc / mass : 0, pLoss, pProfit };
}
