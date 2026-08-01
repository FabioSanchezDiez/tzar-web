/**
 * Q16.16 signed fixed-point arithmetic.
 *
 * The simulation may not use `number` as a real, ever. IEEE-754 doubles are
 * reproducible for `+ - * /` but not for `Math.sin`, `Math.pow`, `Math.hypot`
 * and friends, whose results the spec leaves implementation-defined. One
 * ULP of drift between two players is a desynchronised match ten minutes
 * later. So: every quantity in `@tzar/sim` is a `Fixed`, and every operation
 * on it lives in this file.
 *
 * A `Fixed` is a plain int32 holding `value * 65536`. Range is roughly
 * ±32768 with a resolution of ~1.5e-5, which for a map measured in tiles is
 * ample: sub-millimetre precision over a 32k-tile world.
 */

/** A Q16.16 fixed-point number. Structurally an int32; branded for safety. */
export type Fixed = number & { readonly __fixed: unique symbol };

/** Number of fractional bits. */
export const FRACTIONAL_BITS = 16;

/** 1.0 in Q16.16. */
export const ONE = 65536 as Fixed;
export const ZERO = 0 as Fixed;
export const HALF = 32768 as Fixed;
export const TWO = 131072 as Fixed;

/** Smallest representable positive value. */
export const EPSILON = 1 as Fixed;

export const MAX_FIXED = 0x7fffffff as Fixed;
export const MIN_FIXED = -0x80000000 as Fixed;

/** π in Q16.16 (205887 = round(π * 65536)). */
export const PI = 205887 as Fixed;
/** 2π in Q16.16. */
export const TAU = 411775 as Fixed;
/** π/2 in Q16.16. */
export const HALF_PI = 102944 as Fixed;

/** Reinterpret a raw int32 as a Fixed without conversion. */
export function raw(value: number): Fixed {
  return (value | 0) as Fixed;
}

/** Convert an integer to Fixed. */
export function fromInt(value: number): Fixed {
  return ((value | 0) << FRACTIONAL_BITS) as Fixed;
}

/**
 * Convert a fraction `numerator / denominator` to Fixed.
 *
 * This is how content definitions should express non-integers. Writing
 * `fromRatio(15, 10)` instead of `fromFloat(1.5)` keeps the authored data
 * exact and reviewable, with no float ever entering the pipeline.
 */
export function fromRatio(numerator: number, denominator: number): Fixed {
  return Math.floor(((numerator | 0) * 65536) / (denominator | 0)) as Fixed;
}

/**
 * Convert a JS float to Fixed.
 *
 * Only legal at content-authoring and rendering boundaries, never inside a
 * running simulation: the rounding is exact and deterministic, but taking a
 * float as *input* means a float was computed somewhere it shouldn't have been.
 */
export function fromFloat(value: number): Fixed {
  return Math.round(value * 65536) as Fixed;
}

/** Convert to a float. Rendering and UI only — never feed the result back in. */
export function toFloat(a: Fixed): number {
  return a / 65536;
}

/** Truncate toward negative infinity to an integer. */
export function floorToInt(a: Fixed): number {
  return a >> FRACTIONAL_BITS;
}

/** Round half-up to an integer. */
export function roundToInt(a: Fixed): number {
  return (a + HALF) >> FRACTIONAL_BITS;
}

/** Round toward positive infinity to an integer. */
export function ceilToInt(a: Fixed): number {
  return (a + ONE - 1) >> FRACTIONAL_BITS;
}

/** Discard the fractional part, toward negative infinity. */
export function floor(a: Fixed): Fixed {
  return (a & ~(ONE - 1)) as Fixed;
}

/** The fractional part, always in [0, 1). */
export function fract(a: Fixed): Fixed {
  return (a & (ONE - 1)) as Fixed;
}

export function add(a: Fixed, b: Fixed): Fixed {
  return ((a + b) | 0) as Fixed;
}

export function sub(a: Fixed, b: Fixed): Fixed {
  return ((a - b) | 0) as Fixed;
}

export function neg(a: Fixed): Fixed {
  return (-a | 0) as Fixed;
}

export function abs(a: Fixed): Fixed {
  return (a < 0 ? -a : a) as Fixed;
}

export function sign(a: Fixed): number {
  return a < 0 ? -1 : a > 0 ? 1 : 0;
}

/**
 * Multiply two Fixed values.
 *
 * The naive `(a * b) / 65536` is wrong: the intermediate product reaches 2^62
 * and doubles only carry 53 bits of mantissa, so it silently rounds. We split
 * both operands into 16-bit halves and recombine with `Math.imul`, which keeps
 * every partial product inside int32 and makes the result exact.
 *
 * Rounds toward negative infinity.
 */
