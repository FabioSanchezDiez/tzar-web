/**
 * 2D vectors in Q16.16 fixed point, in world space (units are tiles).
 *
 * Vectors are immutable value objects. The allocation pressure is real but
 * manageable at RTS scale, and the alternative — mutable vectors shared
 * between entities — is exactly the kind of aliasing bug that shows up as a
 * desync rather than as a crash.
 */

import * as F from './fixed.js';
import type { Angle, Fixed } from './fixed.js';

export interface Vec2 {
  readonly x: Fixed;
  readonly y: Fixed;
}

export const ORIGIN: Vec2 = { x: F.ZERO, y: F.ZERO };

export function vec2(x: Fixed, y: Fixed): Vec2 {
  return { x, y };
}

export function fromInts(x: number, y: number): Vec2 {
  return { x: F.fromInt(x), y: F.fromInt(y) };
}

export function equals(a: Vec2, b: Vec2): boolean {
  return a.x === b.x && a.y === b.y;
}

export function add(a: Vec2, b: Vec2): Vec2 {
  return { x: F.add(a.x, b.x), y: F.add(a.y, b.y) };
}

export function sub(a: Vec2, b: Vec2): Vec2 {
  return { x: F.sub(a.x, b.x), y: F.sub(a.y, b.y) };
}

export function scale(v: Vec2, s: Fixed): Vec2 {
  return { x: F.mul(v.x, s), y: F.mul(v.y, s) };
}

export function neg(v: Vec2): Vec2 {
  return { x: F.neg(v.x), y: F.neg(v.y) };
}

export function lerp(a: Vec2, b: Vec2, t: Fixed): Vec2 {
  return { x: F.lerp(a.x, b.x, t), y: F.lerp(a.y, b.y, t) };
}

/**
 * Squared magnitude as a raw double, *not* as a Fixed.
 *
 * Deliberate: a Q16.16 value saturates past ±32768, and the square of any
 * distance above ~181 tiles already exceeds that. Raw component products peak
 * around 2^50 on a 512-tile map, which a double still holds exactly. Use this
 * for comparisons and `isqrt`; never hand the result to `F.mul`.
 */
export function lengthSquaredRaw(v: Vec2): number {
  return v.x * v.x + v.y * v.y;
}

/** Exact magnitude, rounded toward negative infinity. */
export function length(v: Vec2): Fixed {
  return F.isqrt(lengthSquaredRaw(v)) as Fixed;
}

export function distance(a: Vec2, b: Vec2): Fixed {
  return length(sub(a, b));
}

export function distanceSquaredRaw(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

/**
 * Range test that avoids the square root entirely.
 *
 * This is what combat, gathering and vision should call — it is both faster
 * and free of the rounding that `length` introduces at the boundary, so
 * "is the target in range" never flickers.
 */
export function withinDistance(a: Vec2, b: Vec2, radius: Fixed): boolean {
  return distanceSquaredRaw(a, b) <= radius * radius;
}

/** Unit vector, or the zero vector if `v` is zero. */
export function normalize(v: Vec2): Vec2 {
  const len = length(v);
  if (len === 0) return ORIGIN;
  return { x: F.div(v.x, len), y: F.div(v.y, len) };
}

/**
 * Move `from` toward `to` by at most `maxStep`, stopping exactly on arrival.
 *
 * Clamping at the target matters: without it a unit overshoots by a fraction
 * of a tile each tick and oscillates forever around its destination.
 */
export function moveToward(from: Vec2, to: Vec2, maxStep: Fixed): Vec2 {
  const delta = sub(to, from);
  const dist = length(delta);
  if (dist === 0 || dist <= maxStep) return to;
  return add(from, scale(delta, F.div(maxStep, dist)));
}

/** Direction from `a` to `b` as a binary angle. */
export function angleTo(a: Vec2, b: Vec2): Angle {
  return F.atan2(F.sub(b.y, a.y), F.sub(b.x, a.x));
}

/** Unit vector pointing along a binary angle. */
export function fromAngle(angle: Angle): Vec2 {
  return { x: F.cos(angle), y: F.sin(angle) };
}

export function dot(a: Vec2, b: Vec2): Fixed {
  return F.add(F.mul(a.x, b.x), F.mul(a.y, b.y));
}

/** 2D cross product (the z component of the 3D cross). */
export function cross(a: Vec2, b: Vec2): Fixed {
  return F.sub(F.mul(a.x, b.y), F.mul(a.y, b.x));
}

/** The tile containing this position. */
export function toTile(v: Vec2): { tx: number; ty: number } {
  return { tx: F.floorToInt(v.x), ty: F.floorToInt(v.y) };
}

/** The centre of a tile, which is where units path to and buildings anchor. */
export function tileCenter(tx: number, ty: number): Vec2 {
  return { x: F.add(F.fromInt(tx), F.HALF), y: F.add(F.fromInt(ty), F.HALF) };
}

export function toString(v: Vec2): string {
  return `(${F.toString(v.x)}, ${F.toString(v.y)})`;
}
