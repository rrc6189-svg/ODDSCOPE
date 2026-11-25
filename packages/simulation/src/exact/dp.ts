/**
 * Exact session distribution by dynamic programming over the full session state.
 *
 * State = (bankroll, loss streak, win streak, strategy state). The DP uses exactly the same stake
 * resolution, payout settlement, push policy and stop rules as the simulator; only the randomness is
 * replaced by exact probability propagation. It is therefore an independent check of the sampling,
 * estimation and aggregation code, and an exact engine for configurations with a manageable state space.
 */
import type { TerminationReason } from '@oddscope/shared';
import type { StrategyContext } from '@oddscope/strategies';
import { LOSS, WIN, compileSession, expectedMainProfit, resolveStake, settleMain, type CompiledSession } from '../compile';
import { firstTriggered, type SessionState, type StopRule } from '../stopRules';
import type { SessionConfig } from '../types';

export class DPStateLimitError extends Error {
  constructor(limit: number) {
    super(`exact DP exceeded ${limit} live states; use Monte Carlo for this configuration`);
    this.name = 'DPStateLimitError';
  }
}

/** Thrown when the DP exceeds its time budget. */
export class DPTimeLimitError extends Error {
  constructor(ms: number) {
    super(`exact DP exceeded its ${ms} ms budget; use Monte Carlo for this configuration`);
    this.name = 'DPTimeLimitError';
  }
}

export interface ExactSessionResult {
  reasonProbabilities: Partial<Record<TerminationReason, number>>;
  /** Exact distribution of the final bankroll. */
  finalDistribution: Map<number, number>;
  expectedFinalBankroll: number;
  expectedProfit: number;
  expectedWagered: number;
  expectedRounds: number;
  /**
   * E[Σ over rounds of E[round profit | stake]] — by optional stopping this equals expectedProfit exactly
   * for every strategy, bet mix and rounding rule (generalized identity).
   */
  expectedProfitViaRoundExpectations: number;
  /** P(profit > 0), P(profit < 0). */
  pProfitPositive: number;
  pProfitNegative: number;
  /** Total absorbed probability mass (≈ 1; deviation shows numerical error). */
  totalMass: number;
  maxLiveStates: number;
  /** Live states after each round — shows how the state space grows. */
  stateGrowth: number[];
  elapsedMs: number;
}

interface LiveState {
  bankroll: number;
  ls: number;
  ws: number;
  /** Peak bankroll (tracked only with a trailing stop). */
  peak: number;
  strat: string;
  p: number;
}

export interface ExactOptions {
  maxStates?: number;
  /** Wall-clock budget; exceeded → DPTimeLimitError. */
  maxMillis?: number;
  customStopRules?: StopRule[];
}

