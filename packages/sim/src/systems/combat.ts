/**
 * Combat: target acquisition, swings, damage and death.
 *
 * The tick order inside this system is deliberate. Cooldowns tick down, then
 * landing swings resolve, then new swings start. Resolving before starting
 * means a unit can never fire twice in a tick, and ticking cooldowns first
 * means a cooldown of exactly one tick behaves as one tick rather than two.
 */

import { Fixed, Vec2 } from '@tzar/core';
import type { Vec2Value } from '@tzar/core';
import { TICKS_PER_SECOND } from '@tzar/content';
import type { AttackProfile, ArmourClass, DamageType } from '@tzar/content';
import { UnitState, isTargetable, type Building, type Entity, type Unit } from '../entities.js';
import { NO_ENTITY, type EntityId, type PlayerId } from '../ids.js';
import { isAggressive } from '../orders.js';
import { armourOf, damageOf, rangeOf, resolveDamage } from '../stats.js';
import { awardExperience } from './experience.js';
import { markDead, type SystemContext } from './context.js';

/** How far beyond its weapon range a unit will look for something to shoot. */
const ACQUISITION_BONUS = Fixed.fromInt(2);

export function updateCombat(context: SystemContext): void {
  updateUnitCombat(context);
  updateBuildingCombat(context);
}

function updateUnitCombat(context: SystemContext): void {
  const { world, registry } = context;

  for (const unit of world.units.values()) {
    if (unit.state === UnitState.Dead || unit.garrisonedIn !== NO_ENTITY) continue;

    const def = registry.unit(unit.type);
    if (!def.attack) continue;

    if (unit.attackCooldown > 0) unit.attackCooldown--;

    // A swing already in flight resolves regardless of what happens next: the
    // commitment is what makes attack-cancelling a skill rather than a free
    // action.
    if (unit.windupRemaining > 0) {
      unit.windupRemaining--;
      if (unit.windupRemaining === 0) resolveSwing(context, unit, def.attack);
      continue;
    }

    const target = selectTarget(context, unit);
    if (target === NO_ENTITY) continue;

    const entity = world.entity(target);
    if (!entity || entity.kind === 'projectile' || !isTargetable(entity)) continue;

    const player = world.player(unit.owner);
    const range = rangeOf(registry, unit, player);
    if (!withinAttackRange(unit.position, entity, range)) continue;

    unit.facing = Vec2.angleTo(unit.position, entity.position);
    if (unit.attackCooldown > 0) continue;

    unit.windupRemaining = Math.max(1, def.attack.windup);
    unit.windupTarget = target;
    unit.attackCooldown = def.attack.cooldown;
    unit.state = UnitState.Attacking;
    unit.path = null;
  }
}

/**
 * Decide what this unit should be shooting at.
 *
 * An explicit attack order always wins. Otherwise the unit auto-acquires, but
 * only if its order permits — a unit on `move` walks past a fight, a unit on
 * `attack-move` stops for it. That distinction is the difference between
 * repositioning an army and losing it.
 */
function selectTarget(context: SystemContext, unit: Unit): EntityId {
  const { world, registry } = context;

  if (unit.order.kind === 'attack') {
    const explicit = world.entity(unit.order.target);
    if (explicit && explicit.kind !== 'projectile' && isTargetable(explicit)) {
      return unit.order.target;
    }
  }

  if (!isAggressive(unit.order)) return NO_ENTITY;

  const def = registry.unit(unit.type);
  if (!def.attack) return NO_ENTITY;

  const player = world.player(unit.owner);
  const searchRadius = Fixed.add(rangeOf(registry, unit, player), ACQUISITION_BONUS);
  return world.findNearestEnemy(unit.position, unit.owner, searchRadius);
}

/**
 * Range check against the target's actual extent.
 *
 * Buildings are measured from their edge, not their centre: a four-tile castle
 * measured centre-to-centre would need two extra tiles of reach to be hit at
 * all, and melee units would stand outside swinging at nothing.
 */
function withinAttackRange(from: Vec2Value, target: Entity, range: Fixed.Fixed): boolean {
  if (target.kind === 'building' || target.kind === 'resource') {
    const half = Fixed.fromRatio(target.footprint, 2);
    return Vec2.withinDistance(from, target.position, Fixed.add(range, half));
  }
  return Vec2.withinDistance(from, target.position, range);
}

function resolveSwing(context: SystemContext, unit: Unit, attack: AttackProfile): void {
  const { world, registry } = context;
  const target = world.entity(unit.windupTarget);
  unit.windupTarget = NO_ENTITY;

  if (!target || target.kind === 'projectile' || !isTargetable(target)) return;

  const player = world.player(unit.owner);
  const damage = damageOf(registry, unit, player);

  if (attack.projectile) {
    world.spawnProjectile({
      owner: unit.owner,
      position: unit.position,
      target: target.position,
      // Arcing shots commit to the point they were aimed at; flat shots home.
      // A target that walks out of a catapult's arc survives; one that walks
      // out of a crossbow bolt does not.
      targetEntity: attack.projectile.arcing ? NO_ENTITY : target.id,
      source: unit.id,
      speed: Fixed.divInt(attack.projectile.speed, TICKS_PER_SECOND),
      damage,
      damageType: attack.damageType,
      splashRadius: attack.splashRadius ?? Fixed.ZERO,
      arcing: attack.projectile.arcing,
      sprite: attack.projectile.id,
    });
    return;
  }

  applyDamage(context, unit.id, unit.owner, target, damage, attack.damageType, attack.bonuses);
}

