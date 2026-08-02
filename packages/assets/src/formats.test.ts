/**
 * Tests for the archive readers.
 *
 * They build their inputs by hand rather than reading a real installation: the
 * game's own files are not in this repository and never will be, so anything
 * that needed them would be a test nobody but the author could run.
 *
 * Hand-built fixtures still pin down the parts that were guessed — the ring
 * geometry, the directory's prefix compression, the 16-bit pixel unpacking —
 * which is exactly where a regression would hide.
 */

import { describe, expect, it } from 'vitest';
import { inflateBlock, readDirectory } from './container.js';
import { readBitmap } from './bmp.js';
import { readSprite, readBounds } from './rle.js';

/** Emit an all-literals LZSS block: a 1 bit then eight bits, per byte. */
function literalStream(bytes: readonly number[]): Buffer {
  const bits: number[] = [];
  for (const byte of bytes) {
    bits.push(1);
    for (let i = 7; i >= 0; i--) bits.push((byte >> i) & 1);
  }
  while (bits.length % 8 !== 0) bits.push(0);

  const out = Buffer.alloc(bits.length / 8);
  bits.forEach((bit, index) => {
    if (bit) out[index >> 3] = (out[index >> 3] as number) | (0x80 >> (index & 7));
  });
  return out;
}

describe('inflateBlock', () => {
  it('decodes a stream of literals', () => {
    const payload = [0x48, 0x4d, 0x4d, 0x53, 0x00, 0xff];
    const out = inflateBlock(literalStream(payload), payload.length);
    expect([...out]).toEqual(payload);
  });

  it('stops at the requested length rather than running off the end', () => {
    const out = inflateBlock(literalStream([1, 2, 3, 4, 5]), 3);
    expect([...out]).toEqual([1, 2, 3]);
  });

  it('resolves a back-reference against the write cursor', () => {
    // One literal, then a match: flag 0, a 12-bit offset of 4095 — one cell
    // behind the cursor — and a 4-bit length of 0, which biases to two.
    const bits: number[] = [];
    bits.push(1);
    for (let i = 7; i >= 0; i--) bits.push((0x41 >> i) & 1);
    bits.push(0);
    for (let i = 11; i >= 0; i--) bits.push((4095 >> i) & 1);
    for (let i = 3; i >= 0; i--) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    const source = Buffer.alloc(bits.length / 8);
    bits.forEach((bit, index) => {
      if (bit) source[index >> 3] = (source[index >> 3] as number) | (0x80 >> (index & 7));
    });

    // 'A', then that same 'A' repeated twice by the match.
    expect([...inflateBlock(source, 3)]).toEqual([0x41, 0x41, 0x41]);
  });
});

describe('readDirectory', () => {
  it('rebuilds prefix-compressed names', () => {
    const names: [string, number][] = [
      ['DATA\\AI\\AI.INI', 0],
      ['DATA\\AI\\A_MAGIC.AI', 8],
      ['DATA\\AI\\A_TRADE.AI', 10],
    ];

    const parts: Buffer[] = [];
    const header = Buffer.alloc(0x28);
    header.write('HMMSYS PackFile\n', 0, 'latin1');
    header[0x10] = 0x1a;
    header.writeUInt32LE(names.length, 0x20);
    parts.push(header);

    for (const [name, shared] of names) {
      const suffix = name.slice(shared);
      const entry = Buffer.alloc(2 + suffix.length + 8);
      entry[0] = name.length;
      entry[1] = shared;
      entry.write(suffix, 2, 'latin1');
      entry.writeUInt32LE(1000, 2 + suffix.length);
      entry.writeUInt32LE(42, 2 + suffix.length + 4);
      parts.push(entry);
    }

    const files = readDirectory(Buffer.concat(parts));
    expect(files.map((file) => file.name)).toEqual(names.map(([name]) => name));
    expect(files[0]).toMatchObject({ offset: 1000, size: 42 });
  });

  it('rejects anything that is not a PackFile', () => {
    expect(() => readDirectory(Buffer.alloc(64))).toThrow(/PackFile/);
  });
});

