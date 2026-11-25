/**
 * Bankroll-proportional sizing: fixed fraction, Kelly / fractional Kelly, and bold play (reference).
 * These depend only on the current bankroll, so they have no internal state.
 */
import { StatefulStrategy, type BetFacts, type StrategyContext } from './types';

type NoState = Record<string, never>;

export interface FixedFractionParams {
  /** Fraction of the current bankroll staked each round (0 < f ≤ 1). */
  fraction: number;
}

export const FIXED_FRACTION_DEFAULTS: FixedFractionParams = { fraction: 0.02 };

export class FixedFractionStrategy extends StatefulStrategy<NoState> {
  constructor(
    id: string,
    private readonly p: FixedFractionParams,
  ) {
    super(id, () => ({}));
    if (!(p.fraction > 0 && p.fraction <= 1)) throw new Error('fraction must be in (0, 1]');
  }
  nextStake(ctx: StrategyContext): number {
    return ctx.bankroll * this.p.fraction;
  }
  onResult(): void {}
}

/**
 * Kelly fraction for a binary bet that pays b:1 and loses the stake, with pushes ignored
 * (a push leaves wealth unchanged, so it does not change the optimum):
 *     f* = (b·p − q) / b,   p = P(win | resolved), q = P(loss | resolved).
 * If f* ≤ 0 (every casino bet, because EV < 0) the optimal stake is 0: do not bet.
 */
export function kellyFraction(bet: BetFacts): number {
  if (!bet.isBinary || bet.winPayout === null) {
    throw new Error('Kelly is implemented for binary bets (single win payout, full-stake loss)');
  }
  const resolved = bet.pWin + bet.pLoss;
  if (!(resolved > 0)) return 0;
  const p = bet.pWin / resolved;
  const q = bet.pLoss / resolved;
  const b = bet.winPayout;
  return (b * p - q) / b;
}

export interface KellyParams {
  /** 1 = full Kelly; 0.5 = half Kelly, … */
  multiplier: number;
}

export const KELLY_DEFAULTS: KellyParams = { multiplier: 1 };

export class KellyStrategy extends StatefulStrategy<NoState> {
  readonly fullKellyFraction: number;
  constructor(
    id: string,
    private readonly p: KellyParams,
    bet: BetFacts,
  ) {
    super(id, () => ({}));
    if (!(p.multiplier > 0 && p.multiplier <= 1)) throw new Error('Kelly multiplier must be in (0, 1]');
    this.fullKellyFraction = kellyFraction(bet);
  }
  /** Fraction actually used: max(0, multiplier × f*). */
  get fraction(): number {
    return Math.max(0, this.p.multiplier * this.fullKellyFraction);
  }
  nextStake(ctx: StrategyContext): number {
    const f = this.fraction;
    return f > 0 ? ctx.bankroll * f : 0;
  }
  onResult(): void {}
}

/**
 * Bold play (Dubins & Savage): stake the smaller of everything available and the amount that reaches the
 * target exactly on a win. For a subfair even-money game it maximises the probability of reaching the
 * target (under the theorem's conditions: any stake size allowed, no table limit). Used as a reference
 * line for "how high can the target probability possibly be", never as a recommendation.
 */
export class BoldPlayStrategy extends StatefulStrategy<NoState> {
  constructor(
    id: string,
    private readonly winPayout: number,
  ) {
    super(id, () => ({}));
    if (!(winPayout > 0)) throw new Error('bold play needs a positive win payout');
  }
  nextStake(ctx: StrategyContext): number {
    if (ctx.targetBankroll === null) return 0;
    const needed = Math.max(0, ctx.targetBankroll - ctx.bankroll);
    const toReach = Math.ceil(needed / this.winPayout / ctx.chip) * ctx.chip;
    return Math.min(ctx.available, toReach);
  }
  onResult(): void {}
}
