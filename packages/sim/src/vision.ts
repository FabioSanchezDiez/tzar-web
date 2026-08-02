/**
 * Fog of war.
 *
 * Three states per tile, per team: never seen, seen before, currently visible.
 * Teams rather than players so allies share sight without recomputing it.
 *
 * Vision is part of simulation state, not a client-side effect. A unit may not
 * be ordered to attack something its owner cannot see, and if that check ran on
 * the client the two players would disagree about whether the order was legal —
 * which is a desync.
 */

import { Grid } from '@tzar/core';

export enum Visibility {
  Unexplored = 0,
  Explored = 1,
  Visible = 2,
}

/**
 * Recompute interval, in ticks.
 *
 * Every tick would be wasted work: at 20 Hz a unit moves a fraction of a tile
 * per tick, so the fog would be identical four times out of five. Four ticks is
 * 200 ms, below the threshold where a player notices the lag in the minimap.
 */
export const VISION_INTERVAL = 4;

export class VisionMap {
  readonly width: number;
  readonly height: number;
  /** Current visibility, recomputed periodically. */
  private readonly current: Grid<Uint8Array>;
  /** Sticky record of everything ever seen. */
  private readonly explored: Grid<Uint8Array>;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.current = Grid.uint8(width, height);
    this.explored = Grid.uint8(width, height);
  }

  /** Begin a recompute pass. Current visibility is cleared; explored is kept. */
  beginUpdate(): void {
    this.current.fill(0);
  }

  /** Reveal a circle around a tile. Called once per unit and building. */
  reveal(cx: number, cy: number, radius: number): void {
    this.current.forEachInRadius(cx, cy, radius, (_x, _y, index) => {
      this.current.data[index] = 1;
      this.explored.data[index] = 1;
    });
  }

  visibilityAt(tx: number, ty: number): Visibility {
    if (this.current.get(tx, ty) === 1) return Visibility.Visible;
    if (this.explored.get(tx, ty) === 1) return Visibility.Explored;
    return Visibility.Unexplored;
  }

  isVisible(tx: number, ty: number): boolean {
    return this.current.get(tx, ty) === 1;
  }

  isExplored(tx: number, ty: number): boolean {
    return this.explored.get(tx, ty) === 1;
  }

  /** Reveal the entire map. Used by observers and by the `-reveal` cheat. */
  revealAll(): void {
    this.current.fill(1);
    this.explored.fill(1);
  }

  /** Raw current-visibility bytes, for uploading to a GPU texture. */
  get currentBytes(): Uint8Array {
    return this.current.data;
  }

  get exploredBytes(): Uint8Array {
    return this.explored.data;
  }
}
