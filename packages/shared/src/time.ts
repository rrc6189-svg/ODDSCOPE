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

export function roundsForTime(model: TimeModel): number {
  if (!(model.roundsPerHour > 0) || !(model.maxMinutes >= 0)) {
    throw new Error('roundsPerHour must be > 0 and maxMinutes ≥ 0');
  }
  return Math.floor((model.roundsPerHour * model.maxMinutes) / 60);
}

export function minutesForRounds(rounds: number, roundsPerHour: number): number {
  return (rounds / roundsPerHour) * 60;
}
