/**
 * Prefix aggregator: merges chunk snapshots that arrive in session-index order into one snapshot, with
 * preallocated arrays (no repeated concatenation) and a hard memory bound.
 *
 * It replaces the main-thread `mergeSnapshots` loop of the browser pool (PHASE 3): the pool forwards chunk
 * results to a worker running this class, and only summaries travel back to the UI thread.
 *
 * Equivalence with a single-threaded run (`simulate`):
 *  - moments are merged chunk by chunk with Chan's formula in index order (same operations as mergeSnapshots);
 *  - when the run is at most `memoryLimitSessions`, per-session arrays are identical;
 *  - when it is larger, the profit reservoir is rebuilt with the same algorithm and random stream the single
 *    accumulator uses (Algorithm R, `sessionRng(seed ^ 0x5eed5eed, 0)`), so the sample is identical too.
 */
import { RunningStats, sessionRng } from '@oddscope/core';
import { DEFAULT_COLLECT, type AccumulatorSnapshot, type SamplePath } from './accumulator';

type StatKey = keyof AccumulatorSnapshot['stats'];
const STAT_KEYS: StatKey[] = ['profit', 'rounds', 'wagered', 'maxDrawdown', 'longestLosingStreak', 'longestWinningStreak', 'expectedProfit', 'residual'];

export class PrefixAggregator {
  private stats: Record<StatKey, RunningStats> | null = null;
  private count = 0;
  private requested = 0;
  private cancelled = false;
  private reasonCounts: number[] | null = null;
  private profitPositive = 0;
  private profitNegative = 0;
  private initialBankroll = 0;
  private checkpointRounds: number[] = [];
  private readonly per: NonNullable<AccumulatorSnapshot['perSession']> | null;
  private readonly reservoir: Float64Array | null;
  private readonly reservoirRng;
  /** Approximate reservoir: a chunk without per-session values was merged (only if a chunk exceeded the limit). */
  private reservoirApprox = false;
  private bandParts: Float64Array[] = [];
  private bandRows = 0;
  private paths: SamplePath[] = [];

  constructor(
    readonly seed: number,
    readonly total: number,
    readonly memoryLimitSessions = DEFAULT_COLLECT.memoryLimitSessions,
  ) {
    const keep = total <= memoryLimitSessions;
    this.per = keep
      ? {
          profit: new Float64Array(total),
          rounds: new Uint32Array(total),
          wagered: new Float64Array(total),
          maxDrawdown: new Float64Array(total),
          longestLosingStreak: new Uint32Array(total),
          reasons: new Uint8Array(total),
        }
      : null;
    this.reservoir = keep ? null : new Float64Array(memoryLimitSessions);
    this.reservoirRng = sessionRng(seed ^ 0x5eed5eed, 0);
  }

  get sessions(): number {
    return this.count;
  }

  /** True once a partial/cancelled chunk was added: nothing can follow it. */
  get closed(): boolean {
    return this.cancelled;
  }

  /** Bytes held by the aggregator's arrays (per-session values or reservoir, bands). */
  get retainedBytes(): number {
    let b = 0;
    if (this.per) for (const a of Object.values(this.per)) b += a.byteLength;
    if (this.reservoir) b += this.reservoir.byteLength;
    for (const p of this.bandParts) b += p.byteLength;
    return b;
  }

