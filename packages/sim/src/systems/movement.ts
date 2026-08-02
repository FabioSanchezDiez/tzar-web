/**
 * Movement: turning an order into a path, and a path into position updates.
 *
 * Paths are computed lazily and re-computed on a budget. Recomputing every unit
 * every tick would be correct and unaffordable; never recomputing leaves units
 * grinding against a wall that went up after they set off. The compromise is a
 * repath when the unit is stuck, when the path is stale, or when its target has
 * moved appreciably.
 */

import { Fixed, Vec2 } from '@tzar/core';
import type { Vec2Value } from '@tzar/core';
import { TICKS_PER_SECOND } from '@tzar/content';
import { UnitState, type Unit } from '../entities.js';
import { NO_ENTITY } from '../ids.js';
import { Movement } from '../map.js';
import { isStationary } from '../orders.js';
import { speedOf } from '../stats.js';
import type { SystemContext } from './context.js';

/** Ticks after which a path is considered stale and worth recomputing. */
const PATH_MAX_AGE = TICKS_PER_SECOND * 3;

/** Consecutive no-progress ticks before a unit tries a fresh path. */
const STUCK_THRESHOLD = 8;

/** How close counts as having reached a waypoint. */
const WAYPOINT_TOLERANCE = Fixed.fromRatio(3, 10);

export function updateMovement(context: SystemContext): void {
  const { world, registry } = context;

  for (const unit of world.units.values()) {
    if (unit.garrisonedIn !== NO_ENTITY) continue;
    if (unit.state === UnitState.Dead) continue;
    // A unit mid-swing or mid-cast is committed; letting it slide sideways
    // while the animation plays is what makes melee look like ice skating.
    if (unit.windupRemaining > 0 || unit.castRemaining > 0) continue;
    if (isStationary(unit.order)) continue;

    const destination = destinationFor(context, unit);
    if (!destination) {
      unit.path = null;
      continue;
    }

    if (needsRepath(context, unit, destination)) {
      computePath(context, unit, destination);
    }

    advanceAlongPath(context, unit, speedPerTick(context, unit));
  }
}

/** Where this unit is currently trying to stand, or null if it should stay put. */
function destinationFor(context: SystemContext, unit: Unit): Vec2Value | null {
  const { world } = context;
  const order = unit.order;

  switch (order.kind) {
    case 'move':
    case 'attack-move':
      return order.target;

    case 'patrol':
      return order.to;

    case 'follow': {
      const target = world.units.get(order.target);
      return target ? target.position : null;
    }

    case 'attack': {
      const target = world.entity(order.target);
      if (!target || target.kind === 'projectile') return null;
      // Stop short: `advanceAlongPath` walks to the waypoint, and combat handles
      // the last stretch once the target is in range.
      return target.position;
    }

    case 'gather': {
      const node = world.resourceNodes.get(order.node);
      return node ? node.position : null;
    }

    case 'return-resources': {
      const dropOff = world.buildings.get(order.dropOff);
      return dropOff ? dropOff.position : null;
    }

    case 'build': {
      const def = world.registry.building(order.building);
      const half = Fixed.fromRatio(def.footprint, 2);
      return Vec2.vec2(
        Fixed.add(Fixed.fromInt(order.tileX), half),
        Fixed.add(Fixed.fromInt(order.tileY), half),
      );
    }

    case 'repair': {
      const target = world.buildings.get(order.target);
      return target ? target.position : null;
    }

    case 'garrison': {
      const target = world.buildings.get(order.building);
      return target ? target.position : null;
    }

    case 'cast': {
      const target = world.entity(order.targetEntity);
      return target && target.kind !== 'projectile' ? target.position : order.targetPoint;
    }

    default:
      return null;
  }
}

function speedPerTick(context: SystemContext, unit: Unit): Fixed.Fixed {
  const player = context.world.player(unit.owner);
  return Fixed.divInt(speedOf(context.registry, unit, player), TICKS_PER_SECOND);
}

function needsRepath(context: SystemContext, unit: Unit, destination: Vec2Value): boolean {
  if (!unit.path || unit.pathIndex >= unit.path.length) return true;
  if (unit.stuckTicks >= STUCK_THRESHOLD) return true;
  if (unit.pathAge >= PATH_MAX_AGE) return true;

  // Chasing a mover: repath when the target has drifted more than two tiles
  // from where the path was aimed. Tighter would thrash; looser lets a fleeing
  // unit lead its pursuers into a wall.
  const last = unit.path[unit.path.length - 1];
  if (last === undefined) return true;
  const goal = Vec2.tileCenter(last % context.world.map.width, (last / context.world.map.width) | 0);
  return !Vec2.withinDistance(goal, destination, Fixed.fromInt(2));
}

