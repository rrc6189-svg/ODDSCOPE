/**
 * Seedable pseudo-random number generation.
 *
 * Generator: xoshiro128** 1.1 (Blackman & Vigna), 32-bit state words — fast in JavaScript because every
 * operation stays in int32 arithmetic. Seeding uses splitmix32 so that any 32-bit seed gives a well-mixed state.
 *
 * Reproducibility contract: a session is identified by (seed, sessionIndex). Its random stream is derived
 * from those two numbers only, so results do not depend on how sessions are split across workers/chunks,
 * and every strategy compared under the same seed sees the same sequence of game outcomes
 * (common random numbers).
 *
 * Not cryptographically secure — for simulation only.
 */

function rotl(x: number, k: number): number {
  return (x << k) | (x >>> (32 - k));
}

/** splitmix32 step: returns [next state, output]. */
function splitmix32(state: number): [number, number] {
  const s = (state + 0x9e3779b9) | 0;
  let z = s;
  z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
  z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
  z = z ^ (z >>> 15);
  return [s, z >>> 0];
}

const TWO_POW_32 = 4294967296;

export class Xoshiro128 {
  private s0: number;
  private s1: number;
  private s2: number;
  private s3: number;

  /** Construct from an explicit 4-word state (must not be all zero). */
  constructor(s0: number, s1: number, s2: number, s3: number) {
    if ((s0 | s1 | s2 | s3) === 0) throw new Error('xoshiro128 state must not be all zero');
    this.s0 = s0 | 0;
    this.s1 = s1 | 0;
    this.s2 = s2 | 0;
    this.s3 = s3 | 0;
  }

  static fromSeed(seed: number): Xoshiro128 {
    let st = seed | 0;
    const out: number[] = [];
    for (let i = 0; i < 4; i++) {
      const [ns, v] = splitmix32(st);
      st = ns;
      out.push(v);
    }
    if ((out[0]! | out[1]! | out[2]! | out[3]!) === 0) out[0] = 1;
    return new Xoshiro128(out[0]!, out[1]!, out[2]!, out[3]!);
  }

  /** Next uniformly distributed unsigned 32-bit integer. */
  nextU32(): number {
    const result = Math.imul(rotl(Math.imul(this.s1, 5), 7), 9) >>> 0;
    const t = this.s1 << 9;
    this.s2 ^= this.s0;
    this.s3 ^= this.s1;
    this.s1 ^= this.s2;
    this.s0 ^= this.s3;
    this.s2 ^= t;
    this.s3 = rotl(this.s3, 11);
    return result;
  }

  /** Uniform double in [0, 1) with 32 bits of resolution (2^-32 ≈ 2.3e-10). */
  nextFloat(): number {
    return this.nextU32() / TWO_POW_32;
  }

  /** Uniform double in [0, 1) with 53 bits of resolution (uses two draws). */
  nextFloat53(): number {
    const a = this.nextU32() >>> 5; // 27 bits
    const b = this.nextU32() >>> 6; // 26 bits
    return (a * 67108864 + b) / 9007199254740992;
  }

  /** Advance the state by 2^64 steps (non-overlapping sub-streams). */
  jump(): void {
    const JUMP = [0x8764000b, 0xf542d2d3, 0x6fa035c3, 0x77f2db5b];
    let a = 0,
      b = 0,
      c = 0,
      d = 0;
    for (const word of JUMP) {
      for (let bit = 0; bit < 32; bit++) {
        if ((word >>> bit) & 1) {
          a ^= this.s0;
          b ^= this.s1;
          c ^= this.s2;
          d ^= this.s3;
        }
        this.nextU32();
      }
    }
    this.s0 = a;
    this.s1 = b;
    this.s2 = c;
    this.s3 = d;
  }

  getState(): [number, number, number, number] {
    return [this.s0 >>> 0, this.s1 >>> 0, this.s2 >>> 0, this.s3 >>> 0];
  }

  clone(): Xoshiro128 {
    return new Xoshiro128(this.s0, this.s1, this.s2, this.s3);
  }
}

/** Minimal interface the simulation needs; lets tests inject scripted outcome sequences. */
export interface UniformSource {
  nextFloat(): number;
}

/**
 * RNG for one simulated session, determined only by (seed, sessionIndex).
 * The two inputs are mixed through splitmix32 twice so neighbouring indices give unrelated streams.
 */
export function sessionRng(seed: number, sessionIndex: number): Xoshiro128 {
  const [s1, h1] = splitmix32(seed | 0);
  const [, h2] = splitmix32((h1 ^ Math.imul(sessionIndex | 0, 0x85ebca6b)) | 0);
  let st = (h2 ^ s1) | 0;
  const words: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [ns, v] = splitmix32(st ^ Math.imul(i + 1, 0xc2b2ae35));
    st = ns;
    words.push(v);
  }
  if ((words[0]! | words[1]! | words[2]! | words[3]!) === 0) words[0] = 1;
  return new Xoshiro128(words[0]!, words[1]!, words[2]!, words[3]!);
}

/** A scripted source for tests: returns the given values in order (cycling). */
export class ScriptedUniform implements UniformSource {
  private i = 0;
  constructor(private readonly values: readonly number[]) {
    if (values.length === 0) throw new Error('ScriptedUniform needs at least one value');
  }
  nextFloat(): number {
    const v = this.values[this.i % this.values.length]!;
    this.i++;
    return v;
  }
}
