/**
 * Identifier types used throughout the simulation.
 *
 * All branded, because the alternative is a codebase where every id is a
 * `number` and passing a player id where an entity id belongs typechecks
 * cleanly and then indexes the wrong table at runtime.
 */

/** A simulation entity: unit, building, projectile or resource node. */
export type EntityId = number & { readonly __entityId: unique symbol };

/** A player slot in the match. */
export type PlayerId = number & { readonly __playerId: unique symbol };

/** A team. Players on the same team share vision and cannot damage each other. */
export type TeamId = number & { readonly __teamId: unique symbol };

/**
 * The null entity.
 *
 * Zero rather than `undefined` or `null`: entity references live in hot fields
 * that are compared every tick, and a numeric sentinel keeps those fields
 * monomorphic. It also serialises without a special case.
 */
export const NO_ENTITY = 0 as EntityId;

export function isEntity(id: EntityId): boolean {
  return id !== NO_ENTITY;
}

export function asEntityId(value: number): EntityId {
  return value as EntityId;
}

export function asPlayerId(value: number): PlayerId {
  return value as PlayerId;
}

export function asTeamId(value: number): TeamId {
  return value as TeamId;
}
