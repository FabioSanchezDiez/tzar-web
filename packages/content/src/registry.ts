/**
 * The content registry.
 *
 * Collects every definition in the game into one indexed, validated structure
 * and assigns dense numeric handles that the simulation and the wire protocol
 * use in place of strings.
 *
 * Two properties matter and both are load-bearing for multiplayer:
 *
 * 1. **Handles are assigned by sorted string id.** Adding a unit in the middle
 *    of a file must not shift every other unit's handle, because handles travel
 *    over the network and appear in replays.
 * 2. **The registry has a content hash.** Two clients with different content —
 *    one on an older build, one with a mod — will desync on tick one. The lobby
 *    compares hashes and refuses the match instead, which turns a baffling
 *    mid-game divergence into a clear error message before anyone has played.
 */

import { Hasher } from '@tzar/core';
import { COMMON_BUILDINGS } from './common/buildings.js';
import { COMMON_ELITE_UNITS, COMMON_SPELLS } from './common/elite.js';
import { COMMON_TECHNOLOGIES } from './common/technologies.js';
import { COMMON_UNITS } from './common/units.js';
import { ELITE_PATHS } from './elitePaths.js';
import { RACES } from './races/index.js';
import { RESOURCE_NODES } from './resources.js';
import type {
  BuildingDef,
  BuildingTypeHandle,
  ElitePathId,
  RaceDef,
  RaceId,
  ResourceNodeDef,
  SpellDef,
  SpellHandle,
  TechDef,
  TechHandle,
  UnitDef,
  UnitTypeHandle,
} from './types.js';

/** Raised when content fails validation. Always a programming error. */
export class ContentError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(`Invalid content:\n  - ${problems.join('\n  - ')}`);
    this.name = 'ContentError';
    this.problems = problems;
  }
}

interface Table<TDef, THandle> {
  readonly defs: readonly TDef[];
  readonly handleById: ReadonlyMap<string, THandle>;
}

function buildTable<TDef extends { id: string }, THandle extends number>(
  defs: readonly TDef[],
  kind: string,
): Table<TDef, THandle> {
  // Sorted so a handle depends only on the set of ids present, never on the
  // order somebody happened to write them in.
  const sorted = [...defs].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const handleById = new Map<string, THandle>();
  for (let i = 0; i < sorted.length; i++) {
    const id = (sorted[i] as TDef).id;
    if (handleById.has(id)) {
      throw new ContentError([`duplicate ${kind} id "${id}"`]);
    }
    handleById.set(id, i as THandle);
  }

  return { defs: sorted, handleById };
}

export class ContentRegistry {
  readonly races: readonly RaceDef[];
  readonly elitePaths = ELITE_PATHS;
  readonly resourceNodes: readonly ResourceNodeDef[] = RESOURCE_NODES;

  private readonly units: Table<UnitDef, UnitTypeHandle>;
  private readonly buildings: Table<BuildingDef, BuildingTypeHandle>;
  private readonly technologies: Table<TechDef, TechHandle>;
  private readonly spells: Table<SpellDef, SpellHandle>;

  private readonly racesById: ReadonlyMap<RaceId, RaceDef>;
  private readonly unitsByRace: ReadonlyMap<RaceId, readonly UnitDef[]>;
  private readonly buildingsByRace: ReadonlyMap<RaceId, readonly BuildingDef[]>;
  private readonly technologiesByRace: ReadonlyMap<RaceId, readonly TechDef[]>;

  private cachedHash: number | null = null;

  constructor(races: readonly RaceDef[] = RACES) {
    this.races = races;
    this.racesById = new Map(races.map((race) => [race.id, race]));

    this.units = buildTable<UnitDef, UnitTypeHandle>(
      [...COMMON_UNITS, ...COMMON_ELITE_UNITS, ...races.flatMap((race) => race.units)],
      'unit',
    );
    this.buildings = buildTable<BuildingDef, BuildingTypeHandle>(
      [...COMMON_BUILDINGS, ...races.flatMap((race) => race.buildings)],
      'building',
    );
    this.technologies = buildTable<TechDef, TechHandle>(
      [...COMMON_TECHNOLOGIES, ...races.flatMap((race) => race.technologies)],
      'technology',
    );
    this.spells = buildTable<SpellDef, SpellHandle>(
      [...COMMON_SPELLS, ...races.flatMap((race) => race.spells)],
      'spell',
    );

    this.unitsByRace = groupByRace(this.units.defs, races);
    this.buildingsByRace = groupByRace(this.buildings.defs, races);
    this.technologiesByRace = groupByRace(this.technologies.defs, races);
  }

