/**
 * Validate a SessionConfig and compile it into flat arrays for the hot loop.
 */
import { DiscreteDistribution } from '@oddscope/core';
import {
  analyzeBet,
  classifyPayout,
  findBet,
  settle,
  validateRoundModel,
  type BetAnalysis,
  type Payout,
} from '@oddscope/games';
import { MAX_CONFIG_MONEY, MAX_SESSION_ROUNDS, MoneyError, addMoney, assertMoney, mulDiv, roundToChip, roundsForTime, type RoundingMode, type TerminationReason } from '@oddscope/shared';
import { getStrategyDefinition, type BetFacts, type Strategy, type StrategyEnv } from '@oddscope/strategies';
import { buildStopRules, type StopRule } from './stopRules';
import type { SessionConfig } from './types';

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`invalid session config: ${problems.join('; ')}`);
    this.name = 'ConfigError';
  }
}

/** Outcome class codes in the hot loop. */
export const WIN = 1;
export const LOSS = -1;
export const PUSH = 0;

export interface CompiledSession {
  config: SessionConfig;
  distribution: DiscreteDistribution;
  probabilities: Float64Array;
  /** Main bet payout per outcome. */
  mainPayouts: Payout[];
  mainRounding: RoundingMode;
  mainMaxLossMultiple: number;
  /** WIN / LOSS / PUSH of the main bet per outcome. */
  mainClass: Int8Array;
  /** Net profit of all side wagers per outcome (constant stakes). */
  sideProfit: Float64Array;
  sideTotal: number;
  sideExposure: number;
  sideExpected: number;
  floor: number;
  stopLossLevel: number | null;
  targetBankroll: number | null;
  rules: StopRule[];
  bet: BetAnalysis;
  env: StrategyEnv;
  warnings: readonly string[];
  createStrategy(): Strategy;
}

export function validateSessionConfig(cfg: SessionConfig): string[] {
  const p: string[] = [];
  if (cfg.model.sequenceModel === 'finite-shoe' && !cfg.model.createOutcomeSampler) p.push('finite-shoe requires an outcome sampler');
  if (cfg.model.confidence === 'rtp-only') p.push('공개 RTP만으로 세션을 시뮬레이션할 수 없습니다. 결과 확률과 배당 분포가 필요합니다.');
  const m = validateRoundModel(cfg.model);
  if (!m.ok) p.push(...m.problems.map((x) => `model: ${x}`));
  if (!cfg.model.bets.some((b) => b.id === cfg.betId)) p.push(`unknown bet "${cfg.betId}"`);
  const money: [string, number | null][] = [
    ['initialBankroll', cfg.initialBankroll],
    ['baseUnit', cfg.baseUnit],
    ['table.minBet', cfg.table.minBet],
    ['table.maxBet', cfg.table.maxBet],
    ['table.chip', cfg.table.chip],
    ['stop.targetProfit', cfg.stop.targetProfit],
    ['stop.stopLoss', cfg.stop.stopLoss],
  ];
  for (const [name, v] of money) {
    if (v === null) continue;
    if (!Number.isSafeInteger(v)) p.push(`${name} must be a safe integer (minor units)`);
  }
  if (!(cfg.initialBankroll > 0)) p.push('initialBankroll must be > 0');
  if (!(cfg.baseUnit > 0)) p.push('baseUnit must be > 0');
  if (!(cfg.table.chip > 0)) p.push('table.chip must be > 0');
  if (cfg.table.minBet % cfg.table.chip !== 0) p.push('table.minBet must be a multiple of the chip');
  if (cfg.baseUnit % cfg.table.chip !== 0) p.push('baseUnit must be a multiple of the chip');
  if (!(cfg.table.minBet > 0)) p.push('table.minBet must be > 0');
  if (cfg.table.maxBet !== null && cfg.table.maxBet < cfg.table.minBet) p.push('table.maxBet must be ≥ minBet');
  if (cfg.stop.stopLoss !== null && !(cfg.stop.stopLoss > 0 && cfg.stop.stopLoss <= cfg.initialBankroll)) {
    p.push('stopLoss must be in (0, initialBankroll]');
  }
  if (cfg.stop.targetProfit !== null && !(cfg.stop.targetProfit > 0)) p.push('targetProfit must be > 0');
  if (cfg.stop.stopLossMode !== undefined && cfg.stop.stopLossMode !== 'reserve' && cfg.stop.stopLossMode !== 'after-round') {
    p.push('stopLossMode must be "reserve" or "after-round"');
  }
  if (cfg.stop.trailingStop) {
    const { activateAt, giveBack } = cfg.stop.trailingStop;
    if (!(Number.isSafeInteger(activateAt) && activateAt > 0)) p.push('trailingStop.activateAt must be a positive integer');
    if (!(Number.isSafeInteger(giveBack) && giveBack > 0)) p.push('trailingStop.giveBack must be a positive integer');
  }
  p.push(...checkSafeRanges(cfg));
  if (!(Number.isInteger(cfg.stop.maxRounds) && cfg.stop.maxRounds >= 1)) p.push('maxRounds must be an integer ≥ 1');
  if (cfg.stop.time !== null) {
    try {
      if (roundsForTime(cfg.stop.time) < 1) {
        p.push('time limit allows no complete round (roundsPerHour × minutes / 60 < 1)');
      }
    } catch (e) {
      p.push(`time: ${(e as Error).message}`);
    }
  }
  if (cfg.stop.maxLosingStreak !== null && !(Number.isSafeInteger(cfg.stop.maxLosingStreak) && cfg.stop.maxLosingStreak >= 1)) {
    p.push('연패 제한은 양의 정수여야 합니다.');
  }
  if (cfg.stop.maxWinningStreak !== null && !(Number.isSafeInteger(cfg.stop.maxWinningStreak) && cfg.stop.maxWinningStreak >= 1)) {
    p.push('연승 제한은 양의 정수여야 합니다.');
  }
  for (const w of cfg.sideWagers) {
    const bet = cfg.model.bets.find((b) => b.id === w.betId);
    if (!bet) p.push(`unknown side bet "${w.betId}"`);
    if (!(Number.isSafeInteger(w.stake) && w.stake > 0)) p.push(`side bet "${w.betId}" stake must be a positive integer`);
    else {
      if (w.stake % cfg.table.chip !== 0) p.push(`side bet "${w.betId}" stake must be a multiple of the chip`);
      if (bet && m.ok) {
        const message = `사이드 베팅 "${w.betId}"의 베팅액 또는 최대 정산액이 금액 상한(${SAFE_LIMITS.maxMoney.toLocaleString('ko-KR')})을 초과합니다.`;
        try {
          if (w.stake > SAFE_LIMITS.maxMoney || Object.values(bet.payouts).some(
            (payout) => Math.abs(settle(w.stake, payout, bet.rounding)) > SAFE_LIMITS.maxMoney,
          )) p.push(message);
        } catch (error) {
          if (!(error instanceof MoneyError)) throw error;
          p.push(message);
        }
      }
    }
  }
  try {
    const def = getStrategyDefinition(cfg.strategy.id);
    if (def.requires?.target && cfg.stop.targetProfit === null) p.push(`strategy "${def.id}" requires a target profit`);
    if (def.requires?.binaryBet && cfg.model.bets.some((b) => b.id === cfg.betId)) {
      if (!analyzeBet(cfg.model, cfg.betId).isBinary) p.push(`strategy "${def.id}" requires a binary bet`);
    }
  } catch (e) {
    p.push((e as Error).message);
  }
  return p;
}

