/**
 * Binary min-heap over tile indices, keyed by an f-score.
 *
 * Written against flat typed arrays rather than an array of objects: A* is the
 * hottest allocation site in the simulation, and a per-node object per push
 * turns a pathfinding burst into a garbage-collection pause. A pause is not a
 * desync — every client computes the same path — but it is a visible stutter
 * exactly when forty units are told to move at once.
 *
 * Ties are broken by tile index so that two equal-cost frontiers always expand
 * in the same order. That is a determinism requirement, not a nicety.
 */
export class TileHeap {
  private readonly items: Int32Array;
  private readonly scores: Int32Array;
  private size = 0;

  constructor(capacity: number) {
    this.items = new Int32Array(capacity);
    this.scores = new Int32Array(capacity);
  }

  get length(): number {
    return this.size;
  }

  clear(): void {
    this.size = 0;
  }

  push(tile: number, score: number): void {
    if (this.size >= this.items.length) return; // Frontier exhausted; caller gives up.

    let index = this.size++;
    this.items[index] = tile;
    this.scores[index] = score;

    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (!this.less(index, parent)) break;
      this.swap(index, parent);
      index = parent;
    }
  }

  /** Remove and return the lowest-scoring tile. Returns -1 when empty. */
  pop(): number {
    if (this.size === 0) return -1;

    const top = this.items[0] as number;
    this.size--;
    if (this.size > 0) {
      this.items[0] = this.items[this.size] as number;
      this.scores[0] = this.scores[this.size] as number;

      let index = 0;
      for (;;) {
        const left = index * 2 + 1;
        const right = left + 1;
        let smallest = index;
        if (left < this.size && this.less(left, smallest)) smallest = left;
        if (right < this.size && this.less(right, smallest)) smallest = right;
        if (smallest === index) break;
        this.swap(index, smallest);
        index = smallest;
      }
    }
    return top;
  }

  private less(a: number, b: number): boolean {
    const sa = this.scores[a] as number;
    const sb = this.scores[b] as number;
    if (sa !== sb) return sa < sb;
    return (this.items[a] as number) < (this.items[b] as number);
  }

  private swap(a: number, b: number): void {
    const item = this.items[a] as number;
    const score = this.scores[a] as number;
    this.items[a] = this.items[b] as number;
    this.scores[a] = this.scores[b] as number;
    this.items[b] = item;
    this.scores[b] = score;
  }
}