function updateBuildingCombat(context: SystemContext): void {
  const { world, registry } = context;

  for (const building of world.buildings.values()) {
    if (!building.complete) continue;

    const def = registry.building(building.type);
    if (!def.attack) continue;

    if (building.attackCooldown > 0) {
      building.attackCooldown--;
      continue;
    }

    const player = world.player(building.owner);
    const half = Fixed.fromRatio(building.footprint, 2);
    const reach = Fixed.add(
      Fixed.add(def.attack.range, half),
      Fixed.fromInt(player.modifiers.buildingRangeFlat),
    );

    const targetId = world.findNearestEnemy(building.position, building.owner, reach);
    if (targetId === NO_ENTITY) continue;

    const target = world.entity(targetId);
    if (!target || target.kind === 'projectile' || !isTargetable(target)) continue;

    const damage = buildingDamage(context, building, def.attack);
    world.spawnProjectile({
      owner: building.owner,
      position: building.position,
      target: target.position,
      targetEntity: def.attack.projectile?.arcing ? NO_ENTITY : target.id,
      source: building.id,
      speed: Fixed.divInt(def.attack.projectile?.speed ?? Fixed.fromInt(12), TICKS_PER_SECOND),
      damage,
      damageType: def.attack.damageType,
      splashRadius: def.attack.splashRadius ?? Fixed.ZERO,
      arcing: def.attack.projectile?.arcing ?? true,
      sprite: def.attack.projectile?.id ?? 'arrow',
    });
    building.attackCooldown = def.attack.cooldown;
  }
}

/**
 * A defensive building's damage, including its garrison.
 *
 * Each garrisoned unit adds a share of its own attack. Garrisoning archers in a
 * tower is one of the few ways a defender converts army into fortification, and
 * it should be worth doing.
 */
function buildingDamage(
  context: SystemContext,
  building: Building,
  attack: AttackProfile,
): number {
  const { world, registry } = context;
  const player = world.player(building.owner);

  let damage = attack.damage;
  for (const occupantId of building.garrison) {
    const occupant = world.units.get(occupantId);
    if (!occupant) continue;
    const occupantDef = registry.unit(occupant.type);
    if (!occupantDef.attack) continue;
    damage += Math.floor(damageOf(registry, occupant, player) / 2);
  }

  return Math.floor((damage * (100 + player.modifiers.buildingDamagePercent)) / 100);
}

/**
 * Apply damage to an entity, awarding experience and queueing death.
 *
 * The single entry point for every source of damage — melee, projectiles,
 * spells — so that armour, bonuses, kill credit and experience are handled once
 * rather than three times slightly differently.
 */
export function applyDamage(
  context: SystemContext,
  attacker: EntityId,
  attackerOwner: PlayerId,
  target: Entity,
  rawDamage: number,
  damageType: DamageType,
  bonuses: readonly { readonly against: ArmourClass; readonly bonus: number }[] = [],
): void {
  const { world, registry } = context;
  if (target.kind === 'projectile' || target.kind === 'resource') return;
  if (world.areAllied(attackerOwner, target.owner)) return;

  let damage = rawDamage;
  let armour = 0;

  if (target.kind === 'unit') {
    const def = registry.unit(target.type);
    for (const bonus of bonuses) {
      if (bonus.against === def.armourClass) damage += bonus.bonus;
    }
    armour = armourOf(registry, target, world.player(target.owner), damageType);
  } else {
    const def = registry.building(target.type);
    const player = world.player(target.owner);
    for (const bonus of bonuses) {
      if (bonus.against === 'building') damage += bonus.bonus;
    }
    armour =
      damageType === 'melee'
        ? def.armour.melee + player.modifiers.buildingArmourMelee
        : damageType === 'pierce'
          ? def.armour.pierce + player.modifiers.buildingArmourPierce
          : def.armour[damageType];
  }

  const applied = resolveDamage(damage, armour);
  target.health -= applied;

  world.events.push({
    kind: 'attack-landed',
    attacker,
    target: target.id,
    damage: applied,
    at: target.position,
  });

  if (target.health > 0) return;

  if (target.kind === 'unit') {
    const killer = world.units.get(attacker);
    if (killer) {
      const victimDef = registry.unit(target.type);
      awardExperience(context, killer, victimDef.experienceValue ?? 1);
    }
  }
  markDead(context, target.id);
}

/**
 * Apply splash damage around a point.
 *
 * Shared by catapults, dragon breath and area spells so that "what counts as
 * inside the blast" has exactly one answer.
 */
export function applySplash(
  context: SystemContext,
  attacker: EntityId,
  attackerOwner: PlayerId,
  centre: Vec2Value,
  radius: Fixed.Fixed,
  damage: number,
  damageType: DamageType,
): void {
  const { world } = context;
  const hit: Entity[] = [];

  world.spatial.queryRadius(centre, radius, (id) => {
    const entity = world.units.get(id) ?? world.buildings.get(id);
    if (!entity || !isTargetable(entity)) return;
    if (!Vec2.withinDistance(centre, entity.position, radius)) return;
    hit.push(entity);
  });

  // Collected first, then damaged: `applyDamage` can queue a death, and mutating
  // during a spatial query would walk a bucket that is being modified.
  for (const entity of hit) {
    applyDamage(context, attacker, attackerOwner, entity, damage, damageType);
  }
}
