/**
 * Deterministic pseudo-random number generation.
 *
 * `Math.random()` is banned inside the simulation for the obvious reason. Every
 * random draw a system makes — miss chance, spawn scatter, unit chatter
 * selection — must come from a generator seeded identically on all clients and
 * advanced in exactly the same order.
 *
 * That last part is the subtle one. Two clients that make the *same* draws in
 * a *different order* diverge just as badly as two clients with different
 * seeds. Hence `Rng.fork`: give each subsystem its own stream so that adding a
 * draw in one place cannot shift the sequence another place depends on.
 */

import * as F from './fixed.js';
import type { Fixed } from './fixed.js';

/** Serialisable generator state — four int32 words of xorshift128. */
export interface RngState {
  a: number;
  b: number;
  c: number;
  d: number;
}

/**
 * xorshift128.
 *
 * Chosen over a fancier generator because every operation is a 32-bit shift or
 * xor: no multiplication, no float, nothing whose result could differ between
 * a JIT and an interpreter. Statistical quality is far beyond what gameplay
 * randomness needs.
 */
export class Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(seed: number) {
    // Scramble the seed so that adjacent seeds (player 1, player 2, ...) do not
    // produce correlated early output.
    let x = (seed | 0) === 0 ? 0x9e3779b9 : seed | 0;
    x = (x ^ 0x9e3779b9) | 0;
    this.a = mix(x, 1);
    this.b = mix(x, 2);
    this.c = mix(x, 3);
    this.d = mix(x, 4);
    // Discard the first outputs, which retain visible structure from the seed.
    for (let i = 0; i < 16; i++) this.nextUint32();
  }

  static fromState(state: RngState): Rng {
    const rng = Object.create(Rng.prototype) as Rng;
    return Object.assign(rng, state);
  }

  getState(): RngState {
    return { a: this.a, b: this.b, c: this.c, d: this.d };
  }

  setState(state: RngState): void {
    this.a = state.a;
    this.b = state.b;
    this.c = state.c;
    this.d = state.d;
  }

  /**
   * Derive an independent stream from this one.
   *
   * The parent advances by exactly one draw regardless of how much the child is
   * used, so subsystems stay decoupled.
   */
  fork(): Rng {
    return new Rng(this.nextUint32());
  }

  /** Raw 32-bit output, as an unsigned integer. */
  nextUint32(): number {
    let t = this.d;
    const s = this.a;
    this.d = this.c;
    this.c = this.b;
    this.b = s;
    t ^= t << 11;
    t ^= t >>> 8;
    this.a = (t ^ s ^ (s >>> 19)) | 0;
    return this.a >>> 0;
  }

  /** Uniform integer in `[0, bound)`. Returns 0 for a non-positive bound. */
  nextInt(bound: number): number {
    const n = bound | 0;
    if (n <= 0) return 0;

    // A power of two divides 2^32 exactly, so masking is already unbiased and
    // needs no rejection loop.
    if ((n & (n - 1)) === 0) return this.nextUint32() & (n - 1);

    // Otherwise reject the ragged tail: plain modulo biases toward small values
    // when `n` does not divide 2^32, which shows up in things like spawn
    // scatter. `limit` is kept as a plain double — coercing it to uint32 would
    // wrap 2^32 to 0 and spin here forever.
    const limit = 0x100000000 - (0x100000000 % n);
    let value = this.nextUint32();
    while (value >= limit) value = this.nextUint32();
    return value % n;
  }

  /** Uniform integer in `[lo, hi]`, inclusive on both ends. */
  nextRange(lo: number, hi: number): number {
    if (hi <= lo) return lo | 0;
    return (lo | 0) + this.nextInt((hi | 0) - (lo | 0) + 1);
  }

  /** Uniform Fixed in `[0, 1)`. */
  nextFixed(): Fixed {
    return (this.nextUint32() >>> 16) as Fixed;
  }

  /** Uniform Fixed in `[lo, hi)`. */
  nextFixedRange(lo: Fixed, hi: Fixed): Fixed {
    return F.add(lo, F.mul(F.sub(hi, lo), this.nextFixed()));
  }

  /** True with probability `numerator / denominator`. */
  chance(numerator: number, denominator: number): boolean {
    if (denominator <= 0) return false;
    return this.nextInt(denominator) < numerator;
  }

  /** Uniform binary angle. */
  nextAngle(): F.Angle {
    return F.normalizeAngle(this.nextUint32());
  }

  /** Pick an element uniformly. Returns `undefined` for an empty list. */
  pick<T>(items: readonly T[]): T | undefined {
    if (items.length === 0) return undefined;
    return items[this.nextInt(items.length)];
  }

  /**
   * Fisher-Yates shuffle, in place.
   *
   * Note this mutates the array you pass. Only ever shuffle a list whose order
   * is itself deterministic — shuffling `Object.keys(...)` is a desync waiting
   * to happen no matter how good the generator is.
   */
  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = this.nextInt(i + 1);
      const tmp = items[i]!;
      items[i] = items[j]!;
      items[j] = tmp;
    }
    return items;
  }
}

function mix(seed: number, salt: number): number {
  let h = (seed ^ Math.imul(salt, 0x85ebca6b)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 13), 0x45d9f3b);
  return (h ^ (h >>> 16)) | 0;
}
