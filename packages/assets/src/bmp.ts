/**
 * Just enough Windows BMP to read Tzar's terrain and animation sheets.
 *
 * Everything in the game archives is 16-bit BI_RGB, which means X1R5G5B5 — five
 * bits a channel and a wasted top bit. Rows are stored bottom-up unless the
 * height is negative.
 */

export interface Bitmap {
  readonly width: number;
  readonly height: number;
  /** RGBA, top-down. */
  readonly pixels: Uint8Array;
}

export function readBitmap(buffer: Buffer): Bitmap | null {
  if (buffer.length < 54 || buffer.toString('latin1', 0, 2) !== 'BM') return null;

  const dataOffset = buffer.readUInt32LE(10);
  const width = buffer.readInt32LE(18);
  const rawHeight = buffer.readInt32LE(22);
  const bitsPerPixel = buffer.readUInt16LE(28);
  const height = Math.abs(rawHeight);
  const bottomUp = rawHeight > 0;

  if (width <= 0 || height <= 0 || bitsPerPixel !== 16) return null;

  // BMP scanlines are padded to a four-byte boundary; at 16bpp that only bites
  // on odd widths, but the terrain sheets are not the only thing this reads.
  const stride = ((width * 2 + 3) & ~3) >>> 0;
  const pixels = new Uint8Array(width * height * 4);

  for (let y = 0; y < height; y++) {
    const source = dataOffset + (bottomUp ? height - 1 - y : y) * stride;
    for (let x = 0; x < width; x++) {
      const value = buffer.readUInt16LE(source + x * 2);
      const target = (y * width + x) * 4;
      // Replicate the high bits into the low ones so white stays white rather
      // than landing on 248.
      const r = (value >> 10) & 31;
      const g = (value >> 5) & 31;
      const b = value & 31;
      pixels[target] = (r << 3) | (r >> 2);
      pixels[target + 1] = (g << 3) | (g >> 2);
      pixels[target + 2] = (b << 3) | (b >> 2);
      pixels[target + 3] = 255;
    }
  }
  return { width, height, pixels };
}
