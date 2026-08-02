/**
 * Garrisoning: entering buildings, healing inside them, and leaving.
 *
 * A garrisoned unit is removed from the spatial index and stops being
 * targetable — it is inside a building, so the building is what gets shot at.
 * Keeping the unit in the world (rather than deleting and respawning it)
 * preserves its experience, which is the whole point of retreating a veteran
 * into a tower rather than letting it die.
 */

import { Fixed, Vec2 } from '@tzar/core';
import { TICKS_PER_SECOND } from '@tzar/content';
import { UnitState } from '../entities.js';
import { NO_ENTITY } from '../ids.js';
import { maxHealthOf } from '../stats.js';
import type { SystemContext } from './context.js';

const ENTRY_RANGE = Fixed.fromRatio(15, 10);

/** Health restored per second to a garrisoned unit. */
const HEAL_PER_SECOND = 4;

export function updateGarrison(context: SystemContext): void {
  const { world, registry } = context;

  for (const unit of world.units.values()) {
    if (unit.state === UnitState.Dead) continue;
    if (unit.garrisonedIn !== NO_ENTITY || unit.order.kind !== 'garrison') continue;

    const building = world.buildings.get(unit.order.building);
    if (!building || !building.complete) {
      unit.order = { kind: 'idle' };
      continue;
    }

    const def = registry.building(building.type);
    if (building.garrison.length >= def.garrisonCapacity) {
      // Full. Drop the order rather than queueing, so the unit is available
      // again instead of loitering outside a tower it will never enter.
      unit.order = { kind: 'idle' };
      unit.path = null;
      continue;
    }

    const reach = Fixed.add(ENTRY_RANGE, Fixed.fromRatio(building.footprint, 2));
    if (!Vec2.withinDistance(unit.position, building.position, reach)) continue;

    building.garrison.push(unit.id);
    unit.garrisonedIn = building.id;
    unit.state = UnitState.Garrisoned;
    unit.order = { kind: 'idle' };
    unit.path = null;
    unit.windupRemaining = 0;
    world.spatial.remove(unit.id);
  }

  healGarrisons(context);
}

function healGarrisons(context: SystemContext): void {
  const { world, registry } = context;
  if (world.tick % TICKS_PER_SECOND !== 0) return;

  for (const building of world.buildings.values()) {
    if (building.garrison.length === 0) continue;

    for (const occupantId of building.garrison) {
      const unit = world.units.get(occupantId);
      if (!unit) continue;
      const maximum = maxHealthOf(registry, unit, world.player(unit.owner));
      unit.health = Math.min(maximum, unit.health + HEAL_PER_SECOND);
    }
  }
}
