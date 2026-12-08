/**
 * One point of the risk sensitivity view (graph J): the risk metrics of ONE configuration, computed exactly by the
 * DP when it fits the budget and otherwise by a small Monte Carlo run with confidence intervals.
 * The caller varies one input; this module never searches for a "best" input.
 */
import { estimateProportion } from '@oddscope/core';
import { RISK_TERMINATION_REASONS } from '@oddscope/shared';
import { compileSession } from './compile';
import { exactDistributionMetrics } from './exact/distribution';
import { tryExactSession } from './exact/dp';
import { simulate } from './runner';
import type { SessionConfig } from './types';

export interface SensitivityPoint {
  method: 'exact' | 'monte-carlo';
  /** Why the DP was not used (state/time limit), null when exact. */
  fallback: string | null;
  sessions: number | null;
  expectedProfit: number;
  expectedProfitLower: number;
  expectedProfitUpper: number;
  /** P(bankrupt ∪ insufficient funds). */
  pRuin: number;
  pRuinLower: number;
  pRuinUpper: number;
  pStop: number;
  pStopLower: number;
  pStopUpper: number;
  pTarget: number;
  pTargetLower: number;
  pTargetUpper: number;
  q05: number;
  reservoir: boolean;
  cvar05: number;
  sd: number;
  expectedWagered: number;
  elapsedMs: number;
}

const { fundsExhausted, lossLimit } = RISK_TERMINATION_REASONS;

export function sensitivityPoint(cfg: SessionConfig, opts: { maxStates?: number; maxMillis?: number; sessions?: number; seed?: number } = {}): SensitivityPoint {
  const t0 = performance.now();
  const c = compileSession(cfg);
  const a = tryExactSession(c, { maxStates: opts.maxStates ?? 120_000, maxMillis: opts.maxMillis ?? 1_500 });
  if (a.method === 'exact') {
    const r = a.result;
    const m = exactDistributionMetrics(r.finalDistribution, cfg.initialBankroll);
    const pr = fundsExhausted.reduce((s, k) => s + (r.reasonProbabilities[k] ?? 0), 0);
    const ps = lossLimit.reduce((s, k) => s + (r.reasonProbabilities[k] ?? 0), 0);
    const pt = r.reasonProbabilities.TARGET_REACHED ?? 0;
    return {
      method: 'exact',
      fallback: null,
      sessions: null,
      expectedProfit: r.expectedProfit,
      expectedProfitLower: r.expectedProfit,
      expectedProfitUpper: r.expectedProfit,
      pRuin: pr,
      pRuinLower: pr,
      pRuinUpper: pr,
      pStop: ps,
      pStopLower: ps,
      pStopUpper: ps,
      pTarget: pt,
      pTargetLower: pt,
      pTargetUpper: pt,
      q05: m.q05,
      reservoir: false,
      cvar05: m.cvar05,
      sd: m.sd,
      expectedWagered: r.expectedWagered,
      elapsedMs: performance.now() - t0,
    };
  }
  const n = opts.sessions ?? 4_000;
  const s = simulate({ config: cfg, sessions: n, seed: opts.seed ?? 1, collect: { samplePaths: 0, bandSessions: 0 } });
  const ruinK = fundsExhausted.reduce((acc, k) => acc + s.reasons[k].k, 0);
  const ruin = estimateProportion(ruinK, n);
  const stop = estimateProportion(lossLimit.reduce((acc, k) => acc + s.reasons[k].k, 0), n);
  const tg = s.reasons.TARGET_REACHED;
  return {
    method: 'monte-carlo',
    fallback: a.reason,
    sessions: n,
    expectedProfit: s.profit.mean,
    expectedProfitLower: s.profit.lower,
    expectedProfitUpper: s.profit.upper,
    pRuin: ruin.p,
    pRuinLower: ruin.lower,
    pRuinUpper: ruin.upper,
    pStop: stop.p,
    pStopLower: stop.lower,
    pStopUpper: stop.upper,
    pTarget: tg.p,
    pTargetLower: tg.lower,
    pTargetUpper: tg.upper,
    q05: s.profit.quantiles.p05,
    reservoir: s.meta.quantileMethod === 'reservoir',
    cvar05: s.profit.tail.cvar,
    sd: s.profit.sd,
    expectedWagered: s.wagered.mean,
    elapsedMs: performance.now() - t0,
  };
}
