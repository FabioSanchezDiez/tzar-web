/**
 * The content model.
 *
 * Everything the game *is* — races, units, buildings, spells, upgrades — is
 * plain data described by the types in this file. The simulation contains no
 * `if (race === 'asian')` anywhere; it reads these definitions and behaves
 * accordingly. Adding a race means adding a data file, not touching systems.
 *
 * Content authors write string ids. The registry interns them into dense
 * numeric handles at load time, which is what the simulation and the wire
 * protocol actually carry.
 */

import type { FixedValue } from '@tzar/core';

// --- Identifiers ------------------------------------------------------------

export type RaceId = string;
export type UnitDefId = string;
export type BuildingDefId = string;
export type TechDefId = string;
export type SpellDefId = string;
export type ElitePathId = 'religion' | 'magic' | 'war' | 'trade';

/**
 * Dense numeric handles assigned by the registry.
 *
 * Branded so a unit handle can never be passed where a building handle is
 * expected — a mix-up that would otherwise silently index the wrong table.
 */
export type UnitTypeHandle = number & { readonly __unitType: unique symbol };
export type BuildingTypeHandle = number & { readonly __buildingType: unique symbol };
export type TechHandle = number & { readonly __tech: unique symbol };
export type SpellHandle = number & { readonly __spell: unique symbol };

// --- Resources --------------------------------------------------------------

export const RESOURCE_KINDS = ['food', 'wood', 'stone', 'gold'] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];

/** A cost or stockpile. Missing entries mean zero. */
export type ResourceAmounts = Partial<Record<ResourceKind, number>>;

/** What a natural resource node on the map yields. */
export interface ResourceNodeDef {
  readonly id: string;
  readonly yields: ResourceKind;
  /** Total units of the resource before the node is exhausted. */
  readonly capacity: number;
  /** Tiles occupied, square. */
  readonly footprint: number;
  /** Whether the node vanishes when depleted (trees) or stays (mines). */
  readonly depletable: boolean;
}

// --- Combat -----------------------------------------------------------------

/**
 * Damage types, each mitigated by its own armour value.
 *
 * The split is what makes the counter triangle work: pikes have high melee
 * armour and die to archers, cavalry outruns archers, and siege ignores most
 * of both but crumbles to anything that reaches it.
 */
export type DamageType = 'melee' | 'pierce' | 'siege' | 'magic';

/**
 * Broad unit classes used for bonus damage.
 *
 * Kept separate from `UnitCategory` because they answer a different question:
 * category is "what does this unit do", class is "what counters it".
 */
export type ArmourClass =
  | 'infantry'
  | 'cavalry'
  | 'ranged'
  | 'siege'
  | 'building'
  | 'ship'
  | 'monster';

export interface DamageBonus {
  readonly against: ArmourClass;
  /** Flat damage added on top of the base value. */
  readonly bonus: number;
}

export interface AttackProfile {
  readonly damage: number;
  readonly damageType: DamageType;
  /** Maximum engagement distance, in tiles. */
  readonly range: FixedValue;
  /** Ticks between attacks. */
  readonly cooldown: number;
  /**
   * Ticks from the start of the swing to the damage landing. Modelling the
   * wind-up rather than applying damage instantly is what lets a unit be
   * interrupted, and what makes melee feel weighty rather than hitscan.
   */
  readonly windup: number;
  readonly bonuses: readonly DamageBonus[];
  /** Present for ranged attacks; the projectile travels and can miss a mover. */
  readonly projectile?: ProjectileDef;
  /** Radius of splash damage in tiles. Absent means single target. */
  readonly splashRadius?: FixedValue;
}

export interface ProjectileDef {
  readonly id: string;
  /** Tiles per second. */
  readonly speed: FixedValue;
  /** Arcing shots (arrows, catapults) can clear walls; flat ones cannot. */
  readonly arcing: boolean;
}

export interface ArmourProfile {
  readonly melee: number;
  readonly pierce: number;
  readonly siege: number;
  readonly magic: number;
}

// --- Units ------------------------------------------------------------------

export type UnitCategory =
  | 'worker'
  | 'infantry'
  | 'ranged'
  | 'cavalry'
  | 'siege'
  | 'naval'
  | 'caster'
  | 'summon'
  | 'trade'
  | 'special';

