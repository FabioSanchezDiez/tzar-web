/**
 * Construction and repair.
 *
 * Both are the same operation from the simulation's point of view — a worker
 * standing next to a building, adding progress — so they share this file and
 * most of their code. The only real difference is whether the building is
 * already complete.
 */

import { Fixed, Vec2 } from '@tzar/core';
import { TICKS_PER_SECOND } from '@tzar/content';
import { UnitState, type Unit } from '../entities.js';
import { NO_ENTITY, type EntityId } from '../ids.js';
import type { SystemContext } from './context.js';

const INTERACTION_RANGE = Fixed.fromRatio(15, 10);

/**
 * Diminishing returns on extra builders.
 *
 * The nth builder contributes `1 / n` of a builder's work, so a second worker
 * helps a lot and a tenth barely registers. Linear stacking would make "throw
 * every peasant at it" the only correct play for every building in the game.
 */
function builderEfficiency(index: number): number {
  return Math.max(25, Math.floor(100 / (index + 1)));
}

export function updateConstruction(context: SystemContext): void {
  const { world, registry } = context;

  // Group builders by site first: efficiency depends on how many are working on
  // the same building, which cannot be known one unit at a time.
  const buildersBySite = new Map<EntityId, Unit[]>();
  const repairersByTarget = new Map<EntityId, Unit[]>();

  for (const unit of world.units.values()) {
    if (unit.garrisonedIn !== NO_ENTITY || unit.state === UnitState.Dead) continue;

    if (unit.order.kind === 'build') {
      const site = ensureFoundation(context, unit);
      if (site === NO_ENTITY) continue;
      const list = buildersBySite.get(site) ?? [];
      list.push(unit);
      buildersBySite.set(site, list);
    } else if (unit.order.kind === 'repair') {
      const list = repairersByTarget.get(unit.order.target) ?? [];
      list.push(unit);
      repairersByTarget.set(unit.order.target, list);
    }
  }

  for (const [siteId, builders] of buildersBySite) {
    const site = world.buildings.get(siteId);
    if (!site || site.complete) {
      for (const builder of builders) finishBuilding(builder);
      continue;
    }

    const def = registry.building(site.type);
    let index = 0;
    for (const builder of builders) {
      const reach = Fixed.add(INTERACTION_RANGE, Fixed.fromRatio(site.footprint, 2));
      if (!Vec2.withinDistance(builder.position, site.position, reach)) continue;

      builder.state = UnitState.Building;
      builder.facing = Vec2.angleTo(builder.position, site.position);
      builder.path = null;

      site.buildProgress += builderEfficiency(index);
      index++;
    }

    // `buildProgress` accumulates in hundredths of a tick of work, so one
    // builder at 100% adds exactly one tick per tick.
    const requiredWork = def.buildTime * 100;
    const fraction = Math.min(1000, Math.floor((site.buildProgress * 1000) / requiredWork));
    site.health = Math.max(
      1,
      Math.floor((def.maxHealth * Math.max(50, fraction)) / 1000),
    );

    if (site.buildProgress >= requiredWork) {
      world.onBuildingCompleted(site);
      site.health = def.maxHealth;
      for (const builder of builders) finishBuilding(builder);
    }
  }

  for (const [targetId, repairers] of repairersByTarget) {
    const target = world.buildings.get(targetId);
    if (!target) {
      for (const repairer of repairers) finishBuilding(repairer);
      continue;
    }

    const def = registry.building(target.type);
    const player = world.player(target.owner);
    const maxHealth = Math.floor((def.maxHealth * (100 + player.modifiers.buildingHealthPercent)) / 100);

    if (target.health >= maxHealth) {
      for (const repairer of repairers) finishBuilding(repairer);
      continue;
    }

    let index = 0;
    for (const repairer of repairers) {
      const reach = Fixed.add(INTERACTION_RANGE, Fixed.fromRatio(target.footprint, 2));
      if (!Vec2.withinDistance(repairer.position, target.position, reach)) continue;

      repairer.state = UnitState.Repairing;
      repairer.facing = Vec2.angleTo(repairer.position, target.position);
      repairer.path = null;

      // Repair restores a building over roughly its original build time.
      const perTick = Math.max(1, Math.floor(maxHealth / (def.buildTime || TICKS_PER_SECOND)));
      target.health = Math.min(maxHealth, target.health + Math.floor((perTick * builderEfficiency(index)) / 100));
      index++;
    }
  }

  expireStuckWorkers(context);
}

/**
 * Create the foundation for a `build` order if it does not exist yet.
 *
 * The first builder to arrive places it; later builders join the same site. The
 * order carries the site id once placed, so a second worker given the same
 * order does not raise a second foundation on top of the first.
 */
function ensureFoundation(context: SystemContext, unit: Unit): EntityId {
  const { world, registry } = context;
  if (unit.order.kind !== 'build') return NO_ENTITY;

  if (unit.order.site !== NO_ENTITY) {
    const existing = world.buildings.get(unit.order.site);
    if (existing) return existing.id;
    // The site was destroyed while we walked to it.
    unit.order = { kind: 'idle' };
    return NO_ENTITY;
  }

  const def = registry.building(unit.order.building);
  const half = Fixed.fromRatio(def.footprint, 2);
  const centre = Vec2.vec2(
    Fixed.add(Fixed.fromInt(unit.order.tileX), half),
    Fixed.add(Fixed.fromInt(unit.order.tileY), half),
  );

  const reach = Fixed.add(INTERACTION_RANGE, half);
  if (!Vec2.withinDistance(unit.position, centre, reach)) return NO_ENTITY;

  // Re-check placement at the moment of laying the foundation, not when the
  // order was issued: the ground may have been built on while the worker walked.
  if (!world.map.canPlaceFootprint(unit.order.tileX, unit.order.tileY, def.footprint)) {
    world.events.push({ kind: 'command-rejected', owner: unit.owner, reason: 'invalid-placement' });
    unit.order = { kind: 'idle' };
    return NO_ENTITY;
  }

  const site = world.spawnBuilding(
    unit.order.building,
    unit.owner,
    unit.order.tileX,
    unit.order.tileY,
    false,
  );
  unit.order = { ...unit.order, site: site.id };
  return site.id;
}

function finishBuilding(unit: Unit): void {
  unit.order = unit.orderQueue.shift() ?? { kind: 'idle' };
  unit.path = null;
  unit.state = UnitState.Idle;
}

/**
 * Release workers whose target vanished.
 *
 * Without this a builder whose site was destroyed the instant it arrived keeps
 * a `build` order forever and never appears in the idle-worker count, which is
 * the sort of thing a player only notices twenty minutes later.
 */
function expireStuckWorkers(context: SystemContext): void {
  const { world } = context;
  for (const unit of world.units.values()) {
    if (unit.order.kind === 'repair' && !world.buildings.has(unit.order.target)) {
      finishBuilding(unit);
    }
  }
}
