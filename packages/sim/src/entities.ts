/**
 * Entity shapes.
 *
 * Plain mutable objects rather than a component-array ECS. At the few thousand
 * entities an RTS match reaches, the cache-locality argument for arrays does
 * not pay for the indirection it costs in readability — and readability is what
 * keeps a determinism bug findable.
 *
 * Every field here is part of the simulation state: it is hashed for desync
 * detection and it must be a `Fixed`, an integer, a boolean, or an id. No
 * floats, no strings that vary by locale, no object references outside the
 * world.
 */

import type { Angle, FixedValue, Vec2Value } from '@tzar/core';
import type {
  BuildingTypeHandle,
  ResourceKind,
  SpellHandle,
  TechHandle,
  UnitTypeHandle,
} from '@tzar/content';
import type { EntityId, PlayerId } from './ids.js';
import type { Order } from './orders.js';

export type EntityKind = 'unit' | 'building' | 'projectile' | 'resource';

/** What a unit is doing right now. Derived from its order, cached for speed. */
export enum UnitState {
  Idle = 0,
  Moving = 1,
  Attacking = 2,
  Gathering = 3,
  ReturningResources = 4,
  Building = 5,
  Repairing = 6,
  Casting = 7,
  Garrisoned = 8,
  Dead = 9,
}

export interface Unit {
  readonly kind: 'unit';
  readonly id: EntityId;
  readonly type: UnitTypeHandle;
  owner: PlayerId;

  position: Vec2Value;
  facing: Angle;
  state: UnitState;

  health: number;
  /** Hundredths of a mana point, so regeneration stays integral. */
  mana: number;

  experience: number;
  level: number;
  /** Assigned on reaching level 12. Empty until then. */
  heroName: string;

  /** The order being executed. */
  order: Order;
  /** Queued follow-up orders, executed in sequence. */
  orderQueue: Order[];

  /** Tile indices of the current path, or null if not following one. */
  path: Int32Array | null;
  pathIndex: number;
  /** Ticks since the path was computed; used to trigger repaths. */
  pathAge: number;
  /** Consecutive ticks spent failing to make progress. */
  stuckTicks: number;

  /** Ticks until the next attack may start. */
  attackCooldown: number;
  /** Ticks remaining in the current swing, or 0 if not swinging. */
  windupRemaining: number;
  /** Locked in when a swing starts, so a dodging target still takes the hit. */
  windupTarget: EntityId;

  /** Ticks remaining of a spell cast. */
  castRemaining: number;
  castSpell: SpellHandle;
  castTargetEntity: EntityId;
  castTargetPoint: Vec2Value;

  /** What this worker is carrying, if anything. */
  carryingKind: ResourceKind | null;
  carryingAmount: number;
  /** Hundredths of a resource unit, accumulated between whole units gathered. */
  gatherProgress: number;

  /** The building this unit is inside, or NO_ENTITY. */
  garrisonedIn: EntityId;

  /** Ticks until a summon expires. -1 for permanent units. */
  lifetimeRemaining: number;

  /** Ticks of temporary stat modifiers, keyed by the buff that applied them. */
  buffs: Buff[];
}

export interface Buff {
  readonly stat: 'speed' | 'damage' | 'maxHealth' | 'armourMelee' | 'armourPierce' | 'range' | 'lineOfSight';
  readonly multiplyPercent: number;
  remainingTicks: number;
}

/** An item being produced at a building. */
export type ProductionItem =
  | { readonly kind: 'unit'; readonly unit: UnitTypeHandle; readonly totalTicks: number }
  | { readonly kind: 'tech'; readonly tech: TechHandle; readonly totalTicks: number };

export interface Building {
  readonly kind: 'building';
  readonly id: EntityId;
  readonly type: BuildingTypeHandle;
  owner: PlayerId;

  /** Top-left tile of the footprint. */
  readonly tileX: number;
  readonly tileY: number;
  readonly footprint: number;
  /** Centre of the footprint, cached because everything targets it. */
  readonly position: Vec2Value;

  health: number;
  /**
   * Construction work completed, in ticks. Equal to the definition's build time
   * once finished.
   */
  buildProgress: number;
  /** False until `buildProgress` reaches the definition's build time. */
  complete: boolean;

  productionQueue: ProductionItem[];
  /** Ticks of work done on the head of the queue. */
  productionProgress: number;

  /** Where new units walk to. Null means the tile below the building. */
  rallyPoint: Vec2Value | null;

  garrison: EntityId[];
  attackCooldown: number;
}

export interface Projectile {
  readonly kind: 'projectile';
  readonly id: EntityId;
  owner: PlayerId;

  position: Vec2Value;
  /** Where it is heading. Updated to track a moving target unless arcing. */
  target: Vec2Value;
  targetEntity: EntityId;
  /** The unit that fired, so kill credit and experience go to the right place. */
  source: EntityId;

  /** Tiles per tick. */
  speed: FixedValue;
  damage: number;
  damageType: 'melee' | 'pierce' | 'siege' | 'magic';
  splashRadius: FixedValue;
  /**
   * Arcing shots commit to a point at launch; flat ones home.
   *
   * This is the whole reason dodging catapult fire works and dodging a
   * crossbow bolt does not.
   */
  arcing: boolean;
  /** Sprite key, carried so the renderer needs no lookup. */
  readonly sprite: string;
}

export interface ResourceNode {
  readonly kind: 'resource';
  readonly id: EntityId;
  /** Index into the content registry's resource node list. */
  readonly nodeType: number;
  readonly resource: ResourceKind;
  readonly tileX: number;
  readonly tileY: number;
  readonly footprint: number;
  readonly position: Vec2Value;

  /** Remaining resource units. Zero means exhausted. */
  remaining: number;
  /** Workers currently harvesting; used to spread gatherers out. */
  gatherers: number;
}

export type Entity = Unit | Building | Projectile | ResourceNode;

export function isUnit(entity: Entity): entity is Unit {
  return entity.kind === 'unit';
}

export function isBuilding(entity: Entity): entity is Building {
  return entity.kind === 'building';
}

export function isResourceNode(entity: Entity): entity is ResourceNode {
  return entity.kind === 'resource';
}

/** Whether an entity can be attacked. */
export function isTargetable(entity: Entity): boolean {
  if (entity.kind === 'unit') return entity.state !== UnitState.Dead && entity.garrisonedIn === 0;
  return entity.kind === 'building';
}
