/**
 * Training and research queues.
 *
 * Buildings work through their queue one item at a time. Resources are spent
 * when an item is *enqueued*, not when it completes — otherwise a player could
 * queue twenty knights they cannot afford and get them for free as income
 * arrives, and cancelling would need no refund logic at all.
 */

import { Vec2 } from '@tzar/core';
import type { TechDef, TechEffect, TechHandle } from '@tzar/content';
import type { Vec2Value } from '@tzar/core';
import { UnitState, type Building } from '../entities.js';
import { Movement } from '../map.js';
import { effectivePopulationCap, type PlayerState } from '../player.js';
import type { SystemContext } from './context.js';

export function updateProduction(context: SystemContext): void {
  const { world, registry } = context;

  for (const building of world.buildings.values()) {
    if (!building.complete) continue;

    const head = building.productionQueue[0];
    if (!head) {
      building.productionProgress = 0;
      continue;
    }

    // Units stall at the population cap rather than being cancelled: the player
    // builds a house and production resumes, which is what they expect.
    if (head.kind === 'unit') {
      const player = world.player(building.owner);
      const def = registry.unit(head.unit);
      if (player.population + def.populationCost > effectivePopulationCap(player)) {
        world.events.push({
          kind: 'command-rejected',
          owner: building.owner,
          reason: 'population-cap',
        });
        continue;
      }
    }

    building.productionProgress++;
    if (building.productionProgress < head.totalTicks) continue;

    building.productionQueue.shift();
    building.productionProgress = 0;

    if (head.kind === 'unit') {
      const spawn = spawnPointFor(context, building);
      const unit = world.spawnUnit(head.unit, building.owner, spawn);
      const rally = building.rallyPoint;
      if (rally) unit.order = { kind: 'move', target: rally };
      unit.state = UnitState.Idle;
    } else {
      completeResearch(context, building, head.tech);
    }
  }
}

/**
 * Where a freshly trained unit appears.
 *
 * Just outside the footprint, on the first passable tile found walking
 * clockwise from the south edge. Deterministic and independent of the RNG, so a
 * change to spawn placement cannot shift any random sequence.
 */
function spawnPointFor(context: SystemContext, building: Building): Vec2Value {
  const { world } = context;
  const size = building.footprint;

  for (let ring = 0; ring < 4; ring++) {
    for (let offset = -1; offset <= size; offset++) {
      const candidates: Array<[number, number]> = [
        [building.tileX + offset, building.tileY + size + ring],
        [building.tileX + size + ring, building.tileY + offset],
        [building.tileX + offset, building.tileY - 1 - ring],
        [building.tileX - 1 - ring, building.tileY + offset],
      ];
      for (const [tx, ty] of candidates) {
        if (world.map.isPassable(tx, ty, Movement.Land)) return Vec2.tileCenter(tx, ty);
      }
    }
  }

  return building.position;
}

function completeResearch(
  context: SystemContext,
  building: Building,
  tech: TechHandle,
): void {
  const { world, registry } = context;
  const player = world.player(building.owner);
  const def = registry.tech(tech);

  player.researched.add(tech);
  applyTechEffects(player, def);

  world.events.push({ kind: 'research-completed', owner: building.owner, tech });
}

/**
 * Fold a technology's effects into the player's cached modifiers.
 *
 * Accumulating into a cache rather than walking every researched tech per unit
 * per tick. The cost is that the cache must be rebuilt if research is ever
 * undone — nothing undoes research today, and a comment is cheaper than
 * machinery for a case that does not exist.
 */
export function applyTechEffects(player: PlayerState, def: TechDef): void {
  for (const effect of def.effects) {
    applyTechEffect(player, effect);
  }
}

function applyTechEffect(player: PlayerState, effect: TechEffect): void {
  switch (effect.kind) {
    case 'unit-stat':
      player.modifiers.unitStats.push({
        stat: effect.stat,
        add: effect.add ?? 0,
        multiplyPercent: effect.multiplyPercent ?? 0,
        categories: effect.appliesTo.categories ?? [],
        units: effect.appliesTo.units ?? [],
      });
      break;

    case 'building-stat':
      switch (effect.stat) {
        case 'maxHealth':
          player.modifiers.buildingHealthPercent += effect.multiplyPercent ?? 0;
          break;
        case 'armourMelee':
          player.modifiers.buildingArmourMelee += effect.add ?? 0;
          break;
        case 'armourPierce':
          player.modifiers.buildingArmourPierce += effect.add ?? 0;
          break;
        case 'damage':
          player.modifiers.buildingDamagePercent += effect.multiplyPercent ?? 0;
          break;
        case 'range':
          player.modifiers.buildingRangeFlat += effect.add ?? 0;
          break;
      }
      break;

    case 'gather-rate':
      player.modifiers.gatherPercent[effect.resource] += effect.multiplyPercent;
      break;

    case 'population-cap':
      player.populationCapBonus += effect.add;
      break;

    // Unlocks are checked against `player.researched` at command time rather
    // than folded into a modifier, so nothing to do here.
    case 'unlock-unit':
    case 'unlock-building':
      break;
  }
}

/** Mana regeneration and buff expiry. Cheap enough to run every tick. */
export function updateCasterUpkeep(context: SystemContext): void {
  const { world, registry } = context;

  for (const unit of world.units.values()) {
    const def = registry.unit(unit.type);

    if (def.maxMana && def.manaRegen) {
      unit.mana = Math.min(def.maxMana * 100, unit.mana + def.manaRegen);
    }

    if (unit.buffs.length > 0) {
      for (const buff of unit.buffs) buff.remainingTicks--;
      unit.buffs = unit.buffs.filter((buff) => buff.remainingTicks > 0);
    }

  }
}
