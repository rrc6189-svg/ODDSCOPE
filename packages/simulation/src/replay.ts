/**
 * Session replay (graph I): re-run ONE already-simulated session round by round.
 * Session i of a run uses only `sessionRng(seed, i)`, so replaying index i with the same config and seed
 * reproduces exactly the session that was counted in the Monte Carlo result — nothing new is simulated.
 */
import { sessionRng } from '@oddscope/core';
import type { TerminationReason } from '@oddscope/shared';
import { compileSession, type CompiledSession } from './compile';
import { runSession } from './session';
import type { SessionConfig } from './types';

export interface ReplayRound {
  round: number;
  stake: number;
  outcomeId: string;
  /** Net profit of the round (main + side bets). */
  profit: number;
  bankroll: number;
  cumulativeProfit: number;
  peak: number;
  drawdown: number;
  maxDrawdownSoFar: number;
}

export interface SessionReplay {
  sessionIndex: number;
  seed: number;
  initialBankroll: number;
  rounds: ReplayRound[];
  reason: TerminationReason;
  /** Round after which the session stopped (0 = before the first bet). */
  endRound: number;
  finalBankroll: number;
}

/** Longest session that is replayed in full (longer sessions are refused rather than silently thinned). */
export const REPLAY_MAX_ROUNDS = 100_000;

export function replaySession(cfg: SessionConfig | CompiledSession, seed: number, sessionIndex: number): SessionReplay {
  const c = 'createStrategy' in cfg ? cfg : compileSession(cfg);
  if (c.config.model.sequenceModel === 'finite-shoe') throw new Error('유한 슈는 여러 무작위 슈의 집계로만 제공합니다.');
  if (!(Number.isInteger(sessionIndex) && sessionIndex >= 0)) throw new Error('sessionIndex must be a non-negative integer');
  const outcomes = c.config.model.outcomes;
  const init = c.config.initialBankroll;
  const rounds: ReplayRound[] = [];
  let peak = init;
  let maxDd = 0;
  const res = runSession(c, sessionRng(seed, sessionIndex), {
    onRound(round, bankroll, stake, outcomeIndex, profit) {
      if (bankroll > peak) peak = bankroll;
      const dd = peak - bankroll;
      if (dd > maxDd) maxDd = dd;
      rounds.push({ round, stake, outcomeId: outcomes[outcomeIndex]!.id, profit, bankroll, cumulativeProfit: bankroll - init, peak, drawdown: dd, maxDrawdownSoFar: maxDd });
    },
  });
  return { sessionIndex, seed, initialBankroll: init, rounds, reason: res.reason, endRound: res.rounds, finalBankroll: res.finalBankroll };
}