/**
 * Input bounds. Settlement and running totals additionally check the safe-integer range at runtime.
 */
export const SAFE_LIMITS = {
  maxMoney: MAX_CONFIG_MONEY,
  maxRounds: MAX_SESSION_ROUNDS,
  /** Largest bankroll / base unit ratio. */
  maxBankrollUnits: 10_000_000,
} as const;

function checkSafeRanges(cfg: SessionConfig): string[] {
  const p: string[] = [];
  const money = [cfg.initialBankroll, cfg.baseUnit, cfg.table.minBet, cfg.table.maxBet, cfg.stop.targetProfit, cfg.stop.stopLoss];
  if (money.some((v) => v !== null && v > SAFE_LIMITS.maxMoney)) p.push(`money values must be ≤ ${SAFE_LIMITS.maxMoney}`);
  if (cfg.stop.maxRounds > SAFE_LIMITS.maxRounds) p.push(`maxRounds must be ≤ ${SAFE_LIMITS.maxRounds}`);
  if (cfg.baseUnit > 0 && cfg.initialBankroll / cfg.baseUnit > SAFE_LIMITS.maxBankrollUnits) {
    p.push(`initialBankroll / baseUnit must be ≤ ${SAFE_LIMITS.maxBankrollUnits}`);
  }
  return p;
}

export function betFacts(a: BetAnalysis): BetFacts {
  return {
    pWin: a.pWin,
    pLoss: a.pLoss,
    pPush: a.pPush,
    winPayout: a.winPayout ? a.winPayout.num / a.winPayout.den : null,
    isBinary: a.isBinary,
  };
}