  // --- Lookup ---------------------------------------------------------------

  unitCount(): number {
    return this.units.defs.length;
  }

  buildingCount(): number {
    return this.buildings.defs.length;
  }

  unit(handle: UnitTypeHandle): UnitDef {
    const def = this.units.defs[handle];
    if (!def) throw new RangeError(`no unit for handle ${handle}`);
    return def;
  }

  building(handle: BuildingTypeHandle): BuildingDef {
    const def = this.buildings.defs[handle];
    if (!def) throw new RangeError(`no building for handle ${handle}`);
    return def;
  }

  tech(handle: TechHandle): TechDef {
    const def = this.technologies.defs[handle];
    if (!def) throw new RangeError(`no technology for handle ${handle}`);
    return def;
  }

  spell(handle: SpellHandle): SpellDef {
    const def = this.spells.defs[handle];
    if (!def) throw new RangeError(`no spell for handle ${handle}`);
    return def;
  }

  unitHandle(id: string): UnitTypeHandle {
    const handle = this.units.handleById.get(id);
    if (handle === undefined) throw new RangeError(`unknown unit "${id}"`);
    return handle;
  }

  buildingHandle(id: string): BuildingTypeHandle {
    const handle = this.buildings.handleById.get(id);
    if (handle === undefined) throw new RangeError(`unknown building "${id}"`);
    return handle;
  }

  techHandle(id: string): TechHandle {
    const handle = this.technologies.handleById.get(id);
    if (handle === undefined) throw new RangeError(`unknown technology "${id}"`);
    return handle;
  }

  spellHandle(id: string): SpellHandle {
    const handle = this.spells.handleById.get(id);
    if (handle === undefined) throw new RangeError(`unknown spell "${id}"`);
    return handle;
  }

  tryUnitHandle(id: string): UnitTypeHandle | undefined {
    return this.units.handleById.get(id);
  }

  tryBuildingHandle(id: string): BuildingTypeHandle | undefined {
    return this.buildings.handleById.get(id);
  }

  unitById(id: string): UnitDef {
    return this.unit(this.unitHandle(id));
  }

  buildingById(id: string): BuildingDef {
    return this.building(this.buildingHandle(id));
  }

  race(id: RaceId): RaceDef {
    const race = this.racesById.get(id);
    if (!race) throw new RangeError(`unknown race "${id}"`);
    return race;
  }

  allUnits(): readonly UnitDef[] {
    return this.units.defs;
  }

  allBuildings(): readonly BuildingDef[] {
    return this.buildings.defs;
  }

  allTechnologies(): readonly TechDef[] {
    return this.technologies.defs;
  }

  allSpells(): readonly SpellDef[] {
    return this.spells.defs;
  }

  // --- Race views -----------------------------------------------------------

  /** Every unit a player of this race can ever field, common ones included. */
  unitsForRace(raceId: RaceId): readonly UnitDef[] {
    return this.unitsByRace.get(raceId) ?? [];
  }

  buildingsForRace(raceId: RaceId): readonly BuildingDef[] {
    return this.buildingsByRace.get(raceId) ?? [];
  }

  technologiesForRace(raceId: RaceId): readonly TechDef[] {
    return this.technologiesByRace.get(raceId) ?? [];
  }

  /** Units unlocked by committing this race to this elite path. */
  eliteUnitsFor(raceId: RaceId, path: ElitePathId): readonly UnitDef[] {
    const race = this.race(raceId);
    return race.elitePaths[path].units.map((id) => this.unitById(id));
  }

  /**
   * Resolve the sprite key for a definition owned by a given race.
   *
   * Common definitions carry a `common/...` key; a race that ships its own art
   * for that unit overrides it by providing `<namespace>/<id>`. The client tries
   * the race key first and falls back, which is what lets three races share one
   * barracks definition and three different barracks sprites.
   */
  spriteKeysFor(raceId: RaceId, sprite: string): readonly string[] {
    const race = this.racesById.get(raceId);
    if (!race) return [sprite];
    const bare = sprite.slice(sprite.lastIndexOf('/') + 1);
    const raceKey = `${race.spriteNamespace}/${bare}`;
    return raceKey === sprite ? [sprite] : [raceKey, sprite];
  }