/** What a worker can do besides fight. */
export interface GatherProfile {
  /** Resources this unit may harvest. */
  readonly canGather: readonly ResourceKind[];
  /** Hundredths of a resource unit per tick, per resource kind. */
  readonly rate: Partial<Record<ResourceKind, number>>;
  /** How much it carries before it must return to a drop-off point. */
  readonly capacity: number;
  /** Whether this unit can raise and repair buildings. */
  readonly canBuild: boolean;
  readonly canRepair: boolean;
}

export interface UnitDef {
  readonly id: UnitDefId;
  /** English display name. Localisation maps this id to translated strings. */
  readonly name: string;
  /** Owning race, or `'common'` for units every race shares. */
  readonly race: RaceId | 'common';
  readonly category: UnitCategory;
  readonly armourClass: ArmourClass;

  readonly cost: ResourceAmounts;
  /** Ticks to train. */
  readonly buildTime: number;
  readonly populationCost: number;

  readonly maxHealth: number;
  readonly armour: ArmourProfile;
  /** Tiles per second. */
  readonly speed: FixedValue;
  /** Collision radius in tiles. */
  readonly radius: FixedValue;
  /** Vision radius in tiles. */
  readonly lineOfSight: number;

  readonly attack: AttackProfile | null;
  readonly gather?: GatherProfile;

  /** Mana pool; casters only. */
  readonly maxMana?: number;
  /** Hundredths of a mana point regenerated per tick. */
  readonly manaRegen?: number;
  readonly spells?: readonly SpellDefId[];

  /** Buildings that can train this unit. */
  readonly trainedAt: readonly BuildingDefId[];
  /** Technologies that must be researched first. */
  readonly requiresTech: readonly TechDefId[];
  /** Elite path that unlocks this unit, if any. */
  readonly requiresElitePath?: ElitePathId;

  /**
   * Experience awarded to whoever kills this unit.
   *
   * Defaults to a value derived from cost when omitted, so most definitions do
   * not need to set it.
   */
  readonly experienceValue?: number;

  /** Summons expire; permanent units do not. Ticks. */
  readonly lifetime?: number;

  /** Key into the sprite atlas. Resolved against player-supplied assets. */
  readonly sprite: string;
}

// --- Buildings --------------------------------------------------------------

export type BuildingCategory =
  | 'town-center'
  | 'housing'
  | 'economy'
  | 'military'
  | 'defensive'
  | 'wall'
  | 'naval'
  | 'elite'
  | 'wonder';

export interface BuildingDef {
  readonly id: BuildingDefId;
  readonly name: string;
  readonly race: RaceId | 'common';
  readonly category: BuildingCategory;

  readonly cost: ResourceAmounts;
  /** Ticks of construction work, at one builder. */
  readonly buildTime: number;
  /** Square footprint in tiles. */
  readonly footprint: number;

  readonly maxHealth: number;
  readonly armour: ArmourProfile;
  readonly lineOfSight: number;

  /** Towers and castles shoot back. */
  readonly attack: AttackProfile | null;
  /** Extra population capacity this building provides. */
  readonly populationProvided?: number;
  /** Resources may be dropped off here. Empty means it is not a drop-off. */
  readonly acceptsResources: readonly ResourceKind[];

  readonly requiresTech: readonly TechDefId[];
  readonly requiresElitePath?: ElitePathId;

  /**
   * Garrison capacity. Zero means units cannot enter.
   *
   * Garrisoned units heal and, in towers, add their own arrows to the
   * building's attack.
   */
  readonly garrisonCapacity: number;

  readonly sprite: string;
}

// --- Technologies -----------------------------------------------------------

/**
 * A researched upgrade.
 *
 * Effects are declarative so the simulation can apply them uniformly. A tech
 * that needed bespoke code would be a tech the AI and the UI could not reason
 * about.
 */
export type TechEffect =
  | { readonly kind: 'unit-stat'; readonly stat: UnitStatKey; readonly add?: number; readonly multiplyPercent?: number; readonly appliesTo: UnitFilter }
  | { readonly kind: 'building-stat'; readonly stat: BuildingStatKey; readonly add?: number; readonly multiplyPercent?: number }
  | { readonly kind: 'unlock-unit'; readonly unit: UnitDefId }
  | { readonly kind: 'unlock-building'; readonly building: BuildingDefId }
  | { readonly kind: 'gather-rate'; readonly resource: ResourceKind; readonly multiplyPercent: number }
  | { readonly kind: 'population-cap'; readonly add: number };

