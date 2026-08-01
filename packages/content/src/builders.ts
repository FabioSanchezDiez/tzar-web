/**
 * Definition builders.
 *
 * Race files declare only what makes a unit distinctive; everything else comes
 * from these defaults. That is what keeps a race file readable — and readable
 * race files are what make a fourth race a weekend of work rather than a
 * refactor.
 *
 * The builders also normalise units: speed and range are authored as plain
 * numbers or fractions and converted to fixed point here, so no content file
 * ever has to think about Q16.16.
 */

import { Fixed } from '@tzar/core';
import type { FixedValue } from '@tzar/core';
import { seconds } from './constants.js';
import { defaultExperienceValue } from './experience.js';
import type {
  ArmourProfile,
  AttackProfile,
  BuildingDef,
  DamageBonus,
  ProjectileDef,
  ResourceKind,
  SpellDef,
  TechDef,
  UnitDef,
} from './types.js';

/**
 * A distance or speed authored as tenths.
 *
 * `tiles(45)` is 4.5 tiles. Authoring in tenths of a tile keeps content files
 * free of floats entirely, so the values in source are exactly the values the
 * simulation runs on.
 */
export function tiles(tenths: number): FixedValue {
  return Fixed.fromRatio(tenths, 10);
}

export const NO_ARMOUR: ArmourProfile = { melee: 0, pierce: 0, siege: 0, magic: 0 };

export function armour(melee: number, pierce: number, siege = 0, magic = 0): ArmourProfile {
  return { melee, pierce, siege, magic };
}

// --- Attacks ----------------------------------------------------------------

export interface MeleeAttackOptions {
  damage: number;
  /** Tenths of a tile. Defaults to just beyond touching range. */
  rangeTenths?: number;
  /** Seconds between swings. */
  cooldownSeconds?: number;
  windupSeconds?: number;
  bonuses?: readonly DamageBonus[];
}

export function meleeAttack(options: MeleeAttackOptions): AttackProfile {
  return {
    damage: options.damage,
    damageType: 'melee',
    range: tiles(options.rangeTenths ?? 8),
    cooldown: seconds(options.cooldownSeconds ?? 1.2),
    windup: seconds(options.windupSeconds ?? 0.3),
    bonuses: options.bonuses ?? [],
  };
}

export interface RangedAttackOptions {
  damage: number;
  rangeTenths: number;
  cooldownSeconds?: number;
  windupSeconds?: number;
  damageType?: 'pierce' | 'siege' | 'magic';
  projectileSpeedTenths?: number;
  arcing?: boolean;
  splashRadiusTenths?: number;
  bonuses?: readonly DamageBonus[];
  projectileId?: string;
}

export function rangedAttack(options: RangedAttackOptions): AttackProfile {
  const projectile: ProjectileDef = {
    id: options.projectileId ?? 'arrow',
    speed: tiles(options.projectileSpeedTenths ?? 120),
    arcing: options.arcing ?? true,
  };

  const profile: AttackProfile = {
    damage: options.damage,
    damageType: options.damageType ?? 'pierce',
    range: tiles(options.rangeTenths),
    cooldown: seconds(options.cooldownSeconds ?? 1.8),
    windup: seconds(options.windupSeconds ?? 0.4),
    bonuses: options.bonuses ?? [],
    projectile,
  };

  if (options.splashRadiusTenths === undefined) return profile;
  return { ...profile, splashRadius: tiles(options.splashRadiusTenths) };
}

// --- Units ------------------------------------------------------------------

/** Everything a unit definition needs that has no sensible default. */
export interface UnitSpec
  extends Omit<UnitDef, 'speed' | 'radius' | 'armour' | 'buildTime' | 'experienceValue' | 'populationCost' | 'requiresTech' | 'trainedAt' | 'lineOfSight' | 'attack' | 'sprite'> {
  /** Tenths of a tile per second. */
  speedTenths: number;
  /** Tenths of a tile. Defaults to a normal person-sized footprint. */
  radiusTenths?: number;
  armour?: ArmourProfile;
  /** Seconds to train. */
  buildSeconds: number;
  populationCost?: number;
  lineOfSight?: number;
  attack?: AttackProfile | null;
  trainedAt?: readonly string[];
  requiresTech?: readonly string[];
  experienceValue?: number;
  /** Defaults to `<race>/<id>`. */
  sprite?: string;
}

