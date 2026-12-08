/**
 * Exact session distribution by dynamic programming over the full session state.
 *
 * State = (bankroll, loss streak, win streak, strategy state). The DP uses exactly the same stake
 * resolution, payout settlement, push policy and stop rules as the simulator; only the randomness is
 * replaced by exact probability propagation. It is therefore an independent check of the sampling,
 * estimation and aggregation code, and an exact engine for configurations with a manageable state space.
 */
import { addMoney, type TerminationReason } from '@oddscope/shared';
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

interface OutcomeGroup {
  /** Representative outcome index (all members settle identically). */
  index: number;
  p: number;
  side: number;
  cls: number;
}

/** Merge outcomes with identical main payout, side profit and class. Exact. */
export function groupOutcomes(c: CompiledSession, merge = true): OutcomeGroup[] {
  const byKey = new Map<string, OutcomeGroup>();
  const probs = c.probabilities;
  for (let oi = 0; oi < probs.length; oi++) {
    const po = probs[oi]!;
    if (po === 0) continue;
    const pay = c.mainPayouts[oi]!;
    const key = merge ? `${pay.num}/${pay.den}|${c.sideProfit[oi]}|${c.mainClass[oi]}` : String(oi);
    const g = byKey.get(key);
    if (g) g.p += po;
    else byKey.set(key, { index: oi, p: po, side: c.sideProfit[oi]!, cls: c.mainClass[oi]! });
  }
  return [...byKey.values()];
}

export interface ExactOptions {
  maxStates?: number;
  /** Wall-clock budget; exceeded → DPTimeLimitError. */
  maxMillis?: number;
  customStopRules?: StopRule[];
  /**
   * State-space compression (default true): merge strategy states by `stateKey()` and merge outcomes that settle
   * identically. `false` reproduces the PHASE 2 behaviour (full `getState()` keys, one transition per outcome);
   * it exists for benchmarks and for tests that prove both give the same distribution.
   */
  compress?: boolean;
}

const FINITE_SHOE_DP = '유한 슈: 상태 공간이 남은 카드 구성 전체라 정확 DP 불가';

