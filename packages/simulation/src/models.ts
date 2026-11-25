/**
 * Serializable model references. A RoundModel contains BigInt rationals, which do not survive
 * postMessage/JSON reliably, so configs sent to workers or saved to IndexedDB refer to a model by spec
 * and the receiver rebuilds it.
 */
import { buildModel, createBaccaratModel, type ModelSpec } from '@oddscope/games';
import { DEFAULT_POLICIES, type SessionConfig } from './types';

export { buildModel, type ModelSpec };

export type SerializableSessionConfig = Omit<SessionConfig, 'model'> & { model: ModelSpec };

export function materializeConfig(s: SerializableSessionConfig): SessionConfig {
  return { ...s, model: buildModel(s.model) };
}

/** Reasonable defaults for examples and tests: 8-deck baccarat, banker bet, flat 1,000 on 100,000. */
export function defineSession(overrides: Partial<SessionConfig> = {}): SessionConfig {
  return {
    model: createBaccaratModel(),
    betId: 'banker',
    sideWagers: [],
    initialBankroll: 100_000,
    baseUnit: 1_000,
    strategy: { id: 'flat' },
    stop: {
      targetProfit: null,
      stopLoss: null,
      maxRounds: 100,
      maxLosingStreak: null,
      maxWinningStreak: null,
      time: null,
      ...overrides.stop,
    },
    table: { minBet: 1_000, maxBet: null, chip: 1_000, ...overrides.table },
    policies: { ...DEFAULT_POLICIES, ...overrides.policies },
    ...Object.fromEntries(
      Object.entries(overrides).filter(([k, v]) => v !== undefined && !['stop', 'table', 'policies'].includes(k)),
    ),
  } as SessionConfig;
}
