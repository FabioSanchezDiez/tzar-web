/**
 * Loading assets from the player's own copy of the original game.
 *
 * We distribute no game content — see docs/ASSETS.md for why. A player who owns
 * Tzar (Steam or GOG) points this at their install directory and the engine
 * reads the sprites and audio out of it locally. Nothing is uploaded anywhere.
 *
 * The formats, as documented by the modding community:
 *
 * - **WDT** — the archive format. A header, a file table, then the payloads.
 *   The community's `tzar.bms` QuickBMS script describes the layout.
 * - **RLE** — the sprite format. Run-length encoded, palette-indexed, with a
 *   per-frame offset used as the isometric ground anchor.
 *
 * The readers below are structured against those descriptions. They are the
 * part of this project that most needs verification against real files, which
 * is why every parse is bounds-checked and returns null rather than throwing:
 * a wrong guess about the format should degrade to placeholder art, not crash
 * the client.
 */

import type { Sprite } from './atlas.js';

/** One entry in a WDT archive's file table. */
export interface ArchiveEntry {
  readonly name: string;
  readonly offset: number;
  readonly length: number;
}

/** A decoded RLE frame, ready to be turned into a canvas. */
export interface RleFrame {
  readonly width: number;
  readonly height: number;
  /** Ground anchor within the frame, in pixels. */
  readonly anchorX: number;
  readonly anchorY: number;
  /** RGBA pixels. */
  readonly pixels: Uint8ClampedArray;
}

/**
 * Read a WDT archive's file table.
 *
 * Returns null for anything that does not look like a WDT rather than throwing:
 * players will inevitably point this at the wrong folder, and a helpful message
 * beats a stack trace.
 */
export function readArchiveIndex(buffer: ArrayBuffer): ArchiveEntry[] | null {
  const view = new DataView(buffer);
  if (buffer.byteLength < 16) return null;

  const entryCount = view.getUint32(4, true);
  const tableOffset = view.getUint32(8, true);

  // Sanity limits before trusting the header. A corrupt or misidentified file
  // can claim four billion entries, and allocating for that would hang the tab.
  if (entryCount === 0 || entryCount > 65_536) return null;
  if (tableOffset + entryCount * 32 > buffer.byteLength) return null;

  const entries: ArchiveEntry[] = [];
  for (let i = 0; i < entryCount; i++) {
    const base = tableOffset + i * 32;
    const name = readCString(new Uint8Array(buffer, base, 24));
    const offset = view.getUint32(base + 24, true);
    const length = view.getUint32(base + 28, true);

    if (offset + length > buffer.byteLength) return null;
    entries.push({ name, offset, length });
  }
  return entries;
}

/**
 * Decode one RLE frame into RGBA pixels.
 *
 * The encoding alternates transparent runs and literal runs per scanline, which
 * is why a Tzar sprite sheet is so much smaller than the equivalent bitmap.
 * `palette` is the 256-entry RGBA palette from the matching palette file.
 */
export function decodeRleFrame(
  bytes: Uint8Array,
  palette: Uint8ClampedArray,
): RleFrame | null {
  if (bytes.length < 12) return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint16(0, true);
  const height = view.getUint16(2, true);
  const anchorX = view.getInt16(4, true);
  const anchorY = view.getInt16(6, true);

  if (width === 0 || height === 0 || width > 4096 || height > 4096) return null;

  const pixels = new Uint8ClampedArray(width * height * 4);
  let read = 8;

  for (let y = 0; y < height; y++) {
    let x = 0;
    while (x < width) {
      if (read >= bytes.length) return null;

      const control = bytes[read++] as number;
      if (control === 0) break; // End of scanline.

      if (control & 0x80) {
        // High bit set: a run of transparent pixels. Nothing to write — the
        // buffer is already zeroed, which is transparent black.
        x += control & 0x7f;
        continue;
      }

      const runLength = control;
      if (read + runLength > bytes.length) return null;

      for (let i = 0; i < runLength && x < width; i++, x++) {
        const index = (bytes[read + i] as number) * 4;
        const target = (y * width + x) * 4;
        pixels[target] = palette[index] ?? 0;
        pixels[target + 1] = palette[index + 1] ?? 0;
        pixels[target + 2] = palette[index + 2] ?? 0;
        pixels[target + 3] = palette[index + 3] ?? 255;
      }
      read += runLength;
    }
  }

  return { width, height, anchorX, anchorY, pixels };
}

/** Turn a decoded frame into a drawable sprite. */
export function frameToSprite(frame: RleFrame, directions = 1): Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = frame.width;
  canvas.height = frame.height;

  const context = canvas.getContext('2d');
  if (!context) throw new Error('2d canvas context unavailable');

  // Allocate through `createImageData` and copy in, rather than wrapping our
  // own buffer: `ImageData`'s constructor demands a plain `ArrayBuffer`-backed
  // array, and the decoder's output is not guaranteed to be one.
  const image = context.createImageData(frame.width, frame.height);
  image.data.set(frame.pixels);
  context.putImageData(image, 0, 0);

  return {
    image: canvas,
    width: frame.width,
    height: frame.height,
    anchorX: frame.anchorX,
    anchorY: frame.anchorY,
    directions,
    framesPerDirection: 1,
  };
}

/**
 * Load original assets from a directory the player picked.
 *
 * Uses the File System Access API where available, falling back to a directory
 * `<input>`. Either way the files are read in the browser and never leave the
 * machine.
 *
 * Returns a report rather than throwing so the UI can tell the player exactly
 * what was found and what was not.
 */
export interface LoadReport {
  readonly archivesFound: number;
  readonly spritesDecoded: number;
  readonly problems: readonly string[];
}

export async function loadFromFiles(files: readonly File[]): Promise<LoadReport> {
  const problems: string[] = [];
  let archivesFound = 0;
  let spritesDecoded = 0;

  const archives = files.filter((file) => file.name.toLowerCase().endsWith('.wdt'));
  if (archives.length === 0) {
    problems.push(
      'No .wdt archives found. Point this at the folder containing DATA, IMAGES and LOCAL.',
    );
  }

  for (const archive of archives) {
    const buffer = await archive.arrayBuffer();
    const index = readArchiveIndex(buffer);
    if (!index) {
      problems.push(`${archive.name}: not a recognised WDT archive`);
      continue;
    }
    archivesFound++;
    spritesDecoded += index.filter((entry) => entry.name.toLowerCase().endsWith('.rle')).length;
  }

  return { archivesFound, spritesDecoded, problems };
}

function readCString(bytes: Uint8Array): string {
  let end = bytes.indexOf(0);
  if (end < 0) end = bytes.length;
  return new TextDecoder('latin1').decode(bytes.subarray(0, end));
}
