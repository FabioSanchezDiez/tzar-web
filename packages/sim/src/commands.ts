/**
 * Player commands.
 *
 * A command is what crosses the network. In lockstep multiplayer these are the
 * *only* thing that crosses it: no positions, no health, no state — every
 * client replays the same commands through the same simulation and arrives at
 * the same world.
 *
 * Two rules follow from that, and both are absolute:
 *
 * 1. **A command must be validated inside the simulation, not before sending.**
 *    If the client rejected a command locally and never sent it, the other
 *    clients would not know it happened. Every client must run the same
 *    validation on the same input and reach the same verdict.
 * 2. **A command must contain no client-local state.** Only ids, handles and
 *    fixed-point coordinates. A screen position, a timestamp or a `Date.now()`
 *    would differ per machine.
 */

import { Fixed, Vec2 } from '@tzar/core';
import type { Vec2Value } from '@tzar/core';
import type {
  BuildingTypeHandle,
  ElitePathId,
  SpellHandle,
  TechHandle,
  UnitTypeHandle,
} from '@tzar/content';
import { UnitState, type Unit } from './entities.js';
import type { RejectReason } from './events.js';
import { NO_ENTITY, type EntityId, type PlayerId } from './ids.js';
import type { Order } from './orders.js';
import { canAfford, effectivePopulationCap, refund, spend } from './player.js';
import type { World } from './world.js';

export type Command =
  | { readonly kind: 'move'; readonly units: readonly EntityId[]; readonly target: Vec2Value; readonly queued: boolean }
  | { readonly kind: 'attack-move'; readonly units: readonly EntityId[]; readonly target: Vec2Value; readonly queued: boolean }
  | { readonly kind: 'attack'; readonly units: readonly EntityId[]; readonly target: EntityId; readonly queued: boolean }
  | { readonly kind: 'stop'; readonly units: readonly EntityId[] }
  | { readonly kind: 'hold-position'; readonly units: readonly EntityId[] }
  | { readonly kind: 'patrol'; readonly units: readonly EntityId[]; readonly target: Vec2Value }
  | { readonly kind: 'gather'; readonly units: readonly EntityId[]; readonly node: EntityId; readonly queued: boolean }
  | { readonly kind: 'build'; readonly units: readonly EntityId[]; readonly building: BuildingTypeHandle; readonly tileX: number; readonly tileY: number; readonly queued: boolean }
  | { readonly kind: 'repair'; readonly units: readonly EntityId[]; readonly target: EntityId; readonly queued: boolean }
  | { readonly kind: 'garrison'; readonly units: readonly EntityId[]; readonly building: EntityId }
  | { readonly kind: 'ungarrison'; readonly building: EntityId }
  | { readonly kind: 'cast'; readonly unit: EntityId; readonly spell: SpellHandle; readonly targetEntity: EntityId; readonly targetPoint: Vec2Value }
  | { readonly kind: 'train'; readonly building: EntityId; readonly unit: UnitTypeHandle }
  | { readonly kind: 'research'; readonly building: EntityId; readonly tech: TechHandle }
  | { readonly kind: 'cancel-production'; readonly building: EntityId; readonly index: number }
  | { readonly kind: 'set-rally'; readonly building: EntityId; readonly target: Vec2Value }
  | { readonly kind: 'choose-elite-path'; readonly path: ElitePathId }
  | { readonly kind: 'delete'; readonly units: readonly EntityId[] };

/** A command paired with the player who issued it. */
export interface PlayerCommand {
  readonly player: PlayerId;
  readonly command: Command;
}

/**
 * Apply one command to the world.
 *
 * Rejections push a `command-rejected` event rather than throwing: a command
 * that is illegal on one client is illegal on all of them, so this is a normal
 * outcome, not an error.
 */
