/**
 * Readers for Tzar's own data files.
 *
 * Node-only, and deliberately not a dependency of the client bundle: this is
 * tooling that runs once against a player's installation, not something that
 * ships to the browser.
 */

export { openArchive, decompress, readDirectory, inflateBlock } from './container.js';
export type { Archive, ArchiveEntry } from './container.js';
export { readSprite, readBounds } from './rle.js';
export type { Sprite, Anchor, Bounds } from './rle.js';
export { readBitmap } from './bmp.js';
export type { Bitmap } from './bmp.js';
export { encodePng } from './png.js';
export { RACE_PREFIX, BUILDINGS, UNITS, RESOURCES, TERRAIN_TILES } from './mapping.js';
