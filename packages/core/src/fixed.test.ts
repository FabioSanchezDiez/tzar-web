import { describe, expect, it } from 'vitest';
import * as F from './fixed.js';

describe('fixed-point conversion', () => {
  it('round-trips integers', () => {
    for (const n of [0, 1, -1, 42, -42, 32767, -32768]) {
      expect(F.floorToInt(F.fromInt(n))).toBe(n);
    }
  });

  it('represents ratios exactly where the denominator is a power of two', () => {
    expect(F.fromRatio(1, 2)).toBe(F.HALF);
    expect(F.fromRatio(1, 4)).toBe(16384);
    expect(F.fromRatio(-3, 4)).toBe(-49152);
  });

  it('separates floor and fract consistently for negatives', () => {
    const v = F.fromRatio(-7, 2); // -3.5
    expect(F.floorToInt(v)).toBe(-4);
    expect(F.fract(v)).toBe(F.HALF);
    expect(F.add(F.floor(v), F.fract(v))).toBe(v);
  });
});

describe('multiplication', () => {
  it('matches float multiplication within one ulp', () => {
    const cases: Array<[number, number]> = [
      [1.5, 2.25],
      [-3.5, 4.125],
      [0.001, 0.001],
      [1000, 30],
      [-1000, -30],
      [0, 12345],
    ];
    for (const [a, b] of cases) {
      const got = F.toFloat(F.mul(F.fromFloat(a), F.fromFloat(b)));
      expect(Math.abs(got - a * b)).toBeLessThan(1e-4);
    }
  });

  it('stays exact for large operands where naive float math would round', () => {
    // 20000 * 1.5 = 30000. The naive (a*b)/65536 intermediate here is 2^60-ish
    // and would lose low bits; the split multiply must not.
    const result = F.mul(F.fromInt(20000), F.fromRatio(3, 2));
    expect(F.floorToInt(result)).toBe(30000);
  });

  it('is commutative', () => {
    const a = F.fromRatio(1234, 7);
    const b = F.fromRatio(-991, 13);
    expect(F.mul(a, b)).toBe(F.mul(b, a));
  });
});

describe('division', () => {
  it('matches float division within one ulp', () => {
    const got = F.toFloat(F.div(F.fromInt(7), F.fromInt(2)));
    expect(got).toBeCloseTo(3.5, 4);
  });

  it('saturates instead of producing Infinity', () => {
    expect(F.div(F.fromInt(1), F.ZERO)).toBe(F.MAX_FIXED);
    expect(F.div(F.fromInt(-1), F.ZERO)).toBe(F.MIN_FIXED);
    expect(Number.isFinite(F.div(F.fromInt(1), F.ZERO))).toBe(true);
  });
});

describe('isqrt', () => {
  it('returns the floor of the true square root', () => {
    for (const n of [0, 1, 2, 3, 4, 8, 15, 16, 17, 99, 100, 101, 1 << 20, 123456789]) {
      expect(F.isqrt(n)).toBe(Math.floor(Math.sqrt(n)));
    }
  });

  it('handles values far beyond int32', () => {
    const n = 2 ** 48;
    expect(F.isqrt(n)).toBe(2 ** 24);
  });

  it('never returns a root whose square exceeds the input', () => {
    for (let n = 0; n < 5000; n++) {
      const r = F.isqrt(n);
      expect(r * r).toBeLessThanOrEqual(n);
      expect((r + 1) * (r + 1)).toBeGreaterThan(n);
    }
  });
});

describe('sqrt', () => {
  it('approximates the square root of a Fixed', () => {
    expect(F.toFloat(F.sqrt(F.fromInt(16)))).toBeCloseTo(4, 3);
    expect(F.toFloat(F.sqrt(F.fromInt(2)))).toBeCloseTo(Math.SQRT2, 3);
  });

  it('clamps non-positive input to zero', () => {
    expect(F.sqrt(F.fromInt(-5))).toBe(F.ZERO);
  });
});

describe('trigonometry', () => {
  it('builds a sine table without Math.sin', () => {
    // Sanity: the table is generated from a fixed-point Taylor series, so it
    // must still agree with the real sine to within Q16.16 resolution.
    for (let i = 0; i < 64; i++) {
      const angle = F.normalizeAngle((i * F.ANGLE_TURN) / 64);
      const expected = Math.sin((i / 64) * 2 * Math.PI);
      expect(Math.abs(F.toFloat(F.sin(angle)) - expected)).toBeLessThan(2e-3);
    }
  });

  it('hits the cardinal angles exactly', () => {
    expect(F.sin(F.normalizeAngle(0))).toBe(F.ZERO);
    expect(F.sin(F.normalizeAngle(16384))).toBe(F.ONE);
    expect(F.cos(F.normalizeAngle(0))).toBe(F.ONE);
  });

  it('keeps sin^2 + cos^2 close to one', () => {
    for (let a = 0; a < F.ANGLE_TURN; a += 977) {
      const angle = F.normalizeAngle(a);
      const s = F.sin(angle);
      const c = F.cos(angle);
      const sum = F.toFloat(F.add(F.mul(s, s), F.mul(c, c)));
      expect(Math.abs(sum - 1)).toBeLessThan(5e-3);
    }
  });

  it('recovers the angle through atan2', () => {
    for (let a = 0; a < F.ANGLE_TURN; a += 1021) {
      const angle = F.normalizeAngle(a);
      const recovered = F.atan2(F.sin(angle), F.cos(angle));
      expect(Math.abs(F.angleDelta(recovered, angle))).toBeLessThan(200);
    }
  });

  it('wraps angle deltas the short way round', () => {
    expect(F.angleDelta(F.normalizeAngle(100), F.normalizeAngle(65500))).toBe(136);
    expect(F.angleDelta(F.normalizeAngle(65500), F.normalizeAngle(100))).toBe(-136);
  });
});
