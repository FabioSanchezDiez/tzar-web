/**
 * Projectile flight and impact.
 *
 * Projectiles are entities rather than instant hitscan because the travel time
 * is gameplay: it is why massed archers overkill, why catapult shots can be
 * walked out of, and why a unit that dies mid-flight still eats the arrow that
 * was already in the air.
 */

import { Fixed, Vec2 } from '@tzar/core';
import { isTargetable } from '../entities.js';
import { NO_ENTITY, type EntityId } from '../ids.js';
import { applyDamage, applySplash } from './combat.js';
import type { SystemContext } from './context.js';

/** Impact tolerance: a projectile this close to its target has arrived. */
const IMPACT_TOLERANCE = Fixed.fromRatio(2, 10);

export function updateProjectiles(context: SystemContext): void {
  const { world } = context;
  const landed: EntityId[] = [];

  for (const projectile of world.projectiles.values()) {
    // Homing shots re-aim each tick; arcing shots keep the point they were
    // launched at, even if the target has since moved or died.
    if (projectile.targetEntity !== NO_ENTITY) {
      const target = world.entity(projectile.targetEntity);
      if (target && target.kind !== 'projectile' && isTargetable(target)) {
        projectile.target = target.position;
      } else {
        projectile.targetEntity = NO_ENTITY;
      }
    }

    const next = Vec2.moveToward(projectile.position, projectile.target, projectile.speed);
    projectile.position = next;

    if (Vec2.withinDistance(next, projectile.target, IMPACT_TOLERANCE)) {
      landed.push(projectile.id);
    }
  }

  // Impacts resolved after the movement pass so that damage — which can queue
  // deaths and mutate the entity tables — never runs while they are iterated.
  for (const id of landed) {
    const projectile = world.projectiles.get(id);
    if (!projectile) continue;

    const splash = projectile.splashRadius > 0;
    if (splash) {
      applySplash(
        context,
        projectile.source,
        projectile.owner,
        projectile.position,
        projectile.splashRadius,
        projectile.damage,
        projectile.damageType,
      );
    } else if (projectile.targetEntity !== NO_ENTITY) {
      const target = world.entity(projectile.targetEntity);
      if (target && target.kind !== 'projectile' && isTargetable(target)) {
        applyDamage(
          context,
          projectile.source,
          projectile.owner,
          target,
          projectile.damage,
          projectile.damageType,
        );
      }
    } else {
      // An arcing shot hits whatever is standing where it landed. Friendly fire
      // included is a deliberate choice for siege: it is what stops catapults
      // from being safe to fire into a melee.
      applySplash(
        context,
        projectile.source,
        projectile.owner,
        projectile.position,
        Fixed.fromRatio(5, 10),
        projectile.damage,
        projectile.damageType,
      );
    }

    world.events.push({
      kind: 'projectile-impact',
      projectile: projectile.id,
      at: projectile.position,
      splash,
    });
    world.removeProjectile(projectile.id);
  }
}
