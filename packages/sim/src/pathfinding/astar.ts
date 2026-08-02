/**
 * Grid A* over the map's passability.
 *
 * Integer costs throughout, in sixteenths of a tile: a straight step is 16, a
 * diagonal 23 (16 * sqrt(2) rounded down). Using integers is not an
 * optimisation — a float heuristic would make the frontier order depend on
 * floating-point comparison and two clients could pick different equal-cost
 * paths.
 *
 * The searcher owns its scratch buffers and is reused across calls. Allocating
 * three map-sized arrays per path request would dominate the cost of the search
 * itself.
 */

import { NEIGHBOURS_8, isDiagonal } from '@tzar/core';
import type { GameMap, Movement } from '../map.js';
import { TileHeap } from './heap.js';

const STRAIGHT_COST = 16;
const DIAGONAL_COST = 23;

/** Cap on tiles expanded per search, so one impossible request cannot stall a tick. */
const DEFAULT_NODE_BUDGET = 6000;

export interface PathRequest {
  readonly startX: number;
  readonly startY: number;
  readonly goalX: number;
  readonly goalY: number;
  readonly movement: Movement;
  /**
   * Stop once within this many tiles of the goal.
   *
   * Lets a unit path *to* a building rather than into it: the goal tile is
   * occupied and would otherwise be unreachable, and the search would burn its
   * entire budget proving it.
   */
  readonly goalRadius?: number;
  readonly nodeBudget?: number;
}

export type PathResult =
  /** Tile indices from the tile after the start through to the goal. */
  | { readonly found: true; readonly path: Int32Array }
  /** No route exists, or the budget ran out. `closest` is the best tile reached. */
  | { readonly found: false; readonly closest: number };

export class PathFinder {
  private readonly map: GameMap;
  private readonly width: number;
  private readonly height: number;

  private readonly gScore: Int32Array;
  private readonly cameFrom: Int32Array;
  /** Search generation per tile, so state is invalidated without a clear. */
  private readonly visited: Int32Array;
  private readonly open: TileHeap;
  private generation = 0;

  constructor(map: GameMap) {
    this.map = map;
    this.width = map.width;
    this.height = map.height;

    const cells = map.width * map.height;
    this.gScore = new Int32Array(cells);
    this.cameFrom = new Int32Array(cells);
    this.visited = new Int32Array(cells);
    this.open = new TileHeap(cells);
  }

  /**
   * Octile distance: the exact cost of an unobstructed 8-connected walk.
   *
   * Admissible and tight, which matters — a loose heuristic like Manhattan
   * would make A* expand far more of the map for no better answer.
   */
  private heuristic(x0: number, y0: number, x1: number, y1: number): number {
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const diagonal = Math.min(dx, dy);
    return DIAGONAL_COST * diagonal + STRAIGHT_COST * (dx + dy - 2 * diagonal);
  }

  find(request: PathRequest): PathResult {
    const { startX, startY, goalX, goalY, movement } = request;
    const goalRadius = request.goalRadius ?? 0;
    const budget = request.nodeBudget ?? DEFAULT_NODE_BUDGET;

    const start = startY * this.width + startX;
    const goal = goalY * this.width + goalX;

    if (!this.map.inBounds(startX, startY) || !this.map.inBounds(goalX, goalY)) {
      return { found: false, closest: start };
    }

    this.generation++;
    this.open.clear();

    this.gScore[start] = 0;
    this.cameFrom[start] = -1;
    this.visited[start] = this.generation;
    this.open.push(start, this.heuristic(startX, startY, goalX, goalY));

    let closest = start;
    let closestHeuristic = this.heuristic(startX, startY, goalX, goalY);
    let expanded = 0;

    while (this.open.length > 0) {
      const current = this.open.pop();
      if (current < 0) break;

      const cx = current % this.width;
      const cy = (current / this.width) | 0;

      const remaining = Math.max(Math.abs(goalX - cx), Math.abs(goalY - cy));
      if (current === goal || remaining <= goalRadius) {
        return { found: true, path: this.reconstruct(current, start) };
      }

      if (++expanded > budget) break;

      const currentG = this.gScore[current] as number;

      for (let n = 0; n < NEIGHBOURS_8.length; n++) {
        const offset = NEIGHBOURS_8[n] as readonly [number, number];
        const nx = cx + offset[0];
        const ny = cy + offset[1];
        if (nx < 0 || ny < 0 || nx >= this.width || ny >= this.height) continue;

        const terrainCost = this.map.costAt(nx, ny, movement);
        if (terrainCost === 0) continue;

        // Refuse to cut a corner between two blocked tiles. Without this units
        // slip diagonally through a wall junction, which looks like a bug and
        // makes walls unreliable.
        if (isDiagonal(n)) {
          if (this.map.costAt(cx + offset[0], cy, movement) === 0) continue;
          if (this.map.costAt(cx, cy + offset[1], movement) === 0) continue;
        }

        const stepCost = isDiagonal(n)
          ? (terrainCost * DIAGONAL_COST) / STRAIGHT_COST
          : terrainCost;
        const tentative = currentG + (stepCost | 0);
        const neighbour = ny * this.width + nx;

        if (this.visited[neighbour] === this.generation && tentative >= (this.gScore[neighbour] as number)) {
          continue;
        }

        this.visited[neighbour] = this.generation;
        this.gScore[neighbour] = tentative;
        this.cameFrom[neighbour] = current;

        const h = this.heuristic(nx, ny, goalX, goalY);
        if (h < closestHeuristic) {
          closestHeuristic = h;
          closest = neighbour;
        }
        this.open.push(neighbour, tentative + h);
      }
    }

    // No route. Returning the closest tile reached lets the caller walk as far
    // as it can, which reads far better than a unit refusing to move at all.
    return { found: false, closest };
  }

  /**
   * Walk toward the closest reachable tile when the goal itself is unreachable.
   *
   * Used when a player right-clicks across a river: the army should march to the
   * bank, not stand still.
   */
  findPartial(request: PathRequest): Int32Array | null {
    const result = this.find(request);
    if (result.found) return result.path;

    const start = request.startY * this.width + request.startX;
    if (result.closest === start) return null;
    return this.reconstruct(result.closest, start);
  }

  private reconstruct(goal: number, start: number): Int32Array {
    let length = 0;
    for (let tile = goal; tile !== start && tile >= 0; tile = this.cameFrom[tile] as number) {
      length++;
      if (length > this.gScore.length) break; // Defensive: never loop forever.
    }

    const path = new Int32Array(length);
    let index = length - 1;
    for (let tile = goal; tile !== start && tile >= 0 && index >= 0; tile = this.cameFrom[tile] as number) {
      path[index--] = tile;
    }
    return path;
  }
}
