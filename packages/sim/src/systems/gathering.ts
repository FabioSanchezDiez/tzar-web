/**
 * Resource gathering.
 *
 * A worker walks to a node, harvests until full, walks to the nearest drop-off,
 * deposits, and returns. Modelling the round trip rather than a per-second
 * trickle is what makes base layout a decision: a mine four tiles from the
 * castle is worth meaningfully more than one forty tiles away.
 */

import { Fixed, Vec2 } from '@tzar/core';
import { UnitState, type Unit } from '../entities.js';
import { NO_ENTITY } from '../ids.js';
import { grant } from '../player.js';
import type { SystemContext } from './context.js';

/** How close a worker must be to a node or drop-off to interact with it. */
const INTERACTION_RANGE = Fixed.fromRatio(15, 10);

export function updateGathering(context: SystemContext): void {
  const { world } = context;

  for (const unit of world.units.values()) {
    if (unit.garrisonedIn !== NO_ENTITY || unit.state === UnitState.Dead) continue;

    if (unit.order.kind === 'gather') {
      gatherFromNode(context, unit);
    } else if (unit.order.kind === 'return-resources') {
      depositAtDropOff(context, unit);
    }
  }
}

function gatherFromNode(context: SystemContext, unit: Unit): void {
  const { world, registry } = context;
  if (unit.order.kind !== 'gather') return;

  const def = registry.unit(unit.type);
  const gather = def.gather;
  if (!gather) return;

  const node = world.resourceNodes.get(unit.order.node);
  if (!node || node.remaining <= 0) {
    // The node is gone. Look for another of the same kind nearby rather than
    // going idle — a worker that stops the moment a tree falls needs babysitting
    // no player should have to do.
    const replacement = findNearbyNode(context, unit, unit.order.resource);
    unit.order = replacement !== NO_ENTITY
      ? { kind: 'gather', node: replacement, resource: unit.order.resource }
      : { kind: 'idle' };
    unit.path = null;
    return;
  }

  const reach = Fixed.add(INTERACTION_RANGE, Fixed.fromRatio(node.footprint, 2));
  if (!Vec2.withinDistance(unit.position, node.position, reach)) return;

  unit.state = UnitState.Gathering;
  unit.facing = Vec2.angleTo(unit.position, node.position);
  unit.path = null;

  if (unit.carryingKind !== null && unit.carryingKind !== node.resource) {
    // Carrying something else: dump the trip and go deposit first.
    startReturn(context, unit);
    return;
  }

  const player = world.player(unit.owner);
  const baseRate = gather.rate[node.resource] ?? 0;
  if (baseRate === 0) return;

  const bonus = player.modifiers.gatherPercent[node.resource];
  unit.gatherProgress += Math.floor((baseRate * (100 + bonus)) / 100);

  // `rate` is in hundredths of a resource unit per tick, so a whole unit lands
  // once the accumulator crosses 100. Integer accumulation keeps this exact.
  while (unit.gatherProgress >= 100 && unit.carryingAmount < gather.capacity && node.remaining > 0) {
    unit.gatherProgress -= 100;
    unit.carryingAmount++;
    unit.carryingKind = node.resource;
    node.remaining--;
  }

  if (node.remaining <= 0) {
    const nodeDef = registry.resourceNodes[node.nodeType];
    if (nodeDef?.depletable) world.removeResourceNode(node);
  }

  if (unit.carryingAmount >= gather.capacity) startReturn(context, unit);
}

function startReturn(context: SystemContext, unit: Unit): void {
  const { world } = context;
  if (unit.carryingKind === null) return;

  const dropOff = world.findNearestDropOff(unit.position, unit.owner, unit.carryingKind);
  if (dropOff === NO_ENTITY) {
    // Nowhere to put it. Keep harvesting up to capacity and wait; the player
    // will notice the idle worker and build a drop-off.
    unit.state = UnitState.Idle;
    return;
  }

  // Remember the node so the worker resumes on its own after depositing.
  const resumeNode = unit.order.kind === 'gather' ? unit.order.node : NO_ENTITY;
  const resumeResource = unit.carryingKind;

  unit.orderQueue.unshift(
    resumeNode !== NO_ENTITY
      ? { kind: 'gather', node: resumeNode, resource: resumeResource }
      : { kind: 'idle' },
  );
  unit.order = { kind: 'return-resources', dropOff };
  unit.path = null;
  unit.state = UnitState.ReturningResources;
}

function depositAtDropOff(context: SystemContext, unit: Unit): void {
  const { world } = context;
  if (unit.order.kind !== 'return-resources') return;

  const dropOff = world.buildings.get(unit.order.dropOff);
  if (!dropOff || !dropOff.complete) {
    // The drop-off was destroyed mid-trip. Find another before giving up.
    const replacement = unit.carryingKind
      ? world.findNearestDropOff(unit.position, unit.owner, unit.carryingKind)
      : NO_ENTITY;
    unit.order = replacement !== NO_ENTITY
      ? { kind: 'return-resources', dropOff: replacement }
      : { kind: 'idle' };
    unit.path = null;
    return;
  }

  const reach = Fixed.add(INTERACTION_RANGE, Fixed.fromRatio(dropOff.footprint, 2));
  if (!Vec2.withinDistance(unit.position, dropOff.position, reach)) return;

  if (unit.carryingKind !== null && unit.carryingAmount > 0) {
    const player = world.player(unit.owner);
    grant(player, unit.carryingKind, unit.carryingAmount);
    world.events.push({
      kind: 'resources-delivered',
      owner: unit.owner,
      resource: unit.carryingKind,
      amount: unit.carryingAmount,
      at: dropOff.position,
    });
    unit.carryingAmount = 0;
    unit.carryingKind = null;
  }

  // Resume whatever was queued — normally the gather order pushed by
  // `startReturn`.
  unit.order = unit.orderQueue.shift() ?? { kind: 'idle' };
  unit.path = null;
  unit.state = UnitState.Idle;
}

function findNearbyNode(context: SystemContext, unit: Unit, resource: string) {
  const { world } = context;
  let best = NO_ENTITY;
  let bestDistance = Number.POSITIVE_INFINITY;

  const searchRadius = Fixed.fromInt(12);
  world.spatial.queryRadius(unit.position, searchRadius, (id) => {
    const node = world.resourceNodes.get(id);
    if (!node || node.remaining <= 0 || node.resource !== resource) return;
    const distance = Vec2.distanceSquaredRaw(unit.position, node.position);
    if (distance < bestDistance) {
      best = id;
      bestDistance = distance;
    }
  });

  return best;
}
