/**
 * Fog of war recomputation.
 *
 * Runs every `VISION_INTERVAL` ticks rather than every tick. A full rebuild is
 * O(entities x radius²) and the result is visually identical four ticks in a
 * row at 20 Hz, so the extra work buys nothing.
 */

import { Vec2 } from '@tzar/core';
import { NO_ENTITY } from '../ids.js';
import { lineOfSightOf } from '../stats.js';
import { VISION_INTERVAL } from '../vision.js';
import type { SystemContext } from './context.js';

export function updateVision(context: SystemContext): void {
  const { world, registry } = context;
  if (world.tick % VISION_INTERVAL !== 0) return;

  for (const vision of world.vision) vision.beginUpdate();

  for (const unit of world.units.values()) {
    // Garrisoned units see through their host, not from where they stood.
    if (unit.garrisonedIn !== NO_ENTITY) continue;
    const player = world.player(unit.owner);
    const tile = Vec2.toTile(unit.position);
    world.visionFor(player.team).reveal(tile.tx, tile.ty, lineOfSightOf(registry, unit, player));
  }

  for (const building of world.buildings.values()) {
    const def = registry.building(building.type);
    const player = world.player(building.owner);
    // Foundations see less than finished buildings: a half-built tower should
    // not give the same board control as a finished one.
    const radius = building.complete ? def.lineOfSight : Math.max(2, def.lineOfSight >> 1);
    world
      .visionFor(player.team)
      .reveal(
        building.tileX + (building.footprint >> 1),
        building.tileY + (building.footprint >> 1),
        radius,
      );
  }
}