export function defineUnit(spec: UnitSpec): UnitDef {
  const {
    speedTenths,
    radiusTenths,
    buildSeconds,
    populationCost,
    lineOfSight,
    attack,
    trainedAt,
    requiresTech,
    experienceValue,
    sprite,
    armour: armourProfile,
    ...rest
  } = spec;

  return {
    ...rest,
    speed: tiles(speedTenths),
    radius: tiles(radiusTenths ?? 3),
    armour: armourProfile ?? NO_ARMOUR,
    buildTime: seconds(buildSeconds),
    populationCost: populationCost ?? 1,
    lineOfSight: lineOfSight ?? 7,
    attack: attack ?? null,
    trainedAt: trainedAt ?? [],
    requiresTech: requiresTech ?? [],
    experienceValue: experienceValue ?? defaultExperienceValue(rest.cost),
    sprite: sprite ?? `${rest.race}/${rest.id}`,
  };
}

// --- Buildings --------------------------------------------------------------

export interface BuildingSpec
  extends Omit<BuildingDef, 'buildTime' | 'armour' | 'attack' | 'acceptsResources' | 'requiresTech' | 'garrisonCapacity' | 'lineOfSight' | 'sprite'> {
  buildSeconds: number;
  armour?: ArmourProfile;
  attack?: AttackProfile | null;
  acceptsResources?: readonly ResourceKind[];
  requiresTech?: readonly string[];
  garrisonCapacity?: number;
  lineOfSight?: number;
  sprite?: string;
}

export function defineBuilding(spec: BuildingSpec): BuildingDef {
  const {
    buildSeconds,
    armour: armourProfile,
    attack,
    acceptsResources,
    requiresTech,
    garrisonCapacity,
    lineOfSight,
    sprite,
    ...rest
  } = spec;

  return {
    ...rest,
    buildTime: seconds(buildSeconds),
    // Buildings shrug off swords and arrows; siege weapons exist precisely
    // because of this, so the default is deliberately lopsided.
    armour: armourProfile ?? armour(6, 6, 0, 0),
    attack: attack ?? null,
    acceptsResources: acceptsResources ?? [],
    requiresTech: requiresTech ?? [],
    garrisonCapacity: garrisonCapacity ?? 0,
    lineOfSight: lineOfSight ?? 6,
    sprite: sprite ?? `${rest.race}/${rest.id}`,
  };
}

// --- Technologies and spells ------------------------------------------------

export interface TechSpec extends Omit<TechDef, 'researchTime' | 'requiresTech' | 'icon'> {
  researchSeconds: number;
  requiresTech?: readonly string[];
  icon?: string;
}

export function defineTech(spec: TechSpec): TechDef {
  const { researchSeconds, requiresTech, icon, ...rest } = spec;
  return {
    ...rest,
    researchTime: seconds(researchSeconds),
    requiresTech: requiresTech ?? [],
    icon: icon ?? `tech/${rest.id}`,
  };
}

export interface SpellSpec extends Omit<SpellDef, 'cooldown' | 'castTime' | 'range' | 'icon'> {
  cooldownSeconds: number;
  castSeconds?: number;
  rangeTenths: number;
  icon?: string;
}

export function defineSpell(spec: SpellSpec): SpellDef {
  const { cooldownSeconds, castSeconds, rangeTenths, icon, ...rest } = spec;
  return {
    ...rest,
    cooldown: seconds(cooldownSeconds),
    castTime: seconds(castSeconds ?? 1.5),
    range: tiles(rangeTenths),
    icon: icon ?? `spell/${rest.id}`,
  };
}