export function exactSession(cfg: SessionConfig | CompiledSession, opts: ExactOptions = {}): ExactSessionResult {
  if (('createStrategy' in cfg ? cfg.config : cfg).model.sequenceModel === 'finite-shoe') throw new Error(FINITE_SHOE_DP);
  const c = 'createStrategy' in cfg ? cfg : compileSession(cfg, opts.customStopRules);
  const conf = c.config;
  const maxStates = opts.maxStates ?? 250_000;
  const maxMillis = opts.maxMillis ?? Infinity;
  const started = Date.now();
  const stateGrowth: number[] = [];
  const trackStreaks = conf.stop.maxLosingStreak !== null || conf.stop.maxWinningStreak !== null;
  const trackPeak = !!conf.stop.trailingStop;
  const strategy = c.createStrategy();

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
  const compress = opts.compress ?? true;
  const keyOf = (): string => (compress && strategy.stateKey ? strategy.stateKey() : strategy.getState());

  // Outcomes that settle identically (same main payout, same side profit, same win/loss/push class) lead to the
  // same next state, so they are merged into one transition with the summed probability. Baccarat banker:
  // BANKER and BANKER_SIX (both 19/20) → one transition. This is exact: no probability is approximated.
  const groups = groupOutcomes(c, compress);

  // Live states are grouped by (strategy key, streaks, peak); inside a group they are keyed by bankroll, a
  // number, which avoids building a string key for every transition.
  interface Group {
    strat: string;
    ls: number;
    ws: number;
    peak: number;
    bank: Map<number, number>;
  }
  let live = new Map<string, Group>();
  let liveCount = 1;
  live.set(`0|0|0|${keyOf()}`, { strat: strategy.getState(), ls: 0, ws: 0, peak: trackPeak ? conf.initialBankroll : 0, bank: new Map([[conf.initialBankroll, 1]]) });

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

  for (let round = 0; liveCount > 0; round++) {
    const next = new Map<string, Group>();
    let nextCount = 0;
    for (const g of live.values()) {
      for (const [bankrollNow, sp] of g.bank) {
        ctx.bankroll = bankrollNow;
        ctx.available = bankrollNow - c.floor;
        ctx.round = round;
        strategy.setState(g.strat);
        const res = resolveStake(c, strategy.nextStake(ctx), ctx.available);
        if (res.reason !== undefined) {
          absorb(res.reason, bankrollNow, sp);
          continue;
        }
        const stake = res.stake;
        expectedWagered += sp * (stake + c.sideTotal);
        expectedRounds += sp;
        let em = emCache.get(stake);
        if (em === undefined) {
          em = expectedMainProfit(c, stake);
          emCache.set(stake, em);
        }
        viaRounds += sp * (em + c.sideExpected);
        for (const og of groups) {
          const p = sp * og.p;
          const mainProfit = settleMain(c, stake, og.index);
          const bankroll = addMoney(bankrollNow, addMoney(mainProfit, og.side));
          let ls = g.ls;
          let ws = g.ws;
          strategy.setState(g.strat);
          ctx.bankroll = bankroll;
          ctx.available = bankroll - c.floor;
          if (og.cls === WIN) {
            ws++;
            ls = 0;
            strategy.onResult('win', stake, mainProfit, ctx);
          } else if (og.cls === LOSS) {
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
          const peak = Math.max(trackPeak ? g.peak : bankrollNow, bankroll);
          st.peak = trackPeak ? peak : Math.max(conf.initialBankroll, bankroll);
          st.strategyWantsStop = strategy.wantsStop;
          const stop = firstTriggered(c.rules, st);
          if (stop !== null) {
            absorb(stop, bankroll, p);
            continue;
          }
          const kls = trackStreaks ? ls : 0;
          const kws = trackStreaks ? ws : 0;
          const kpk = trackPeak ? peak : 0;
          const gkey = `${kls}|${kws}|${kpk}|${keyOf()}`;
          let ng = next.get(gkey);
          if (!ng) {
            ng = { strat: strategy.getState(), ls: kls, ws: kws, peak: kpk, bank: new Map() };
            next.set(gkey, ng);
          }
          const prev = ng.bank.get(bankroll);
          if (prev === undefined) {
            ng.bank.set(bankroll, p);
            nextCount++;
          } else ng.bank.set(bankroll, prev + p);
        }
      }
    }
    if (nextCount > maxStates) throw new DPStateLimitError(maxStates);
    if (Date.now() - started > maxMillis) throw new DPTimeLimitError(maxMillis);
    stateGrowth.push(nextCount);
    if (nextCount > maxLive) maxLive = nextCount;
    live = next;
    liveCount = nextCount;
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
  | { method: 'monte-carlo'; reason: 'state-limit' | 'time-limit' | 'finite-shoe'; message: string };

/**
 * Try the exact DP within a state and time budget. When the state space is too large, report why so the
 * caller can fall back to Monte Carlo and label the results as estimates.
 */
export function tryExactSession(cfg: SessionConfig | CompiledSession, opts: ExactOptions = {}): ExactAttempt {
  if (('createStrategy' in cfg ? cfg.config : cfg).model.sequenceModel === 'finite-shoe') {
    return { method: 'monte-carlo', reason: 'finite-shoe', message: FINITE_SHOE_DP };
  }
  try {
    return { method: 'exact', result: exactSession(cfg, { maxStates: 100_000, maxMillis: 1_500, ...opts }) };
  } catch (e) {
    if (e instanceof DPStateLimitError) return { method: 'monte-carlo', reason: 'state-limit', message: e.message };
    if (e instanceof DPTimeLimitError) return { method: 'monte-carlo', reason: 'time-limit', message: e.message };
    throw e;
  }
}
