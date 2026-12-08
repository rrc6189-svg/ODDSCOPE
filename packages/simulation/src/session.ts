/**
 * One simulated session: the single-threaded reference engine. Everything else (batches, workers,
 * strategy comparison) is built from this function so there is exactly one definition of the game loop.
 */
import type { UniformSource } from '@oddscope/core';
import { addMoney, type TerminationReason } from '@oddscope/shared';
import type { StrategyContext } from '@oddscope/strategies';
import { LOSS, WIN, expectedMainProfit, resolveStake, settleMain, type CompiledSession } from './compile';
import { firstTriggered, type SessionState } from './stopRules';
import type { RoundRecorder, SessionResult } from './types';

export function runSession(c: CompiledSession, rng: UniformSource, recorder?: RoundRecorder): SessionResult {
  const cfg = c.config;
  const strategy = c.createStrategy();
  const dist = c.distribution;
  const sample = cfg.model.sequenceModel === 'finite-shoe'
    ? cfg.model.createOutcomeSampler!(rng)
    : () => dist.sampleIndex(rng);
  const expectedCache = new Map<number, number>();

  const ctx: StrategyContext = {
    bankroll: cfg.initialBankroll,
    initialBankroll: cfg.initialBankroll,
    available: cfg.initialBankroll - c.floor,
    baseUnit: cfg.baseUnit,
    chip: cfg.table.chip,
    round: 0,
    targetBankroll: c.targetBankroll,
  };
  const state: SessionState = {
    round: 0,
    bankroll: cfg.initialBankroll,
    initialBankroll: cfg.initialBankroll,
    floor: c.floor,
    stopLossLevel: c.stopLossLevel,
    peak: cfg.initialBankroll,
    targetBankroll: c.targetBankroll,
    winStreak: 0,
    lossStreak: 0,
    strategyWantsStop: false,
  };

  let bankroll = cfg.initialBankroll;
  let wagered = 0;
  let peak = bankroll;
  let maxDrawdown = 0;
  let longestLoss = 0;
  let longestWin = 0;
  let wins = 0;
  let losses = 0;
  let pushes = 0;
  let expectedProfitSum = 0;
  let reason: TerminationReason;

  while (true) {
    // ---- pre-bet ------------------------------------------------------------------------------
    ctx.bankroll = bankroll;
    ctx.available = bankroll - c.floor;
    ctx.round = state.round;
    const res = resolveStake(c, strategy.nextStake(ctx), ctx.available);
    if (res.reason !== undefined) {
      reason = res.reason;
      break;
    }
    const stake = res.stake;

    // ---- play the round ------------------------------------------------------------------------
    const oi = sample();
    const mainProfit = settleMain(c, stake, oi);
    const profit = addMoney(mainProfit, c.sideProfit[oi]!);
    let em = expectedCache.get(stake);
    if (em === undefined) {
      em = expectedMainProfit(c, stake);
      expectedCache.set(stake, em);
    }
    expectedProfitSum += em + c.sideExpected;
    bankroll = addMoney(bankroll, profit);
    wagered = addMoney(wagered, stake + c.sideTotal);
    state.round++;
    ctx.bankroll = bankroll;
    ctx.available = bankroll - c.floor;

    const cls = c.mainClass[oi]!;
    if (cls === WIN) {
      wins++;
      state.winStreak++;
      state.lossStreak = 0;
      if (state.winStreak > longestWin) longestWin = state.winStreak;
      strategy.onResult('win', stake, mainProfit, ctx);
    } else if (cls === LOSS) {
      losses++;
      state.lossStreak++;
      state.winStreak = 0;
      if (state.lossStreak > longestLoss) longestLoss = state.lossStreak;
      strategy.onResult('loss', stake, mainProfit, ctx);
    } else {
      pushes++;
      if (cfg.policies.push === 'reset') strategy.reset();
    }

    if (bankroll > peak) peak = bankroll;
    else if (peak - bankroll > maxDrawdown) maxDrawdown = peak - bankroll;

    recorder?.onRound(state.round, bankroll, stake, oi, profit);

    // ---- post-round stop rules -----------------------------------------------------------------
    state.bankroll = bankroll;
    state.peak = peak;
    state.strategyWantsStop = strategy.wantsStop;
    const stop = firstTriggered(c.rules, state);
    if (stop !== null) {
      reason = stop;
      break;
    }
  }

  return {
    finalBankroll: bankroll,
    profit: bankroll - cfg.initialBankroll,
    rounds: state.round,
    wagered,
    maxDrawdown,
    reason,
    longestLosingStreak: longestLoss,
    longestWinningStreak: longestWin,
    wins,
    losses,
    pushes,
    expectedProfitSum,
  };
}
