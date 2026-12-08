import type { LocalizedText } from '@oddscope/shared';

/** Result of the strategy's main bet in one round. Pushes are handled by the session's push policy. */
export type BetResult = 'win' | 'loss';

/** Read-only view of the session given to a strategy when it sizes the next bet. */
export interface StrategyContext {
  bankroll: number;
  initialBankroll: number;
  /** Bankroll above the stop-loss floor — the most that may be staked. */
  available: number;
  baseUnit: number;
  chip: number;
  round: number;
  /** Bankroll at which the target profit is reached (null when no target). */
  targetBankroll: number | null;
}

/**
 * A betting strategy is an independent state machine:
 *   nextStake(ctx) → desired stake;   onResult(result) → state transition.
 * The session applies table limits, chip rounding and funds checks afterwards; a strategy never needs to.
 */
export interface Strategy {
  readonly id: string;
  readonly warnings?: readonly string[];
  /** Desired stake in minor units before constraints. 0 means "do not bet" (e.g. Kelly with negative EV). */
  nextStake(ctx: StrategyContext): number;
  /** Update the state after the main bet was settled (never called for a push). */
  onResult(result: BetResult, stake: number, profit: number, ctx: StrategyContext): void;
  /** Return to the initial state. */
  reset(): void;
  /** True when the strategy's own stop rule fired (e.g. capped martingale configured to stop). */
  readonly wantsStop: boolean;
  /** Compact serialisation of the internal state (exact DP, step replay, tests). */
  getState(): string;
  setState(state: string): void;
  /**
   * Optional canonical key of the behaviour-relevant part of the state. Two states with the same key must
   * produce the same stakes, transitions and stop decisions from here on (bookkeeping counters such as
   * "completed cycles" are left out). The exact DP merges states by this key, which keeps the state space
   * small; replay and persistence keep using getState(). Defaults to getState().
   */
  stateKey?(): string;
}

/** Facts about the bet the strategy is applied to (from games.analyzeBet). */
export interface BetFacts {
  pWin: number;
  pLoss: number;
  pPush: number;
  /** Net payout per unit stake on a win when the bet is binary (single win payout, full loss). */
  winPayout: number | null;
  isBinary: boolean;
}

export interface StrategyEnv {
  baseUnit: number;
  bet: BetFacts;
  /** Effective maximum session duration, including any time limit. */
  maxRounds?: number;
  /** Lowest possible cumulative profit given the initial funds and any reserve. */
  minProfit?: number;
}

export type StrategyFamily =
  | 'fixed'
  | 'proportional'
  | 'negative-progression'
  | 'positive-progression'
  | 'generalized'
  | 'composite'
  | 'reference';

export interface StrategyRequirements {
  /** Needs a target profit (bold play). */
  target?: boolean;
  /** Needs a binary bet (single win payout, full-stake loss) — Kelly, bold play. */
  binaryBet?: boolean;
}

export interface StrategyDefinition<P extends object = object> {
  id: string;
  family: StrategyFamily;
  name: LocalizedText;
  summary: LocalizedText;
  defaults: P;
  requires?: StrategyRequirements;
  create(params: Partial<P> | undefined, env: StrategyEnv): Strategy;
}

/** Base class: state lives in one plain object so it can be serialised generically. */
export abstract class StatefulStrategy<S extends object> implements Strategy {
  protected s: S;
  constructor(
    readonly id: string,
    protected readonly initial: () => S,
  ) {
    this.s = initial();
  }
  abstract nextStake(ctx: StrategyContext): number;
  abstract onResult(result: BetResult, stake: number, profit: number, ctx: StrategyContext): void;
  get wantsStop(): boolean {
    return false;
  }
  reset(): void {
    this.s = this.initial();
  }
  getState(): string {
    return JSON.stringify(this.s);
  }
  setState(state: string): void {
    this.s = JSON.parse(state) as S;
  }
  stateKey(): string {
    return this.getState();
  }
}
