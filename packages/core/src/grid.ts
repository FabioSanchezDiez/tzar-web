/**
 * Fixed-size 2D grids backed by typed arrays, plus the tile neighbourhood
 * helpers the map, pathfinder and fog of war all share.
 */

/** Neighbour offsets in a fixed order. Never reorder these. */
export const NEIGHBOURS_4: ReadonlyArray<readonly [number, number]> = [
  [0, -1], // N
  [1, 0], //  E
  [0, 1], //  S
  [-1, 0], // W
];

/**
 * The eight neighbours, ordered N, NE, E, SE, S, SW, W, NW.
 *
 * The order is part of the simulation contract: A* expands neighbours in this
 * sequence, so two equal-cost paths resolve the same way on every machine.
 * Changing it changes which path units take, which is a desync between an old
 * and a new client.
 */
export const NEIGHBOURS_8: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
];

/** True for the odd indices of `NEIGHBOURS_8`, which are the diagonals. */
export function isDiagonal(neighbourIndex: number): boolean {
  return (neighbourIndex & 1) === 1;
}

type TypedArrayConstructor<T> = new (length: number) => T;

/**
 * A width x height grid of numbers.
 *
 * Deliberately not generic over cell objects: everything the simulation stores
 * per tile is a small integer, and keeping it in a flat typed array is both
 * fast and trivially hashable for desync detection.
 */
export class Grid<T extends Uint8Array | Int16Array | Int32Array | Uint16Array | Uint32Array> {
  readonly width: number;
  readonly height: number;
  readonly data: T;

  constructor(width: number, height: number, ctor: TypedArrayConstructor<T>) {
    this.width = width;
    this.height = height;
    this.data = new ctor(width * height);
  }

  static uint8(width: number, height: number): Grid<Uint8Array> {
    return new Grid(width, height, Uint8Array);
  }

  static uint16(width: number, height: number): Grid<Uint16Array> {
    return new Grid(width, height, Uint16Array);
  }

  static int32(width: number, height: number): Grid<Int32Array> {
    return new Grid(width, height, Int32Array);
  }

  contains(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  index(x: number, y: number): number {
    return y * this.width + x;
  }

  xOf(index: number): number {
    return index % this.width;
  }

  yOf(index: number): number {
    return (index / this.width) | 0;
  }

  /** Read a cell. Out-of-bounds reads return `outside` rather than throwing. */
  get(x: number, y: number, outside = 0): number {
    if (!this.contains(x, y)) return outside;
    return this.data[y * this.width + x] as number;
  }

  set(x: number, y: number, value: number): void {
    if (!this.contains(x, y)) return;
    this.data[y * this.width + x] = value;
  }

  fill(value: number): void {
    this.data.fill(value);
  }

  /** Run `visit` over every tile in a rectangle, clipped to the grid. */
  forEachInRect(
    x0: number,
    y0: number,
    w: number,
    h: number,
    visit: (x: number, y: number, index: number) => void,
  ): void {
    const minX = Math.max(0, x0);
    const minY = Math.max(0, y0);
    const maxX = Math.min(this.width - 1, x0 + w - 1);
    const maxY = Math.min(this.height - 1, y0 + h - 1);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        visit(x, y, y * this.width + x);
      }
    }
  }

  /**
   * Run `visit` over every tile whose centre lies within `radius` tiles.
   *
   * Uses squared integer distance, so the footprint is exactly reproducible —
   * important for vision, which determines what a player can target.
   */
  forEachInRadius(
    cx: number,
    cy: number,
    radius: number,
    visit: (x: number, y: number, index: number) => void,
  ): void {
    const r2 = radius * radius;
    const minY = Math.max(0, cy - radius);
    const maxY = Math.min(this.height - 1, cy + radius);
    for (let y = minY; y <= maxY; y++) {
      const dy = y - cy;
      const minX = Math.max(0, cx - radius);
      const maxX = Math.min(this.width - 1, cx + radius);
      for (let x = minX; x <= maxX; x++) {
        const dx = x - cx;
        if (dx * dx + dy * dy <= r2) visit(x, y, y * this.width + x);
      }
    }
  }

  clone(): Grid<T> {
    const copy = new Grid<T>(this.width, this.height, this.data.constructor as TypedArrayConstructor<T>);
    copy.data.set(this.data as unknown as ArrayLike<number>);
    return copy;
  }
}

/** Chebyshev distance — the number of moves on an 8-connected grid. */
export function chebyshev(x0: number, y0: number, x1: number, y1: number): number {
  return Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
}

/** Manhattan distance. */
export function manhattan(x0: number, y0: number, x1: number, y1: number): number {
  return Math.abs(x1 - x0) + Math.abs(y1 - y0);
}
