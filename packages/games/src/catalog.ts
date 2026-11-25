/**
 * Game catalogue — every game in the ODDSCOPE plan is tracked here so nothing is silently dropped.
 * `status` says what exists now; later phases add engines without changing the RoundModel interface.
 */
import type { LocalizedText, SourceRef } from '@oddscope/shared';

export type EngineKind =
  /** Cards dealt by fixed rules, solved by exact enumeration. */
  | 'card-combinatorial'
  /** Fixed outcome probabilities defined directly (wheel, dice). */
  | 'fixed-probability'
  /** Outcome depends on player decisions; distribution precomputed for a fixed decision strategy. */
  | 'player-decision'
  /** Random multipliers; the multiplier distribution is required — a published RTP alone is not enough. */
  | 'random-multiplier';

export interface GameCatalogEntry {
  gameId: string;
  name: LocalizedText;
  engine: EngineKind;
  status: 'implemented' | 'interface-only' | 'planned';
  plannedPhase?: number;
  /** Model preset keys (see MODEL_PRESETS) for implemented games. */
  presets?: string[];
  note?: string;
}

export const GAME_CATALOG: readonly GameCatalogEntry[] = [
  { gameId: 'baccarat', name: { ko: '바카라', en: 'Baccarat' }, engine: 'card-combinatorial', status: 'implemented', presets: ['baccarat-standard', 'baccarat-no-commission', 'baccarat-either-pair'] },
  { gameId: 'roulette', name: { ko: '룰렛', en: 'Roulette' }, engine: 'fixed-probability', status: 'implemented', presets: ['roulette-european', 'roulette-american', 'roulette-la-partage', 'roulette-en-prison'] },
  { gameId: 'sic-bo', name: { ko: '식보', en: 'Sic Bo' }, engine: 'fixed-probability', status: 'implemented', presets: ['sicbo-macau', 'sicbo-atlantic-city'] },
  { gameId: 'dragon-tiger', name: { ko: '드래곤 타이거', en: 'Dragon Tiger' }, engine: 'card-combinatorial', status: 'implemented', presets: ['dragontiger-sa', 'dragontiger-deltin', 'dragontiger-pragmatic'] },
  { gameId: 'fan-tan', name: { ko: '판탄', en: 'Fan-Tan' }, engine: 'fixed-probability', status: 'implemented', presets: ['fantan-classic'] },
  { gameId: 'bac-bo', name: { ko: '박보', en: 'Bac Bo' }, engine: 'fixed-probability', status: 'implemented', presets: ['bacbo-evolution'], note: 'pay table: conflicting sources' },
  { gameId: 'andar-bahar', name: { ko: '안다르 바하르', en: 'Andar Bahar' }, engine: 'card-combinatorial', status: 'implemented', presets: ['andarbahar-classic'] },
  { gameId: 'blackjack', name: { ko: '블랙잭', en: 'Blackjack' }, engine: 'player-decision', status: 'interface-only', plannedPhase: 4 },
  { gameId: 'casino-holdem', name: { ko: '카지노 홀덤', en: "Casino Hold'em" }, engine: 'player-decision', status: 'interface-only', plannedPhase: 4 },
  { gameId: 'teen-patti', name: { ko: '틴 패티', en: 'Teen Patti' }, engine: 'player-decision', status: 'interface-only', plannedPhase: 4 },
  { gameId: 'lightning-roulette', name: { ko: '라이트닝 룰렛', en: 'Lightning Roulette' }, engine: 'random-multiplier', status: 'interface-only', plannedPhase: 4 },
  { gameId: 'crazy-time', name: { ko: '크레이지 타임', en: 'Crazy Time' }, engine: 'random-multiplier', status: 'interface-only', plannedPhase: 4 },
  { gameId: 'dream-catcher', name: { ko: '드림 캐처', en: 'Dream Catcher' }, engine: 'random-multiplier', status: 'planned', plannedPhase: 4 },
  { gameId: 'monopoly-live', name: { ko: '모노폴리 라이브', en: 'Monopoly Live' }, engine: 'random-multiplier', status: 'interface-only', plannedPhase: 4 },
];

// ------------------------------------------------------------------------------------------------
// Interfaces for games whose round distribution is NOT determined by a fixed pay table.
// They describe the data a future engine needs before a RoundModel can be produced.
// A published RTP alone is never enough: it fixes the mean, not the distribution (variance, tails).
// ------------------------------------------------------------------------------------------------

/** Player-decision games: the outcome distribution depends on the decision strategy. */
export interface PlayerDecisionGameSpec {
  kind: 'player-decision';
  gameId: string;
  /** Full rule set (dealer rules, deck count, doubling/splitting, ante/call, bonus pay tables …). */
  rules: Record<string, string | number | boolean>;
  /** Decision policy the distribution is computed for (e.g. a basic-strategy table id). */
  decisionPolicy: string;
  /** Method that produces the net-payout distribution for that policy. */
  method: 'combinatorial-enumeration' | 'published-distribution';
  sources: SourceRef[];
}

/** Random-multiplier games: needs the multiplier distribution per segment, not just the RTP. */
export interface RandomMultiplierGameSpec {
  kind: 'random-multiplier';
  gameId: string;
  /** Base segments/outcomes and their probabilities (e.g. wheel segments). */
  segments: { id: string; probability: number | null; basePays: number }[];
  /** Distribution of multipliers (value → probability). null = not published → no exact model possible. */
  multiplierDistribution: { value: number; probability: number }[] | null;
  /** Provider-published RTP, used only as a consistency check. */
  publishedRtp: number | null;
  sources: SourceRef[];
}

export type ComplexGameSpec = PlayerDecisionGameSpec | RandomMultiplierGameSpec;

/** What is missing before a RoundModel can be built; an empty list means the spec is complete. */
export function missingForModel(spec: ComplexGameSpec): string[] {
  const m: string[] = [];
  if (spec.sources.length === 0) m.push('sources');
  if (spec.kind === 'player-decision') {
    if (!spec.decisionPolicy) m.push('decisionPolicy');
    if (Object.keys(spec.rules).length === 0) m.push('rules');
  } else {
    if (spec.segments.length === 0) m.push('segments');
    if (spec.segments.some((s) => s.probability === null)) m.push('segment probabilities');
    if (spec.multiplierDistribution === null) m.push('multiplier distribution (RTP alone does not determine variance or tails)');
  }
  return m;
}