export function applyCommand(world: World, issuer: PlayerId, command: Command): void {
  const player = world.player(issuer);
  if (player.defeated) return;

  switch (command.kind) {
    case 'move':
      issueOrder(world, issuer, command.units, formationOrders(world, command.units, command.target, 'move'), command.queued);
      return;

    case 'attack-move':
      issueOrder(world, issuer, command.units, formationOrders(world, command.units, command.target, 'attack-move'), command.queued);
      return;

    case 'attack': {
      const target = world.entity(command.target);
      if (!target || target.kind === 'projectile') {
        reject(world, issuer, 'unknown-target');
        return;
      }
      issueUniform(world, issuer, command.units, { kind: 'attack', target: command.target }, command.queued);
      return;
    }

    case 'stop':
      forEachOwned(world, issuer, command.units, (unit) => {
        unit.order = { kind: 'idle' };
        unit.orderQueue.length = 0;
        unit.path = null;
        unit.state = UnitState.Idle;
      });
      return;

    case 'hold-position':
      issueUniform(world, issuer, command.units, { kind: 'hold-position' }, false);
      return;

    case 'patrol':
      forEachOwned(world, issuer, command.units, (unit) => {
        unit.order = { kind: 'patrol', from: unit.position, to: command.target };
        unit.orderQueue.length = 0;
        unit.path = null;
      });
      return;

    case 'gather': {
      const node = world.resourceNodes.get(command.node);
      if (!node) {
        reject(world, issuer, 'unknown-target');
        return;
      }
      forEachOwned(world, issuer, command.units, (unit) => {
        const def = world.registry.unit(unit.type);
        if (!def.gather?.canGather.includes(node.resource)) return;
        assign(unit, { kind: 'gather', node: node.id, resource: node.resource }, command.queued);
      });
      return;
    }

    case 'build':
      applyBuild(world, issuer, command);
      return;

    case 'repair': {
      const target = world.buildings.get(command.target);
      if (!target || !world.areAllied(issuer, target.owner)) {
        reject(world, issuer, 'unknown-target');
        return;
      }
      forEachOwned(world, issuer, command.units, (unit) => {
        if (!world.registry.unit(unit.type).gather?.canRepair) return;
        assign(unit, { kind: 'repair', target: target.id }, command.queued);
      });
      return;
    }

    case 'garrison':
      applyGarrison(world, issuer, command.units, command.building);
      return;

    case 'ungarrison':
      applyUngarrison(world, issuer, command.building);
      return;

    case 'cast':
      applyCast(world, issuer, command);
      return;

    case 'train':
      applyTrain(world, issuer, command.building, command.unit);
      return;

    case 'research':
      applyResearch(world, issuer, command.building, command.tech);
      return;

    case 'cancel-production':
      applyCancel(world, issuer, command.building, command.index);
      return;

    case 'set-rally': {
      const building = world.buildings.get(command.building);
      if (!building || building.owner !== issuer) {
        reject(world, issuer, 'not-owner');
        return;
      }
      building.rallyPoint = command.target;
      return;
    }

    case 'choose-elite-path': {
      if (player.elitePath !== null) {
        reject(world, issuer, 'elite-path-already-chosen');
        return;
      }
      world.commitElitePath(player, command.path);
      return;
    }

    case 'delete':
      forEachOwned(world, issuer, command.units, (unit) => {
        unit.health = 0;
      });
      return;
  }
}

// --- Order helpers ----------------------------------------------------------

function assign(unit: Unit, order: Order, queued: boolean): void {
  if (queued) {
    unit.orderQueue.push(order);
    return;
  }
  unit.order = order;
  unit.orderQueue.length = 0;
  unit.path = null;
  unit.windupRemaining = 0;
  unit.castRemaining = 0;
}

function forEachOwned(
  world: World,
  issuer: PlayerId,
  units: readonly EntityId[],
  visit: (unit: Unit) => void,
): void {
  for (const id of units) {
    const unit = world.units.get(id);
    // Silently skipping units the issuer does not own is correct: a stale
    // selection containing a unit that just died must not invalidate the
    // command for the other thirty-nine.
    if (!unit || unit.owner !== issuer) continue;
    visit(unit);
  }
}

function issueUniform(
  world: World,
  issuer: PlayerId,
  units: readonly EntityId[],
  order: Order,
  queued: boolean,
): void {
  forEachOwned(world, issuer, units, (unit) => assign(unit, order, queued));
}

function issueOrder(
  world: World,
  issuer: PlayerId,
  units: readonly EntityId[],
  orders: Map<EntityId, Order>,
  queued: boolean,
): void {
  forEachOwned(world, issuer, units, (unit) => {
    const order = orders.get(unit.id);
    if (order) assign(unit, order, queued);
  });
}

/**
 * Spread a group's destination into a loose formation.
 *
 * Sending forty units to one point makes thirty-nine of them fight the
 * separation code forever. Spreading them over concentric rings around the
 * target gives each a distinct destination it can actually reach.
 *
 * The layout is a pure function of the unit ids, so every client computes the
 * same assignment without consulting the RNG.
 */
