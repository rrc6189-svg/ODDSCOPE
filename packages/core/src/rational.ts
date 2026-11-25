/**
 * Exact rational arithmetic on BigInt. Used where floating point would lose exactness:
 * combinatorial game probabilities (e.g. 8-deck baccarat has 4.998×10^18 card orderings, beyond 2^53).
 */
function gcd(a: bigint, b: bigint): bigint {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b !== 0n) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a;
}

export class Rational {
  readonly num: bigint;
  readonly den: bigint;

  constructor(num: bigint | number, den: bigint | number = 1n) {
    let n = typeof num === 'number' ? toBigIntExact(num) : num;
    let d = typeof den === 'number' ? toBigIntExact(den) : den;
    if (d === 0n) throw new RangeError('Rational: zero denominator');
    if (d < 0n) {
      n = -n;
      d = -d;
    }
    const g = gcd(n, d);
    this.num = g > 1n ? n / g : n;
    this.den = g > 1n ? d / g : d;
  }

  static readonly ZERO = new Rational(0n, 1n);
  static readonly ONE = new Rational(1n, 1n);

  add(o: Rational): Rational {
    return new Rational(this.num * o.den + o.num * this.den, this.den * o.den);
  }
  sub(o: Rational): Rational {
    return new Rational(this.num * o.den - o.num * this.den, this.den * o.den);
  }
  mul(o: Rational): Rational {
    return new Rational(this.num * o.num, this.den * o.den);
  }
  div(o: Rational): Rational {
    if (o.num === 0n) throw new RangeError('Rational: division by zero');
    return new Rational(this.num * o.den, this.den * o.num);
  }
  neg(): Rational {
    return new Rational(-this.num, this.den);
  }
  equals(o: Rational): boolean {
    return this.num === o.num && this.den === o.den;
  }
  compare(o: Rational): number {
    const l = this.num * o.den;
    const r = o.num * this.den;
    return l < r ? -1 : l > r ? 1 : 0;
  }

  /** Closest double (correct to ~1 ulp even when num/den exceed 2^53). */
  toNumber(): number {
    const n = this.num;
    const d = this.den;
    const absN = n < 0n ? -n : n;
    if (absN <= BigInt(Number.MAX_SAFE_INTEGER) && d <= BigInt(Number.MAX_SAFE_INTEGER)) {
      return Number(n) / Number(d);
    }
    // Scale so the integer quotient carries ≥ 64 significant bits.
    const shift = BigInt(Math.max(0, d.toString(2).length - absN.toString(2).length + 64));
    const q = (absN << shift) / d;
    const v = Number(q) / 2 ** Number(shift);
    return n < 0n ? -v : v;
  }

  /** Decimal string truncated to `digits` places (for reports). */
  toFixed(digits: number): string {
    const neg = this.num < 0n;
    const absN = neg ? -this.num : this.num;
    const scale = 10n ** BigInt(digits);
    const scaled = (absN * scale * 10n) / this.den; // one guard digit
    const rounded = (scaled + 5n) / 10n; // round half up
    const intPart = rounded / scale;
    const frac = (rounded % scale).toString().padStart(digits, '0');
    return `${neg ? '-' : ''}${intPart}${digits > 0 ? '.' + frac : ''}`;
  }

  toString(): string {
    return this.den === 1n ? this.num.toString() : `${this.num}/${this.den}`;
  }
}

function toBigIntExact(x: number): bigint {
  if (!Number.isSafeInteger(x)) throw new RangeError(`Rational: ${x} is not a safe integer`);
  return BigInt(x);
}

export function rational(num: bigint | number, den: bigint | number = 1n): Rational {
  return new Rational(num, den);
}
