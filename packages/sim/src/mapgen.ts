/**
 * Procedural skirmish map generation.
 *
 * Generated from a seed with the world RNG, so "map 4711, four players" means
 * exactly the same map on every machine — no map file to distribute and no
 * chance of two players loading different terrain.
 *
 * Start positions are rotationally symmetric. Symmetry is not decoration: an
 * asymmetric generated map hands somebody a better gold vein by luck, which is
 * the fastest way to make a competitive mode feel unfair.
 */

import { Rng } from '@tzar/core';
import type { ContentRegistry } from '@tzar/content';
import { GameMap, Terrain } from './map.js';
import type { World } from './world.js';

export interface MapGenOptions {
  readonly width: number;
  readonly height: number;
  readonly playerCount: number;
  readonly seed: number;
  /** Percentage of the map covered by forest. */
  readonly forestDensity?: number;
  readonly waterDensity?: number;
}

export function generateSkirmishMap(options: MapGenOptions): GameMap {
  const { width, height, playerCount, seed } = options;
  const rng = new Rng(seed ^ 0x5eed);

  const startPositions = computeStartPositions(width, height, playerCount);
  const map = new GameMap(width, height, {
    name: `Skirmish ${seed}`,
    maxPlayers: playerCount,
    startPositions,
  });

  paintBaseTerrain(map, rng);
  if ((options.waterDensity ?? 8) > 0) carveLake(map, rng, options.waterDensity ?? 8, startPositions);
  scatterForest(map, rng, options.forestDensity ?? 14, startPositions);

  return map;
}

/**
 * Tiles around each start kept clear of water and forest.
 *
 * Wide enough for the castle footprint, the initial workers, and the first ring
 * of buildings. A start that cannot fit a castle is not a hard map, it is a
 * broken one.
 */
const START_CLEARING_RADIUS = 10;

/**
 * Evenly spaced starts on a circle inscribed in the map.
 *
 * Every player is the same distance from the centre and the same distance from
 * their neighbours, which is as close to fair as a generated layout gets.
 */
function computeStartPositions(
  width: number,
  height: number,
  playerCount: number,
): { tx: number; ty: number }[] {
  const positions: { tx: number; ty: number }[] = [];
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) * 0.35;

  for (let i = 0; i < playerCount; i++) {
    // Integer trigonometry is unnecessary here: map generation runs once from a
    // seed and its output is the map, which is then hashed. Any drift would
    // show up as a different map, not as a mid-match desync — and every client
    // runs this same code on the same seed.
    const angle = (i / playerCount) * Math.PI * 2;
    positions.push({
      tx: Math.max(4, Math.min(width - 8, Math.round(cx + Math.cos(angle) * radius))),
      ty: Math.max(4, Math.min(height - 8, Math.round(cy + Math.sin(angle) * radius))),
    });
  }

  return positions;
}

function paintBaseTerrain(map: GameMap, rng: Rng): void {
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      // Mostly grass with occasional dirt patches, so the ground reads as
      // varied without affecting movement in any way a player must think about.
      map.setTerrain(x, y, rng.chance(1, 12) ? Terrain.Dirt : Terrain.Grass);
    }
  }
}

function carveLake(
  map: GameMap,
  rng: Rng,
  density: number,
  starts: readonly { tx: number; ty: number }[],
): void {
  const lakeCount = Math.max(1, Math.floor((map.width * map.height * density) / 100000));

  for (let i = 0; i < lakeCount; i++) {
    const cx = rng.nextRange(8, map.width - 9);
    const cy = rng.nextRange(8, map.height - 9);
    const radius = rng.nextRange(4, 9);

    for (let y = cy - radius - 1; y <= cy + radius + 1; y++) {
      for (let x = cx - radius - 1; x <= cx + radius + 1; x++) {
        if (!map.inBounds(x, y)) continue;
        // Never flood a starting area. A lake over a start position leaves a
        // player with nowhere to put their castle and the match unplayable.
        if (nearAnyStart(x, y, starts, START_CLEARING_RADIUS)) continue;

        const distance = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2);
        if (distance <= radius - 1) map.setTerrain(x, y, Terrain.DeepWater);
        else if (distance <= radius) map.setTerrain(x, y, Terrain.ShallowWater);
        else if (distance <= radius + 1) map.setTerrain(x, y, Terrain.Sand);
      }
    }
  }
}

/**
 * Scatter forest, keeping a clearing around each start position.
 *
 * The clearing matters: a castle that cannot be placed, or workers that spawn
 * inside a tree, is a broken match rather than a hard one.
 */
function scatterForest(
  map: GameMap,
  rng: Rng,
  density: number,
  starts: readonly { tx: number; ty: number }[],
): void {
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (map.terrainAt(x, y) !== Terrain.Grass && map.terrainAt(x, y) !== Terrain.Dirt) continue;
      if (nearAnyStart(x, y, starts, START_CLEARING_RADIUS)) continue;
      if (!rng.chance(density, 100)) continue;
      map.setTerrain(x, y, Terrain.Rock);
    }
  }
}

function nearAnyStart(
  x: number,
  y: number,
  starts: readonly { tx: number; ty: number }[],
  radius: number,
): boolean {
  for (const start of starts) {
    if (Math.abs(x - start.tx) <= radius && Math.abs(y - start.ty) <= radius) return true;
  }
  return false;
}

/**
 * Place resource nodes: a starting cluster per player, plus contested nodes.
 *
 * Run against the world rather than the map because nodes are entities. Each
 * player gets an identical starting allocation; everything else is out in the
 * open for people to fight over.
 */
export function populateResources(world: World, registry: ContentRegistry): void {
  const nodeTypes = new Map(registry.resourceNodes.map((def, index) => [def.id, index]));
  const forest = nodeTypes.get('forest') ?? 0;
  const gold = nodeTypes.get('gold-vein') ?? 0;
  const stone = nodeTypes.get('stone-quarry') ?? 0;
  const berries = nodeTypes.get('berry-bush') ?? 0;

  const rng = world.rng.fork();

  for (const start of world.map.metadata.startPositions) {
    placeCluster(world, rng, forest, start.tx - 9, start.ty - 9, 6, 6, 1);
    placeCluster(world, rng, berries, start.tx + 6, start.ty - 3, 3, 3, 1);
    placeNode(world, gold, start.tx + 7, start.ty + 6, 2);
    placeNode(world, stone, start.tx - 8, start.ty + 6, 2);
  }

  // Contested nodes: scattered, and deliberately not mirrored, because the map
  // is already symmetric and perfectly mirrored neutrals make the midgame
  // static.
  const extras = Math.max(2, world.map.metadata.startPositions.length * 2);
  for (let i = 0; i < extras; i++) {
    const tx = rng.nextRange(6, world.map.width - 8);
    const ty = rng.nextRange(6, world.map.height - 8);
    placeNode(world, rng.chance(1, 2) ? gold : stone, tx, ty, 2);
  }
}

function placeCluster(
  world: World,
  rng: Rng,
  nodeType: number,
  x0: number,
  y0: number,
  width: number,
  height: number,
  footprint: number,
): void {
  for (let y = y0; y < y0 + height; y++) {
    for (let x = x0; x < x0 + width; x++) {
      if (!rng.chance(3, 4)) continue;
      placeNode(world, nodeType, x, y, footprint);
    }
  }
}

function placeNode(world: World, nodeType: number, tx: number, ty: number, footprint: number): void {
  if (!world.map.canPlaceFootprint(tx, ty, footprint)) return;
  world.spawnResourceNode(nodeType, tx, ty);
}