  add(s: AccumulatorSnapshot): void {
    if (s.seed !== this.seed) throw new Error('PrefixAggregator: different seed');
    if (s.startIndex !== this.requested) throw new Error(`PrefixAggregator: expected chunk at ${this.requested}, got ${s.startIndex}`);
    if (this.cancelled && s.count > 0) throw new Error('PrefixAggregator: cannot append after a cancelled range');
    if (this.stats === null) {
      this.stats = Object.fromEntries(STAT_KEYS.map((k) => [k, RunningStats.from(s.stats[k])])) as Record<StatKey, RunningStats>;
      this.reasonCounts = [...s.reasonCounts];
      this.initialBankroll = s.initialBankroll;
      this.checkpointRounds = s.checkpointRounds;
    } else {
      for (const k of STAT_KEYS) this.stats[k].merge(RunningStats.from(s.stats[k]));
      this.reasonCounts = this.reasonCounts!.map((x, i) => x + s.reasonCounts[i]!);
    }
    const offset = this.count;
    if (this.per) {
      if (!s.perSession) throw new Error('PrefixAggregator: chunk without per-session values in exact mode');
      this.per.profit.set(s.perSession.profit, offset);
      this.per.rounds.set(s.perSession.rounds, offset);
      this.per.wagered.set(s.perSession.wagered, offset);
      this.per.maxDrawdown.set(s.perSession.maxDrawdown, offset);
      this.per.longestLosingStreak.set(s.perSession.longestLosingStreak, offset);
      this.per.reasons.set(s.perSession.reasons, offset);
    } else if (this.reservoir) {
      const values = s.perSession?.profit ?? s.profitReservoir ?? new Float64Array(0);
      if (!s.perSession) this.reservoirApprox = true;
      const cap = this.reservoir.length;
      for (let t = 0; t < values.length; t++) {
        const i = offset + t;
        if (i < cap) this.reservoir[i] = values[t]!;
        else {
          const j = Math.floor(this.reservoirRng.nextFloat() * (i + 1));
          if (j < cap) this.reservoir[j] = values[t]!;
        }
      }
    }
    this.count += s.count;
    this.requested += s.requested;
    this.cancelled = this.cancelled || s.cancelled || s.count < s.requested;
    this.profitPositive += s.profitPositive;
    this.profitNegative += s.profitNegative;
    if (s.bandRows > 0) {
      this.bandParts.push(s.bands);
      this.bandRows += s.bandRows;
    }
    if (s.samplePaths.length) this.paths = [...this.paths, ...s.samplePaths];
  }

  /** Snapshot of the merged prefix. Arrays are views (no copy); do not mutate them. */
  snapshot(): AccumulatorSnapshot {
    if (this.stats === null) throw new Error('PrefixAggregator: nothing merged yet');
    const n = this.count;
    let bands: Float64Array;
    if (this.bandParts.length === 1) bands = this.bandParts[0]!;
    else {
      bands = new Float64Array(this.bandParts.reduce((a, p) => a + p.length, 0));
      let o = 0;
      for (const p of this.bandParts) {
        bands.set(p, o);
        o += p.length;
      }
      this.bandParts = bands.length ? [bands] : [];
    }
    return {
      seed: this.seed,
      startIndex: 0,
      count: n,
      requested: this.requested,
      cancelled: this.cancelled,
      initialBankroll: this.initialBankroll,
      stats: Object.fromEntries(STAT_KEYS.map((k) => [k, this.stats![k].toJSON()])) as AccumulatorSnapshot['stats'],
      reasonCounts: [...this.reasonCounts!],
      profitPositive: this.profitPositive,
      profitNegative: this.profitNegative,
      perSession: this.per
        ? {
            profit: this.per.profit.subarray(0, n),
            rounds: this.per.rounds.subarray(0, n),
            wagered: this.per.wagered.subarray(0, n),
            maxDrawdown: this.per.maxDrawdown.subarray(0, n),
            longestLosingStreak: this.per.longestLosingStreak.subarray(0, n),
            reasons: this.per.reasons.subarray(0, n),
          }
        : null,
      profitReservoir: this.reservoir ? this.reservoir.subarray(0, Math.min(n, this.reservoir.length)) : null,
      checkpointRounds: this.checkpointRounds,
      bands,
      bandRows: this.bandRows,
      samplePaths: this.paths,
    };
  }

  /** Whether the reservoir had to fall back to merging chunk reservoirs (approximate, flagged in summaries). */
  get approximateReservoir(): boolean {
    return this.reservoirApprox;
  }
}
