/**
 * The Tzar RLE sprite format.
 *
 *     0     "rle " (as a little-endian dword, so the bytes read back reversed)
 *     4     u32 pixel format — 8 for palettised, anything else for 16-bit
 *     8     u32 framesPerDirection
 *     16    "RLE\0"
 *     20    u16 frameWidth
 *     22    u16 rowCount          — frames x frameHeight
 *     38    palette[256] (palettised only) — R, G, B, pad
 *     ...   u32 rowOffset[rowCount], relative to itself; row data follows
 *
 * Units are palettised, which is what lets the game recolour them per player.
 * Buildings and scenery are stored as direct 16-bit X1R5G5B5 and carry no
 * palette at all, so their row table starts at 38 where the palette would have
 * been. `rowOffset[0]` always equals the table's own byte length, which is the
 * cheapest way to tell the two layouts apart with certainty.
 *
 * Every row alternates transparent runs and literal runs until `frameWidth`
 * pixels are placed, then a zero byte closes it. Storing an offset per row —
 * rather than per frame — is why a mostly-empty sprite costs two bytes a line.
 *
 * The frame count is not in the header. A sprite's companion `.DAT` holds four
 * int16 per frame after a 10-byte header — the bounding box of the pixels the
 * frame actually uses — so the DAT is the authority on how many frames there
 * are; without one, `framesPerDirection` is the count.
 *
 * The box matters for more than trimming: a unit's feet sit at the bottom of
 * it, which is the only reliable way to find the ground anchor of a frame whose
 * canvas is square and mostly empty.
 */

const PALETTE_OFFSET = 38;
const PALETTE_BYTES = 256 * 4;
const DAT_HEADER = 10;
const DAT_RECORD = 8;

/** The used pixel bounds of one frame. */
export interface Bounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface Anchor {
  readonly x: number;
  readonly y: number;
}

export interface Sprite {
  readonly width: number;
  readonly height: number;
  readonly frames: number;
  /** Facings stored in the sheet. 8 for units, 1 for buildings. */
  readonly directions: number;
  readonly framesPerDirection: number;
  readonly bounds: readonly Bounds[];
  /** Where the sprite touches the ground, in frame pixels. */
  readonly anchor: Anchor;
  /** Decode one frame into RGBA. */
  frame(index: number): Uint8Array;
}

/** Parse the per-frame bounding boxes from a companion `.DAT`. */
export function readBounds(dat: Buffer | undefined): Bounds[] {
  if (!dat || dat.length <= DAT_HEADER) return [];
  const count = Math.floor((dat.length - DAT_HEADER) / DAT_RECORD);
  const bounds: Bounds[] = [];
  for (let i = 0; i < count; i++) {
    const at = DAT_HEADER + i * DAT_RECORD;
    bounds.push({
      left: dat.readInt16LE(at),
      top: dat.readInt16LE(at + 2),
      right: dat.readInt16LE(at + 4),
      bottom: dat.readInt16LE(at + 6),
    });
  }
  return bounds;
}

export interface ReadOptions {
  /**
   * Decode as a shadow mask.
   *
   * The `_S` companions carry no pixel payload at all — their runs are pure
   * geometry, alternating "transparent" and "in shadow" — so a run consumes no
   * bytes and every covered pixel comes out the same translucent black.
   */
  readonly mask?: boolean;
}

/** How dark a shadow lands. Matches the original's weight closely enough. */
const SHADOW_ALPHA = 110;

