/**
 * `@tzar/sim` — the deterministic simulation.
 *
 * The rules, in short (see docs/DETERMINISM.md for the long version):
 *
 * - No `Math.random`, no `Date.now`, no `performance.now`.
 * - No `Math.sin`/`cos`/`sqrt`/`pow` — use `@tzar/core`'s fixed-point versions.
 * - No floats in any value that persists between ticks.
 * - No iteration over `Object.keys`, an unordered `Set`, or anything else whose
 *   order is not fixed by construction.
 * - No DOM, no network, no I/O of any kind.
 */

export * from './ids.js';
export * from './entities.js';
export * from './orders.js';
export * from './player.js';
export * from './events.js';
export * from './map.js';
export * from './vision.js';
export * from './spatial.js';
export * from './world.js';
export * from './commands.js';
export * from './stats.js';
export * from './checksum.js';
export * from './simulation.js';
export * from './mapgen.js';
export * from './pathfinding/index.js';

export type { SystemContext } from './systems/context.js';
