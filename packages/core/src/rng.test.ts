import { describe, expect, it } from 'vitest';
import { Rng } from './rng.js';

describe('Rng', () => {
  it('produces the same sequence for the same seed', () => {
    const a = new Rng(12345);
    const b = new Rng(12345);
    for (let i = 0; i < 1000; i++) {
      expect(a.nextUint32()).toBe(b.nextUint32());
    }
  });

  it('produces different sequences for adjacent seeds', () => {
    const a = new Rng(1);
    const b = new Rng(2);
    const first = Array.from({ length: 8 }, () => a.nextUint32());
    const second = Array.from({ length: 8 }, () => b.nextUint32());
    expect(first).not.toEqual(second);
  });

  it('restores an identical stream from a saved state', () => {
    const original = new Rng(999);
    for (let i = 0; i < 50; i++) original.nextUint32();

    const restored = Rng.fromState(original.getState());
    for (let i = 0; i < 100; i++) {
      expect(restored.nextUint32()).toBe(original.nextUint32());
    }
  });

  it('advances the parent by exactly one draw when forking', () => {
    const a = new Rng(7);
    const b = new Rng(7);

    const child = a.fork();
    for (let i = 0; i < 100; i++) child.nextUint32();
    b.nextUint32();

    // Heavy use of the child must not shift the parent's stream.
    expect(a.nextUint32()).toBe(b.nextUint32());
  });

  it('keeps nextInt inside bounds', () => {
    const rng = new Rng(42);
    for (let i = 0; i < 10000; i++) {
      const v = rng.nextInt(7);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(7);
    }
  });

  it('handles degenerate bounds without looping forever', () => {
    const rng = new Rng(42);
    expect(rng.nextInt(0)).toBe(0);
    expect(rng.nextInt(-3)).toBe(0);
    expect(rng.nextRange(5, 5)).toBe(5);
    expect(rng.nextRange(9, 2)).toBe(9);
  });

  it('distributes nextInt roughly uniformly', () => {
    const rng = new Rng(2024);
    const buckets = new Array(10).fill(0);
    const samples = 200_000;
    for (let i = 0; i < samples; i++) buckets[rng.nextInt(10)]++;
    for (const count of buckets) {
      expect(Math.abs(count - samples / 10)).toBeLessThan(samples * 0.02);
    }
  });

  it('keeps nextFixed in [0, 1)', () => {
    const rng = new Rng(5);
    for (let i = 0; i < 5000; i++) {
      const v = rng.nextFixed();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(65536);
    }
  });

  it('shuffles reproducibly', () => {
    const a = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const b = [...a];
    new Rng(77).shuffle(a);
    new Rng(77).shuffle(b);
    expect(a).toEqual(b);
    expect(a).not.toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('returns undefined when picking from an empty list', () => {
    expect(new Rng(1).pick([])).toBeUndefined();
  });
});