export function exactSession(cfg: SessionConfig | CompiledSession, opts: ExactOptions = {}): ExactSessionResult {
  const c = 'createStrategy' in cfg ? cfg : compileSession(cfg, opts.customStopRules);
  const conf = c.config;
  const maxStates = opts.maxStates ?? 250_000;
  const maxMillis = opts.maxMillis ?? Infinity;
  const started = Date.now();
  const stateGrowth: number[] = [];
  const trackStreaks = conf.stop.maxLosingStreak !== null || conf.stop.maxWinningStreak !== null;
  const trackPeak = !!conf.stop.trailingStop;
  const strategy = c.createStrategy();
  const probs = c.probabilities;
  const nOut = probs.length;

  const reasonP: Partial<Record<TerminationReason, number>> = {};
  const finalDist = new Map<number, number>();
  let expectedWagered = 0;
  let expectedRounds = 0;
  let viaRounds = 0;
  let maxLive = 0;
  const emCache = new Map<number, number>();

  const absorb = (reason: TerminationReason, bankroll: number, p: number): void => {
    reasonP[reason] = (reasonP[reason] ?? 0) + p;
    finalDist.set(bankroll, (finalDist.get(bankroll) ?? 0) + p);
  };

  strategy.reset();
  let live = new Map<string, LiveState>();
  const s0: LiveState = { bankroll: conf.initialBankroll, ls: 0, ws: 0, peak: conf.initialBankroll, strat: strategy.getState(), p: 1 };
  live.set(`${s0.bankroll}|0|0|${s0.peak}|${s0.strat}`, s0);

  const ctx: StrategyContext = {
    bankroll: 0,
    initialBankroll: conf.initialBankroll,
    available: 0,
    baseUnit: conf.baseUnit,
    chip: conf.table.chip,
    round: 0,
    targetBankroll: c.targetBankroll,
  };
  const st: SessionState = {
    round: 0,
    bankroll: 0,
    initialBankroll: conf.initialBankroll,
    floor: c.floor,
    stopLossLevel: c.stopLossLevel,
    peak: conf.initialBankroll,
    targetBankroll: c.targetBankroll,
    winStreak: 0,
    lossStreak: 0,
    strategyWantsStop: false,
  };

  for (let round = 0; live.size > 0; round++) {
    const next = new Map<string, LiveState>();
    for (const s of live.values()) {
      ctx.bankroll = s.bankroll;
      ctx.available = s.bankroll - c.floor;
      ctx.round = round;
      strategy.setState(s.strat);
      const res = resolveStake(c, strategy.nextStake(ctx), ctx.available);
      if (res.reason !== undefined) {
        absorb(res.reason, s.bankroll, s.p);
        continue;
      }
      const stake = res.stake;
      expectedWagered += s.p * (stake + c.sideTotal);
      expectedRounds += s.p;
      let em = emCache.get(stake);
      if (em === undefined) {
        em = expectedMainProfit(c, stake);
        emCache.set(stake, em);
      }
      viaRounds += s.p * (em + c.sideExpected);
      for (let oi = 0; oi < nOut; oi++) {
        const po = probs[oi]!;
        if (po === 0) continue;
        const p = s.p * po;
        const mainProfit = settleMain(c, stake, oi);
        const bankroll = s.bankroll + mainProfit + c.sideProfit[oi]!;
        let ls = s.ls;
        let ws = s.ws;
        strategy.setState(s.strat);
        ctx.bankroll = bankroll;
        ctx.available = bankroll - c.floor;
        const cls = c.mainClass[oi]!;
        if (cls === WIN) {
          ws++;
          ls = 0;
          strategy.onResult('win', stake, mainProfit, ctx);
        } else if (cls === LOSS) {
          ls++;
          ws = 0;
          strategy.onResult('loss', stake, mainProfit, ctx);
        } else if (conf.policies.push === 'reset') {
          strategy.reset();
        }
        st.round = round + 1;
        st.bankroll = bankroll;
        st.lossStreak = ls;
        st.winStreak = ws;
        const peak = Math.max(s.peak, bankroll);
        st.peak = peak;
        st.strategyWantsStop = strategy.wantsStop;
        const stop = firstTriggered(c.rules, st);
        if (stop !== null) {
          absorb(stop, bankroll, p);
          continue;
        }
        const strat = strategy.getState();
        const kls = trackStreaks ? ls : 0;
        const kws = trackStreaks ? ws : 0;
        const kpk = trackPeak ? peak : 0;
        const key = `${bankroll}|${kls}|${kws}|${kpk}|${strat}`;
        const e = next.get(key);
        if (e) e.p += p;
        else next.set(key, { bankroll, ls: kls, ws: kws, peak: kpk, strat, p });
      }
    }
    if (next.size > maxStates) throw new DPStateLimitError(maxStates);
    if (Date.now() - started > maxMillis) throw new DPTimeLimitError(maxMillis);
    stateGrowth.push(next.size);
    if (next.size > maxLive) maxLive = next.size;
    live = next;
  }

  let ef = 0;
  let total = 0;
  let pos = 0;
  let neg = 0;
  for (const [b, p] of finalDist) {
    ef += b * p;
    total += p;
    if (b > conf.initialBankroll) pos += p;
    else if (b < conf.initialBankroll) neg += p;
  }
  return {
    reasonProbabilities: reasonP,
    finalDistribution: finalDist,
    expectedFinalBankroll: ef,
    expectedProfit: ef - conf.initialBankroll,
    expectedWagered,
    expectedRounds,
    expectedProfitViaRoundExpectations: viaRounds,
    pProfitPositive: pos,
    pProfitNegative: neg,
    totalMass: total,
    maxLiveStates: maxLive,
    stateGrowth,
    elapsedMs: Date.now() - started,
  };
}

export type ExactAttempt =
  | { method: 'exact'; result: ExactSessionResult }
  | { method: 'monte-carlo'; reason: 'state-limit' | 'time-limit'; message: string };

/**
 * Try the exact DP within a state and time budget. When the state space is too large, report why so the
 * caller can fall back to Monte Carlo and label the results as estimates.
 */
export function tryExactSession(cfg: SessionConfig | CompiledSession, opts: ExactOptions = {}): ExactAttempt {
  try {
    return { method: 'exact', result: exactSession(cfg, { maxStates: 100_000, maxMillis: 1_500, ...opts }) };
  } catch (e) {
    if (e instanceof DPStateLimitError) return { method: 'monte-carlo', reason: 'state-limit', message: e.message };
    if (e instanceof DPTimeLimitError) return { method: 'monte-carlo', reason: 'time-limit', message: e.message };
    throw e;
  }
}
