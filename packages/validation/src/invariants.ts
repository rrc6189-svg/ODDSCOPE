/**
 * Per-round and per-session invariants checked against arbitrary configurations.
 */
import type { UniformSource } from '@oddscope/core';
import { roundsForTime } from '@oddscope/shared';
import { runSession, type CompiledSession, type SessionResult } from '@oddscope/simulation';

export interface InvariantViolation {
  rule: string;
  detail: string;
}

/** Run one session and return every violated invariant (empty = all good). */
export function checkSessionInvariants(c: CompiledSession, rng: UniformSource): { result: SessionResult; violations: InvariantViolation[] } {
  const cfg = c.config;
  const v: InvariantViolation[] = [];
  let prev = cfg.initialBankroll;
  let wagered = 0;
  let lastRound = 0;
  const fail = (rule: string, detail: string) => v.push({ rule, detail });

  const result = runSession(c, rng, {
    onRound(round, bankroll, stake, _oi, profit) {
      if (round !== lastRound + 1) fail('round-sequence', `round ${round} after ${lastRound}`);
      lastRound = round;
      if (!Number.isSafeInteger(stake) || !Number.isSafeInteger(bankroll)) fail('integer-money', `stake ${stake}, bankroll ${bankroll}`);
      if (stake % cfg.table.chip !== 0) fail('chip-multiple', `stake ${stake} not a multiple of ${cfg.table.chip}`);
      if (stake < cfg.table.minBet) fail('table-min', `stake ${stake} < min ${cfg.table.minBet}`);
      if (cfg.table.maxBet !== null && stake > cfg.table.maxBet) fail('table-max', `stake ${stake} > max ${cfg.table.maxBet}`);
      if (stake + c.sideTotal > prev - c.floor) fail('funds', `stake ${stake}+${c.sideTotal} > available ${prev - c.floor}`);
      if (bankroll < c.floor) fail('floor', `bankroll ${bankroll} below floor ${c.floor}`);
      if (bankroll - prev !== profit) fail('accounting', `Δbankroll ${bankroll - prev} ≠ profit ${profit}`);
      wagered += stake + c.sideTotal;
      prev = bankroll;
    },
  });

  const r = result;
  if (r.rounds !== lastRound) fail('rounds', `result.rounds ${r.rounds} ≠ recorded ${lastRound}`);
  if (r.rounds > cfg.stop.maxRounds) fail('max-rounds', `${r.rounds} > ${cfg.stop.maxRounds}`);
  if (r.finalBankroll !== prev) fail('final', 'final bankroll mismatch');
  if (r.profit !== r.finalBankroll - cfg.initialBankroll) fail('profit', 'profit ≠ final − initial');
  if (r.wagered !== wagered) fail('wagered', `${r.wagered} ≠ ${wagered}`);
  if (r.wins + r.losses + r.pushes !== r.rounds) fail('counts', 'wins+losses+pushes ≠ rounds');

  // Termination reason must be consistent with the final state.
  const target = c.targetBankroll;
  const timeLimit = cfg.stop.time ? roundsForTime(cfg.stop.time) : Infinity;
  switch (r.reason) {
    case 'TARGET_REACHED':
      if (target === null || r.finalBankroll < target) fail('reason', 'TARGET_REACHED without reaching target');
      break;
    case 'STOP_LOSS':
      if (cfg.stop.stopLoss === null || r.finalBankroll !== c.floor) fail('reason', 'STOP_LOSS not at the floor');
      break;
    case 'BANKRUPT':
      if (cfg.stop.stopLoss !== null || r.finalBankroll !== 0) fail('reason', 'BANKRUPT with money left or a stop-loss set');
      break;
    case 'MAX_ROUNDS':
      if (r.rounds !== cfg.stop.maxRounds) fail('reason', 'MAX_ROUNDS before the limit');
      break;
    case 'TIME_LIMIT':
      if (r.rounds !== timeLimit) fail('reason', 'TIME_LIMIT at the wrong round');
      break;
    case 'LOSING_STREAK_LIMIT':
      if (cfg.stop.maxLosingStreak === null || r.longestLosingStreak < cfg.stop.maxLosingStreak) fail('reason', 'losing streak limit not reached');
      break;
    case 'WINNING_STREAK_LIMIT':
      if (cfg.stop.maxWinningStreak === null || r.longestWinningStreak < cfg.stop.maxWinningStreak) fail('reason', 'winning streak limit not reached');
      break;
    case 'STRATEGY_STOP':
      break;
    case 'STRATEGY_DECLINED':
    case 'TABLE_LIMIT':
    case 'INSUFFICIENT_FUNDS':
      // Pre-bet reasons: no post-round rule may have been true after the last round.
      if (r.rounds >= Math.min(cfg.stop.maxRounds, timeLimit)) fail('reason', `${r.reason} after the round limit`);
      if (r.finalBankroll <= c.floor) fail('reason', `${r.reason} although the floor was reached`);
      if (target !== null && r.finalBankroll >= target) fail('reason', `${r.reason} although the target was reached`);
      break;
  }
  // Higher-priority reasons must win: reaching the floor always reports STOP_LOSS/BANKRUPT.
  if (r.finalBankroll <= c.floor && r.reason !== 'STOP_LOSS' && r.reason !== 'BANKRUPT') {
    fail('priority', `floor reached but reason is ${r.reason}`);
  }
  return { result, violations: v };
}
