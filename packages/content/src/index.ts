/**
 * `@tzar/content` — what the game is made of.
 *
 * Pure data plus the registry that indexes it. No simulation logic lives here;
 * no content lives in the simulation.
 */

export * from './types.js';
export * from './constants.js';
export * from './experience.js';
export * from './builders.js';
export * from './elitePaths.js';
export * from './resources.js';
export * from './registry.js';

export { COMMON_UNITS } from './common/units.js';
export { COMMON_BUILDINGS } from './common/buildings.js';
export { COMMON_TECHNOLOGIES } from './common/technologies.js';
export { COMMON_ELITE_UNITS, COMMON_SPELLS } from './common/elite.js';
export { RACES, EUROPEAN, ASIAN, ARABIAN } from './races/index.js';