export function mul(a: Fixed, b: Fixed): Fixed {
  const ah = a >> 16;
  const al = a & 0xffff;
  const bh = b >> 16;
  const bl = b & 0xffff;

  // (ah·2^16 + al)(bh·2^16 + bl) / 2^16
  //   = ah·bh·2^16 + ah·bl + al·bh + (al·bl)/2^16
  return (((Math.imul(ah, bh) << 16) +
    Math.imul(ah, bl) +
    Math.imul(al, bh) +
    ((Math.imul(al, bl) >>> 16))) | 0) as Fixed;
}

/**
 * Divide two Fixed values, rounding toward negative infinity.
 *
 * `a * 65536` peaks at 2^47, comfortably exact in a double, and IEEE-754
 * division plus `Math.floor` are both exactly specified — so this is
 * reproducible despite going through float.
 *
 * Division by zero saturates rather than producing Infinity/NaN, which would
 * poison the simulation state and desync everyone who took a different branch.
 */
export function div(a: Fixed, b: Fixed): Fixed {
  if (b === 0) return (a < 0 ? MIN_FIXED : MAX_FIXED) as Fixed;
  return Math.floor((a * 65536) / b) as Fixed;
}

/** Multiply by a plain integer. Cheaper than `mul` when the factor is whole. */
export function mulInt(a: Fixed, n: number): Fixed {
  return (Math.imul(a, n | 0) | 0) as Fixed;
}

/** Divide by a plain integer, rounding toward negative infinity. */
export function divInt(a: Fixed, n: number): Fixed {
  if (n === 0) return (a < 0 ? MIN_FIXED : MAX_FIXED) as Fixed;
  return Math.floor(a / (n | 0)) as Fixed;
}

/** `a * numerator / denominator`, computed without intermediate overflow. */
export function scale(a: Fixed, numerator: number, denominator: number): Fixed {
  if (denominator === 0) return ZERO;
  return Math.floor((a * numerator) / denominator) as Fixed;
}

export function min(a: Fixed, b: Fixed): Fixed {
  return (a < b ? a : b) as Fixed;
}

export function max(a: Fixed, b: Fixed): Fixed {
  return (a > b ? a : b) as Fixed;
}

export function clamp(a: Fixed, lo: Fixed, hi: Fixed): Fixed {
  return (a < lo ? lo : a > hi ? hi : a) as Fixed;
}

/** Linear interpolation. `t` is a Fixed in [0, 1]. */
export function lerp(a: Fixed, b: Fixed, t: Fixed): Fixed {
  return add(a, mul(sub(b, a), t));
}

/**
 * Floor of the integer square root of a non-negative integer up to 2^52.
 *
 * Digit-by-digit binary restoring method. It never calls `Math.sqrt` (whose
 * precision the spec does not pin down) and every intermediate stays below
 * 2^53, so plain doubles hold them exactly and the result is bit-identical on
 * every engine. `bit` is always an exact power of four, which makes the `/4`
 * and `/2` steps exact too.
 *
 * Exported because callers working with raw squared magnitudes — which
 * overflow Q16.16 long before the distances they represent get interesting —
 * need to reach it directly. See `vec2.length`.
 */
export function isqrt(n: number): number {
  if (n <= 0) return 0;

  let remainder = n;
  let bit = 1;
  while (bit * 4 <= remainder) bit *= 4;

  let result = 0;
  while (bit !== 0) {
    const trial = result + bit;
    if (remainder >= trial) {
      remainder -= trial;
      result = Math.floor(result / 2) + bit;
    } else {
      result = Math.floor(result / 2);
    }
    bit = Math.floor(bit / 4);
  }
  return result;
}

/**
 * Square root of a Fixed value, rounded toward negative infinity.
 *
 * `sqrt(x)` in Q16.16 is `isqrt(x · 2^16)`: the input shifted up by the
 * fractional bits, whose square root then lands back in Q16.16 scale.
 */
export function sqrt(a: Fixed): Fixed {
  if (a <= 0) return ZERO;
  return isqrt(a * 65536) as Fixed;
}

// --- Trigonometry -----------------------------------------------------------
//
// Angles are *binary angles*: a full turn is 65536 units, so wrapping is a
// mask and there is no accumulated error from repeatedly adding a fractional
// π. Callers deal in `Angle`, never radians.

/** A binary angle. 65536 units to a full turn. */
export type Angle = number & { readonly __angle: unique symbol };

