/**
 * Streaming aggregation of session results with a bounded memory footprint.
 *
 * - Moments are streamed with integer sums for integer observations and Welford for fractional observations.
 * - Exact quantiles need the per-session values. They are kept while the number of sessions is at most
 *   `memoryLimitSessions`; beyond that a fixed-size uniform reservoir sample of profits is kept instead and
 *   the summary marks quantiles as approximate.
 * - Percentile bands over time use the first `bandSessions` sessions; sample paths the first `samplePaths`.
 *
 * Everything is keyed by the global session index, so splitting a run into chunks (or workers) and merging
 * gives the same arrays as a single run.
 */
import { RunningStats, sessionRng } from '@oddscope/core';
import { REASON_INDEX, TERMINATION_REASONS } from '@oddscope/shared';
import type { CompiledSession } from './compile';
import { IntegerSessionStats, mergeSessionStats, type SessionStatsSnapshot } from './sessionStats';
import type { RoundRecorder, SessionResult } from './types';

export interface CollectOptions {
  /** Number of sessions whose full bankroll path is kept (from index 0). */
  samplePaths: number;
  /** Number of sessions used for percentile bands over time (from index 0). */
  bandSessions: number;
  /** Number of checkpoints (rounds) for bands, including round 0 and maxRounds. */
  checkpoints: number;
  /** Max sessions whose per-session values are kept for exact quantiles. */
  memoryLimitSessions: number;
  /** Max points stored per sample path (longer paths are thinned). */
  maxPathPoints: number;
}

export const DEFAULT_COLLECT: CollectOptions = {
  samplePaths: 20,
  bandSessions: 2000,
  checkpoints: 51,
  memoryLimitSessions: 1_000_000,
  maxPathPoints: 2000,
};

export interface SamplePath {
  sessionIndex: number;
  /** Round numbers of the stored points. */
  rounds: number[];
  bankrolls: number[];
}

export interface AccumulatorSnapshot {
  seed: number;
  startIndex: number;
  /** Sessions actually completed (≤ requested when cancelled). */
  count: number;
  requested: number;
  cancelled: boolean;
  initialBankroll: number;
  stats: {
    profit: SessionStatsSnapshot;
    rounds: SessionStatsSnapshot;
    wagered: SessionStatsSnapshot;
    maxDrawdown: SessionStatsSnapshot;
    longestLosingStreak: SessionStatsSnapshot;
    longestWinningStreak: SessionStatsSnapshot;
    expectedProfit: SessionStatsSnapshot;
    /** profit − Σ E[round profit | stake]: mean 0 for every strategy. */
    residual: SessionStatsSnapshot;
  };
  reasonCounts: number[];
  profitPositive: number;
  profitNegative: number;
  /** Per-session values in session-index order (null when the memory limit was exceeded). */
  perSession: {
    profit: Float64Array;
    rounds: Uint32Array;
    wagered: Float64Array;
    maxDrawdown: Float64Array;
    longestLosingStreak: Uint32Array;
    reasons: Uint8Array;
  } | null;
  /** Uniform sample of profits when per-session arrays are not kept. */
  profitReservoir: Float64Array | null;
  checkpointRounds: number[];
  /** Row-major [bandRows × checkpoints] bankrolls at checkpoints for sessions startIndex.. (< bandSessions). */
  bands: Float64Array;
  bandRows: number;
  samplePaths: SamplePath[];
}

export function checkpointRounds(maxRounds: number, checkpoints: number): number[] {
  const n = Math.max(2, Math.min(checkpoints, maxRounds + 1));
  const out = new Set<number>();
  for (let j = 0; j < n; j++) out.add(Math.round((j * maxRounds) / (n - 1)));
  return [...out].sort((a, b) => a - b);
}

class PathRecorder implements RoundRecorder {
  cpIndex = 1;
  rounds: number[] = [0];
  bankrolls: number[];
  constructor(
    private readonly acc: SimulationAccumulator,
    private readonly bandRow: number | null,
    private readonly keepPath: boolean,
    private readonly stride: number,
    initial: number,
  ) {
    this.bankrolls = [initial];
    if (bandRow !== null) acc.bandValues[bandRow * acc.cps.length] = initial;
  }
  onRound(round: number, bankroll: number): void {
    if (this.bandRow !== null) {
      const cps = this.acc.cps;
      while (this.cpIndex < cps.length && cps[this.cpIndex]! <= round) {
        if (cps[this.cpIndex] === round) this.acc.bandValues[this.bandRow * cps.length + this.cpIndex] = bankroll;
        this.cpIndex++;
      }
    }
    if (this.keepPath && round % this.stride === 0) {
      this.rounds.push(round);
      this.bankrolls.push(bankroll);
    }
  }
  /** After termination the bankroll stays at its final value. */
  finish(finalRound: number, finalBankroll: number): void {
    if (this.bandRow !== null) {
      const cps = this.acc.cps;
      // Checkpoints at or before finalRound were set in onRound; later ones carry the final value.
      for (let j = 1; j < cps.length; j++) {
        if (cps[j]! > finalRound || (cps[j] === finalRound && finalRound === 0)) {
          this.acc.bandValues[this.bandRow * cps.length + j] = finalBankroll;
        }
      }
    }
    if (this.keepPath && this.rounds[this.rounds.length - 1] !== finalRound) {
      this.rounds.push(finalRound);
      this.bankrolls.push(finalBankroll);
    }
  }
}

