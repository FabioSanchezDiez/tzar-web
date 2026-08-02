/**
 * The world: all simulation state for one match.
 *
 * Everything that affects the outcome of the game lives on this object and
 * nowhere else. If two clients' `World`s agree, the match is in sync; if they
 * diverge, the divergence is here.
 *
 * Iteration order is load-bearing. `Map` iterates in insertion order, entity ids
 * are handed out by a counter, and removals do not reorder survivors — so every
 * client walks entities in the same sequence. Never replace these with plain
 * objects or `Set`s keyed by anything but insertion.
 */

import { Fixed, Rng, Vec2 } from '@tzar/core';
import type { Vec2Value } from '@tzar/core';
import { DEFAULT_STARTING_RESOURCES, MAX_UNIT_LEVEL } from '@tzar/content';
import type {
  BuildingTypeHandle,
  ContentRegistry,
  ElitePathId,
  RaceId,
  ResourceKind,
  SpellHandle,
  UnitTypeHandle,
} from '@tzar/content';
import { UnitState, type Building, type Entity, type Projectile, type ResourceNode, type Unit } from './entities.js';
import { EventBuffer } from './events.js';
import { NO_ENTITY, asEntityId, asPlayerId, asTeamId, type EntityId, type PlayerId, type TeamId } from './ids.js';
import { GameMap, Movement, Occupancy } from './map.js';
import { IDLE_ORDER } from './orders.js';
import { createPlayer, emptyModifiers, type PlayerState } from './player.js';
import { SpatialIndex } from './spatial.js';
import { VisionMap } from './vision.js';

export interface PlayerSetup {
  readonly race: RaceId;
  readonly team: number;
  readonly name: string;
}

export interface WorldOptions {
  readonly map: GameMap;
  readonly registry: ContentRegistry;
  readonly players: readonly PlayerSetup[];
  readonly seed: number;
}

export class World {
  readonly map: GameMap;
  readonly registry: ContentRegistry;
  readonly players: readonly PlayerState[];
  readonly events = new EventBuffer();

  /** Current tick. Starts at 0 and increments once per `Simulation.step`. */
  tick = 0;

  readonly units = new Map<EntityId, Unit>();
  readonly buildings = new Map<EntityId, Building>();
  readonly projectiles = new Map<EntityId, Projectile>();
  readonly resourceNodes = new Map<EntityId, ResourceNode>();

  readonly spatial: SpatialIndex;
  /** Vision per team, indexed by team id. */
  readonly vision: readonly VisionMap[];

  /**
   * The master random stream.
   *
   * Systems must not draw from this directly — they take a fork, so that adding
   * a draw in combat cannot shift the sequence the map generator depends on.
   */
  readonly rng: Rng;
  readonly combatRng: Rng;
  readonly effectsRng: Rng;

  private nextEntityId = 1;

  constructor(options: WorldOptions) {
    this.map = options.map;
    this.registry = options.registry;
    this.spatial = new SpatialIndex(options.map.width, options.map.height);

    this.rng = new Rng(options.seed);
    this.combatRng = this.rng.fork();
    this.effectsRng = this.rng.fork();

    this.players = options.players.map((setup, index) =>
      createPlayer(
        asPlayerId(index),
        setup.race,
        asTeamId(setup.team),
        setup.name,
        DEFAULT_STARTING_RESOURCES,
      ),
    );

    const teamCount = Math.max(1, ...this.players.map((player) => player.team + 1));
    this.vision = Array.from(
      { length: teamCount },
      () => new VisionMap(options.map.width, options.map.height),
    );
  }

  // --- Entity lifecycle -----------------------------------------------------

  private allocateId(): EntityId {
    return asEntityId(this.nextEntityId++);
  }

  player(id: PlayerId): PlayerState {
    const player = this.players[id];
    if (!player) throw new RangeError(`no player ${id}`);
    return player;
  }

  visionFor(team: TeamId): VisionMap {
    return this.vision[team] ?? (this.vision[0] as VisionMap);
  }

  /** Look up any entity by id, across all four tables. */
  entity(id: EntityId): Entity | undefined {
    return (
      this.units.get(id) ??
      this.buildings.get(id) ??
      this.resourceNodes.get(id) ??
      this.projectiles.get(id)
    );
  }

