/**
 * Effective stat resolution.
 *
 * A unit's real numbers are its base definition, plus its experience level,
 * plus its owner's research, plus any temporary buffs. Four sources that all
 * stack, computed the same way everywhere — so they live in one place rather
 * than being reimplemented in combat, movement and the UI tooltip, which is how
 * a tooltip ends up disagreeing with the damage the unit actually deals.
 *
 * Order matters and is fixed: flat additions first, then percentages, applied
 * multiplicatively in the order level, research, buffs. Changing the order
 * changes the numbers, so it is part of the simulation contract.
 */

import { Fixed } from '@tzar/core';
import type { FixedValue } from '@tzar/core';
import { LEVEL_BONUSES } from '@tzar/content';
import type { ContentRegistry, UnitDef } from '@tzar/content';
import type { Unit } from './entities.js';
import type { PlayerState } from './player.js';

/** Apply a percentage, rounding toward zero. */
function applyPercent(value: number, percent: number): number {
  return Math.floor((value * (100 + percent)) / 100);
}

function applyPercentFixed(value: FixedValue, percent: number): FixedValue {
  return Fixed.scale(value, 100 + percent, 100);
}

function buffPercent(unit: Unit, stat: string): number {
  let total = 0;
  for (const buff of unit.buffs) {
    if (buff.stat === stat) total += buff.multiplyPercent;
  }
  return total;
}

function researchFor(
  player: PlayerState,
  def: UnitDef,
  stat: string,
): { add: number; percent: number } {
  let add = 0;
  let percent = 0;
  for (const modifier of player.modifiers.unitStats) {
    if (modifier.stat !== stat) continue;
    const matchesCategory =
      modifier.categories.length === 0 || modifier.categories.includes(def.category);
    const matchesUnit = modifier.units.length === 0 || modifier.units.includes(def.id);
    if (!matchesCategory || !matchesUnit) continue;
    add += modifier.add;
    percent += modifier.multiplyPercent;
  }
  return { add, percent };
}

export function maxHealthOf(
  registry: ContentRegistry,
  unit: Unit,
  player: PlayerState,
): number {
  const def = registry.unit(unit.type);
  const level = LEVEL_BONUSES[unit.level] ?? LEVEL_BONUSES[1]!;
  const research = researchFor(player, def, 'maxHealth');

  let value = def.maxHealth + research.add;
  value = applyPercent(value, level.healthPercent);
  value = applyPercent(value, research.percent);
  return Math.max(1, applyPercent(value, buffPercent(unit, 'maxHealth')));
}

export function damageOf(registry: ContentRegistry, unit: Unit, player: PlayerState): number {
  const def = registry.unit(unit.type);
  if (!def.attack) return 0;

  const level = LEVEL_BONUSES[unit.level] ?? LEVEL_BONUSES[1]!;
  const research = researchFor(player, def, 'damage');

  let value = def.attack.damage + research.add;
  value = applyPercent(value, level.damagePercent);
  value = applyPercent(value, research.percent);
  return Math.max(1, applyPercent(value, buffPercent(unit, 'damage')));
}

export function armourOf(
  registry: ContentRegistry,
  unit: Unit,
  player: PlayerState,
  type: 'melee' | 'pierce' | 'siege' | 'magic',
): number {
  const def = registry.unit(unit.type);
  const level = LEVEL_BONUSES[unit.level] ?? LEVEL_BONUSES[1]!;

  let value = def.armour[type] + level.armourFlat;
  if (type === 'melee' || type === 'pierce') {
    const stat = type === 'melee' ? 'armourMelee' : 'armourPierce';
    const research = researchFor(player, def, stat);
    value += research.add;
    value = applyPercent(value, research.percent + buffPercent(unit, stat));
  }
  return Math.max(0, value);
}

/** Movement speed in tiles per second. */
export function speedOf(registry: ContentRegistry, unit: Unit, player: PlayerState): FixedValue {
  const def = registry.unit(unit.type);
  const research = researchFor(player, def, 'speed');

  let value = Fixed.add(def.speed, Fixed.fromInt(research.add));
  value = applyPercentFixed(value, research.percent);
  value = applyPercentFixed(value, buffPercent(unit, 'speed'));
  return Fixed.max(Fixed.fromRatio(1, 10), value);
}

/** Attack range in tiles. */
export function rangeOf(registry: ContentRegistry, unit: Unit, player: PlayerState): FixedValue {
  const def = registry.unit(unit.type);
  if (!def.attack) return Fixed.ZERO;

  const research = researchFor(player, def, 'range');
  let value = Fixed.add(def.attack.range, Fixed.fromInt(research.add));
  value = applyPercentFixed(value, research.percent + buffPercent(unit, 'range'));
  return value;
}

/** Vision radius in whole tiles. */
export function lineOfSightOf(
  registry: ContentRegistry,
  unit: Unit,
  player: PlayerState,
): number {
  const def = registry.unit(unit.type);
  const level = LEVEL_BONUSES[unit.level] ?? LEVEL_BONUSES[1]!;
  const research = researchFor(player, def, 'lineOfSight');

  const value = applyPercent(
    def.lineOfSight + level.lineOfSightFlat + research.add,
    research.percent + buffPercent(unit, 'lineOfSight'),
  );
  return Math.max(1, value);
}

/**
 * Damage after armour.
 *
 * Armour subtracts, with a floor of one: making a unit fully immune to a damage
 * type would create matchups that simply cannot be won, which is worse for the
 * game than a chip-damage win being slow.
 */
export function resolveDamage(rawDamage: number, armour: number): number {
  return Math.max(1, rawDamage - armour);
}
