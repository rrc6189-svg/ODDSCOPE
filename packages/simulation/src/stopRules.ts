/**
 * Stop rules: independent, replaceable predicates evaluated after every settled round.
 * When several are true at once, the one with the lowest priority value is reported
 * (see POST_ROUND_PRIORITY in @oddscope/shared).
 */
import { POST_ROUND_PRIORITY, roundsForTime, type TerminationReason } from '@oddscope/shared';
import type { StopRuleConfig } from './types';

/** Session state visible to stop rules. */
export interface SessionState {
  /** Rounds completed. */
  round: number;
  bankroll: number;
  initialBankroll: number;
  /** Bankroll level stakes may not cross (initial − stopLoss in 'reserve' mode, else 0). */
  floor: number;
  /** initial − stopLoss (null without a stop-loss). */
  stopLossLevel: number | null;
  /** Highest bankroll so far (trailing stop). */
  peak: number;
  targetBankroll: number | null;
  winStreak: number;
  lossStreak: number;
  strategyWantsStop: boolean;
}

export interface StopRule {
  readonly id: string;
  readonly reason: TerminationReason;
  readonly priority: number;
  check(state: SessionState): boolean;
}

function rule(id: string, reason: TerminationReason, check: (s: SessionState) => boolean): StopRule {
  return { id, reason, priority: POST_ROUND_PRIORITY[reason] ?? 100, check };
}

export function buildStopRules(cfg: StopRuleConfig, custom: readonly StopRule[] = []): StopRule[] {
  const rules: StopRule[] = [];
  if (cfg.stopLoss !== null && cfg.stopLossMode === 'after-round') {
    // Declared first so that hitting zero is reported as BANKRUPT even when the stop-loss is also crossed.
    rules.push(rule('bankrupt', 'BANKRUPT', (s) => s.bankroll <= 0));
    rules.push(rule('stop-loss', 'STOP_LOSS', (s) => s.stopLossLevel !== null && s.bankroll <= s.stopLossLevel));
  } else {
    rules.push(rule('floor', cfg.stopLoss !== null ? 'STOP_LOSS' : 'BANKRUPT', (s) => s.bankroll <= s.floor));
  }
  if (cfg.targetProfit !== null) {
    rules.push(rule('target', 'TARGET_REACHED', (s) => s.targetBankroll !== null && s.bankroll >= s.targetBankroll));
  }
  if (cfg.trailingStop) {
    const { activateAt, giveBack } = cfg.trailingStop;
    rules.push(
      rule('trailing', 'TRAILING_STOP', (s) => s.peak - s.initialBankroll >= activateAt && s.bankroll <= s.peak - giveBack),
    );
  }
  if (cfg.maxLosingStreak !== null) {
    const n = cfg.maxLosingStreak;
    rules.push(rule('losing-streak', 'LOSING_STREAK_LIMIT', (s) => s.lossStreak >= n));
  }
  if (cfg.maxWinningStreak !== null) {
    const n = cfg.maxWinningStreak;
    rules.push(rule('winning-streak', 'WINNING_STREAK_LIMIT', (s) => s.winStreak >= n));
  }
  rules.push(rule('strategy-stop', 'STRATEGY_STOP', (s) => s.strategyWantsStop));
  if (cfg.time !== null) {
    const limit = roundsForTime(cfg.time);
    rules.push(rule('time', 'TIME_LIMIT', (s) => s.round >= limit));
  }
  const max = cfg.maxRounds;
  rules.push(rule('max-rounds', 'MAX_ROUNDS', (s) => s.round >= max));
  rules.push(...custom);
  // Stable sort keeps declaration order among equal priorities.
  return rules.sort((a, b) => a.priority - b.priority);
}

export function firstTriggered(rules: readonly StopRule[], state: SessionState): TerminationReason | null {
  for (const r of rules) if (r.check(state)) return r.reason;
  return null;
}
