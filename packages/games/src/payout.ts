import { Rational, checkNormalization } from '@oddscope/core';
import { mulDiv, type Money, type RoundingMode } from '@oddscope/shared';
import type { BetDef, OutcomeClass, Payout, RoundModel, Wager } from './types';

export class GameModelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GameModelError';
  }
}

export const LOSS: Payout = { num: -1, den: 1 };
export const PUSH: Payout = { num: 0, den: 1 };
export const evenMoney: Payout = { num: 1, den: 1 };
export function pays(num: number, den = 1): Payout {
  return { num, den };
}

export function payoutValue(p: Payout): number {
  return p.num / p.den;
}

export function payoutRational(p: Payout): Rational {
  return new Rational(p.num, p.den);
}

export function classifyPayout(p: Payout): OutcomeClass {
  return p.num > 0 ? 'win' : p.num < 0 ? 'loss' : 'push';
}

/** Integer profit of `stake` under `payout`, rounded with the bet's rule. Loss of a full stake is exact. */
export function settle(stake: Money, payout: Payout, rounding: RoundingMode = 'floor'): Money {
  if (payout.num === 0) return 0;
  if (payout.num === -payout.den) return -stake;
  return mulDiv(stake, payout.num, payout.den, rounding);
}

export function findBet<O extends string>(model: RoundModel<O>, betId: string): BetDef<O> {
  const bet = model.bets.find((b) => b.id === betId);
  if (!bet) throw new GameModelError(`model "${model.id}" has no bet "${betId}"`);
  return bet;
}

/** Settle several wagers against one outcome. Returns total net profit. */
export function settleWagers<O extends string>(model: RoundModel<O>, wagers: readonly Wager[], outcomeId: O): Money {
  let total = 0;
  for (const w of wagers) {
    const bet = findBet(model, w.betId);
    total += settle(w.stake, bet.payouts[outcomeId], bet.rounding);
  }
  return total;
}

/** E[profit] of a concrete stake, including the effect of integer rounding. */
export function expectedSettledProfit<O extends string>(model: RoundModel<O>, betId: string, stake: Money): number {
  const bet = findBet(model, betId);
  let s = 0;
  for (const o of model.outcomes) s += o.probability * settle(stake, bet.payouts[o.id], bet.rounding);
  return s;
}

export interface ModelValidation {
  ok: boolean;
  problems: string[];
}

export function validateRoundModel<O extends string>(model: RoundModel<O>): ModelValidation {
  const problems: string[] = [];
  const norm = checkNormalization(model.outcomes);
  problems.push(...norm.problems);
  const exacts = model.outcomes.map((o) => o.exact);
  if (exacts.every((e) => e !== undefined)) {
    const sum = exacts.reduce((a, b) => a.add(b!), Rational.ZERO);
    if (!sum.equals(Rational.ONE)) problems.push(`exact probabilities sum to ${sum.toString()}, not 1`);
    model.outcomes.forEach((o) => {
      if (Math.abs(o.exact!.toNumber() - o.probability) > 1e-15) {
        problems.push(`outcome "${o.id}": probability ${o.probability} disagrees with exact ${o.exact!.toNumber()}`);
      }
    });
  }
  const betIds = new Set<string>();
  for (const bet of model.bets) {
    if (betIds.has(bet.id)) problems.push(`duplicate bet id "${bet.id}"`);
    betIds.add(bet.id);
    const maxLoss = bet.maxLossMultiple ?? 1;
    if (!Number.isSafeInteger(maxLoss) || maxLoss < 1) problems.push(`bet "${bet.id}": invalid maxLossMultiple`);
    for (const o of model.outcomes) {
      const p = bet.payouts[o.id];
      if (!p) {
        problems.push(`bet "${bet.id}" has no payout for outcome "${o.id}"`);
        continue;
      }
      if (!Number.isSafeInteger(p.num) || !Number.isSafeInteger(p.den) || p.den <= 0) {
        problems.push(`bet "${bet.id}" outcome "${o.id}": invalid payout ${p.num}/${p.den}`);
      }
      if (-p.num > maxLoss * p.den) problems.push(`bet "${bet.id}" outcome "${o.id}": loss exceeds reserved exposure`);
    }
  }
  if (model.bets.length === 0) problems.push('model has no bets');
  return { ok: problems.length === 0, problems };
}

export interface BetAnalysis {
  betId: string;
  /** Expected net profit per unit stake (double). */
  ev: number;
  /** Exact expected value when all outcome probabilities are exact. */
  evExact?: Rational;
  /** House edge = −EV per unit stake (positive = disadvantage to the player). */
  houseEdge: number;
  /** −EV per unit stake on rounds that are not a push. */
  houseEdgePerResolvedBet: number;
  /** Variance and standard deviation of net profit per unit stake. */
  variance: number;
  sd: number;
  pWin: number;
  pLoss: number;
  pPush: number;
  /** For a bet with a single win payout and a full loss: that payout (b in Kelly's formula). */
  winPayout?: Payout;
  /** True if every winning outcome pays the same and every losing outcome loses the full stake. */
  isBinary: boolean;
}

export function analyzeBet<O extends string>(model: RoundModel<O>, betId: string): BetAnalysis {
  const bet = findBet(model, betId);
  let ev = 0;
  let pWin = 0;
  let pLoss = 0;
  let pPush = 0;
  const allExact = model.outcomes.every((o) => o.exact !== undefined);
  let evExact = Rational.ZERO;
  const winPayouts = new Map<string, Payout>();
  let fullLossOnly = true;
  for (const o of model.outcomes) {
    const p = bet.payouts[o.id];
    const v = payoutValue(p);
    ev += o.probability * v;
    if (allExact) evExact = evExact.add(o.exact!.mul(payoutRational(p)));
    const cls = classifyPayout(p);
    if (cls === 'win') {
      pWin += o.probability;
      winPayouts.set(`${p.num}/${p.den}`, p);
    } else if (cls === 'loss') {
      pLoss += o.probability;
      if (p.num !== -p.den) fullLossOnly = false;
    } else pPush += o.probability;
  }
  let variance = 0;
  for (const o of model.outcomes) {
    const d = payoutValue(bet.payouts[o.id]) - ev;
    variance += o.probability * d * d;
  }
  const isBinary = winPayouts.size === 1 && fullLossOnly;
  const resolved = pWin + pLoss;
  return {
    betId,
    ev: allExact ? evExact.toNumber() : ev,
    ...(allExact ? { evExact } : {}),
    houseEdge: -(allExact ? evExact.toNumber() : ev),
    houseEdgePerResolvedBet: resolved > 0 ? -ev / resolved : 0,
    variance,
    sd: Math.sqrt(variance),
    pWin,
    pLoss,
    pPush,
    ...(isBinary ? { winPayout: [...winPayouts.values()][0]! } : {}),
    isBinary,
  };
}
