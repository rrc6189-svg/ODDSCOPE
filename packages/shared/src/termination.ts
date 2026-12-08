import type { LocalizedText } from './i18n';

/**
 * Why a simulated session ended. Every session ends with exactly one reason.
 *
 * Two families:
 *  - pre-bet reasons: the next bet cannot or will not be placed (checked before a round),
 *  - post-round reasons: a stop condition became true after a round was settled.
 */
export const TERMINATION_REASONS = [
  'STOP_LOSS',
  'BANKRUPT',
  'TARGET_REACHED',
  'TRAILING_STOP',
  'LOSING_STREAK_LIMIT',
  'WINNING_STREAK_LIMIT',
  'STRATEGY_STOP',
  'TIME_LIMIT',
  'MAX_ROUNDS',
  'STRATEGY_DECLINED',
  'TABLE_LIMIT',
  'INSUFFICIENT_FUNDS',
] as const;

export type TerminationReason = (typeof TERMINATION_REASONS)[number];

/** Disjoint reason groups used by session risk metrics. */
export const RISK_TERMINATION_REASONS = {
  fundsExhausted: ['BANKRUPT', 'INSUFFICIENT_FUNDS'],
  lossLimit: ['STOP_LOSS'],
} as const satisfies Record<string, readonly TerminationReason[]>;

/**
 * Priority when several post-round conditions are true after the same round (lower = wins).
 * Capital-related outcomes come first because they are the most consequential for the user.
 * Pre-bet reasons are evaluated in their own fixed order: STRATEGY_DECLINED → TABLE_LIMIT → INSUFFICIENT_FUNDS.
 */
export const POST_ROUND_PRIORITY: Readonly<Record<string, number>> = {
  STOP_LOSS: 10,
  BANKRUPT: 10,
  TARGET_REACHED: 20,
  TRAILING_STOP: 25,
  LOSING_STREAK_LIMIT: 30,
  WINNING_STREAK_LIMIT: 40,
  STRATEGY_STOP: 50,
  TIME_LIMIT: 60,
  MAX_ROUNDS: 70,
};

export const PRE_BET_ORDER: readonly TerminationReason[] = ['STRATEGY_DECLINED', 'TABLE_LIMIT', 'INSUFFICIENT_FUNDS'];

export const REASON_INDEX: Readonly<Record<TerminationReason, number>> = Object.fromEntries(
  TERMINATION_REASONS.map((r, i) => [r, i]),
) as Record<TerminationReason, number>;

export const TERMINATION_LABELS: Readonly<Record<TerminationReason, LocalizedText>> = {
  STOP_LOSS: { ko: '손실 한도 도달', en: 'Stop-loss reached' },
  BANKRUPT: { ko: '자금 소진', en: 'Bankroll exhausted' },
  TARGET_REACHED: { ko: '목표 수익 달성', en: 'Target profit reached' },
  TRAILING_STOP: { ko: '트레일링 스톱 (최고점 대비 반납 한도)', en: 'Trailing stop (give-back from peak)' },
  LOSING_STREAK_LIMIT: { ko: '연패 제한 도달', en: 'Losing-streak limit' },
  WINNING_STREAK_LIMIT: { ko: '연승 제한 도달', en: 'Winning-streak limit' },
  STRATEGY_STOP: { ko: '전략 자체 중단 규칙', en: 'Strategy stop rule' },
  TIME_LIMIT: { ko: '시간 제한 도달', en: 'Time limit' },
  MAX_ROUNDS: { ko: '최대 회차 도달', en: 'Maximum rounds' },
  STRATEGY_DECLINED: { ko: '전략이 베팅을 거부 (예: 켈리 = 0)', en: 'Strategy declined to bet (e.g. Kelly = 0)' },
  TABLE_LIMIT: { ko: '테이블 최대 베팅 한도 초과', en: 'Table maximum exceeded' },
  INSUFFICIENT_FUNDS: { ko: '자금 부족으로 다음 베팅 불가', en: 'Insufficient funds for next bet' },
};
