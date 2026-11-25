/**
 * Generalized progression — one parameterised state machine that covers the multiplicative and additive
 * families: flat, martingale (+ capped), grand martingale, d'Alembert, contra-d'Alembert, reverse martingale,
 * Paroli, "increase by 50% after a loss", and user-defined variants.
 *
 * State: current stake in units, current win and loss streaks.
 */
import { StatefulStrategy, type BetResult, type StrategyContext } from './types';

export type StepRule =
  | { kind: 'same' }
  | { kind: 'reset' }
  /** units ← units × factor + addUnits */
  | { kind: 'multiply'; factor: number; addUnits?: number }
  /** units ← units + units (negative allowed) */
  | { kind: 'add'; units: number };

export type CapAction = 'reset' | 'stop';

export interface ProgressionParams {
  initialUnits: number;
  onWin: StepRule;
  onLoss: StepRule;
  /** Lower bound on the stake in units (d'Alembert never drops below 1). */
  minUnits: number;
  /** Upper bound on the stake in units (null = none; table max is applied separately by the session). */
  maxUnits: number | null;
  /** After this many consecutive losses apply `onLossStreakCap` (capped martingale = number of levels). */
  lossStreakCap: number | null;
  onLossStreakCap: CapAction;
  /** After this many consecutive wins apply `onWinStreakCap` (Paroli = 3). */
  winStreakCap: number | null;
  onWinStreakCap: CapAction;
}

export const PROGRESSION_DEFAULTS: ProgressionParams = {
  initialUnits: 1,
  onWin: { kind: 'same' },
  onLoss: { kind: 'same' },
  minUnits: 1,
  maxUnits: null,
  lossStreakCap: null,
  onLossStreakCap: 'reset',
  winStreakCap: null,
  onWinStreakCap: 'reset',
};

interface ProgressionState {
  u: number;
  ws: number;
  ls: number;
  stop: boolean;
}

export function applyStep(units: number, rule: StepRule, initialUnits: number): number {
  switch (rule.kind) {
    case 'same':
      return units;
    case 'reset':
      return initialUnits;
    case 'multiply':
      return units * rule.factor + (rule.addUnits ?? 0);
    case 'add':
      return units + rule.units;
  }
}

export function validateProgressionParams(p: ProgressionParams): string[] {
  const problems: string[] = [];
  if (!(p.initialUnits > 0)) problems.push('initialUnits must be > 0');
  if (!(p.minUnits > 0)) problems.push('minUnits must be > 0');
  if (p.maxUnits !== null && p.maxUnits < p.minUnits) problems.push('maxUnits must be ≥ minUnits');
  for (const [name, r] of [['onWin', p.onWin], ['onLoss', p.onLoss]] as const) {
    if (r.kind === 'multiply' && !(r.factor > 0)) problems.push(`${name}.factor must be > 0`);
  }
  if (p.lossStreakCap !== null && !(Number.isInteger(p.lossStreakCap) && p.lossStreakCap >= 1)) {
    problems.push('lossStreakCap must be a positive integer');
  }
  if (p.winStreakCap !== null && !(Number.isInteger(p.winStreakCap) && p.winStreakCap >= 1)) {
    problems.push('winStreakCap must be a positive integer');
  }
  return problems;
}

export class ProgressionStrategy extends StatefulStrategy<ProgressionState> {
  constructor(
    id: string,
    private readonly p: ProgressionParams,
  ) {
    super(id, () => ({ u: p.initialUnits, ws: 0, ls: 0, stop: false }));
    const problems = validateProgressionParams(p);
    if (problems.length) throw new Error(`${id}: ${problems.join('; ')}`);
  }

  override get wantsStop(): boolean {
    return this.s.stop;
  }

  /** Current stake in units (for tests and replay). */
  get units(): number {
    return this.s.u;
  }

  nextStake(ctx: StrategyContext): number {
    return this.s.u * ctx.baseUnit;
  }

  /**
   * Streak counters only matter when a streak cap uses them. Without caps, flat betting would otherwise carry
   * (win streak, loss streak) in its state and the exact DP state space would grow as n³ instead of n².
   */
  override stateKey(): string {
    const s = this.s;
    const ws = this.p.winStreakCap !== null ? s.ws : 0;
    const ls = this.p.lossStreakCap !== null ? s.ls : 0;
    return `${s.u}|${ws}|${ls}|${s.stop ? 1 : 0}`;
  }

  private clamp(u: number): number {
    const p = this.p;
    let v = Math.max(p.minUnits, u);
    if (p.maxUnits !== null) v = Math.min(p.maxUnits, v);
    return v;
  }

  onResult(result: BetResult): void {
    const s = this.s;
    const p = this.p;
    if (result === 'win') {
      s.ws++;
      s.ls = 0;
      s.u = this.clamp(applyStep(s.u, p.onWin, p.initialUnits));
      if (p.winStreakCap !== null && s.ws >= p.winStreakCap) {
        if (p.onWinStreakCap === 'stop') s.stop = true;
        s.u = p.initialUnits;
        s.ws = 0;
      }
    } else {
      s.ls++;
      s.ws = 0;
      s.u = this.clamp(applyStep(s.u, p.onLoss, p.initialUnits));
      if (p.lossStreakCap !== null && s.ls >= p.lossStreakCap) {
        if (p.onLossStreakCap === 'stop') s.stop = true;
        s.u = p.initialUnits;
        s.ls = 0;
      }
    }
  }
}
