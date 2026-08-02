/**
 * The experience system.
 *
 * Tzar's signature: every unit levels, and one that survives to level 12 earns
 * a name. The rule is uniform — there is no hero unit type and no hero cap — so
 * this file is short by design. Any special-casing here would undermine the
 * mechanic it implements.
 */

import { HERO_LEVEL, MAX_UNIT_LEVEL, experienceGain, levelForExperience } from '@tzar/content';
import type { Unit } from '../entities.js';
import { maxHealthOf } from '../stats.js';
import type { SystemContext } from './context.js';

/**
 * Credit a killer with experience for a kill and promote it if it earned one.
 *
 * Called from combat rather than run as a per-tick pass: experience only ever
 * changes on a kill, so a sweep over every unit every tick would be pure waste.
 */
export function awardExperience(context: SystemContext, unit: Unit, victimValue: number): void {
  if (unit.level >= MAX_UNIT_LEVEL) return;

  unit.experience += experienceGain(victimValue, unit.level);
  const nextLevel = levelForExperience(unit.experience);
  if (nextLevel === unit.level) return;

  const previousMax = maxHealthOf(context.registry, unit, context.world.player(unit.owner));
  unit.level = nextLevel;
  const newMax = maxHealthOf(context.registry, unit, context.world.player(unit.owner));

  // Levelling grants the *additional* health rather than a full heal. A free
  // heal on kill would make a winning fight unloseable; this way a veteran is
  // sturdier without being restored mid-battle.
  unit.health = Math.min(newMax, unit.health + Math.max(0, newMax - previousMax));

  context.world.events.push({
    kind: 'unit-levelled',
    unit: unit.id,
    level: unit.level,
    at: unit.position,
  });

  if (unit.level >= HERO_LEVEL && unit.heroName === '') {
    // Drawn from the effects stream, not the combat stream: naming a hero must
    // not shift the sequence combat rolls depend on.
    unit.heroName = context.world.heroNameFor(
      context.world.player(unit.owner).race,
      context.world.effectsRng,
    );
    context.world.events.push({
      kind: 'hero-named',
      unit: unit.id,
      name: unit.heroName,
      owner: unit.owner,
      at: unit.position,
    });
  }
}