export type UnitStatKey =
  | 'maxHealth'
  | 'damage'
  | 'armourMelee'
  | 'armourPierce'
  | 'speed'
  | 'range'
  | 'lineOfSight';

export type BuildingStatKey = 'maxHealth' | 'armourMelee' | 'armourPierce' | 'damage' | 'range';

/** Selects which units a tech effect applies to. All listed criteria must match. */
export interface UnitFilter {
  readonly categories?: readonly UnitCategory[];
  readonly armourClasses?: readonly ArmourClass[];
  readonly units?: readonly UnitDefId[];
}

export interface TechDef {
  readonly id: TechDefId;
  readonly name: string;
  readonly race: RaceId | 'common';
  readonly cost: ResourceAmounts;
  /** Ticks to research. */
  readonly researchTime: number;
  readonly researchedAt: readonly BuildingDefId[];
  readonly requiresTech: readonly TechDefId[];
  readonly requiresElitePath?: ElitePathId;
  readonly effects: readonly TechEffect[];
  readonly icon: string;
}

// --- Spells -----------------------------------------------------------------

export type SpellEffect =
  | { readonly kind: 'summon'; readonly unit: UnitDefId; readonly count: number }
  | { readonly kind: 'damage-area'; readonly damage: number; readonly damageType: DamageType; readonly radius: FixedValue }
  | { readonly kind: 'heal'; readonly amount: number; readonly radius: FixedValue }
  | { readonly kind: 'convert'; readonly maxLevel: number }
  | { readonly kind: 'reveal'; readonly radius: FixedValue; readonly duration: number }
  | { readonly kind: 'buff'; readonly stat: UnitStatKey; readonly multiplyPercent: number; readonly radius: FixedValue; readonly duration: number };

export type SpellTargeting = 'self' | 'point' | 'unit' | 'enemy-unit' | 'friendly-unit';

export interface SpellDef {
  readonly id: SpellDefId;
  readonly name: string;
  readonly race: RaceId | 'common';
  readonly manaCost: number;
  /** Ticks before the caster may use it again. */
  readonly cooldown: number;
  /** Ticks of channelling before the effect resolves. */
  readonly castTime: number;
  /** Maximum cast distance in tiles. */
  readonly range: FixedValue;
  readonly targeting: SpellTargeting;
  readonly effects: readonly SpellEffect[];
  readonly icon: string;
}

// --- Elite paths ------------------------------------------------------------

/**
 * One of the four exclusive specialisations: Religion, Magic, War, Trade.
 *
 * A player commits to exactly one per match, which is the main strategic fork
 * in Tzar. The generic description lives here; what each *race* gets from a
 * path lives on the race, because an Asian magic player summons dragons where
 * an Arabian one summons genies.
 */
export interface ElitePathDef {
  readonly id: ElitePathId;
  readonly name: string;
  readonly description: string;
  /** Building that must be raised to commit to this path. */
  readonly gatewayBuilding: BuildingDefId;
  readonly icon: string;
}

/** A race's take on one elite path. */
export interface RaceElitePath {
  readonly path: ElitePathId;
  readonly units: readonly UnitDefId[];
  readonly buildings: readonly BuildingDefId[];
  readonly technologies: readonly TechDefId[];
  readonly spells: readonly SpellDefId[];
}

// --- Races ------------------------------------------------------------------

export interface RaceDef {
  readonly id: RaceId;
  readonly name: string;
  readonly description: string;

  /** Units, buildings, techs and spells this race contributes. */
  readonly units: readonly UnitDef[];
  readonly buildings: readonly BuildingDef[];
  readonly technologies: readonly TechDef[];
  readonly spells: readonly SpellDef[];

  /** Per-path content, keyed by path id. */
  readonly elitePaths: Readonly<Record<ElitePathId, RaceElitePath>>;

  /** The building a match starts with. */
  readonly startingBuilding: BuildingDefId;
  /** Workers granted at match start. */
  readonly startingWorker: UnitDefId;

  /**
   * Names drawn from when a unit reaches level 12.
   *
   * Picked deterministically from the simulation RNG, so every client shows the
   * same hero the same name. Reusing a name is allowed once the pool is
   * exhausted; running out mid-match must never be a failure case.
   */
  readonly heroNames: readonly string[];

  /** Sprite atlas namespace for this race's art. */
  readonly spriteNamespace: string;
}