function formationOrders(
  world: World,
  units: readonly EntityId[],
  target: Vec2Value,
  kind: 'move' | 'attack-move',
): Map<EntityId, Order> {
  const orders = new Map<EntityId, Order>();

  // Sorted so the assignment depends on the set of units, not on the order the
  // client happened to list them in.
  const ordered = [...units].sort((a, b) => a - b);
  if (ordered.length <= 1) {
    for (const id of ordered) orders.set(id, { kind, target });
    return orders;
  }

  let index = 0;
  let ring = 0;
  while (index < ordered.length) {
    const slots = ring === 0 ? 1 : ring * 6;
    const radius = Fixed.fromRatio(ring * 12, 10);

    for (let slot = 0; slot < slots && index < ordered.length; slot++, index++) {
      const id = ordered[index] as EntityId;
      const angle = Fixed.angleFromTurns(slot, slots);
      const offset = ring === 0 ? Vec2.ORIGIN : Vec2.scale(Vec2.fromAngle(angle), radius);
      const point = world.clampToPassable(Vec2.add(target, offset));
      orders.set(id, { kind, target: point });
    }
    ring++;
  }

  return orders;
}

// --- Individual commands ----------------------------------------------------

function applyBuild(
  world: World,
  issuer: PlayerId,
  command: Extract<Command, { kind: 'build' }>,
): void {
  const player = world.player(issuer);
  const def = world.registry.building(command.building);

  if (!isBuildingAvailable(world, issuer, command.building)) {
    reject(world, issuer, 'missing-requirement');
    return;
  }
  if (!world.map.canPlaceFootprint(command.tileX, command.tileY, def.footprint)) {
    reject(world, issuer, 'invalid-placement');
    return;
  }
  if (def.category === 'naval' && !world.map.touchesWater(command.tileX, command.tileY, def.footprint)) {
    reject(world, issuer, 'invalid-placement');
    return;
  }
  if (!canAfford(player, def.cost)) {
    reject(world, issuer, 'insufficient-resources');
    return;
  }

  // Charged at order time. The foundation is only laid when a builder arrives,
  // but the player has committed the resources — the same as every other RTS,
  // and it stops a queued build order from being a free reservation.
  spend(player, def.cost);

  forEachOwned(world, issuer, command.units, (unit) => {
    if (!world.registry.unit(unit.type).gather?.canBuild) return;
    assign(
      unit,
      {
        kind: 'build',
        building: command.building,
        tileX: command.tileX,
        tileY: command.tileY,
        site: NO_ENTITY,
      },
      command.queued,
    );
  });
}

function applyTrain(
  world: World,
  issuer: PlayerId,
  buildingId: EntityId,
  unitType: UnitTypeHandle,
): void {
  const player = world.player(issuer);
  const building = world.buildings.get(buildingId);
  if (!building || building.owner !== issuer || !building.complete) {
    reject(world, issuer, 'not-owner');
    return;
  }

  const unitDef = world.registry.unit(unitType);
  const buildingDef = world.registry.building(building.type);

  if (!unitDef.trainedAt.includes(buildingDef.id)) {
    reject(world, issuer, 'missing-requirement');
    return;
  }
  if (!isUnitAvailable(world, issuer, unitType)) {
    reject(world, issuer, 'missing-requirement');
    return;
  }
  if (player.population + unitDef.populationCost > effectivePopulationCap(player)) {
    reject(world, issuer, 'population-cap');
    return;
  }
  if (!canAfford(player, unitDef.cost)) {
    reject(world, issuer, 'insufficient-resources');
    return;
  }

  spend(player, unitDef.cost);
  building.productionQueue.push({ kind: 'unit', unit: unitType, totalTicks: unitDef.buildTime });
}

function applyResearch(
  world: World,
  issuer: PlayerId,
  buildingId: EntityId,
  tech: TechHandle,
): void {
  const player = world.player(issuer);
  const building = world.buildings.get(buildingId);
  if (!building || building.owner !== issuer || !building.complete) {
    reject(world, issuer, 'not-owner');
    return;
  }

  const techDef = world.registry.tech(tech);
  const buildingDef = world.registry.building(building.type);

  if (!techDef.researchedAt.includes(buildingDef.id)) {
    reject(world, issuer, 'missing-requirement');
    return;
  }
  if (player.researched.has(tech)) return;
  if (building.productionQueue.some((item) => item.kind === 'tech' && item.tech === tech)) return;

  for (const prerequisite of techDef.requiresTech) {
    if (!player.researched.has(world.registry.techHandle(prerequisite))) {
      reject(world, issuer, 'missing-requirement');
      return;
    }
  }
  if (techDef.requiresElitePath && player.elitePath !== techDef.requiresElitePath) {
    reject(world, issuer, 'wrong-elite-path');
    return;
  }
  if (!canAfford(player, techDef.cost)) {
    reject(world, issuer, 'insufficient-resources');
    return;
  }

  spend(player, techDef.cost);
  building.productionQueue.push({ kind: 'tech', tech, totalTicks: techDef.researchTime });
}

