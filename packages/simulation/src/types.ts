import type { RoundModel, Wager } from '@oddscope/games';
import type { RoundingMode, TerminationReason, TimeModel } from '@oddscope/shared';

export interface StopRuleConfig {
  /** Stop when profit ≥ targetProfit (minor units). */
  targetProfit: number | null;
  /**
   * Maximum allowed loss (minor units). The engine reserves it as a floor: no stake may push the bankroll
   * below initial − stopLoss, so the realised loss never exceeds this amount.
   */
  stopLoss: number | null;
  /**
   * How the stop-loss is enforced (default 'reserve'):
   *  - 'reserve':     the loss limit is a floor. Stakes are resolved against bankroll − floor, so a stake that
   *                   would cross the floor is reduced (policy 'bet-remaining') or ends the session before the
   *                   bet (policy 'stop'). The realised loss never exceeds stopLoss.
   *  - 'after-round': stakes may use the whole bankroll; the stop-loss is checked after each round, so the
   *                   realised loss can overshoot stopLoss by up to one stake.
   */
  stopLossMode?: 'reserve' | 'after-round';
  /**
   * Trailing stop: once the session's peak profit reaches `activateAt`, stop as soon as the bankroll falls
   * `giveBack` or more below its peak. Both in minor units.
   */
  trailingStop?: { activateAt: number; giveBack: number } | null;
  /** Hard cap on rounds — mandatory so every session terminates. */
  maxRounds: number;
  maxLosingStreak: number | null;
  maxWinningStreak: number | null;
  /** Optional time limit, converted to rounds with an explicit rounds-per-hour assumption. */
  time: TimeModel | null;
}

export interface TableConstraints {
  minBet: number;
  maxBet: number | null;
  /** Smallest chip; every stake is a multiple of it. */
  chip: number;
}

export interface SessionPolicies {
  /** Required stake larger than the available funds: stop, or bet what remains (rounded down to a chip). */
  insufficientFunds: 'stop' | 'bet-remaining';
  /** Required stake above the table maximum: stop, or cap the stake at the maximum. */
  tableMax: 'stop' | 'cap';
  /** Desired stake below the table minimum: raise it to the minimum, or stop. */
  tableMin: 'raise' | 'stop';
  /** On a push: keep the strategy state ('hold'), or reset the strategy ('reset'). Streaks are unchanged. */
  push: 'hold' | 'reset';
  /** How a desired stake is rounded to the chip size. */
  stakeRounding: RoundingMode;
}

export interface StrategySpec {
  id: string;
  params?: Record<string, unknown>;
}

export interface SessionConfig {
  model: RoundModel;
  /** The bet the strategy sizes. Its result (win/loss/push) drives the strategy. */
  betId: string;
  /** Fixed extra bets placed every round on the same outcome (multi-bet rounds). */
  sideWagers: Wager[];
  initialBankroll: number;
  /** One "unit" for unit-based strategies (minor units). */
  baseUnit: number;
  strategy: StrategySpec;
  stop: StopRuleConfig;
  table: TableConstraints;
  policies: SessionPolicies;
}

export const DEFAULT_POLICIES: SessionPolicies = {
  insufficientFunds: 'stop',
  tableMax: 'stop',
  tableMin: 'raise',
  push: 'hold',
  stakeRounding: 'floor',
};

export interface SessionResult {
  finalBankroll: number;
  profit: number;
  rounds: number;
  /** Sum of all stakes (main + side bets). */
  wagered: number;
  /** Largest peak-to-trough fall of the bankroll during the session (minor units). */
  maxDrawdown: number;
  reason: TerminationReason;
  longestLosingStreak: number;
  longestWinningStreak: number;
  wins: number;
  losses: number;
  pushes: number;
  /**
   * Σ over rounds of E[profit of that round's wagers | stakes], including rounding effects.
   * For IID rounds, E[profit − expectedProfitSum] = 0 (optional stopping).
   * For finite shoes this is a fresh-shoe reference at the actual stakes, without the IID identity.
   */
  expectedProfitSum: number;
}

/** Observer of every round (sample paths, step replay). */
export interface RoundRecorder {
  onRound(round: number, bankroll: number, stake: number, outcomeIndex: number, profit: number): void;
}