describe('readBitmap', () => {
  it('unpacks 16-bit pixels and flips bottom-up rows', () => {
    const width = 2;
    const height = 2;
    const stride = (width * 2 + 3) & ~3;
    const buffer = Buffer.alloc(54 + stride * height);
    buffer.write('BM', 0, 'latin1');
    buffer.writeUInt32LE(54, 10);
    buffer.writeInt32LE(width, 18);
    buffer.writeInt32LE(height, 22); // positive: stored bottom-up
    buffer.writeUInt16LE(16, 28);

    // Bottom row first in the file, so this is the *last* row of the image.
    buffer.writeUInt16LE(0x7c00, 54); // red
    buffer.writeUInt16LE(0x03e0, 56); // green
    buffer.writeUInt16LE(0x001f, 54 + stride); // blue
    buffer.writeUInt16LE(0x7fff, 56 + stride); // white

    const bitmap = readBitmap(buffer);
    expect(bitmap).not.toBeNull();
    expect([...(bitmap as { pixels: Uint8Array }).pixels.slice(0, 8)]).toEqual([
      0, 0, 255, 255, 255, 255, 255, 255,
    ]);
  });

  it('refuses depths it cannot read', () => {
    const buffer = Buffer.alloc(64);
    buffer.write('BM', 0, 'latin1');
    buffer.writeInt32LE(4, 18);
    buffer.writeInt32LE(4, 22);
    buffer.writeUInt16LE(24, 28);
    expect(readBitmap(buffer)).toBeNull();
  });
});

describe('readBounds', () => {
  it('reads four int16 per frame after the header', () => {
    const dat = Buffer.alloc(10 + 8 * 2);
    dat.writeInt16LE(21, 10);
    dat.writeInt16LE(14, 12);
    dat.writeInt16LE(42, 14);
    dat.writeInt16LE(55, 16);
    expect(readBounds(dat)).toHaveLength(2);
    expect(readBounds(dat)[0]).toEqual({ left: 21, top: 14, right: 42, bottom: 55 });
  });

  it('treats a missing table as no frames', () => {
    expect(readBounds(undefined)).toEqual([]);
  });
});

describe('readSprite', () => {
  /** A one-frame, 4x2 palettised sprite with a run of two pixels per row. */
  function buildSprite(): Buffer {
    const table = 38 + 256 * 4;
    const rows = 2;
    const rowBytes = 4; // skip, run, two indices
    const buffer = Buffer.alloc(table + rows * 4 + rows * rowBytes);

    buffer.write(' elr', 0, 'latin1');
    buffer.writeUInt32LE(8, 4); // palettised
    buffer.writeUInt32LE(1, 8); // one frame per direction
    buffer.write('RLE\0', 16, 'latin1');
    buffer.writeUInt16LE(4, 20); // width
    buffer.writeUInt16LE(rows, 22);

    // Palette index 1 is red, index 2 green.
    buffer[38 + 4] = 255;
    buffer[38 + 8 + 1] = 255;

    for (let row = 0; row < rows; row++) {
      buffer.writeUInt32LE(rows * 4 + row * rowBytes, table + row * 4);
      const at = table + rows * 4 + row * rowBytes;
      buffer[at] = 1; // one transparent pixel
      buffer[at + 1] = 2; // then two literals
      buffer[at + 2] = 1;
      buffer[at + 3] = 2;
    }
    return buffer;
  }

  it('decodes runs, transparency and the palette', () => {
    const sprite = readSprite(buildSprite());
    expect(sprite).not.toBeNull();

    const decoded = sprite as NonNullable<typeof sprite>;
    expect(decoded).toMatchObject({ width: 4, height: 2, frames: 1, directions: 1 });

    const pixels = decoded.frame(0);
    expect([...pixels.slice(0, 4)]).toEqual([0, 0, 0, 0]); // skipped
    expect([...pixels.slice(4, 8)]).toEqual([255, 0, 0, 255]); // index 1
    expect([...pixels.slice(8, 12)]).toEqual([0, 255, 0, 255]); // index 2
    expect([...pixels.slice(12, 16)]).toEqual([0, 0, 0, 0]); // past the run
  });

  it('rejects a sprite whose row table does not describe itself', () => {
    const buffer = buildSprite();
    buffer.writeUInt32LE(999, 38 + 256 * 4);
    expect(readSprite(buffer)).toBeNull();
  });

  it('rejects anything without the tag', () => {
    expect(readSprite(Buffer.alloc(2048))).toBeNull();
  });
});