export class SimulationAccumulator {
  readonly cps: number[];
  readonly bandValues: Float64Array;
  readonly bandRows: number;
  private readonly opts: CollectOptions;
  private readonly keepPerSession: boolean;
  private readonly s = {
    profit: new IntegerSessionStats(),
    rounds: new IntegerSessionStats(),
    wagered: new IntegerSessionStats(),
    maxDrawdown: new IntegerSessionStats(),
    longestLosingStreak: new IntegerSessionStats(),
    longestWinningStreak: new IntegerSessionStats(),
    expectedProfit: new RunningStats(),
    residual: new RunningStats(),
  };
  private readonly reasonCounts = new Array<number>(TERMINATION_REASONS.length).fill(0);
  private profitPositive = 0;
  private profitNegative = 0;
  private count = 0;
  private readonly per: AccumulatorSnapshot['perSession'];
  private readonly reservoir: Float64Array | null;
  private readonly reservoirRng;
  private readonly paths: SamplePath[] = [];
  private readonly stride: number;

  constructor(
    private readonly c: CompiledSession,
    private readonly seed: number,
    private readonly startIndex: number,
    private readonly requested: number,
    opts: Partial<CollectOptions> = {},
  ) {
    this.opts = { ...DEFAULT_COLLECT, ...opts, ...(c.config.model.sequenceModel === 'finite-shoe' ? { samplePaths: 0 } : {}) };
    const maxRounds = c.config.stop.maxRounds;
    this.cps = checkpointRounds(maxRounds, this.opts.checkpoints);
    this.bandRows = Math.max(0, Math.min(startIndex + requested, this.opts.bandSessions) - startIndex);
    this.bandValues = new Float64Array(this.bandRows * this.cps.length);
    this.keepPerSession = requested <= this.opts.memoryLimitSessions;
    this.per = this.keepPerSession
      ? {
          profit: new Float64Array(requested),
          rounds: new Uint32Array(requested),
          wagered: new Float64Array(requested),
          maxDrawdown: new Float64Array(requested),
          longestLosingStreak: new Uint32Array(requested),
          reasons: new Uint8Array(requested),
        }
      : null;
    this.reservoir = this.keepPerSession ? null : new Float64Array(this.opts.memoryLimitSessions);
    this.reservoirRng = sessionRng(seed ^ 0x5eed5eed, startIndex);
    this.stride = Math.max(1, Math.ceil(maxRounds / this.opts.maxPathPoints));
  }

  recorderFor(sessionIndex: number): PathRecorder | undefined {
    const bandRow = sessionIndex < this.opts.bandSessions ? sessionIndex - this.startIndex : null;
    const keepPath = sessionIndex < this.opts.samplePaths;
    if (bandRow === null && !keepPath) return undefined;
    return new PathRecorder(this, bandRow, keepPath, this.stride, this.c.config.initialBankroll);
  }

  add(sessionIndex: number, r: SessionResult, rec?: PathRecorder): void {
    const i = this.count++;
    const s = this.s;
    s.profit.add(r.profit);
    s.rounds.add(r.rounds);
    s.wagered.add(r.wagered);
    s.maxDrawdown.add(r.maxDrawdown);
    s.longestLosingStreak.add(r.longestLosingStreak);
    s.longestWinningStreak.add(r.longestWinningStreak);
    s.expectedProfit.add(r.expectedProfitSum);
    s.residual.add(r.profit - r.expectedProfitSum);
    this.reasonCounts[REASON_INDEX[r.reason]]!++;
    if (r.profit > 0) this.profitPositive++;
    else if (r.profit < 0) this.profitNegative++;
    if (this.per) {
      this.per.profit[i] = r.profit;
      this.per.rounds[i] = r.rounds;
      this.per.wagered[i] = r.wagered;
      this.per.maxDrawdown[i] = r.maxDrawdown;
      this.per.longestLosingStreak[i] = r.longestLosingStreak;
      this.per.reasons[i] = REASON_INDEX[r.reason];
    } else if (this.reservoir) {
      const cap = this.reservoir.length;
      if (i < cap) this.reservoir[i] = r.profit;
      else {
        const j = Math.floor(this.reservoirRng.nextFloat() * (i + 1));
        if (j < cap) this.reservoir[j] = r.profit;
      }
    }
    if (rec) {
      rec.finish(r.rounds, r.finalBankroll);
      if (sessionIndex < this.opts.samplePaths) {
        this.paths.push({ sessionIndex, rounds: rec.rounds, bankrolls: rec.bankrolls });
      }
    }
  }

