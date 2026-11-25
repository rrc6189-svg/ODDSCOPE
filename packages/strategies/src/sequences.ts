/**
 * Sequence-based negative/positive progressions with their own state machines:
 * Fibonacci, Labouchere (and reverse), Oscar's Grind.
 */
import { StatefulStrategy, type BetResult, type StrategyContext } from './types';
import type { CapAction } from './progression';

// ------------------------------------------------------------------------------------------------
// Fibonacci: stake = F(i) units with F = 1, 1, 2, 3, 5, 8, …; loss → i+1; win → i−2 (not below 0).
// ------------------------------------------------------------------------------------------------

export interface FibonacciParams {
  /** Steps back after a win (classic: 2). */
  winStepBack: number;
  /** Max index before the cap action (null = none). Index 0 is the first "1". */
  maxIndex: number | null;
  onCap: CapAction;
}

export const FIBONACCI_DEFAULTS: FibonacciParams = { winStepBack: 2, maxIndex: null, onCap: 'reset' };

export function fibonacciUnits(index: number): number {
  let a = 1;
  let b = 1;
  for (let i = 0; i < index; i++) {
    const t = a + b;
    a = b;
    b = t;
  }
  return a;
}

interface FibState {
  i: number;
  stop: boolean;
}

export class FibonacciStrategy extends StatefulStrategy<FibState> {
  constructor(
    id: string,
    private readonly p: FibonacciParams,
  ) {
    super(id, () => ({ i: 0, stop: false }));
    if (!(Number.isInteger(p.winStepBack) && p.winStepBack >= 0)) throw new Error('winStepBack must be ≥ 0');
  }
  override get wantsStop(): boolean {
    return this.s.stop;
  }
  get index(): number {
    return this.s.i;
  }
  nextStake(ctx: StrategyContext): number {
    return fibonacciUnits(this.s.i) * ctx.baseUnit;
  }
  onResult(result: BetResult): void {
    if (result === 'win') {
      this.s.i = Math.max(0, this.s.i - this.p.winStepBack);
    } else {
      this.s.i++;
      if (this.p.maxIndex !== null && this.s.i > this.p.maxIndex) {
        if (this.p.onCap === 'stop') this.s.stop = true;
        this.s.i = 0;
      }
    }
  }
}

// ------------------------------------------------------------------------------------------------
// Labouchere (cancellation). Stake = first + last of the list (single element: that element).
// Normal:  win → cross off first and last; loss → append the lost stake.
// Reverse: win → append the won stake;     loss → cross off first and last.
// An empty list completes the cycle.
// ------------------------------------------------------------------------------------------------

export interface LabouchereParams {
  sequence: number[];
  reverse: boolean;
  /** List longer than this triggers `onMaxLength` (protects against runaway lists). */
  maxLength: number;
  onMaxLength: CapAction;
  /** When the list is emptied: start a new cycle or stop the session. */
  onComplete: 'restart' | 'stop';
}

export const LABOUCHERE_DEFAULTS: LabouchereParams = {
  sequence: [1, 2, 3, 4],
  reverse: false,
  maxLength: 30,
  onMaxLength: 'reset',
  onComplete: 'restart',
};

interface LabState {
  seq: number[];
  stop: boolean;
  cycles: number;
}

export class LabouchereStrategy extends StatefulStrategy<LabState> {
  constructor(
    id: string,
    private readonly p: LabouchereParams,
  ) {
    super(id, () => ({ seq: [...p.sequence], stop: false, cycles: 0 }));
    if (p.sequence.length === 0 || p.sequence.some((x) => !(x > 0))) {
      throw new Error('Labouchere sequence must be non-empty with positive entries');
    }
    if (!(p.maxLength >= p.sequence.length)) throw new Error('maxLength must be ≥ initial sequence length');
  }
  override get wantsStop(): boolean {
    return this.s.stop;
  }
  get sequence(): readonly number[] {
    return this.s.seq;
  }
  get completedCycles(): number {
    return this.s.cycles;
  }
  /** The completed-cycle counter is bookkeeping only. */
  override stateKey(): string {
    return `${this.s.seq.join(',')}|${this.s.stop ? 1 : 0}`;
  }
  private stakeUnits(): number {
    const q = this.s.seq;
    if (q.length === 0) return 0;
    return q.length === 1 ? q[0]! : q[0]! + q[q.length - 1]!;
  }
  nextStake(ctx: StrategyContext): number {
    return this.stakeUnits() * ctx.baseUnit;
  }
  private crossOff(): void {
    const q = this.s.seq;
    if (q.length <= 1) q.length = 0;
    else {
      q.shift();
      q.pop();
    }
  }
  onResult(result: BetResult): void {
    const units = this.stakeUnits();
    const shrink = this.p.reverse ? result === 'loss' : result === 'win';
    if (shrink) this.crossOff();
    else this.s.seq.push(units);

    if (this.s.seq.length === 0) {
      this.s.cycles++;
      if (this.p.onComplete === 'stop') this.s.stop = true;
      this.s.seq = [...this.p.sequence];
    } else if (this.s.seq.length > this.p.maxLength) {
      if (this.p.onMaxLength === 'stop') this.s.stop = true;
      this.s.seq = [...this.p.sequence];
    }
  }
}

// ------------------------------------------------------------------------------------------------
// Oscar's Grind: aim for +goal units per cycle.
//  - loss: keep the stake;
//  - win: if the cycle goal is reached, start a new cycle at 1 unit; otherwise raise the stake by 1 unit;
//  - never stake more than needed to finish the cycle with a win.
// ------------------------------------------------------------------------------------------------

export interface OscarsGrindParams {
  goalUnits: number;
}

export const OSCARS_GRIND_DEFAULTS: OscarsGrindParams = { goalUnits: 1 };

interface OscarState {
  u: number;
  /** Cycle profit in minor units. */
  cp: number;
  cycles: number;
}

export class OscarsGrindStrategy extends StatefulStrategy<OscarState> {
  constructor(
    id: string,
    private readonly p: OscarsGrindParams,
  ) {
    super(id, () => ({ u: 1, cp: 0, cycles: 0 }));
    if (!(p.goalUnits > 0)) throw new Error('goalUnits must be > 0');
  }
  get units(): number {
    return this.s.u;
  }
  get cycleProfit(): number {
    return this.s.cp;
  }
  /** The completed-cycle counter is bookkeeping only. */
  override stateKey(): string {
    return `${this.s.u}|${this.s.cp}`;
  }
  nextStake(ctx: StrategyContext): number {
    const needed = this.p.goalUnits * ctx.baseUnit - this.s.cp;
    const neededUnits = Math.max(1, Math.ceil(needed / ctx.baseUnit));
    return Math.min(this.s.u, neededUnits) * ctx.baseUnit;
  }
  onResult(result: BetResult, _stake: number, profit: number, ctx: StrategyContext): void {
    this.s.cp += profit;
    if (result === 'win') {
      if (this.s.cp >= this.p.goalUnits * ctx.baseUnit) {
        this.s.cycles++;
        this.s.u = 1;
        this.s.cp = 0;
      } else {
        this.s.u += 1;
      }
    }
  }
}
