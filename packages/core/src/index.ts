/**
 * `@tzar/core` — deterministic primitives.
 *
 * Nothing here may touch the DOM, the network, `Date.now()`, `Math.random()`
 * or any of the loosely specified `Math` functions. This package is the
 * foundation everything above it trusts to behave identically everywhere.
 */

export * as Fixed from './fixed.js';
export * as Vec2 from './vec2.js';
export * from './rng.js';
export * from './hash.js';
export * from './grid.js';

export type { Fixed as FixedValue, Angle } from './fixed.js';
export type { Vec2 as Vec2Value } from './vec2.js';