function applyCancel(world: World, issuer: PlayerId, buildingId: EntityId, index: number): void {
  const building = world.buildings.get(buildingId);
  if (!building || building.owner !== issuer) {
    reject(world, issuer, 'not-owner');
    return;
  }

  const item = building.productionQueue[index];
  if (!item) return;

  const player = world.player(issuer);
  const cost =
    item.kind === 'unit'
      ? world.registry.unit(item.unit).cost
      : world.registry.tech(item.tech).cost;

  // Full refund, including partial progress. Charging for a cancelled item
  // punishes misclicks harder than it discourages queue-baiting.
  refund(player, cost);
  building.productionQueue.splice(index, 1);
  if (index === 0) building.productionProgress = 0;
}

function applyGarrison(
  world: World,
  issuer: PlayerId,
  units: readonly EntityId[],
  buildingId: EntityId,
): void {
  const building = world.buildings.get(buildingId);
  if (!building || !world.areAllied(issuer, building.owner) || !building.complete) {
    reject(world, issuer, 'unknown-target');
    return;
  }

  const def = world.registry.building(building.type);
  if (def.garrisonCapacity === 0) {
    reject(world, issuer, 'invalid-placement');
    return;
  }

  forEachOwned(world, issuer, units, (unit) => {
    assign(unit, { kind: 'garrison', building: buildingId }, false);
  });
}

function applyUngarrison(world: World, issuer: PlayerId, buildingId: EntityId): void {
  const building = world.buildings.get(buildingId);
  if (!building || building.owner !== issuer) {
    reject(world, issuer, 'not-owner');
    return;
  }

  for (const occupantId of [...building.garrison]) {
    const unit = world.units.get(occupantId);
    if (!unit) continue;
    unit.garrisonedIn = NO_ENTITY;
    unit.position = world.clampToPassable(building.position);
    unit.state = UnitState.Idle;
    unit.order = { kind: 'idle' };
    world.spatial.insert(unit.id, unit.position);
  }
  building.garrison.length = 0;
}

function applyCast(
  world: World,
  issuer: PlayerId,
  command: Extract<Command, { kind: 'cast' }>,
): void {
  const unit = world.units.get(command.unit);
  if (!unit || unit.owner !== issuer) {
    reject(world, issuer, 'not-owner');
    return;
  }

  const def = world.registry.unit(unit.type);
  const spellDef = world.registry.spell(command.spell);
  if (!def.spells?.includes(spellDef.id)) {
    reject(world, issuer, 'missing-requirement');
    return;
  }
  if (unit.mana < spellDef.manaCost * 100) {
    reject(world, issuer, 'insufficient-resources');
    return;
  }

  assign(
    unit,
    {
      kind: 'cast',
      spell: command.spell,
      targetEntity: command.targetEntity,
      targetPoint: command.targetPoint,
    },
    false,
  );
}

// --- Availability -----------------------------------------------------------

/** Whether a player currently meets every requirement to train a unit. */
export function isUnitAvailable(world: World, issuer: PlayerId, type: UnitTypeHandle): boolean {
  const player = world.player(issuer);
  const def = world.registry.unit(type);

  if (def.race !== 'common' && def.race !== player.race) return false;
  if (def.requiresElitePath && player.elitePath !== def.requiresElitePath) return false;
  for (const tech of def.requiresTech) {
    if (!player.researched.has(world.registry.techHandle(tech))) return false;
  }
  return true;
}

/** Whether a player currently meets every requirement to raise a building. */
export function isBuildingAvailable(
  world: World,
  issuer: PlayerId,
  type: BuildingTypeHandle,
): boolean {
  const player = world.player(issuer);
  const def = world.registry.building(type);

  if (def.race !== 'common' && def.race !== player.race) return false;
  if (def.requiresElitePath && player.elitePath !== def.requiresElitePath) return false;
  for (const tech of def.requiresTech) {
    if (!player.researched.has(world.registry.techHandle(tech))) return false;
  }
  return true;
}

function reject(world: World, issuer: PlayerId, reason: RejectReason): void {
  world.events.push({ kind: 'command-rejected', owner: issuer, reason });
}
