/**
 * Timing and progression constants shared by content definitions and the
 * simulation.
 */

/**
 * Simulation ticks per second.
 *
 * The simulation advances in fixed 50 ms steps; rendering interpolates between
 * them and runs at whatever the display offers. 20 Hz is the classic RTS
 * trade-off: fine enough that unit movement reads as smooth once interpolated,
 * coarse enough that a lockstep turn covering several ticks still fits inside a
 * comfortable network delay.
 *
 * Changing this changes every duration in the game and breaks replay
 * compatibility. It is not a tuning knob.
 */
export const TICKS_PER_SECOND = 20;

/** Milliseconds per simulation tick. */
export const MS_PER_TICK = 1000 / TICKS_PER_SECOND;

/** Convert seconds to ticks. Content durations should be authored with this. */
export function seconds(value: number): number {
  return Math.round(value * TICKS_PER_SECOND);
}

/** Convert minutes to ticks. */
export function minutes(value: number): number {
  return Math.round(value * 60 * TICKS_PER_SECOND);
}

/**
 * Maximum unit level.
 *
 * Tzar's signature mechanic: *every* unit earns experience, and one that
 * survives to level 12 becomes a named hero. There is no hero cap and no
 * special hero unit type — a peasant militia that lives long enough is as
 * legitimate a hero as anything trained in a barracks. Keeping this as one
 * shared ceiling rather than a per-unit field is what makes that uniform.
 */
export const MAX_UNIT_LEVEL = 12;

/** The level at which a unit is named and gains heroic status. */
export const HERO_LEVEL = MAX_UNIT_LEVEL;

/** Population supplied by one house. */
export const POPULATION_PER_HOUSE = 5;

/** Hard population ceiling regardless of houses built. */
export const MAX_POPULATION = 200;