export function compileSession(cfg: SessionConfig, customStopRules: readonly StopRule[] = []): CompiledSession {
  const problems = validateSessionConfig(cfg);
  if (problems.length) throw new ConfigError(problems);
  const model = cfg.model;
  const distribution = new DiscreteDistribution(model.outcomes.map((o) => ({ id: o.id, probability: o.probability })));
  const n = model.outcomes.length;
  const mainBet = findBet(model, cfg.betId);
  const mainPayouts: Payout[] = model.outcomes.map((o) => mainBet.payouts[o.id]!);
  const mainClass = new Int8Array(n);
  mainPayouts.forEach((p, i) => {
    const c = classifyPayout(p);
    mainClass[i] = c === 'win' ? WIN : c === 'loss' ? LOSS : PUSH;
  });
  const sideProfit = new Float64Array(n);
  let sideTotal = 0;
  let sideExposure = 0;
  for (const w of cfg.sideWagers) {
    const bet = findBet(model, w.betId);
    sideTotal = addMoney(sideTotal, w.stake);
    sideExposure = addMoney(sideExposure, mulDiv(w.stake, bet.maxLossMultiple ?? 1, 1));
    model.outcomes.forEach((o, i) => {
      sideProfit[i] = addMoney(sideProfit[i]!, settle(w.stake, bet.payouts[o.id]!, bet.rounding));
    });
  }
  const probabilities = Float64Array.from(model.outcomes.map((o) => o.probability));
  let sideExpected = 0;
  probabilities.forEach((p, i) => (sideExpected += p * sideProfit[i]!));
  const stopLossLevel = cfg.stop.stopLoss !== null ? cfg.initialBankroll - cfg.stop.stopLoss : null;
  const floor = stopLossLevel !== null && cfg.stop.stopLossMode !== 'after-round' ? stopLossLevel : 0;
  const targetBankroll = cfg.stop.targetProfit !== null ? cfg.initialBankroll + cfg.stop.targetProfit : null;
  const bet = analyzeBet(model, cfg.betId);
  const timeRounds = cfg.stop.time ? roundsForTime(cfg.stop.time) : Infinity;
  const env: StrategyEnv = {
    baseUnit: cfg.baseUnit,
    bet: betFacts(bet),
    maxRounds: Math.min(cfg.stop.maxRounds, timeRounds),
    minProfit: floor - cfg.initialBankroll,
  };
  const def = getStrategyDefinition(cfg.strategy.id);
  const params = cfg.strategy.params;
  // Fail fast on invalid strategy parameters.
  const strategy = def.create(params, env);
  return {
    config: cfg,
    distribution,
    probabilities,
    mainPayouts,
    mainRounding: mainBet.rounding,
    mainMaxLossMultiple: mainBet.maxLossMultiple ?? 1,
    mainClass,
    sideProfit,
    sideTotal,
    sideExposure,
    sideExpected,
    floor,
    stopLossLevel,
    targetBankroll,
    rules: buildStopRules(cfg.stop, customStopRules),
    bet,
    env,
    warnings: strategy.warnings ?? [],
    createStrategy: () => def.create(params, env),
  };
}

/** Result of turning a desired stake into a legal one: a stake (≥ 0) or a pre-bet termination reason. */
export type StakeResolution = { stake: number; reason?: undefined } | { stake?: undefined; reason: TerminationReason };

/**
 * Apply chip rounding, table limits and the funds check, in this fixed order:
 *   STRATEGY_DECLINED → table minimum → TABLE_LIMIT (maximum) → INSUFFICIENT_FUNDS.
 * `available` = bankroll − floor.
 */
export function resolveStake(c: CompiledSession, desired: number, available: number): StakeResolution {
  const { table, policies } = c.config;
  if (!(desired > 0)) return { reason: 'STRATEGY_DECLINED' };
  let stake = roundToChip(desired, table.chip, policies.stakeRounding);
  if (stake < table.minBet) {
    if (policies.tableMin === 'stop') return { reason: 'TABLE_LIMIT' };
    stake = table.minBet;
  }
  if (table.maxBet !== null && stake > table.maxBet) {
    if (policies.tableMax === 'stop') return { reason: 'TABLE_LIMIT' };
    stake = table.maxBet;
  }
  const afterSideExposure = available - c.sideExposure;
  const availableForMain = c.mainMaxLossMultiple === 1 ? afterSideExposure : mulDiv(afterSideExposure, 1, c.mainMaxLossMultiple);
  if (stake > availableForMain) {
    if (policies.insufficientFunds === 'stop') return { reason: 'INSUFFICIENT_FUNDS' };
    if (availableForMain < table.minBet) return { reason: 'INSUFFICIENT_FUNDS' };
    stake = mulDiv(availableForMain, 1, table.chip) * table.chip;
    if (stake < table.minBet) return { reason: 'INSUFFICIENT_FUNDS' };
  }
  assertMoney(stake, 'stake');
  return { stake };
}

/** Net profit of the main bet for a stake and outcome index. */
export function settleMain(c: CompiledSession, stake: number, outcomeIndex: number): number {
  return settle(stake, c.mainPayouts[outcomeIndex]!, c.mainRounding);
}

/** E[profit of main bet | stake], exact over outcomes including rounding. */
export function expectedMainProfit(c: CompiledSession, stake: number): number {
  let s = 0;
  const probs = c.probabilities;
  for (let i = 0; i < probs.length; i++) s += probs[i]! * settleMain(c, stake, i);
  return s;
}
