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

/** |v| ≤ this keeps v² below 2^53, so the square is exact as a double. */
const EXACT_SQUARE_LIMIT = 94_906_265;

export class IntegerSessionStats {
  private n = 0;
  private min = Infinity;
  private max = -Infinity;
  private sum = 0n;
  private squares = 0n;
  // Exact fast path: integer partial sums held as doubles while every intermediate stays a safe integer,
  // moved into the BigInt totals before they could leave that range. Results are identical to pure BigInt.
  private fastSum = 0;
  private fastSquares = 0;

  add(value: number): void {
    this.n++;
    if (value < this.min) this.min = value;
    if (value > this.max) this.max = value;
    if (value <= EXACT_SQUARE_LIMIT && value >= -EXACT_SQUARE_LIMIT) {
      const square = value * value;
      if (this.fastSquares + square > Number.MAX_SAFE_INTEGER || Math.abs(this.fastSum + value) > Number.MAX_SAFE_INTEGER) this.flush();
      this.fastSum += value;
      this.fastSquares += square;
      return;
    }
    const integer = BigInt(value);
    this.sum += integer;
    this.squares += integer * integer;
  }

  private flush(): void {
    this.sum += BigInt(this.fastSum);
    this.squares += BigInt(this.fastSquares);
    this.fastSum = 0;
    this.fastSquares = 0;
  }

  toJSON(): SessionStatsSnapshot {
    return integerSnapshot(this.n, this.min, this.max, this.sum + BigInt(this.fastSum), this.squares + BigInt(this.fastSquares));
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