  // --- Integrity ------------------------------------------------------------

  /**
   * Check every cross-reference in the content.
   *
   * Returns the problems rather than throwing so a tool can report all of them
   * at once. A typo in a `trainedAt` list would otherwise surface as a building
   * that mysteriously trains nothing, hours later.
   */
  validate(): string[] {
    const problems: string[] = [];

    const unitIds = new Set(this.units.defs.map((d) => d.id));
    const buildingIds = new Set(this.buildings.defs.map((d) => d.id));
    const techIds = new Set(this.technologies.defs.map((d) => d.id));
    const spellIds = new Set(this.spells.defs.map((d) => d.id));
    const pathIds = new Set(ELITE_PATHS.map((p) => p.id));

    for (const unit of this.units.defs) {
      for (const building of unit.trainedAt) {
        if (!buildingIds.has(building)) {
          problems.push(`unit "${unit.id}" is trained at unknown building "${building}"`);
        }
      }
      for (const tech of unit.requiresTech) {
        if (!techIds.has(tech)) {
          problems.push(`unit "${unit.id}" requires unknown technology "${tech}"`);
        }
      }
      for (const spell of unit.spells ?? []) {
        if (!spellIds.has(spell)) {
          problems.push(`unit "${unit.id}" knows unknown spell "${spell}"`);
        }
      }
      if (unit.requiresElitePath && !pathIds.has(unit.requiresElitePath)) {
        problems.push(`unit "${unit.id}" requires unknown elite path "${unit.requiresElitePath}"`);
      }
      if (unit.maxHealth <= 0) {
        problems.push(`unit "${unit.id}" has non-positive health`);
      }
      if ((unit.spells?.length ?? 0) > 0 && !unit.maxMana) {
        problems.push(`unit "${unit.id}" knows spells but has no mana pool`);
      }
      // A summon with no lifetime is a permanent free army; almost always an
      // oversight rather than a deliberate choice.
      if (unit.category === 'summon' && unit.lifetime === undefined) {
        problems.push(`summon "${unit.id}" has no lifetime`);
      }
    }

    for (const building of this.buildings.defs) {
      for (const tech of building.requiresTech) {
        if (!techIds.has(tech)) {
          problems.push(`building "${building.id}" requires unknown technology "${tech}"`);
        }
      }
      if (building.footprint < 1) {
        problems.push(`building "${building.id}" has a footprint smaller than one tile`);
      }
    }

    for (const tech of this.technologies.defs) {
      for (const at of tech.researchedAt) {
        if (!buildingIds.has(at)) {
          problems.push(`technology "${tech.id}" is researched at unknown building "${at}"`);
        }
      }
      for (const prerequisite of tech.requiresTech) {
        if (!techIds.has(prerequisite)) {
          problems.push(`technology "${tech.id}" requires unknown technology "${prerequisite}"`);
        }
      }
      for (const effect of tech.effects) {
        if (effect.kind === 'unlock-unit' && !unitIds.has(effect.unit)) {
          problems.push(`technology "${tech.id}" unlocks unknown unit "${effect.unit}"`);
        }
        if (effect.kind === 'unlock-building' && !buildingIds.has(effect.building)) {
          problems.push(`technology "${tech.id}" unlocks unknown building "${effect.building}"`);
        }
      }
    }

    for (const spell of this.spells.defs) {
      for (const effect of spell.effects) {
        if (effect.kind === 'summon' && !unitIds.has(effect.unit)) {
          problems.push(`spell "${spell.id}" summons unknown unit "${effect.unit}"`);
        }
      }
    }

    for (const race of this.races) {
      if (!buildingIds.has(race.startingBuilding)) {
        problems.push(`race "${race.id}" starts with unknown building "${race.startingBuilding}"`);
      }
      if (!unitIds.has(race.startingWorker)) {
        problems.push(`race "${race.id}" starts with unknown worker "${race.startingWorker}"`);
      }
      if (race.heroNames.length === 0) {
        problems.push(`race "${race.id}" has no hero names`);
      }
      for (const path of ELITE_PATHS) {
        const racePath = race.elitePaths[path.id];
        if (!racePath) {
          problems.push(`race "${race.id}" does not define elite path "${path.id}"`);
          continue;
        }
        for (const id of racePath.units) {
          if (!unitIds.has(id)) {
            problems.push(`race "${race.id}" path "${path.id}" lists unknown unit "${id}"`);
          }
        }
        for (const id of racePath.buildings) {
          if (!buildingIds.has(id)) {
            problems.push(`race "${race.id}" path "${path.id}" lists unknown building "${id}"`);
          }
        }
        for (const id of racePath.spells) {
          if (!spellIds.has(id)) {
            problems.push(`race "${race.id}" path "${path.id}" lists unknown spell "${id}"`);
          }
        }
      }
    }

    return problems;
  }