function computePath(context: SystemContext, unit: Unit, destination: Vec2Value): void {
  const { world, pathfinder } = context;
  const from = Vec2.toTile(unit.position);
  const to = Vec2.toTile(destination);
  const movement = world.movementFor(unit);

  // Path adjacent to solid goals rather than into them. A building's own tiles
  // are impassable, so without this every "attack that castle" order becomes an
  // exhaustive search that fails.
  const goalRadius = goalRadiusFor(context, unit);

  const path = pathfinder.findPartial({
    startX: from.tx,
    startY: from.ty,
    goalX: to.tx,
    goalY: to.ty,
    movement,
    goalRadius,
  });

  unit.path = path;
  unit.pathIndex = 0;
  unit.pathAge = 0;
  unit.stuckTicks = 0;

  if (!path || path.length === 0) {
    // Nowhere to go. Drop movement orders so the unit does not spin; combat and
    // gather orders keep their target and simply act from where they stand.
    if (unit.order.kind === 'move' || unit.order.kind === 'attack-move') {
      unit.state = UnitState.Idle;
    }
  }
}

function goalRadiusFor(context: SystemContext, unit: Unit): number {
  const order = unit.order;
  switch (order.kind) {
    case 'attack': {
      const target = context.world.entity(order.target);
      if (target && target.kind === 'building') return Math.ceil(target.footprint / 2) + 1;
      return 1;
    }
    case 'gather':
    case 'return-resources':
    case 'repair':
    case 'garrison':
      return 1;
    case 'build': {
      const def = context.world.registry.building(order.building);
      return Math.ceil(def.footprint / 2) + 1;
    }
    default:
      return 0;
  }
}

function advanceAlongPath(context: SystemContext, unit: Unit, step: Fixed.Fixed): void {
  const { world } = context;
  unit.pathAge++;

  const path = unit.path;
  if (!path || unit.pathIndex >= path.length || step <= 0) {
    if (unit.state === UnitState.Moving) unit.state = UnitState.Idle;
    return;
  }

  const tile = path[unit.pathIndex] as number;
  const waypoint = Vec2.tileCenter(tile % world.map.width, (tile / world.map.width) | 0);

  const before = unit.position;
  let next = Vec2.moveToward(before, waypoint, step);
  next = applySeparation(context, unit, next, step);

  // Blocked by terrain that changed since the path was computed.
  const nextTile = Vec2.toTile(next);
  if (!world.map.isPassable(nextTile.tx, nextTile.ty, world.movementFor(unit))) {
    unit.stuckTicks++;
    return;
  }

  unit.position = next;
  world.spatial.move(unit.id, next);
  unit.state = UnitState.Moving;

  if (!Vec2.equals(before, next)) {
    unit.facing = Vec2.angleTo(before, next);
    unit.stuckTicks = 0;
  } else {
    unit.stuckTicks++;
  }

  if (Vec2.withinDistance(unit.position, waypoint, WAYPOINT_TOLERANCE)) {
    unit.pathIndex++;
    if (unit.pathIndex >= path.length) {
      unit.path = null;
      unit.state = UnitState.Idle;
    }
  }
}

/**
 * Push apart units that would occupy the same space.
 *
 * Not a full steering model — just enough that a group told to move to one
 * point spreads into a blob instead of stacking into a single tile. Proper
 * flow-field crowd movement is the obvious next step; this is deliberately the
 * cheap version, because it runs for every moving unit every tick.
 */
function applySeparation(
  context: SystemContext,
  unit: Unit,
  desired: Vec2Value,
  step: Fixed.Fixed,
): Vec2Value {
  const { world, registry } = context;
  const radius = registry.unit(unit.type).radius;
  const checkRadius = Fixed.mulInt(radius, 3);

  let pushX = Fixed.ZERO;
  let pushY = Fixed.ZERO;
  let contacts = 0;

  world.spatial.queryRadius(desired, checkRadius, (id) => {
    if (id === unit.id) return;
    const other = world.units.get(id);
    if (!other || other.garrisonedIn !== NO_ENTITY) return;

    const otherRadius = registry.unit(other.type).radius;
    const minimum = Fixed.add(radius, otherRadius);
    if (!Vec2.withinDistance(desired, other.position, minimum)) return;

    const away = Vec2.sub(desired, other.position);
    // Exactly coincident: nudge by entity id so the two units disagree about
    // which way to go. Without this they push in identical directions forever.
    const direction = Vec2.equals(away, Vec2.ORIGIN)
      ? Vec2.fromAngle(Fixed.normalizeAngle(Math.imul(unit.id, 40503)))
      : Vec2.normalize(away);

    pushX = Fixed.add(pushX, direction.x);
    pushY = Fixed.add(pushY, direction.y);
    contacts++;
  });

  if (contacts === 0) return desired;

  // Half a step of push: enough to separate over a few ticks, small enough that
  // it never outruns the unit's own movement and shoves it off its path.
  const push = Vec2.scale(Vec2.normalize(Vec2.vec2(pushX, pushY)), Fixed.divInt(step, 2));
  return Vec2.add(desired, push);
}

/** Movement domain helper re-exported for systems that place units. */
export { Movement };
