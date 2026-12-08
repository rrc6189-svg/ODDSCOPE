/**
 * User-definable strategies: a custom step sequence (1-3-2-6 is a preset of it) and the no-play baseline.
 * The composite strategy lives in registry.ts because it instantiates other strategies by id.
 */
import { MAX_CONFIG_MONEY, MoneyError } from '@oddscope/shared';
import { StatefulStrategy, type BetResult, type Strategy, type StrategyContext } from './types';

// ------------------------------------------------------------------------------------------------
// Step sequence: stake = units[i] × base unit. After a win / loss move to the next step, back to the first,
// stay, or step back. Moving past the last step "completes" the sequence.
// ------------------------------------------------------------------------------------------------

export type StepMove = 'next' | 'reset' | 'stay' | 'back';
/** Numeric targets are zero-based indexes. */
export type SequenceMove = StepMove | 'complete' | number;

export interface SequenceParams {
  /** Stake multipliers in base units, e.g. [1, 3, 2, 6]. Positive integers. */
  units: number[];
  onWin: StepMove;
  onLoss: StepMove;
  /** Optional per-step rules. Legacy sequences continue to use the uniform moves. */
  moves?: { win: SequenceMove; loss: SequenceMove }[];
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
  if (p.moves !== undefined && (!Array.isArray(p.moves) || p.moves.length !== p.units?.length ||
    Array.from(p.moves).some((row) => !row || [row.win, row.loss].some((move) =>
      typeof move === 'number' ? !Number.isInteger(move) || move < 0 || move >= p.units.length :
        move !== 'complete' && !moves.includes(move))))) {
    e.push('단계별 승리·패배 이동은 목록에 있는 단계를 가리켜야 합니다.');
  }
  if (!['reset', 'stop', 'stay-last'].includes(p.onComplete)) e.push('onComplete must be reset | stop | stay-last');
  return e;
}

function sequenceStake(units: number, baseUnit: number): number {
  const stake = units * baseUnit;
  if (!Number.isSafeInteger(baseUnit) || baseUnit <= 0 || !Number.isSafeInteger(stake) || stake > MAX_CONFIG_MONEY) {
    throw new MoneyError('단계 수열의 배수 × 기본 단위는 1조 이하의 안전한 정수 금액이어야 합니다.');
  }
  return stake;
}

function stepTarget(p: SequenceParams, i: number, move: SequenceMove): number | null {
  const last = p.units.length - 1;
  if (typeof move === 'number') return move;
  if (move === 'reset') return 0;
  if (move === 'stay') return i;
  if (move === 'back') return Math.max(0, i - 1);
  if (move === 'next' && i < last) return i + 1;
  if (p.onComplete === 'stop') return null;
  return p.onComplete === 'reset' ? 0 : last;
}

export function sequenceWarnings(p: SequenceParams, possible: { win: boolean; loss: boolean } = { win: true, loss: true }): string[] {
  if (p.moves) {
    const visiting = new Set<number>();
    const visited = new Set<number>();
    const loops = (i: number): boolean => {
      if (visiting.has(i)) return true;
      if (visited.has(i)) return false;
      visiting.add(i);
      const row = p.moves![i]!;
      const moves = [...(possible.win ? [row.win] : []), ...(possible.loss ? [row.loss] : [])];
      const cycle = moves.some((move) => {
        const next = stepTarget(p, i, move);
        return next !== null && loops(next);
      });
      visiting.delete(i);
      visited.add(i);
      return cycle;
    };
    return loops(0) ? ['반복 경로가 있습니다. 승패가 특정 순서로 이어지면 전략이 스스로 끝나지 않아 세션 종료 조건이 적용됩니다.'] : [];
  }
  if ((possible.win && p.onWin === 'next') || (possible.loss && p.onLoss === 'next')) return [];
  return ['이 수열은 스스로 끝나지 않으며 종료 조건이 세션을 끝냅니다.'];
}

interface SeqState {
  i: number;
  stop: boolean;
}

export class SequenceStrategy extends StatefulStrategy<SeqState> {
  readonly warnings: string[];

  constructor(
    id: string,
    private readonly p: SequenceParams,
    baseUnit = 1,
    possible?: { win: boolean; loss: boolean },
  ) {
    super(id, () => ({ i: 0, stop: false }));
    const errors = validateSequenceParams(p);
    if (errors.length) throw new Error(`sequence: ${errors.join('; ')}`);
    sequenceStake(Math.max(...p.units), baseUnit);
    this.warnings = sequenceWarnings(p, possible);
  }
  override get wantsStop(): boolean {
    return this.s.stop;
  }
  get step(): number {
    return this.s.i;
  }
  nextStake(ctx: StrategyContext): number {
    return sequenceStake(this.p.units[this.s.i]!, ctx.baseUnit);
  }
  onResult(result: BetResult): void {
    const row = this.p.moves?.[this.s.i];
    const move = result === 'win' ? (row?.win ?? this.p.onWin) : (row?.loss ?? this.p.onLoss);
    const next = stepTarget(this.p, this.s.i, move);
    if (next === null) this.s.stop = true;
    else this.s.i = next;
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
