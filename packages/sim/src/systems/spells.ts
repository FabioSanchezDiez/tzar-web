/**
 * Spellcasting.
 *
 * Casts are channelled: mana is spent when the cast *starts* and the effect
 * lands when the channel finishes. Interrupting a caster therefore costs the
 * enemy the mana, which is what makes focusing wizards worthwhile rather than
 * merely satisfying.
 */

import { Fixed, Vec2 } from '@tzar/core';
import type { SpellDef, SpellEffect } from '@tzar/content';
import { UnitState, isTargetable, type Unit } from '../entities.js';
import { maxHealthOf } from '../stats.js';
import { applySplash } from './combat.js';
import type { SystemContext } from './context.js';

export function updateSpells(context: SystemContext): void {
  const { world, registry } = context;

  for (const unit of world.units.values()) {
    if (unit.state === UnitState.Dead) continue;

    if (unit.castRemaining > 0) {
      unit.castRemaining--;
      if (unit.castRemaining === 0) {
        resolveCast(context, unit, registry.spell(unit.castSpell));
      }
      continue;
    }

    if (unit.order.kind !== 'cast') continue;
    beginCast(context, unit);
  }
}

function beginCast(context: SystemContext, unit: Unit): void {
  const { world, registry } = context;
  if (unit.order.kind !== 'cast') return;

  const def = registry.spell(unit.order.spell);
  const target = world.entity(unit.order.targetEntity);
  const point = target && target.kind !== 'projectile' ? target.position : unit.order.targetPoint;

  if (!Vec2.withinDistance(unit.position, point, def.range)) return; // Still walking.

  if (unit.mana < def.manaCost * 100) {
    unit.order = { kind: 'idle' };
    return;
  }

  unit.mana -= def.manaCost * 100;
  unit.castRemaining = Math.max(1, def.castTime);
  unit.castSpell = unit.order.spell;
  unit.castTargetEntity = unit.order.targetEntity;
  unit.castTargetPoint = point;
  unit.facing = Vec2.angleTo(unit.position, point);
  unit.state = UnitState.Casting;
  unit.path = null;

  world.events.push({ kind: 'spell-cast', caster: unit.id, spell: unit.order.spell, at: point });
}

function resolveCast(context: SystemContext, caster: Unit, def: SpellDef): void {
  for (const effect of def.effects) {
    applyEffect(context, caster, effect);
  }
  caster.order = caster.orderQueue.shift() ?? { kind: 'idle' };
  caster.state = UnitState.Idle;
}

function applyEffect(context: SystemContext, caster: Unit, effect: SpellEffect): void {
  const { world, registry } = context;
  const point = caster.castTargetPoint;

  switch (effect.kind) {
    case 'summon': {
      const type = registry.tryUnitHandle(effect.unit);
      if (type === undefined) return;
      for (let i = 0; i < effect.count; i++) {
        // Scatter around the target point using the effects stream, so summons
        // do not overlap and combat randomness stays untouched.
        const angle = world.effectsRng.nextAngle();
        const offset = Vec2.scale(Vec2.fromAngle(angle), Fixed.fromRatio(15 + i * 5, 10));
        const at = world.clampToPassable(Vec2.add(point, offset));
        world.spawnUnit(type, caster.owner, at);
      }
      return;
    }

    case 'damage-area':
      applySplash(
        context,
        caster.id,
        caster.owner,
        point,
        effect.radius,
        effect.damage,
        effect.damageType,
      );
      return;

    case 'heal': {
      const healed: Unit[] = [];
      world.spatial.queryRadius(point, effect.radius, (id) => {
        const unit = world.units.get(id);
        if (!unit || !isTargetable(unit)) return;
        if (!world.areAllied(caster.owner, unit.owner)) return;
        if (!Vec2.withinDistance(point, unit.position, effect.radius)) return;
        healed.push(unit);
      });
      for (const unit of healed) {
        const maximum = maxHealthOf(registry, unit, world.player(unit.owner));
        unit.health = Math.min(maximum, unit.health + effect.amount);
      }
      return;
    }

    case 'convert': {
      const target = world.units.get(caster.castTargetEntity);
      if (!target || !world.areHostile(caster.owner, target.owner)) return;
      // Level cap: converting somebody's level 12 hero would decide matches on
      // a single spell.
      if (target.level > effect.maxLevel) return;

      const previous = target.owner;
      const targetDef = registry.unit(target.type);
      world.player(previous).population -= targetDef.populationCost;
      target.owner = caster.owner;
      world.player(caster.owner).population += targetDef.populationCost;
      target.order = { kind: 'idle' };
      target.orderQueue.length = 0;
      target.path = null;

      world.events.push({
        kind: 'unit-converted',
        unit: target.id,
        from: previous,
        to: caster.owner,
        at: target.position,
      });
      return;
    }

    case 'reveal': {
      const team = world.player(caster.owner).team;
      const tile = Vec2.toTile(point);
      world.visionFor(team).reveal(tile.tx, tile.ty, Fixed.ceilToInt(effect.radius));
      return;
    }

    case 'buff': {
      const affected: Unit[] = [];
      world.spatial.queryRadius(point, effect.radius, (id) => {
        const unit = world.units.get(id);
        if (!unit || !isTargetable(unit)) return;
        if (!world.areAllied(caster.owner, unit.owner)) return;
        if (!Vec2.withinDistance(point, unit.position, effect.radius)) return;
        affected.push(unit);
      });
      for (const unit of affected) {
        unit.buffs.push({
          stat: effect.stat,
          multiplyPercent: effect.multiplyPercent,
          remainingTicks: effect.duration,
        });
      }
      return;
    }
  }
}

/** Expire summons whose lifetime has run out. */
export function updateSummonLifetimes(context: SystemContext): void {
  const { world } = context;

  for (const unit of world.units.values()) {
    if (unit.lifetimeRemaining < 0) continue;
    unit.lifetimeRemaining--;
    if (unit.lifetimeRemaining <= 0) {
      // Reduced to zero health rather than removed directly, so the death path
      // — events, population, garrison cleanup — is the same one every other
      // death takes.
      unit.health = 0;
      context.casualties.push(unit.id);
    }
  }
}