  spawnUnit(type: UnitTypeHandle, owner: PlayerId, position: Vec2Value): Unit {
    const def = this.registry.unit(type);
    const id = this.allocateId();

    const unit: Unit = {
      kind: 'unit',
      id,
      type,
      owner,
      position,
      facing: Fixed.normalizeAngle(0),
      state: UnitState.Idle,
      health: def.maxHealth,
      mana: (def.maxMana ?? 0) * 100,
      experience: 0,
      level: 1,
      heroName: '',
      order: IDLE_ORDER,
      orderQueue: [],
      path: null,
      pathIndex: 0,
      pathAge: 0,
      stuckTicks: 0,
      attackCooldown: 0,
      windupRemaining: 0,
      windupTarget: NO_ENTITY,
      castRemaining: 0,
      castSpell: 0 as SpellHandle,
      castTargetEntity: NO_ENTITY,
      castTargetPoint: Vec2.ORIGIN,
      carryingKind: null,
      carryingAmount: 0,
      gatherProgress: 0,
      garrisonedIn: NO_ENTITY,
      lifetimeRemaining: def.lifetime ?? -1,
      buffs: [],
    };

    this.units.set(id, unit);
    this.spatial.insert(id, position);
    this.player(owner).population += def.populationCost;
    this.events.push({ kind: 'unit-trained', unit: id, type, owner, at: position });
    return unit;
  }

  /**
   * Place a building.
   *
   * `complete: false` creates a foundation with a sliver of health that
   * builders then work on. A foundation already occupies its tiles, which is
   * what lets a player wall off a choke point before the wall is finished.
   */
  spawnBuilding(
    type: BuildingTypeHandle,
    owner: PlayerId,
    tileX: number,
    tileY: number,
    complete: boolean,
  ): Building {
    const def = this.registry.building(type);
    const id = this.allocateId();
    const half = Fixed.fromRatio(def.footprint, 2);
    const position = Vec2.vec2(
      Fixed.add(Fixed.fromInt(tileX), half),
      Fixed.add(Fixed.fromInt(tileY), half),
    );

    const building: Building = {
      kind: 'building',
      id,
      type,
      owner,
      tileX,
      tileY,
      footprint: def.footprint,
      position,
      // A foundation starts at 5% health. Low enough that catching one early is
      // rewarding, high enough that a single stray arrow does not undo the
      // resources already spent.
      health: complete ? def.maxHealth : Math.max(1, Math.floor(def.maxHealth / 20)),
      buildProgress: complete ? def.buildTime : 0,
      complete,
      productionQueue: [],
      productionProgress: 0,
      rallyPoint: null,
      garrison: [],
      attackCooldown: 0,
    };

    this.buildings.set(id, building);
    this.spatial.insert(id, position);
    this.map.markFootprint(tileX, tileY, def.footprint, Occupancy.Building);

    if (complete) {
      this.onBuildingCompleted(building);
    } else {
      this.events.push({ kind: 'building-placed', building: id, type, owner, at: position });
    }
    return building;
  }

  /** Apply the effects of a building finishing: population, events. */
  onBuildingCompleted(building: Building): void {
    const def = this.registry.building(building.type);
    building.complete = true;
    building.buildProgress = def.buildTime;
    this.player(building.owner).populationCap += def.populationProvided ?? 0;
    this.events.push({
      kind: 'building-completed',
      building: building.id,
      type: building.type,
      owner: building.owner,
      at: building.position,
    });
  }

  spawnResourceNode(nodeType: number, tileX: number, tileY: number): ResourceNode {
    const def = this.registry.resourceNodes[nodeType];
    if (!def) throw new RangeError(`no resource node type ${nodeType}`);

    const id = this.allocateId();
    const half = Fixed.fromRatio(def.footprint, 2);
    const position = Vec2.vec2(
      Fixed.add(Fixed.fromInt(tileX), half),
      Fixed.add(Fixed.fromInt(tileY), half),
    );

    const node: ResourceNode = {
      kind: 'resource',
      id,
      nodeType,
      resource: def.yields,
      tileX,
      tileY,
      footprint: def.footprint,
      position,
      remaining: def.capacity,
      gatherers: 0,
    };

    this.resourceNodes.set(id, node);
    this.spatial.insert(id, position);
    this.map.markFootprint(tileX, tileY, def.footprint, Occupancy.Resource);
    return node;
  }

