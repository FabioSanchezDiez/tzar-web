/**
 * Uniform-grid spatial index.
 *
 * Combat, vision and gathering all ask "what is near this point" many times per
 * tick. Scanning every entity is O(n) per query and O(n²) per tick, which falls
 * over somewhere around three hundred units — well below what a real match
 * reaches.
 *
 * A uniform grid rather than a quadtree: entity distribution in an RTS is dense
 * and fairly even, cell size can be tuned to the largest common query radius,
 * and — importantly — insertion order into a bucket is stable, which keeps
 * query results deterministic without a sort.
 */

import type { Vec2Value } from '@tzar/core';
import { Fixed } from '@tzar/core';
import type { EntityId } from './ids.js';

/** Tiles per cell. Roughly the largest common query radius. */
const CELL_SIZE = 8;

export class SpatialIndex {
  private readonly cellsX: number;
  private readonly cellsY: number;
  private readonly buckets: EntityId[][];
  /** Where each entity currently sits, so removal does not scan every bucket. */
  private readonly cellOf = new Map<EntityId, number>();

  constructor(mapWidth: number, mapHeight: number) {
    this.cellsX = Math.max(1, Math.ceil(mapWidth / CELL_SIZE));
    this.cellsY = Math.max(1, Math.ceil(mapHeight / CELL_SIZE));
    this.buckets = Array.from({ length: this.cellsX * this.cellsY }, () => []);
  }

  private cellIndex(position: Vec2Value): number {
    const cx = Math.min(this.cellsX - 1, Math.max(0, Fixed.floorToInt(position.x) / CELL_SIZE | 0));
    const cy = Math.min(this.cellsY - 1, Math.max(0, Fixed.floorToInt(position.y) / CELL_SIZE | 0));
    return cy * this.cellsX + cx;
  }

  insert(id: EntityId, position: Vec2Value): void {
    const cell = this.cellIndex(position);
    (this.buckets[cell] as EntityId[]).push(id);
    this.cellOf.set(id, cell);
  }

  remove(id: EntityId): void {
    const cell = this.cellOf.get(id);
    if (cell === undefined) return;
    const bucket = this.buckets[cell] as EntityId[];
    const at = bucket.indexOf(id);
    if (at >= 0) {
      // Order-preserving splice rather than swap-remove: swap-remove would make
      // bucket order depend on removal history, and query order is part of
      // simulation state (it decides which of two equidistant targets is
      // picked).
      bucket.splice(at, 1);
    }
    this.cellOf.delete(id);
  }

  /** Update the index after an entity moves. Cheap when it stays in its cell. */
  move(id: EntityId, position: Vec2Value): void {
    const next = this.cellIndex(position);
    if (this.cellOf.get(id) === next) return;
    this.remove(id);
    (this.buckets[next] as EntityId[]).push(id);
    this.cellOf.set(id, next);
  }

  /**
   * Visit every entity whose cell overlaps a circle.
   *
   * Broad phase only — the callback still has to check the actual distance.
   * Cells are visited in row-major order and buckets in insertion order, so two
   * clients always see the same sequence.
   */
  queryRadius(centre: Vec2Value, radius: Fixed.Fixed, visit: (id: EntityId) => void): void {
    const r = Fixed.ceilToInt(radius);
    const minX = Math.max(0, ((Fixed.floorToInt(centre.x) - r) / CELL_SIZE | 0));
    const maxX = Math.min(this.cellsX - 1, ((Fixed.floorToInt(centre.x) + r) / CELL_SIZE | 0));
    const minY = Math.max(0, ((Fixed.floorToInt(centre.y) - r) / CELL_SIZE | 0));
    const maxY = Math.min(this.cellsY - 1, ((Fixed.floorToInt(centre.y) + r) / CELL_SIZE | 0));

    for (let cy = minY; cy <= maxY; cy++) {
      for (let cx = minX; cx <= maxX; cx++) {
        const bucket = this.buckets[cy * this.cellsX + cx] as EntityId[];
        for (let i = 0; i < bucket.length; i++) visit(bucket[i] as EntityId);
      }
    }
  }

  /** Visit every entity in a tile-space rectangle. */
  queryRect(x0: number, y0: number, x1: number, y1: number, visit: (id: EntityId) => void): void {
    const minX = Math.max(0, (x0 / CELL_SIZE) | 0);
    const maxX = Math.min(this.cellsX - 1, (x1 / CELL_SIZE) | 0);
    const minY = Math.max(0, (y0 / CELL_SIZE) | 0);
    const maxY = Math.min(this.cellsY - 1, (y1 / CELL_SIZE) | 0);

    for (let cy = minY; cy <= maxY; cy++) {
      for (let cx = minX; cx <= maxX; cx++) {
        const bucket = this.buckets[cy * this.cellsX + cx] as EntityId[];
        for (let i = 0; i < bucket.length; i++) visit(bucket[i] as EntityId);
      }
    }
  }

  clear(): void {
    for (const bucket of this.buckets) bucket.length = 0;
    this.cellOf.clear();
  }
}
