/**
 * World checksums for desync detection.
 *
 * Every client hashes its world on a fixed cadence and reports the digest. The
 * relay compares them; the first tick where two players disagree is the tick
 * the bug is in.
 *
 * Two things matter about what goes in here.
 *
 * **Everything that affects the outcome must be hashed.** A field left out is a
 * field where a divergence can hide until it eventually surfaces somewhere
 * else, hundreds of ticks later, with no trail back.
 *
 * **Nothing that does not affect the outcome may be hashed.** Sprite keys,
 * display names and the camera are per-client by design; hashing them would
 * report a desync for two players running different languages.
 */

import { Hasher } from '@tzar/core';
import type { World } from './world.js';

/** How often to compute a checksum, in ticks. */
export const CHECKSUM_INTERVAL = 20;

export function checksumWorld(world: World): number {
  const hasher = new Hasher();
  hasher.int(world.tick);

  for (const player of world.players) {
    hasher.int(player.id);
    hasher.int(player.resources.food).int(player.resources.wood);
    hasher.int(player.resources.stone).int(player.resources.gold);
    hasher.int(player.population).int(player.populationCap).int(player.populationCapBonus);
    hasher.bool(player.defeated);
    hasher.string(player.elitePath ?? '');
    // Sorted: `Set` iterates in insertion order, and two clients can complete
    // the same two researches in a different order within one tick.
    for (const tech of [...player.researched].sort((a, b) => a - b)) hasher.int(tech);
  }

  for (const unit of world.units.values()) {
    hasher.int(unit.id).int(unit.type).int(unit.owner);
    hasher.int(unit.position.x).int(unit.position.y).int(unit.facing);
    hasher.int(unit.health).int(unit.mana);
    hasher.int(unit.experience).int(unit.level);
    hasher.int(unit.state);
    hasher.int(unit.attackCooldown).int(unit.windupRemaining).int(unit.windupTarget);
    hasher.int(unit.castRemaining).int(unit.garrisonedIn).int(unit.lifetimeRemaining);
    hasher.int(unit.carryingAmount).int(unit.gatherProgress);
    hasher.string(unit.carryingKind ?? '');
    hasher.string(unit.order.kind);
    hasher.int(unit.orderQueue.length);
    hasher.int(unit.buffs.length);
    // The hero *name* is hashed, not just the level: it is drawn from the RNG,
    // so a mismatch here means the random streams have diverged even though
    // every other number still agrees.
    hasher.string(unit.heroName);
  }

  for (const building of world.buildings.values()) {
    hasher.int(building.id).int(building.type).int(building.owner);
    hasher.int(building.tileX).int(building.tileY);
    hasher.int(building.health).int(building.buildProgress);
    hasher.bool(building.complete);
    hasher.int(building.productionQueue.length).int(building.productionProgress);
    hasher.int(building.garrison.length);
  }

  for (const projectile of world.projectiles.values()) {
    hasher.int(projectile.id);
    hasher.int(projectile.position.x).int(projectile.position.y);
    hasher.int(projectile.target.x).int(projectile.target.y);
    hasher.int(projectile.damage).int(projectile.targetEntity);
  }

  for (const node of world.resourceNodes.values()) {
    hasher.int(node.id).int(node.remaining);
  }

  return hasher.digest();
}

/** A checksum tagged with the tick it describes. */
export interface Checksum {
  readonly tick: number;
  readonly digest: number;
}

export function shouldChecksum(tick: number): boolean {
  return tick % CHECKSUM_INTERVAL === 0;
}