  spawnProjectile(projectile: Omit<Projectile, 'id' | 'kind'>): Projectile {
    const id = this.allocateId();
    const full: Projectile = { ...projectile, id, kind: 'projectile' };
    this.projectiles.set(id, full);
    this.events.push({
      kind: 'projectile-fired',
      projectile: id,
      sprite: full.sprite,
      from: full.position,
      to: full.target,
    });
    return full;
  }

  // --- Removal --------------------------------------------------------------

  /**
   * Remove a unit from the world.
   *
   * Not called directly by systems mid-iteration — the death system collects
   * casualties and removes them at a defined point in the tick, so that a unit
   * dying does not mutate a collection another system is walking.
   */
  removeUnit(unit: Unit, killer: EntityId): void {
    if (!this.units.has(unit.id)) return;

    const def = this.registry.unit(unit.type);
    this.units.delete(unit.id);
    this.spatial.remove(unit.id);
    this.player(unit.owner).population -= def.populationCost;
    unit.state = UnitState.Dead;

    if (unit.garrisonedIn !== NO_ENTITY) {
      const host = this.buildings.get(unit.garrisonedIn);
      if (host) {
        const at = host.garrison.indexOf(unit.id);
        if (at >= 0) host.garrison.splice(at, 1);
      }
    }

    this.events.push({
      kind: 'unit-died',
      unit: unit.id,
      type: unit.type,
      owner: unit.owner,
      at: unit.position,
      killer,
    });
  }

  removeBuilding(building: Building): void {
    if (!this.buildings.has(building.id)) return;

    const def = this.registry.building(building.type);
    this.buildings.delete(building.id);
    this.spatial.remove(building.id);
    this.map.markFootprint(building.tileX, building.tileY, building.footprint, Occupancy.Free);

    if (building.complete) {
      this.player(building.owner).populationCap -= def.populationProvided ?? 0;
    }

    // Garrisoned units die with the building. Harsh, and the reason garrisoning
    // a tower under siege is a real decision rather than a free heal.
    for (const occupant of [...building.garrison]) {
      const unit = this.units.get(occupant);
      if (unit) this.removeUnit(unit, NO_ENTITY);
    }

    this.events.push({
      kind: 'building-destroyed',
      building: building.id,
      type: building.type,
      owner: building.owner,
      at: building.position,
    });
  }

  removeProjectile(id: EntityId): void {
    this.projectiles.delete(id);
  }

  removeResourceNode(node: ResourceNode): void {
    this.resourceNodes.delete(node.id);
    this.spatial.remove(node.id);
    this.map.markFootprint(node.tileX, node.tileY, node.footprint, Occupancy.Free);
    this.events.push({ kind: 'resource-exhausted', node: node.id, at: node.position });
  }

  // --- Queries --------------------------------------------------------------

  areAllied(a: PlayerId, b: PlayerId): boolean {
    if (a === b) return true;
    return this.player(a).team === this.player(b).team;
  }

  areHostile(a: PlayerId, b: PlayerId): boolean {
    return !this.areAllied(a, b);
  }

  /** Movement domain for a unit, derived from its definition. */
  movementFor(unit: Unit): Movement {
    const def = this.registry.unit(unit.type);
    if (def.category === 'naval') return Movement.Water;
    if (def.category === 'summon' && def.armourClass === 'monster') return Movement.Air;
    return Movement.Land;
  }

  /**
   * The nearest hostile, targetable entity within `radius` of a point.
   *
   * Ties are broken by lowest entity id rather than by iteration order, so the
   * answer cannot depend on how the spatial buckets happen to be arranged.
   */
  findNearestEnemy(from: Vec2Value, owner: PlayerId, radius: Fixed.Fixed): EntityId {
    let best = NO_ENTITY;
    let bestDistance = Number.POSITIVE_INFINITY;

    this.spatial.queryRadius(from, radius, (id) => {
      const candidate = this.units.get(id) ?? this.buildings.get(id);
      if (!candidate) return;
      if (!this.areHostile(owner, candidate.owner)) return;
      if (candidate.kind === 'unit' && candidate.garrisonedIn !== NO_ENTITY) return;

      const distance = Vec2.distanceSquaredRaw(from, candidate.position);
      if (distance > radius * radius) return;
      if (distance < bestDistance || (distance === bestDistance && id < best)) {
        best = id;
        bestDistance = distance;
      }
    });

    return best;
  }