  snapshot(cancelled: boolean): AccumulatorSnapshot {
    const n = this.count;
    const trimRows = Math.min(this.bandRows, n);
    const per = this.per
      ? {
          profit: this.per.profit.slice(0, n),
          rounds: this.per.rounds.slice(0, n),
          wagered: this.per.wagered.slice(0, n),
          maxDrawdown: this.per.maxDrawdown.slice(0, n),
          longestLosingStreak: this.per.longestLosingStreak.slice(0, n),
          reasons: this.per.reasons.slice(0, n),
        }
      : null;
    return {
      seed: this.seed,
      startIndex: this.startIndex,
      count: n,
      requested: this.requested,
      cancelled,
      initialBankroll: this.c.config.initialBankroll,
      stats: {
        profit: this.s.profit.toJSON(),
        rounds: this.s.rounds.toJSON(),
        wagered: this.s.wagered.toJSON(),
        maxDrawdown: this.s.maxDrawdown.toJSON(),
        longestLosingStreak: this.s.longestLosingStreak.toJSON(),
        longestWinningStreak: this.s.longestWinningStreak.toJSON(),
        expectedProfit: this.s.expectedProfit.toJSON(),
        residual: this.s.residual.toJSON(),
      },
      reasonCounts: [...this.reasonCounts],
      profitPositive: this.profitPositive,
      profitNegative: this.profitNegative,
      perSession: per,
      profitReservoir: this.reservoir ? this.reservoir.slice(0, Math.min(n, this.reservoir.length)) : null,
      checkpointRounds: this.cps,
      bands: this.bandValues.slice(0, trimRows * this.cps.length),
      bandRows: trimRows,
      samplePaths: this.paths,
    };
  }
}

function concatF64(a: Float64Array, b: Float64Array): Float64Array {
  const out = new Float64Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}
function concatU32(a: Uint32Array, b: Uint32Array): Uint32Array {
  const out = new Uint32Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}
function concatU8(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

/**
 * Merge snapshots of contiguous session ranges (e.g. from several workers) into one.
 * Arrays are concatenated in session-index order.
 */
export function mergeSnapshots(snaps: readonly AccumulatorSnapshot[]): AccumulatorSnapshot {
  if (snaps.length === 0) throw new Error('mergeSnapshots: nothing to merge');
  const sorted = [...snaps].sort((a, b) => a.startIndex - b.startIndex);
  let acc = sorted[0]!;
  for (let k = 1; k < sorted.length; k++) {
    const b = sorted[k]!;
    if (b.seed !== acc.seed) throw new Error('mergeSnapshots: different seeds');
    if (b.startIndex !== acc.startIndex + acc.requested) throw new Error('mergeSnapshots: ranges are not contiguous');
    if (acc.cancelled && b.count > 0) throw new Error('mergeSnapshots: cannot append after a cancelled range');
    const stats = {} as AccumulatorSnapshot['stats'];
    for (const key of Object.keys(acc.stats) as (keyof AccumulatorSnapshot['stats'])[]) {
      stats[key] = mergeSessionStats(acc.stats[key], b.stats[key]);
    }
    const per =
      acc.perSession && b.perSession
        ? {
            profit: concatF64(acc.perSession.profit, b.perSession.profit),
            rounds: concatU32(acc.perSession.rounds, b.perSession.rounds),
            wagered: concatF64(acc.perSession.wagered, b.perSession.wagered),
            maxDrawdown: concatF64(acc.perSession.maxDrawdown, b.perSession.maxDrawdown),
            longestLosingStreak: concatU32(acc.perSession.longestLosingStreak, b.perSession.longestLosingStreak),
            reasons: concatU8(acc.perSession.reasons, b.perSession.reasons),
          }
        : null;
    const reservoir = per
      ? null
      : concatF64(
          acc.profitReservoir ?? acc.perSession?.profit ?? new Float64Array(0),
          b.profitReservoir ?? b.perSession?.profit ?? new Float64Array(0),
        );
    acc = {
      seed: acc.seed,
      startIndex: acc.startIndex,
      count: acc.count + b.count,
      requested: acc.requested + b.requested,
      cancelled: acc.cancelled || b.cancelled,
      initialBankroll: acc.initialBankroll,
      stats,
      reasonCounts: acc.reasonCounts.map((x, i) => x + b.reasonCounts[i]!),
      profitPositive: acc.profitPositive + b.profitPositive,
      profitNegative: acc.profitNegative + b.profitNegative,
      perSession: per,
      profitReservoir: reservoir,
      checkpointRounds: acc.checkpointRounds,
      bands: concatF64(acc.bands, b.bands),
      bandRows: acc.bandRows + b.bandRows,
      samplePaths: [...acc.samplePaths, ...b.samplePaths],
    };
  }
  return acc;
}
