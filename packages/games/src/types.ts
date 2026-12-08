import type { Rational, UniformSource } from '@oddscope/core';
import type { DataConfidence, LocalizedText, RoundingMode, SourceRef } from '@oddscope/shared';

/**
 * Net profit per unit stake as an exact ratio num/den.
 *   win at even money → {num: 1, den: 1}; banker win with 5% commission → {num: 19, den: 20};
 *   push → {num: 0, den: 1}; full loss → {num: -1, den: 1}; half loss → {num: -1, den: 2}.
 */
export interface Payout {
  num: number;
  den: number;
}

export type OutcomeClass = 'win' | 'loss' | 'push';

export interface OutcomeDef<O extends string = string> {
  id: O;
  label: LocalizedText;
  /** Probability as a double (derived from `exact` when available). */
  probability: number;
  /** Exact probability when the game was solved exactly. */
  exact?: Rational;
}

export interface BetDef<O extends string = string> {
  id: string;
  name: LocalizedText;
  /** Bet group for display (e.g. "main", "side", "inside", "outside", "totals"). */
  group?: string;
  /** Plain-language description of when the bet wins, pushes and loses. */
  description?: LocalizedText;
  /** Commission taken from wins, as a fraction (0.05 = 5%) — informational; the payout already includes it. */
  commission?: number;
  /** Reserve this many initial stakes to cover a round's possible losses. Defaults to 1. */
  maxLossMultiple?: number;
  /** Net payout per unit stake for every outcome of the round. */
  payouts: Readonly<Record<O, Payout>>;
  /** Rounding applied to fractional settlements (commission on odd stakes). */
  rounding: RoundingMode;
  notes?: LocalizedText;
}

/**
 * The outcome space of one round of a game plus the payout functions of every bet on that round.
 *
 * Two layers: (1) round outcomes with probabilities, (2) bets as payout functions of the outcome. Several
 * bets placed on the same round are settled against the same sampled outcome, so their correlation is exact.
 */
export interface RoundModel<O extends string = string> {
  id: string;
  gameId: string;
  variant: string;
  name: LocalizedText;
  outcomes: readonly OutcomeDef<O>[];
  bets: readonly BetDef<O>[];
  /** The outcome table of a finite-shoe model describes the fresh, unburned shoe. */
  sequenceModel: 'iid-fixed-probability' | 'finite-shoe';
  /** Starts a private sequence for one simulated session. Returns outcome indices in this model. */
  createOutcomeSampler?: (rng: UniformSource) => () => number;
  assumptions: readonly LocalizedText[];
  sources: readonly SourceRef[];
  confidence: DataConfidence;
  /** Registry evidence is attached by buildModel for matching presets. */
  presetKey?: string;
  /** Game rules in plain language. */
  rules?: readonly LocalizedText[];
  /** Known limitations of the model (what it does not capture). */
  limitations?: readonly LocalizedText[];
  /** ISO date on which probabilities/pay tables were last checked against the sources. */
  verifiedOn?: string;
  /** How the pay table was verified. Probabilities and pay tables are tracked separately. */
  paytable?: PaytableVerification;
  /** Provider or rule set this variant represents (e.g. "Macau", "Pragmatic Play"). */
  provider?: string;
}

export interface PaytableVerification {
  /**
   * - rule-derived:        payouts follow directly from stated rules (e.g. roulette n-to-1)
   * - single-source:       one published source
   * - multi-source:        two or more independent sources agree
   * - conflicting-sources: sources (or one source internally) disagree — shown with a warning
   */
  status: 'rule-derived' | 'single-source' | 'multi-source' | 'conflicting-sources';
  note?: LocalizedText;
}

/** A bet placed on a round. */
export interface Wager {
  betId: string;
  stake: number;
}
