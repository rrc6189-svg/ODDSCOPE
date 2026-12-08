import { RunningStats, type RunningStatsSnapshot } from '@oddscope/core';

export interface SessionStatsSnapshot extends RunningStatsSnapshot {
  // Decimal strings also preserve the exact moments through JSON serialization.
  integerSums?: { sum: string; squares: string };
}

function integerSnapshot(n: number, min: number, max: number, sum: bigint, squares: bigint): SessionStatsSnapshot {
  const count = BigInt(n);
  return {
    n, min, max,
    mean: n === 0 ? 0 : Number(sum) / n,
    m2: n === 0 ? 0 : Number(count * squares - sum * sum) / n,
    integerSums: { sum: String(sum), squares: String(squares) },
  };
}

export class IntegerSessionStats {
  private n = 0;
  private min = Infinity;
  private max = -Infinity;
  private sum = 0n;
  private squares = 0n;

  add(value: number): void {
    const integer = BigInt(value);
    this.n++;
    this.min = Math.min(this.min, value);
    this.max = Math.max(this.max, value);
    this.sum += integer;
    this.squares += integer * integer;
  }

  toJSON(): SessionStatsSnapshot {
    return integerSnapshot(this.n, this.min, this.max, this.sum, this.squares);
  }
}

export function mergeSessionStats(a: SessionStatsSnapshot, b: SessionStatsSnapshot): SessionStatsSnapshot {
  if (a.integerSums && b.integerSums) {
    return integerSnapshot(
      a.n + b.n, Math.min(a.min, b.min), Math.max(a.max, b.max),
      BigInt(a.integerSums.sum) + BigInt(b.integerSums.sum),
      BigInt(a.integerSums.squares) + BigInt(b.integerSums.squares),
    );
  }
  const stats = RunningStats.from(a);
  stats.merge(RunningStats.from(b));
  return stats.toJSON();
}
