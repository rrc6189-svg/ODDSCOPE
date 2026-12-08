/**
 * Time model (prepared for the UI in a later phase).
 *
 * The engine counts rounds, not seconds. A time limit is converted to a round limit with an explicit,
 * user-editable assumption about how many rounds are played per hour. The assumption is always shown.
 */
export interface TimeModel {
  /** Assumed rounds per hour (user editable). */
  roundsPerHour: number;
  /** Session time limit in minutes. */
  maxMinutes: number;
}

export const MAX_SESSION_ROUNDS = 100_000;

function boundedTimeValue(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) {
    throw new RangeError(`${label} 값은 0 이상이며 안전한 수 범위 안에 있어야 합니다.`);
  }
}

export function roundsForTime(model: TimeModel): number {
  boundedTimeValue(model.roundsPerHour, '시간당 회차');
  boundedTimeValue(model.maxMinutes, '제한 시간');
  if (model.roundsPerHour === 0) throw new RangeError('시간당 회차는 0보다 커야 합니다.');
  const rounds = Math.floor((model.roundsPerHour * model.maxMinutes) / 60);
  if (rounds > MAX_SESSION_ROUNDS) throw new RangeError(`시간을 환산한 회차는 ${MAX_SESSION_ROUNDS} 이하여야 합니다.`);
  return rounds;
}

export function minutesForRounds(rounds: number, roundsPerHour: number): number {
  if (!Number.isSafeInteger(rounds) || rounds < 0 || rounds > MAX_SESSION_ROUNDS) {
    throw new RangeError(`회차는 0부터 ${MAX_SESSION_ROUNDS}까지의 정수여야 합니다.`);
  }
  boundedTimeValue(roundsPerHour, '시간당 회차');
  if (roundsPerHour === 0) throw new RangeError('시간당 회차는 0보다 커야 합니다.');
  const minutes = (rounds / roundsPerHour) * 60;
  boundedTimeValue(minutes, '환산 시간');
  return minutes;
}
