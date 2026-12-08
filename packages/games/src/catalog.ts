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
  { gameId: 'blackjack', name: { ko: '블랙잭', en: 'Blackjack' }, engine: 'player-decision', status: 'implemented', presets: ['blackjack-assumed-s17'] },
  { gameId: 'casino-holdem', name: { ko: '카지노 홀덤', en: "Casino Hold'em" }, engine: 'player-decision', status: 'interface-only', plannedPhase: 4 },
  { gameId: 'teen-patti', name: { ko: '틴 패티', en: 'Teen Patti' }, engine: 'player-decision', status: 'interface-only', plannedPhase: 4 },
  { gameId: 'lightning-roulette', name: { ko: '라이트닝 룰렛', en: 'Lightning Roulette' }, engine: 'random-multiplier', status: 'interface-only', plannedPhase: 4 },
  { gameId: 'crazy-time', name: { ko: '크레이지 타임', en: 'Crazy Time' }, engine: 'random-multiplier', status: 'interface-only', plannedPhase: 4 },
  { gameId: 'dream-catcher', name: { ko: '드림 캐처', en: 'Dream Catcher' }, engine: 'random-multiplier', status: 'planned', plannedPhase: 4 },
  { gameId: 'monopoly-live', name: { ko: '모노폴리 라이브', en: 'Monopoly Live' }, engine: 'random-multiplier', status: 'interface-only', plannedPhase: 4 },
];

export interface DeferredGame {
  id: string;
  name: LocalizedText;
  reason: LocalizedText;
  requiredData: LocalizedText;
}

const missingMultipliers = {
  reason: { ko: '배수 분포가 없습니다. 공개 RTP로 알 수 있는 값은 평균뿐입니다.', en: 'The multiplier distribution is missing. Published RTP only supports the mean.' },
  requiredData: { ko: '베팅 결과별 배수와 보너스 확률 및 적용 규칙.', en: 'Multiplier and bonus probabilities by outcome, with the rules for applying them.' },
} satisfies Pick<DeferredGame, 'reason' | 'requiredData'>;

const missingBonusPaytable = {
  reason: { ko: '해당 모델에 적용되는 공식 전체 배당표가 없습니다.', en: 'The full official pay table for the modeled rules is missing.' },
  requiredData: { ko: 'Evolution의 결과별 배당과 베팅 적용 규칙.', en: 'Evolution payouts by outcome and rules for when the wager applies.' },
} satisfies Pick<DeferredGame, 'reason' | 'requiredData'>;

export const DEFERRED_GAMES: readonly DeferredGame[] = [
  {
    id: 'casino-holdem', name: { ko: '카지노 홀덤', en: "Casino Hold'em" },
    reason: { ko: 'Evolution의 족보별 배당표가 없습니다.', en: 'The Evolution hand-by-hand pay table is missing.' },
    requiredData: { ko: 'Evolution의 전체 족보별 배당표와 딜러 자격·정산 규칙.', en: 'The full Evolution hand pay table, dealer qualification and settlement rules.' },
  },
  {
    id: 'texas-holdem-bonus', name: { ko: '텍사스 홀덤 보너스 포커', en: "Texas Hold'em Bonus Poker" },
    reason: { ko: '레지스트리 레코드와 배당표가 없습니다.', en: 'The registry record and pay table are missing.' },
    requiredData: { ko: '공식 게임 규칙, 단계별 베팅·정산 규칙과 보너스 배당표.', en: 'Official game rules, betting and settlement by stage, and the bonus pay table.' },
  },
  {
    id: 'teen-patti', name: { ko: '틴 패티', en: 'Teen Patti' },
    reason: { ko: 'Evolution 공식 배당표와 딜러 자격 조건이 없습니다.', en: 'The official Evolution pay table and dealer qualification are missing.' },
    requiredData: { ko: '딜러 자격 조건과 베팅별 공식 배당 및 정산표.', en: 'Dealer qualification and official payouts and settlement by wager.' },
  },
  {
    id: 'dream-catcher', name: { ko: '드림 캐처', en: 'Dream Catcher' },
    reason: { ko: '숫자별 칸 수는 화면 재구성이며 레지스트리에 Evolution 공식 베팅별 RTP가 없습니다.', en: 'The numbered segments were reconstructed from footage, and the registry lacks Evolution RTP by wager.' },
    requiredData: { ko: '공식 베팅별 RTP로 재구성 칸 수를 대조하거나 공식 숫자별 칸 수와 배수 적용 세칙을 확인해야 합니다.', en: 'Official RTP by wager to check the reconstructed wheel, or official segment counts and detailed multiplier rules.' },
  },
  { id: 'crazy-time', name: { ko: '크레이지 타임', en: 'Crazy Time' }, ...missingMultipliers },
  { id: 'monopoly-live', name: { ko: '모노폴리 라이브', en: 'MONOPOLY Live' }, ...missingMultipliers },
  { id: 'monopoly-big-baller', name: { ko: '모노폴리 빅 볼러', en: 'MONOPOLY Big Baller' }, ...missingMultipliers },
  { id: 'roulette-lightning', name: { ko: '라이트닝 룰렛', en: 'Lightning Roulette' }, ...missingMultipliers },
  { id: 'roulette-xxxtreme-lightning', name: { ko: '익스트림 라이트닝 룰렛', en: 'XXXTreme Lightning Roulette' }, ...missingMultipliers },
  { id: 'baccarat-lightning', name: { ko: '라이트닝 바카라', en: 'Lightning Baccarat' }, ...missingMultipliers },
  { id: 'baccarat-xxxtreme-lightning', name: { ko: '익스트림 라이트닝 바카라', en: 'XXXTreme Lightning Baccarat' }, ...missingMultipliers },
  { id: 'blackjack-lightning', name: { ko: '라이트닝 블랙잭', en: 'Lightning Blackjack' }, ...missingMultipliers },
  { id: 'bac-bo-lightning', name: { ko: '라이트닝 박보', en: 'Lightning Bac Bo' }, ...missingMultipliers },
  { id: 'dragon-tiger-lightning', name: { ko: '라이트닝 드래곤 타이거', en: 'Lightning Dragon Tiger' }, ...missingMultipliers },
  { id: 'ice-fishing', name: { ko: '아이스 피싱', en: 'Ice Fishing' }, ...missingMultipliers },
  {
    id: 'cash-or-crash', name: { ko: '캐시 오어 크래시', en: 'Cash or Crash' },
    reason: { ko: '공식 배수 분포와 현금화 세칙이 확인되지 않았습니다.', en: 'The official multiplier distribution and cash-out rules are unconfirmed.' },
    requiredData: { ko: '공식 공 구성, 추첨 규칙, 전체 배수 사다리와 현금화·보호 정산.', en: 'Official ball counts, drawing rules, complete multiplier ladder, and cash-out and protection settlements.' },
  },
  { id: 'perfect-pairs', name: { ko: '퍼펙트 페어', en: 'Perfect Pairs' }, ...missingBonusPaytable },
  { id: 'dragon-bonus', name: { ko: '드래곤 보너스', en: 'Dragon Bonus' }, ...missingBonusPaytable },
  { id: 'player-bonus', name: { ko: '플레이어 보너스', en: 'Player Bonus' }, ...missingBonusPaytable },
  { id: 'banker-bonus', name: { ko: '뱅커 보너스', en: 'Banker Bonus' }, ...missingBonusPaytable },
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
