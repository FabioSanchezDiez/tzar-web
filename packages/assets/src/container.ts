/**
 * The Tzar WDT archive format.
 *
 * A WDT is an HMMSYS PackFile, usually squeezed through a block-wise LZSS. The
 * layout below was recovered by reading the files themselves; it is documented
 * here because nothing else in this repository can be checked against a spec.
 *
 * Container:
 *
 *     "LZSS" | u32 rawSize | u32 blockSize (0x8000) | u16 flags
 *            | u32 blockOffset[ceil(rawSize / blockSize)]
 *
 * Every block inflates independently, which is what makes the format seekable:
 * the game can pull one sprite out of a 60 MB archive without touching the rest.
 * `sounds.wdt` skips the compression entirely and stores the PackFile raw.
 *
 * Each block is an MSB-first bitstream over a 4096-byte ring buffer primed at
 * `r = N - 18`. A 1 bit introduces an 8-bit literal; a 0 bit introduces a 12-bit
 * ring position *relative to the write cursor*, then a 4-bit length biased by 2.
 * The relative position is the detail that distinguishes this from the textbook
 * Okumura encoder, and getting it wrong produces output that looks almost right.
 *
 * PackFile:
 *
 *     "HMMSYS PackFile\n" 0x1a | padding to 0x20
 *     u32 fileCount | u32 directoryEnd
 *     entry[fileCount]: u8 nameLength | u8 sharedPrefix
 *                     | char[nameLength - sharedPrefix] | u32 offset | u32 size
 *
 * Names are prefix-compressed against the previous entry, so the directory is
 * sorted and a whole folder costs barely more than one path.
 */

import { readFileSync } from 'node:fs';

const RING = 4096;
const RING_START = RING - 18;
const LENGTH_BIAS = 2;
const DIRECTORY_START = 0x28;

export interface ArchiveEntry {
  readonly name: string;
  readonly offset: number;
  readonly size: number;
}

export interface Archive {
  /** The fully decompressed PackFile. */
  readonly raw: Buffer;
  readonly files: readonly ArchiveEntry[];
  read(entry: ArchiveEntry): Buffer;
  find(name: string): ArchiveEntry | undefined;
}

/** Inflate one LZSS block. `outLength` is known from the container header. */
export function inflateBlock(source: Buffer, outLength: number): Buffer {
  const out = Buffer.alloc(outLength);
  const window = Buffer.alloc(RING);
  let cursor = RING_START;
  let byte = 0;
  let bit = 0;
  let written = 0;

  const readBit = (): number => {
    if (byte >= source.length) return -1;
    const value = ((source[byte] as number) >> (7 - bit)) & 1;
    if (++bit === 8) {
      bit = 0;
      byte++;
    }
    return value;
  };
  const readField = (width: number): number => {
    let value = 0;
    for (let i = 0; i < width; i++) {
      const b = readBit();
      if (b < 0) return -1;
      value = (value << 1) | b;
    }
    return value;
  };

  while (written < outLength) {
    const flag = readBit();
    if (flag < 0) break;

    if (flag === 1) {
      const literal = readField(8);
      if (literal < 0) break;
      out[written++] = literal;
      window[cursor] = literal;
      cursor = (cursor + 1) & (RING - 1);
      continue;
    }

    const offset = readField(12);
    const length = readField(4);
    if (offset < 0 || length < 0) break;

    const base = (cursor + offset) & (RING - 1);
    for (let i = 0, n = length + LENGTH_BIAS; i < n && written < outLength; i++) {
      // Reading a cell this same loop is about to write is legal and common:
      // that is how a run longer than its own source distance is encoded.
      const value = window[(base + i) & (RING - 1)] as number;
      out[written++] = value;
      window[cursor] = value;
      cursor = (cursor + 1) & (RING - 1);
    }
  }
  return out;
}

/** Decompress a whole WDT, or pass it through if it is stored raw. */
export function decompress(buffer: Buffer): Buffer {
  if (buffer.toString('latin1', 0, 4) !== 'LZSS') return buffer;

  const rawSize = buffer.readUInt32LE(4);
  const blockSize = buffer.readUInt32LE(8);
  const blocks = Math.ceil(rawSize / blockSize);

  const out = Buffer.alloc(rawSize);
  for (let i = 0; i < blocks; i++) {
    const from = buffer.readUInt32LE(14 + i * 4);
    const to = i + 1 < blocks ? buffer.readUInt32LE(14 + (i + 1) * 4) : buffer.length;
    const want = Math.min(blockSize, rawSize - i * blockSize);
    inflateBlock(buffer.subarray(from, to), want).copy(out, i * blockSize);
  }
  return out;
}

/** Read a PackFile directory out of decompressed bytes. */
export function readDirectory(raw: Buffer): ArchiveEntry[] {
  if (raw.toString('latin1', 0, 15) !== 'HMMSYS PackFile') {
    throw new Error('not an HMMSYS PackFile — is this really a Tzar archive?');
  }

  const count = raw.readUInt32LE(0x20);
  const files: ArchiveEntry[] = [];
  let p = DIRECTORY_START;
  let previous = '';

  for (let i = 0; i < count; i++) {
    const total = raw[p] as number;
    const shared = raw[p + 1] as number;
    const name = previous.slice(0, shared) + raw.toString('latin1', p + 2, p + 2 + (total - shared));
    p += 2 + (total - shared);

    files.push({ name, offset: raw.readUInt32LE(p), size: raw.readUInt32LE(p + 4) });
    p += 8;
    previous = name;
  }
  return files;
}

export function openArchive(path: string): Archive {
  const raw = decompress(readFileSync(path));
  const files = readDirectory(raw);
  const index = new Map(files.map((file) => [file.name.toUpperCase(), file]));

  return {
    raw,
    files,
    read: (entry) => raw.subarray(entry.offset, entry.offset + entry.size),
    find: (name) => index.get(name.toUpperCase()),
  };
}