export function readSprite(buffer: Buffer, dat?: Buffer, options?: ReadOptions): Sprite | null {
  if (buffer.length < PALETTE_OFFSET + 8 || buffer.toString('latin1', 0, 4) !== ' elr') return null;

  const palettised = buffer.readUInt32LE(4) === 8;
  const framesPerDirection = buffer.readUInt32LE(8);
  const width = buffer.readUInt16LE(20);
  const rowCount = buffer.readUInt16LE(22);
  if (width === 0 || rowCount === 0 || framesPerDirection === 0) return null;

  const table = PALETTE_OFFSET + (palettised ? PALETTE_BYTES : 0);
  if (table + 4 > buffer.length) return null;
  // Self-check: a table of `rowCount` offsets is exactly this long, and the
  // first row starts immediately after it.
  if (buffer.readUInt32LE(table) !== rowCount * 4) return null;

  const bounds = readBounds(dat);
  // Units carry a bounding box per frame, so their DAT settles the count.
  // Buildings carry something else in theirs — damage states, by the look of
  // it — and their record size does not divide cleanly, so the header's own
  // count has to take over. Divisibility into `rowCount` is what tells them
  // apart, since rows are laid out frame after frame.
  const frames = [bounds.length, framesPerDirection].find(
    (candidate) => candidate > 0 && rowCount % candidate === 0,
  );
  if (frames === undefined) return null;

  const height = rowCount / frames;
  if (height <= 0) return null;

  const palette = new Uint8Array(256 * 3);
  if (palettised) {
    for (let i = 0; i < 256; i++) {
      palette[i * 3] = buffer[PALETTE_OFFSET + i * 4] as number;
      palette[i * 3 + 1] = buffer[PALETTE_OFFSET + i * 4 + 1] as number;
      palette[i * 3 + 2] = buffer[PALETTE_OFFSET + i * 4 + 2] as number;
    }
  }
  const mask = options?.mask === true;
  const pixelBytes = mask ? 0 : palettised ? 1 : 2;

  const frame = (index: number): Uint8Array => {
    const out = new Uint8Array(width * height * 4);
    if (index < 0 || index >= frames) return out;

    for (let y = 0; y < height; y++) {
      const row = index * height + y;
      let p = table + buffer.readUInt32LE(table + row * 4);
      let x = 0;
      while (x < width && p < buffer.length) {
        x += buffer[p++] as number;
        if (x >= width) break;

        const run = buffer[p++];
        if (run === undefined) break;
        for (let i = 0; i < run && x < width; i++, x++) {
          const target = (y * width + x) * 4;
          if (mask) {
            out[target + 3] = SHADOW_ALPHA;
            continue;
          }
          if (palettised) {
            const colour = (buffer[p + i] as number) * 3;
            out[target] = palette[colour] as number;
            out[target + 1] = palette[colour + 1] as number;
            out[target + 2] = palette[colour + 2] as number;
          } else {
            const value = buffer.readUInt16LE(p + i * 2);
            // X1R5G5B5, with the high bits echoed into the low ones so the
            // top of the range reaches a true 255.
            const r = (value >> 10) & 31;
            const g = (value >> 5) & 31;
            const b = value & 31;
            out[target] = (r << 3) | (r >> 2);
            out[target + 1] = (g << 3) | (g >> 2);
            out[target + 2] = (b << 3) | (b >> 2);
          }
          out[target + 3] = 255;
        }
        p += run * pixelBytes;
      }
    }
    return out;
  };

  return {
    width,
    height,
    frames,
    framesPerDirection,
    directions: Math.max(1, Math.round(frames / framesPerDirection)),
    bounds,
    anchor: groundAnchor(width, height, bounds.length === frames ? bounds : []),
    frame,
  };
}

/**
 * Where the sprite meets the tile it stands on.
 *
 * The median of the frames' lower edges rather than the maximum: a death
 * animation ends with the body sprawled across the whole frame, and letting
 * that one pose decide the anchor would sink every other frame into the ground.
 */
function groundAnchor(width: number, height: number, bounds: readonly Bounds[]): Anchor {
  const fallback = { x: Math.floor(width / 2), y: height };
  if (bounds.length === 0) return fallback;

  const bottoms = bounds.map((b) => b.bottom).sort((a, b) => a - b);
  const centres = bounds.map((b) => (b.left + b.right) / 2).sort((a, b) => a - b);
  const middle = bottoms.length >> 1;

  const x = Math.round(centres[middle] as number);
  const y = Math.round(bottoms[middle] as number);

  // Not every DAT is a bounding-box table — buildings put something else in
  // theirs — so an anchor outside the frame means the table was misread, and
  // the geometric centre is a better guess than a wrong number.
  if (x < 0 || x > width || y < 0 || y > height) return fallback;
  return { x, y };
}
