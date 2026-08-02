/**
 * The game map: terrain, passability and the occupancy grid.
 *
 * Terrain is authored (or generated) once and never changes; occupancy changes
 * constantly as buildings go up and come down. Keeping them in separate grids
 * means the pathfinder can consult a single combined byte per tile without
 * either side having to know about the other.
 */

import { Grid } from '@tzar/core';

/**
 * Terrain types.
 *
 * Numeric because they live in a `Uint8Array` and get hashed every checksum.
 * The values are part of the map file format — append, never renumber.
 */
export enum Terrain {
  Grass = 0,
  Dirt = 1,
  Sand = 2,
  Snow = 3,
  ShallowWater = 4,
  DeepWater = 5,
  Rock = 6,
}

/** Movement domains. A unit can traverse tiles matching its own domain. */
export enum Movement {
  /** Infantry, cavalry, siege — anything with legs or wheels. */
  Land = 1,
  /** Ships. */
  Water = 2,
  /** Summons that ignore terrain entirely. */
  Air = 4,
}

/** Which movement domains each terrain admits. */
const TERRAIN_MOVEMENT: readonly number[] = [
  /* Grass        */ Movement.Land | Movement.Air,
  /* Dirt         */ Movement.Land | Movement.Air,
  /* Sand         */ Movement.Land | Movement.Air,
  /* Snow         */ Movement.Land | Movement.Air,
  // Shallow water carries ships and blocks feet. Making it passable to land
  // units would erase the strategic value of every river on every map.
  /* ShallowWater */ Movement.Water | Movement.Air,
  /* DeepWater    */ Movement.Water | Movement.Air,
  /* Rock         */ Movement.Air,
];

/**
 * Extra movement cost per terrain, in sixteenths.
 *
 * Sixteenths rather than a float so A* accumulates integers. Sand and snow slow
 * an army down enough to matter over a long march without making them feel
 * broken.
 */
const TERRAIN_COST: readonly number[] = [
  /* Grass        */ 16,
  /* Dirt         */ 16,
  /* Sand         */ 20,
  /* Snow         */ 22,
  /* ShallowWater */ 24,
  /* DeepWater    */ 16,
  /* Rock         */ 16,
];

/** What occupies a tile, beyond the terrain itself. */
export enum Occupancy {
  Free = 0,
  /** A building footprint. Blocks everything on the ground. */
  Building = 1,
  /** A resource node. Blocks movement but can be targeted. */
  Resource = 2,
}

export interface MapMetadata {
  readonly name: string;
  readonly maxPlayers: number;
  /** Tile coordinates of each player's starting castle. */
  readonly startPositions: readonly { readonly tx: number; readonly ty: number }[];
}

export class GameMap {
  readonly width: number;
  readonly height: number;
  readonly terrain: Grid<Uint8Array>;
  readonly occupancy: Grid<Uint8Array>;
  readonly metadata: MapMetadata;

  constructor(width: number, height: number, metadata: MapMetadata) {
    this.width = width;
    this.height = height;
    this.terrain = Grid.uint8(width, height);
    this.occupancy = Grid.uint8(width, height);
    this.metadata = metadata;
  }

  inBounds(tx: number, ty: number): boolean {
    return tx >= 0 && ty >= 0 && tx < this.width && ty < this.height;
  }

  terrainAt(tx: number, ty: number): Terrain {
    return this.terrain.get(tx, ty, Terrain.Rock) as Terrain;
  }

  setTerrain(tx: number, ty: number, terrain: Terrain): void {
    this.terrain.set(tx, ty, terrain);
  }

  occupancyAt(tx: number, ty: number): Occupancy {
    return this.occupancy.get(tx, ty, Occupancy.Building) as Occupancy;
  }

  setOccupancy(tx: number, ty: number, value: Occupancy): void {
    this.occupancy.set(tx, ty, value);
  }

  /** Whether a unit of the given movement domain may stand on this tile. */
  isPassable(tx: number, ty: number, movement: Movement): boolean {
    if (!this.inBounds(tx, ty)) return false;

    const allowed = TERRAIN_MOVEMENT[this.terrain.get(tx, ty, Terrain.Rock)] ?? 0;
    if ((allowed & movement) === 0) return false;

    // Air ignores buildings as well as terrain; everything else does not.
    if (movement === Movement.Air) return true;
    return this.occupancy.get(tx, ty, Occupancy.Building) === Occupancy.Free;
  }

  /** Movement cost in sixteenths of a tile, or 0 if impassable. */
  costAt(tx: number, ty: number, movement: Movement): number {
    if (!this.isPassable(tx, ty, movement)) return 0;
    return TERRAIN_COST[this.terrain.get(tx, ty, Terrain.Grass)] ?? 16;
  }

  /** Whether a `size` x `size` footprint anchored at (tx, ty) is clear. */
  canPlaceFootprint(tx: number, ty: number, size: number): boolean {
    for (let y = ty; y < ty + size; y++) {
      for (let x = tx; x < tx + size; x++) {
        if (!this.inBounds(x, y)) return false;
        if (this.occupancy.get(x, y) !== Occupancy.Free) return false;
        const allowed = TERRAIN_MOVEMENT[this.terrain.get(x, y, Terrain.Rock)] ?? 0;
        if ((allowed & Movement.Land) === 0) return false;
      }
    }
    return true;
  }

  markFootprint(tx: number, ty: number, size: number, value: Occupancy): void {
    for (let y = ty; y < ty + size; y++) {
      for (let x = tx; x < tx + size; x++) {
        this.occupancy.set(x, y, value);
      }
    }
  }

  /**
   * Whether a dock-like building at this footprint touches water.
   *
   * Docks are the one building with a terrain requirement, so it lives here
   * rather than as a special case in the construction system.
   */
  touchesWater(tx: number, ty: number, size: number): boolean {
    for (let y = ty - 1; y <= ty + size; y++) {
      for (let x = tx - 1; x <= tx + size; x++) {
        if (!this.inBounds(x, y)) continue;
        const terrain = this.terrain.get(x, y);
        if (terrain === Terrain.ShallowWater || terrain === Terrain.DeepWater) return true;
      }
    }
    return false;
  }
}