  /** Validate and throw on any problem. Call once at startup. */
  assertValid(): this {
    const problems = this.validate();
    if (problems.length > 0) throw new ContentError(problems);
    return this;
  }

  /**
   * A hash of everything that affects the simulation.
   *
   * Compared in the lobby. Display names, descriptions and sprite keys are
   * deliberately excluded: a translated or re-skinned client still simulates
   * identically and must be allowed to play.
   */
  contentHash(): number {
    if (this.cachedHash !== null) return this.cachedHash;

    const hasher = new Hasher();
    for (const unit of this.units.defs) {
      hasher.string(unit.id).int(unit.maxHealth).int(unit.speed).int(unit.buildTime);
      hasher.int(unit.populationCost).int(unit.radius).int(unit.lineOfSight);
      hasher.int(unit.armour.melee).int(unit.armour.pierce).int(unit.armour.siege).int(unit.armour.magic);
      hasher.int(unit.cost.food ?? 0).int(unit.cost.wood ?? 0).int(unit.cost.stone ?? 0).int(unit.cost.gold ?? 0);
      hasher.int(unit.experienceValue ?? 0).int(unit.lifetime ?? 0).int(unit.maxMana ?? 0);
      if (unit.attack) {
        hasher.int(unit.attack.damage).string(unit.attack.damageType);
        hasher.int(unit.attack.range).int(unit.attack.cooldown).int(unit.attack.windup);
        hasher.int(unit.attack.splashRadius ?? 0);
        for (const bonus of unit.attack.bonuses) hasher.string(bonus.against).int(bonus.bonus);
      }
      if (unit.gather) {
        hasher.int(unit.gather.capacity);
        for (const kind of ['food', 'wood', 'stone', 'gold'] as const) {
          hasher.int(unit.gather.rate[kind] ?? 0);
        }
      }
    }
    for (const building of this.buildings.defs) {
      hasher.string(building.id).int(building.maxHealth).int(building.footprint);
      hasher.int(building.buildTime).int(building.populationProvided ?? 0);
      hasher.int(building.garrisonCapacity).int(building.lineOfSight);
      hasher.int(building.cost.food ?? 0).int(building.cost.wood ?? 0).int(building.cost.stone ?? 0).int(building.cost.gold ?? 0);
    }
    for (const tech of this.technologies.defs) {
      hasher.string(tech.id).int(tech.researchTime).int(tech.effects.length);
    }
    for (const spell of this.spells.defs) {
      hasher.string(spell.id).int(spell.manaCost).int(spell.cooldown).int(spell.range);
    }
    for (const race of this.races) {
      hasher.string(race.id).string(race.startingBuilding).string(race.startingWorker);
    }

    this.cachedHash = hasher.digest();
    return this.cachedHash;
  }
}

function groupByRace<T extends { race: string }>(
  defs: readonly T[],
  races: readonly RaceDef[],
): Map<RaceId, readonly T[]> {
  const grouped = new Map<RaceId, T[]>();
  for (const race of races) grouped.set(race.id, []);
  for (const def of defs) {
    if (def.race === 'common') {
      for (const list of grouped.values()) list.push(def);
    } else {
      grouped.get(def.race)?.push(def);
    }
  }
  return grouped as Map<RaceId, readonly T[]>;
}

/**
 * The registry for the shipped content.
 *
 * Built lazily so that a test or a mod tool can construct its own registry
 * without paying for this one.
 */
let defaultRegistry: ContentRegistry | null = null;

export function getContentRegistry(): ContentRegistry {
  if (!defaultRegistry) {
    defaultRegistry = new ContentRegistry().assertValid();
  }
  return defaultRegistry;
}
