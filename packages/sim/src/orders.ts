/**
 * Unit orders.
 *
 * An order is what a unit is trying to achieve; the systems decide how. Orders
 * are a discriminated union of plain data so they can be queued, inspected by
 * the UI, and hashed for desync detection without any special handling.
 *
 * Orders are *not* commands. A command is what a player sent over the network
 * ("these forty units, attack there"); orders are what the simulation assigned
 * to each unit as a result. Keeping them separate is what lets one command
 * spread forty units into a formation.
 */

import type { SpellHandle, BuildingTypeHandle, ResourceKind } from '@tzar/content';
import type { Vec2Value } from '@tzar/core';
import type { EntityId } from './ids.js';

export type Order =
  | { readonly kind: 'idle' }
  /** Walk to a point and stop. */
  | { readonly kind: 'move'; readonly target: Vec2Value }
  /** Walk to a point, engaging anything hostile encountered on the way. */
  | { readonly kind: 'attack-move'; readonly target: Vec2Value }
  /** Attack a specific entity, chasing it if it flees. */
  | { readonly kind: 'attack'; readonly target: EntityId }
  /** Stay put; return fire but do not chase. */
  | { readonly kind: 'hold-position' }
  /** Follow a friendly unit. */
  | { readonly kind: 'follow'; readonly target: EntityId }
  /** Harvest a resource node, shuttling to the nearest drop-off. */
  | { readonly kind: 'gather'; readonly node: EntityId; readonly resource: ResourceKind }
  /** Carry the current load back to a drop-off point. */
  | { readonly kind: 'return-resources'; readonly dropOff: EntityId }
  /** Place a foundation, then build it. */
  | {
      readonly kind: 'build';
      readonly building: BuildingTypeHandle;
      readonly tileX: number;
      readonly tileY: number;
      /** Set once the foundation exists, so later builders join it. */
      readonly site: EntityId;
    }
  | { readonly kind: 'repair'; readonly target: EntityId }
  | {
      readonly kind: 'cast';
      readonly spell: SpellHandle;
      readonly targetEntity: EntityId;
      readonly targetPoint: Vec2Value;
    }
  | { readonly kind: 'garrison'; readonly building: EntityId }
  /** Patrol between the current position and a point, indefinitely. */
  | { readonly kind: 'patrol'; readonly from: Vec2Value; readonly to: Vec2Value };

export const IDLE_ORDER: Order = { kind: 'idle' };

/** Whether an order implies moving toward something. */
export function isMovementOrder(order: Order): boolean {
  switch (order.kind) {
    case 'move':
    case 'attack-move':
    case 'patrol':
    case 'follow':
      return true;
    default:
      return false;
  }
}

/**
 * Whether a unit on this order should shoot at hostiles that wander into range.
 *
 * Deliberately false for `move`: a unit told to go somewhere should go there,
 * not stop to fight. `attack-move` exists precisely for the other intent, and
 * conflating the two is the classic way to lose an army to a single scout.
 */
export function isAggressive(order: Order): boolean {
  switch (order.kind) {
    case 'attack':
    case 'attack-move':
    case 'hold-position':
    case 'patrol':
    case 'idle':
      return true;
    default:
      return false;
  }
}

/** Whether an order keeps a unit rooted to the spot. */
export function isStationary(order: Order): boolean {
  return order.kind === 'hold-position';
}
