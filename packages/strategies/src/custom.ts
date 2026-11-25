/**
 * User-definable strategies: a custom step sequence (1-3-2-6 is a preset of it) and the no-play baseline.
 * The composite strategy lives in registry.ts because it instantiates other strategies by id.
 */
import { StatefulStrategy, type BetResult, type Strategy, type StrategyContext } from './types';

// ------------------------------------------------------------------------------------------------
// Step sequence: stake = units[i] × base unit. After a win / loss move to the next step, back to the first,
// stay, or step back. Moving past the last step "completes" the sequence.
// ------------------------------------------------------------------------------------------------

export type StepMove = 'next' | 'reset' | 'stay' | 'back';

export interface SequenceParams {
  /** Stake multipliers in base units, e.g. [1, 3, 2, 6]. Positive integers. */
  units: number[];
  onWin: StepMove;
  onLoss: StepMove;
  /** What happens after moving past the last step. */
  onComplete: 'reset' | 'stop' | 'stay-last';
}

export const SEQUENCE_DEFAULTS: SequenceParams = { units: [1, 2, 3], onWin: 'reset', onLoss: 'next', onComplete: 'reset' };
export const ONE_THREE_TWO_SIX: SequenceParams = { units: [1, 3, 2, 6], onWin: 'next', onLoss: 'reset', onComplete: 'reset' };

/** Bounds keep stakes and serialized state small. */
export const SEQUENCE_LIMITS = { maxSteps: 64, maxUnits: 1_000_000 } as const;

export function validateSequenceParams(p: SequenceParams): string[] {
  const e: string[] = [];
  if (!Array.isArray(p.units) || p.units.length === 0) e.push('units must be a non-empty list');
  else {
    if (p.units.length > SEQUENCE_LIMITS.maxSteps) e.push(`at most ${SEQUENCE_LIMITS.maxSteps} steps`);
    if (p.units.some((u) => !(Number.isInteger(u) && u >= 1 && u <= SEQUENCE_LIMITS.maxUnits))) {
      e.push(`every step must be an integer 1..${SEQUENCE_LIMITS.maxUnits}`);
    }
  }
  const moves: StepMove[] = ['next', 'reset', 'stay', 'back'];
  if (!moves.includes(p.onWin)) e.push('onWin must be next | reset | stay | back');
  if (!moves.includes(p.onLoss)) e.push('onLoss must be next | reset | stay | back');
  if (!['reset', 'stop', 'stay-last'].includes(p.onComplete)) e.push('onComplete must be reset | stop | stay-last');
  return e;
}

interface SeqState {
  i: number;
  stop: boolean;
}

export class SequenceStrategy extends StatefulStrategy<SeqState> {
  constructor(
    id: string,
    private readonly p: SequenceParams,
  ) {
    super(id, () => ({ i: 0, stop: false }));
    const errors = validateSequenceParams(p);
    if (errors.length) throw new Error(`sequence: ${errors.join('; ')}`);
  }
  override get wantsStop(): boolean {
    return this.s.stop;
  }
  get step(): number {
    return this.s.i;
  }
  nextStake(ctx: StrategyContext): number {
    return this.p.units[this.s.i]! * ctx.baseUnit;
  }
  onResult(result: BetResult): void {
    const move = result === 'win' ? this.p.onWin : this.p.onLoss;
    const last = this.p.units.length - 1;
    switch (move) {
      case 'reset':
        this.s.i = 0;
        break;
      case 'stay':
        break;
      case 'back':
        this.s.i = Math.max(0, this.s.i - 1);
        break;
      case 'next':
        if (this.s.i < last) this.s.i++;
        else if (this.p.onComplete === 'reset') this.s.i = 0;
        else if (this.p.onComplete === 'stop') this.s.stop = true;
        break;
    }
  }
}

// ------------------------------------------------------------------------------------------------
// No-play baseline: never bets. Every session ends immediately with profit 0 (STRATEGY_DECLINED).
// ------------------------------------------------------------------------------------------------

export class NoPlayStrategy implements Strategy {
  readonly wantsStop = false;
  constructor(readonly id: string) {}
  nextStake(): number {
    return 0;
  }
  onResult(): void {}
  reset(): void {}
  getState(): string {
    return '0';
  }
  setState(): void {}
}
