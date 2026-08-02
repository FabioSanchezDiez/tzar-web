/**
 * Per-player state: stockpile, population, research and the elite path.
 */

import { MAX_POPULATION, RESOURCE_KINDS } from '@tzar/content';
import type {
  ElitePathId,
  RaceId,
  ResourceAmounts,
  ResourceKind,
  TechHandle,
} from '@tzar/content';
import type { PlayerId, TeamId } from './ids.js';

export interface PlayerState {
  readonly id: PlayerId;
  readonly race: RaceId;
  readonly team: TeamId;
  readonly name: string;

  /** Whole units of each resource. */
  resources: Record<ResourceKind, number>;

  /** Population currently used and the cap from houses and castles. */
  population: number;
  populationCap: number;
  /** Added by technologies, on top of the cap from buildings. */
  populationCapBonus: number;

  /**
   * The committed elite path, or null before the player has chosen.
   *
   * Once set it never changes. Enforced in command validation rather than by
   * making the field readonly, because the choice arrives as a command.
   */
  elitePath: ElitePathId | null;

  /** Completed research. */
  researched: Set<TechHandle>;

  defeated: boolean;

  /**
   * Cached aggregate stat modifiers from research, indexed by effect.
   *
   * Recomputed when a technology completes rather than walked per unit per
   * tick — with a few hundred units and a dozen techs the naive version is the
   * single hottest loop in the simulation.
   */
  modifiers: PlayerModifiers;
}

export interface PlayerModifiers {
  /** Percent added to gather rate, per resource. */
  gatherPercent: Record<ResourceKind, number>;
  /** Flat and percent unit stat modifiers, applied to matching units. */
  unitStats: UnitStatModifier[];
  /** Percent and flat modifiers applied to every building. */
  buildingHealthPercent: number;
  buildingArmourMelee: number;
  buildingArmourPierce: number;
  buildingDamagePercent: number;
  buildingRangeFlat: number;
}

export interface UnitStatModifier {
  readonly stat: 'maxHealth' | 'damage' | 'armourMelee' | 'armourPierce' | 'speed' | 'range' | 'lineOfSight';
  readonly add: number;
  readonly multiplyPercent: number;
  /** Matches by unit category; empty means every unit. */
  readonly categories: readonly string[];
  readonly units: readonly string[];
}

export function emptyModifiers(): PlayerModifiers {
  return {
    gatherPercent: { food: 0, wood: 0, stone: 0, gold: 0 },
    unitStats: [],
    buildingHealthPercent: 0,
    buildingArmourMelee: 0,
    buildingArmourPierce: 0,
    buildingDamagePercent: 0,
    buildingRangeFlat: 0,
  };
}

export function createPlayer(
  id: PlayerId,
  race: RaceId,
  team: TeamId,
  name: string,
  startingResources: ResourceAmounts,
): PlayerState {
  return {
    id,
    race,
    team,
    name,
    resources: {
      food: startingResources.food ?? 0,
      wood: startingResources.wood ?? 0,
      stone: startingResources.stone ?? 0,
      gold: startingResources.gold ?? 0,
    },
    population: 0,
    populationCap: 0,
    populationCapBonus: 0,
    elitePath: null,
    researched: new Set(),
    defeated: false,
    modifiers: emptyModifiers(),
  };
}

/** The effective population ceiling, including research and the hard cap. */
export function effectivePopulationCap(player: PlayerState): number {
  return Math.min(MAX_POPULATION, player.populationCap + player.populationCapBonus);
}

export function canAfford(player: PlayerState, cost: ResourceAmounts): boolean {
  for (const kind of RESOURCE_KINDS) {
    if (player.resources[kind] < (cost[kind] ?? 0)) return false;
  }
  return true;
}

export function spend(player: PlayerState, cost: ResourceAmounts): void {
  for (const kind of RESOURCE_KINDS) {
    player.resources[kind] -= cost[kind] ?? 0;
  }
}

export function refund(player: PlayerState, cost: ResourceAmounts): void {
  for (const kind of RESOURCE_KINDS) {
    player.resources[kind] += cost[kind] ?? 0;
  }
}

export function grant(player: PlayerState, kind: ResourceKind, amount: number): void {
  player.resources[kind] += amount;
}