  /** The nearest building of this player that accepts the given resource. */
  findNearestDropOff(from: Vec2Value, owner: PlayerId, resource: ResourceKind): EntityId {
    let best = NO_ENTITY;
    let bestDistance = Number.POSITIVE_INFINITY;

    for (const building of this.buildings.values()) {
      if (building.owner !== owner || !building.complete) continue;
      const def = this.registry.building(building.type);
      if (!def.acceptsResources.includes(resource)) continue;

      const distance = Vec2.distanceSquaredRaw(from, building.position);
      if (distance < bestDistance) {
        best = building.id;
        bestDistance = distance;
      }
    }

    return best;
  }

  /** Whether an entity is currently visible to a team. */
  isVisibleTo(team: TeamId, position: Vec2Value): boolean {
    const tile = Vec2.toTile(position);
    return this.visionFor(team).isVisible(tile.tx, tile.ty);
  }

  /** Total health of everything a player owns; used for defeat detection. */
  hasRemainingAssets(owner: PlayerId): boolean {
    for (const building of this.buildings.values()) {
      if (building.owner === owner) return true;
    }
    for (const unit of this.units.values()) {
      if (unit.owner === owner) return true;
    }
    return false;
  }

  // --- Setup ----------------------------------------------------------------

  /**
   * Give each player their starting castle and workers.
   *
   * Workers are scattered around the castle using the world RNG, so all clients
   * place them identically.
   */
  placeStartingForces(workerCount: number): void {
    for (const player of this.players) {
      const start = this.map.metadata.startPositions[player.id];
      if (!start) continue;

      const race = this.registry.race(player.race);
      const castleType = this.registry.buildingHandle(race.startingBuilding);
      const castleDef = this.registry.building(castleType);
      const castle = this.spawnBuilding(castleType, player.id, start.tx, start.ty, true);

      const workerType = this.registry.unitHandle(race.startingWorker);
      const spawnRadius = castleDef.footprint + 2;

      for (let i = 0; i < workerCount; i++) {
        const angle = this.rng.nextAngle();
        const offset = Vec2.scale(Vec2.fromAngle(angle), Fixed.fromInt(spawnRadius));
        const candidate = Vec2.add(castle.position, offset);
        this.spawnUnit(workerType, player.id, this.clampToPassable(candidate));
      }

      // Reveal the starting area immediately so the first frame is not black.
      this.visionFor(player.team).reveal(start.tx, start.ty, castleDef.lineOfSight);
    }
  }

  /** Nudge a position onto the nearest walkable tile centre. */
  clampToPassable(position: Vec2Value): Vec2Value {
    const tile = Vec2.toTile(position);
    if (this.map.isPassable(tile.tx, tile.ty, Movement.Land)) return position;

    for (let radius = 1; radius <= 12; radius++) {
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
          const tx = tile.tx + dx;
          const ty = tile.ty + dy;
          if (this.map.isPassable(tx, ty, Movement.Land)) return Vec2.tileCenter(tx, ty);
        }
      }
    }
    return position;
  }

  /** Reset a player's cached research modifiers. Called after research lands. */
  resetModifiers(player: PlayerState): void {
    player.modifiers = emptyModifiers();
  }

  /** Pick a hero name for a newly promoted unit. */
  heroNameFor(race: RaceId, rng: Rng): string {
    const names = this.registry.race(race).heroNames;
    return names[rng.nextInt(names.length)] ?? `Hero ${MAX_UNIT_LEVEL}`;
  }

  /** Choose an elite path. Irreversible; validated by the command layer. */
  commitElitePath(player: PlayerState, path: ElitePathId): void {
    player.elitePath = path;
    this.events.push({ kind: 'elite-path-chosen', owner: player.id, path });
  }
}
