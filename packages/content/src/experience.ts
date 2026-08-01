/**
 * The universal experience system.
 *
 * Tzar's defining mechanic, and the reason this lives in its own module rather
 * than being scattered across combat code: *every* unit levels, from peasant to
 * catapult, on one shared curve. A veteran army is worth more than a fresh one
 * of the same size, so keeping units alive is a strategy rather than a habit.
 *
 * All arithmetic here is integer. Bonuses are expressed in percent and applied
 * multiplicatively by the simulation, never stored as pre-multiplied floats.
 */

import { MAX_UNIT_LEVEL } from './constants.js';

/**
 * Cumulative experience needed to *reach* each level, indexed by level.
 *
 * Index 0 and 1 are zero: units start at level 1. The curve is quadratic —
 * `10 * (n-1)^2 + 20 * (n-1)` — which makes the first few promotions come fast
 * enough to feel responsive in an early skirmish while level 12 stays a real
 * campaign-long achievement.
 */
export const EXPERIENCE_THRESHOLDS: readonly number[] = buildThresholds();

function buildThresholds(): number[] {
  const thresholds: number[] = [0, 0];
  for (let level = 2; level <= MAX_UNIT_LEVEL; level++) {
    const n = level - 1;
    thresholds.push(10 * n * n + 20 * n);
  }
  return thresholds;
}

/** Total experience required to reach `level`. */
export function experienceForLevel(level: number): number {
  if (level <= 1) return 0;
  if (level >= MAX_UNIT_LEVEL) return EXPERIENCE_THRESHOLDS[MAX_UNIT_LEVEL] as number;
  return EXPERIENCE_THRESHOLDS[level] as number;
}

/** The level a unit with `experience` total points has attained. */
export function levelForExperience(experience: number): number {
  let level = 1;
  while (level < MAX_UNIT_LEVEL && experience >= (EXPERIENCE_THRESHOLDS[level + 1] as number)) {
    level++;
  }
  return level;
}

/**
 * Percentage bonuses granted at a given level, relative to the base stats.
 *
 * Health grows faster than damage on purpose: a levelled unit should be hard to
 * remove rather than able to one-shot its counter, which would collapse the
 * counter triangle that the rest of the design rests on.
 */
export interface LevelBonuses {
  readonly healthPercent: number;
  readonly damagePercent: number;
  /** Flat armour added to every armour type. */
  readonly armourFlat: number;
  /** Flat tiles added to vision. */
  readonly lineOfSightFlat: number;
}

export function bonusesForLevel(level: number): LevelBonuses {
  const steps = Math.max(0, Math.min(level, MAX_UNIT_LEVEL) - 1);
  return {
    healthPercent: steps * 8,
    damagePercent: steps * 5,
    // Armour every third level, so it stays meaningful against low-damage
    // attackers without making veterans immune to them.
    armourFlat: Math.floor(steps / 3),
    lineOfSightFlat: Math.floor(steps / 4),
  };
}

/** Pre-computed bonus table, indexed by level. Avoids recomputing per tick. */
export const LEVEL_BONUSES: readonly LevelBonuses[] = Array.from(
  { length: MAX_UNIT_LEVEL + 1 },
  (_unused, level) => bonusesForLevel(level),
);

/**
 * Experience a killer earns for destroying a unit worth `victimValue`.
 *
 * Scaled down by the killer's own level so that a level 11 knight farming
 * peasants crawls toward 12 while a fresh recruit gets a real push from the
 * same kill. Without this, veterans snowball and the level cap arrives long
 * before the interesting part of the match.
 */
export function experienceGain(victimValue: number, killerLevel: number): number {
  const divisor = Math.max(1, killerLevel);
  return Math.max(1, Math.floor((victimValue * 4) / (divisor + 3)));
}

/**
 * Default experience a unit is worth, derived from its resource cost.
 *
 * Content may override this, but deriving it keeps hundreds of definitions
 * consistent for free and means a rebalanced cost does not silently leave a
 * stale experience value behind.
 */
export function defaultExperienceValue(cost: {
  food?: number;
  wood?: number;
  stone?: number;
  gold?: number;
}): number {
  const total =
    (cost.food ?? 0) + (cost.wood ?? 0) + (cost.stone ?? 0) + (cost.gold ?? 0) * 2;
  return Math.max(1, Math.floor(total / 10));
}