export const ANGLE_TURN = 65536;
export const ANGLE_MASK = 65535;

export function angleFromTurns(numerator: number, denominator: number): Angle {
  return (Math.floor((numerator * ANGLE_TURN) / denominator) & ANGLE_MASK) as Angle;
}

/** Wrap a raw number into a valid binary angle. */
export function normalizeAngle(a: number): Angle {
  return (a & ANGLE_MASK) as Angle;
}

/** Shortest signed difference `a - b`, in (-32768, 32768]. */
export function angleDelta(a: Angle, b: Angle): number {
  return (((a - b + 32768) & ANGLE_MASK) - 32768) | 0;
}

/**
 * Quarter-wave sine table, 1024 entries covering [0, π/2] in Q16.16.
 *
 * Built at module load from a fixed-point Taylor series rather than from
 * `Math.sin`, precisely because `Math.sin` is not required to agree between
 * engines. The table is therefore identical on every platform, and generating
 * it costs microseconds.
 */
const QUARTER_ENTRIES = 1024;
const SINE_TABLE = buildSineTable();

function buildSineTable(): Int32Array {
  const table = new Int32Array(QUARTER_ENTRIES + 1);
  const sixth = fromRatio(1, 6);
  const oneOver120 = fromRatio(1, 120);
  const oneOver5040 = fromRatio(1, 5040);

  for (let i = 0; i <= QUARTER_ENTRIES; i++) {
    // x = (i / 1024) * (π/2), in Q16.16.
    const x = scale(HALF_PI, i, QUARTER_ENTRIES);
    const x2 = mul(x, x);
    const x3 = mul(x2, x);
    const x5 = mul(x3, x2);
    const x7 = mul(x5, x2);

    // sin x ≈ x - x³/6 + x⁵/120 - x⁷/5040
    // Truncated after the 7th-order term the residual is ~1e-7 over [0, π/2],
    // an order of magnitude below Q16.16 resolution.
    let s = sub(x, mul(x3, sixth));
    s = add(s, mul(x5, oneOver120));
    s = sub(s, mul(x7, oneOver5040));
    table[i] = clamp(s, ZERO, ONE);
  }
  table[QUARTER_ENTRIES] = ONE;
  return table;
}

/** Sine of a binary angle, as Fixed in [-1, 1]. */
export function sin(angle: Angle): Fixed {
  const a = angle & ANGLE_MASK;
  const quadrant = a >>> 14; // 0..3
  const within = a & 0x3fff; // 0..16383 within the quadrant

  // Map the quadrant onto the [0, π/2] table, mirroring and negating.
  const index = quadrant === 1 || quadrant === 3
    ? QUARTER_ENTRIES - ((within * QUARTER_ENTRIES) >>> 14)
    : (within * QUARTER_ENTRIES) >>> 14;

  const value = SINE_TABLE[index] ?? 0;
  return (quadrant >= 2 ? -value : value) as Fixed;
}

/** Cosine of a binary angle, as Fixed in [-1, 1]. */
export function cos(angle: Angle): Fixed {
  return sin(normalizeAngle(angle + 16384));
}

/**
 * Two-argument arctangent, returning a binary angle.
 *
 * Uses the classic `z / (1 + 0.28125·z²)` approximation on the reduced octant.
 * Peak error is around 0.005 rad — far tighter than the 8 to 32 sprite facings
 * anything downstream actually resolves to, and exact in fixed point.
 */
export function atan2(y: Fixed, x: Fixed): Angle {
  if (x === 0 && y === 0) return 0 as Angle;

  const ax = abs(x);
  const ay = abs(y);
  const k = fromRatio(28125, 100000); // 0.28125

  let angle: number;
  if (ax >= ay) {
    const z = div(ay, ax);
    const approx = div(z, add(ONE, mul(k, mul(z, z))));
    // approx is a Fixed in radians; convert radians -> binary angle.
    angle = radiansToBinary(approx);
  } else {
    const z = div(ax, ay);
    const approx = div(z, add(ONE, mul(k, mul(z, z))));
    angle = 16384 - radiansToBinary(approx);
  }

  if (x < 0) angle = 32768 - angle;
  if (y < 0) angle = -angle;
  return normalizeAngle(angle);
}

function radiansToBinary(radians: Fixed): number {
  // binary = radians * 65536 / (2π); ONE/TAU folded into one scale step.
  return Math.floor((radians * 65536) / TAU) | 0;
}

/** Format for logs and debug overlays. Not for anything the simulation reads. */
export function toString(a: Fixed, decimals = 4): string {
  return toFloat(a).toFixed(decimals);
}
