/**
 * Incremental 32-bit hashing, used to fingerprint simulation state.
 *
 * Every client hashes its world every N ticks and the relay compares. Without
 * this a desync is invisible until two players describe different battles in
 * chat; with it, we know the exact tick where the divergence started, which is
 * the difference between a fixable bug and a permanent mystery.
 */

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** FNV-1a accumulator over int32 values. */
export class Hasher {
  private hash = FNV_OFFSET_BASIS;

  /** Fold in a 32-bit integer, byte by byte. */
  int(value: number): this {
    const v = value | 0;
    this.byte(v & 0xff);
    this.byte((v >>> 8) & 0xff);
    this.byte((v >>> 16) & 0xff);
    this.byte((v >>> 24) & 0xff);
    return this;
  }

  byte(value: number): this {
    this.hash = Math.imul(this.hash ^ (value & 0xff), FNV_PRIME);
    return this;
  }

  bool(value: boolean): this {
    return this.byte(value ? 1 : 0);
  }

  /**
   * Fold in a string.
   *
   * Only for stable identifiers (unit ids, race ids). Never hash a localised
   * or user-supplied string: it is not part of simulation state and will differ
   * between clients running different languages.
   */
  string(value: string): this {
    for (let i = 0; i < value.length; i++) {
      const code = value.charCodeAt(i);
      this.byte(code & 0xff);
      this.byte((code >>> 8) & 0xff);
    }
    return this;
  }

  ints(values: ArrayLike<number>): this {
    for (let i = 0; i < values.length; i++) this.int(values[i] as number);
    return this;
  }

  /** The accumulated hash, as an unsigned 32-bit integer. */
  digest(): number {
    return this.hash >>> 0;
  }

  /** Eight lowercase hex digits, for logs and desync reports. */
  digestHex(): string {
    return this.digest().toString(16).padStart(8, '0');
  }

  reset(): this {
    this.hash = FNV_OFFSET_BASIS;
    return this;
  }
}

/** One-shot hash of a string. Handy for deriving stable numeric ids. */
export function hashString(value: string): number {
  return new Hasher().string(value).digest();
}
