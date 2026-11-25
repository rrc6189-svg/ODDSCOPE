/**
 * Cross-checks used by the automated tests and by the PHASE verification report.
 */
import { createBaccaratModel } from '@oddscope/games';
import {
  defineSession,
  exactSession,
  simulate,
  type SessionConfig,
  type SimulationSummary,
} from '@oddscope/simulation';
import type { TerminationReason } from '@oddscope/shared';

export interface ProportionComparison {
  label: string;
  exact: number;
  estimate: number;
  lower: number;
  upper: number;
  /** (estimate − exact) / binomial SE at the exact value. */
  z: number;
  withinCI: boolean;
  pass: boolean;
}

export interface MeanComparison {
  label: string;
  exact: number;
  estimate: number;
  se: number;
  z: number;
  pass: boolean;
}

export const Z_TOLERANCE = 4.5;

export function compareProportion(label: string, exact: number, s: SimulationSummary, reason: TerminationReason): ProportionComparison {
  const e = s.reasons[reason];
  const n = s.meta.sessions;
  const se = Math.sqrt((exact * (1 - exact)) / n);
  // Probabilities of 0 or 1 that the DP reaches only up to floating-point error (e.g. 0.9999999999998).
  const z = Math.abs(e.p - exact) <= 1e-9 ? 0 : se > 0 ? (e.p - exact) / se : Infinity;
  return {
    label,
    exact,
    estimate: e.p,
    lower: e.lower,
    upper: e.upper,
    z,
    withinCI: e.lower <= exact && exact <= e.upper,
    pass: Math.abs(z) <= Z_TOLERANCE,
  };
}

export function compareMean(label: string, exact: number, estimate: number, se: number): MeanComparison {
  // A deterministic quantity (SE = 0) must match up to floating-point summation error.
  const closeEnough = Math.abs(estimate - exact) <= 1e-9 * Math.max(1, Math.abs(exact));
  const z = se > 0 ? (estimate - exact) / se : closeEnough ? 0 : Infinity;
  return { label, exact, estimate, se, z, pass: Math.abs(z) <= Z_TOLERANCE };
}

export interface StrategyCrossCheck {
  strategyId: string;
  sessions: number;
  proportions: ProportionComparison[];
  means: MeanComparison[];
  invariantZ: number;
  dpIdentityError: number;
  pass: boolean;
}

export function stopConfig(o: Partial<SessionConfig['stop']>): SessionConfig['stop'] {
  return { targetProfit: null, stopLoss: null, maxRounds: 100, maxLosingStreak: null, maxWinningStreak: null, time: null, ...o };
}

/** Standard cross-check scenario: banker bet, 20,000 bankroll, target +5,000, stop-loss 15,000, 25 rounds. */
export function standardScenario(strategy: SessionConfig['strategy']): SessionConfig {
  return defineSession({
    model: createBaccaratModel(),
    betId: 'banker',
    initialBankroll: 20_000,
    baseUnit: 1000,
    strategy,
    stop: stopConfig({ targetProfit: 5000, stopLoss: 15_000, maxRounds: 25 }),
    policies: { insufficientFunds: 'bet-remaining' } as SessionConfig['policies'],
  });
}

export function crossCheckStrategy(cfg: SessionConfig, sessions: number, seed: number): StrategyCrossCheck {
  const dp = exactSession(cfg);
  const s = simulate({ config: cfg, sessions, seed, collect: { bandSessions: 0, samplePaths: 0 } });
  const proportions = (Object.entries(dp.reasonProbabilities) as [TerminationReason, number][])
    .filter(([, p]) => p > 1e-12)
    .map(([r, p]) => compareProportion(r, p, s, r));
  const means = [
    compareMean('E[profit]', dp.expectedProfit, s.profit.mean, s.profit.se),
    compareMean('E[wagered]', dp.expectedWagered, s.wagered.mean, s.wagered.se),
    compareMean('E[rounds]', dp.expectedRounds, s.rounds.mean, s.rounds.se),
  ];
  const dpIdentityError = Math.abs(dp.expectedProfit - dp.expectedProfitViaRoundExpectations);
  return {
    strategyId: cfg.strategy.id,
    sessions: s.meta.sessions,
    proportions,
    means,
    invariantZ: s.invariant.z,
    dpIdentityError,
    pass:
      proportions.every((p) => p.pass) &&
      means.every((m) => m.pass) &&
      s.invariant.pass &&
      dpIdentityError < 1e-6 * Math.max(1, Math.abs(dp.expectedProfit)),
  };
}

export const P1_STRATEGIES: SessionConfig['strategy'][] = [
  { id: 'flat' },
  { id: 'fixed-fraction', params: { fraction: 0.1 } },
  { id: 'kelly' },
  { id: 'fractional-kelly' },
  { id: 'martingale' },
  { id: 'capped-martingale', params: { lossStreakCap: 3 } },
  { id: 'grand-martingale' },
  { id: 'dalembert' },
  { id: 'contra-dalembert' },
  { id: 'fibonacci' },
  { id: 'labouchere' },
  { id: 'reverse-labouchere' },
  { id: 'oscars-grind' },
  { id: 'reverse-martingale' },
  { id: 'paroli' },
  { id: 'progression', params: { onLoss: { kind: 'multiply', factor: 1.5 }, onWin: { kind: 'reset' } } },
  { id: 'bold-play' },
];
