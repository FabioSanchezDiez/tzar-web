/**
 * Turn a Tzar installation into web-ready assets.
 *
 *     npm run extract -- "/path/to/Tzar"
 *
 * Reads the player's own archives and writes PNG sheets, terrain tiles, sounds
 * and a manifest into `packages/client/public/game/`, which is gitignored. No
 * original data ever enters the repository; see docs/ASSETS.md.
 *
 * Everything is best-effort. A missing sprite is reported and skipped rather
 * than aborting the run, because a partial extraction still gives a playable
 * game — the atlas falls back to placeholder art for anything absent.
 */

import { mkdirSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openArchive, type Archive } from './container.js';
import { readSprite, type Sprite } from './rle.js';
import { readBitmap } from './bmp.js';
import { encodePng } from './png.js';
import { BUILDINGS, UNITS, RESOURCES, TERRAIN_TILES, TREES } from './mapping.js';

const TILE_WIDTH = 64;
const TILE_HEIGHT = 32;
const TERRAIN_VARIANTS = 8;

interface SpriteEntry {
  file: string;
  width: number;
  height: number;
  directions: number;
  framesPerDirection: number;
  anchorX: number;
  anchorY: number;
}

interface Manifest {
  version: number;
  generatedFrom: string;
  sprites: Record<string, SpriteEntry>;
  terrain: Record<string, { file: string; variants: number; frames: number }>;
  sounds: Record<string, string>;
}

function main(): void {
  const gameDir = process.argv[2];
  if (!gameDir) {
    console.error('usage: npm run extract -- "<path to your Tzar installation>"');
    process.exit(2);
  }

  const packs = findPacks(gameDir);
  // Anchored to this file rather than the working directory: the script is run
  // through npm workspaces, so cwd depends on where it was invoked from.
  const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  const outDir = join(repoRoot, 'packages/client/public/game');
  mkdirSync(join(outDir, 'sprites'), { recursive: true });
  mkdirSync(join(outDir, 'terrain'), { recursive: true });
  mkdirSync(join(outDir, 'sounds'), { recursive: true });

  const manifest: Manifest = {
    version: 1,
    generatedFrom: 'local installation',
    sprites: {},
    terrain: {},
    sounds: {},
  };
  const problems: string[] = [];

  console.log('reading archives…');
  const images = openArchive(join(packs, 'images.wdt'));
  const terrains = openArchive(join(packs, 'terrains.wdt'));
  const sounds = openArchive(join(packs, 'sounds.wdt'));

  extractUnits(images, outDir, manifest, problems);
  extractBuildings(images, outDir, manifest, problems);
  extractResources(images, terrains, outDir, manifest, problems);
  extractTerrain(terrains, outDir, manifest, problems);
  extractSounds(sounds, outDir, manifest, problems);

  writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

  console.log(
    `\ndone: ${Object.keys(manifest.sprites).length} sprite sheets, ` +
      `${Object.keys(manifest.terrain).length} terrains, ` +
      `${Object.keys(manifest.sounds).length} sounds`,
  );
  if (problems.length > 0) {
    console.log(`\n${problems.length} thing(s) could not be extracted:`);
    for (const problem of problems.slice(0, 20)) console.log('  ' + problem);
  }
}

/** Locate the `Packs` folder, accepting either it or the install root. */
function findPacks(gameDir: string): string {
  const candidates = [gameDir, join(gameDir, 'Packs'), join(gameDir, 'packs')];
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    const names = readdirSync(candidate).map((n) => n.toLowerCase());
    if (names.includes('images.wdt')) return candidate;
  }
  throw new Error(`no images.wdt under ${gameDir} — point this at your Tzar folder`);
}

// --- Sprites -----------------------------------------------------------------

/** Load an RLE and its companion bounds table by archive base name. */
function loadSprite(
  archive: Archive,
  folder: string,
  base: string,
  mask = false,
): Sprite | null {
  const entry = archive.find(`${folder}\\${base}.RLE`);
  if (!entry) return null;
  const dat = archive.find(`${folder}\\${base}.DAT`);
  return readSprite(archive.read(entry), dat ? archive.read(dat) : undefined, { mask });
}

/**
 * Pack a sprite into one PNG laid out as directions down, frames across.
 *
 * A sprite with several "directions" but a single frame each is not really
 * directional — it is a building with a few variants, like the three houses
 * that share one definition. Those are transposed into frames so the renderer
 * has one concept to pick from instead of two.
 */
function packSheet(sprite: Sprite, path: string): SpriteEntry {
  const variantsOnly = sprite.framesPerDirection === 1 && sprite.directions > 1;
  const directions = variantsOnly ? 1 : sprite.directions;
  const perDirection = variantsOnly ? sprite.directions : sprite.framesPerDirection;

  const width = sprite.width * perDirection;
  const height = sprite.height * directions;
  const sheet = new Uint8Array(width * height * 4);

  for (let d = 0; d < directions; d++) {
    for (let f = 0; f < perDirection; f++) {
      const index = d * perDirection + f;
      if (index >= sprite.frames) continue;
      const pixels = sprite.frame(index);
      for (let y = 0; y < sprite.height; y++) {
        const from = y * sprite.width * 4;
        const to = ((d * sprite.height + y) * width + f * sprite.width) * 4;
        sheet.set(pixels.subarray(from, from + sprite.width * 4), to);
      }
    }
  }

  writeFileSync(path, encodePng(width, height, sheet));

  return {
    file: '',
    width: sprite.width,
    height: sprite.height,
    directions,
    framesPerDirection: perDirection,
    anchorX: sprite.anchor.x,
    anchorY: sprite.anchor.y,
  };
}

function safeName(key: string): string {
  return key.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
}

function extractUnits(
  images: Archive,
  outDir: string,
  manifest: Manifest,
  problems: string[],
): void {
  console.log('units…');
  for (const [race, units] of Object.entries(UNITS)) {
    for (const [unitId, states] of Object.entries(units)) {
      for (const [state, candidates] of Object.entries(states)) {
        let sprite: Sprite | null = null;
        for (const candidate of candidates as readonly string[]) {
          sprite = loadSprite(images, 'IMAGES\\UNIT', candidate);
          if (sprite) break;
        }
        if (!sprite) {
          if (state === 'walk') problems.push(`unit ${race}/${unitId}: no sprite found`);
          continue;
        }

        const key = `${race}/${unitId}|${state}`;
        const file = `sprites/${safeName(key)}.png`;
        const entry = packSheet(sprite, join(outDir, file));
        entry.file = file;
        manifest.sprites[key] = entry;
      }
    }
  }
}

function extractBuildings(
  images: Archive,
  outDir: string,
  manifest: Manifest,
  problems: string[],
): void {
  console.log('buildings…');
  for (const [race, buildings] of Object.entries(BUILDINGS)) {
    for (const [buildingId, base] of Object.entries(buildings)) {
      const sprite = loadSprite(images, 'IMAGES\\BUILDING', base);
      if (!sprite) {
        problems.push(`building ${race}/${buildingId}: "${base}" not in archive`);
        continue;
      }
      const key = `${race}/${buildingId}`;
      const file = `sprites/${safeName(key)}.png`;
      const entry = packSheet(sprite, join(outDir, file));
      entry.file = file;
      manifest.sprites[key] = entry;

      // The `_S` companion is what plants a building on the ground rather than
      // leaving it looking pasted on. Not every building has one.
      const shadow = loadSprite(images, 'IMAGES\\BUILDING', `${base}_S`, true);
      if (!shadow) continue;

      const shadowKey = `${key}|shadow`;
      const shadowFile = `sprites/${safeName(shadowKey)}.png`;
      const shadowEntry = packSheet(shadow, join(outDir, shadowFile));
      shadowEntry.file = shadowFile;
      // A shadow shares its building's anchor, or it would sit somewhere else
      // entirely: its own bounds describe a puddle, not a footprint.
      manifest.sprites[shadowKey] = { ...shadowEntry, anchorX: entry.anchorX, anchorY: entry.anchorY };
    }
  }
}

function extractResources(
  images: Archive,
  terrains: Archive,
  outDir: string,
  manifest: Manifest,
  problems: string[],
): void {
  console.log('resource nodes…');
  for (const [key, path] of Object.entries(RESOURCES)) {
    const entry = images.find(`${path}.RLE`);
    if (!entry) {
      problems.push(`resource ${key}: "${path}" not in archive`);
      continue;
    }
    const datEntry = images.find(`${path}.DAT`);
    const sprite = readSprite(images.read(entry), datEntry ? images.read(datEntry) : undefined);
    if (!sprite) {
      problems.push(`resource ${key}: not a readable sprite`);
      continue;
    }
    const file = `sprites/${safeName(key)}.png`;
    const packed = packSheet(sprite, join(outDir, file));
    packed.file = file;
    manifest.sprites[`common/${key}`] = packed;
  }

  extractTrees(terrains, outDir, manifest, problems);
}

/**
 * Cut whole trees out of the terrain archive's strip bitmap.
 *
 * The strip is 16-bit with no alpha, so transparency is a colour key. The
 * top-left pixel is outside every tree, which makes it the key by construction
 * — safer than assuming a particular shade of black.
 */
function extractTrees(
  terrains: Archive,
  outDir: string,
  manifest: Manifest,
  problems: string[],
): void {
  const entry = terrains.find(TREES.file);
  const bitmap = entry ? readBitmap(terrains.read(entry)) : null;
  if (!bitmap) {
    problems.push(`resource forest: ${TREES.file} not readable`);
    return;
  }

  const key0 = bitmap.pixels[0] as number;
  const key1 = bitmap.pixels[1] as number;
  const key2 = bitmap.pixels[2] as number;

  const width = TREES.cellWidth * TREES.variants;
  const sheet = new Uint8Array(width * TREES.cellHeight * 4);

  for (let variant = 0; variant < TREES.variants; variant++) {
    const originX = (TREES.firstWholeTree + variant) * TREES.cellWidth;
    if (originX + TREES.cellWidth > bitmap.width) break;

    for (let y = 0; y < TREES.cellHeight; y++) {
      for (let x = 0; x < TREES.cellWidth; x++) {
        const source = (y * bitmap.width + originX + x) * 4;
        const r = bitmap.pixels[source] as number;
        const g = bitmap.pixels[source + 1] as number;
        const b = bitmap.pixels[source + 2] as number;
        if (r === key0 && g === key1 && b === key2) continue;

        const target = (y * width + variant * TREES.cellWidth + x) * 4;
        sheet[target] = r;
        sheet[target + 1] = g;
        sheet[target + 2] = b;
        sheet[target + 3] = 255;
      }
    }
  }

  const file = 'sprites/common-resource-forest.png';
  writeFileSync(join(outDir, file), encodePng(width, TREES.cellHeight, sheet));
  manifest.sprites['common/resource/forest'] = {
    file,
    width: TREES.cellWidth,
    height: TREES.cellHeight,
    directions: 1,
    framesPerDirection: TREES.variants,
    anchorX: Math.floor(TREES.cellWidth / 2),
    anchorY: TREES.cellHeight - 6,
  };
}

// --- Terrain -----------------------------------------------------------------

/**
 * Bake diamond tiles from a terrain sheet.
 *
 * Tzar stores ground as square 32x32 cells and projects them at draw time. This
 * engine draws pre-shaped 64x32 diamonds instead, so the texture is sampled,
 * stretched to tile size and masked to the diamond here, once, rather than every
 * frame in the browser. Several variants are baked so a field of grass does not
 * visibly repeat.
 */
function extractTerrain(
  terrains: Archive,
  outDir: string,
  manifest: Manifest,
  problems: string[],
): void {
  console.log('terrain…');
  for (const { kind, file } of TERRAIN_TILES) {
    const entry = terrains.find(`IMAGES\\TERRAIN\\GRASS\\${file}.BMP`);
    if (!entry) {
      problems.push(`terrain ${kind}: ${file}.BMP not in archive`);
      continue;
    }
    const bitmap = readBitmap(terrains.read(entry));
    if (!bitmap) {
      problems.push(`terrain ${kind}: ${file}.BMP is not a 16-bit bitmap`);
      continue;
    }

    // A sheet several times taller than it is wide is an animation: the sea is
    // five stacked frames, which is what `WATERFPS` in Tzar.ini cycles through.
    const frames =
      bitmap.height > bitmap.width && bitmap.height % bitmap.width === 0
        ? bitmap.height / bitmap.width
        : 1;
    const bandHeight = Math.floor(bitmap.height / frames);

    // Ground gets several variants so a field does not visibly repeat. Water
    // gets one: the sea sheet has large-scale structure, and cutting unrelated
    // patches out of it turns an open lake into a chequerboard. Its animation
    // supplies all the variety it needs.
    const variantCount = frames > 1 ? 1 : TERRAIN_VARIANTS;
    const tiles = variantCount * frames;
    const height = TILE_HEIGHT * tiles;
    const strip = new Uint8Array(TILE_WIDTH * height * 4);

    for (let variant = 0; variant < variantCount; variant++) {
      // Walk diagonally through the source so variants do not share rows or
      // columns, which is what makes the repeat hard to spot.
      const originX = (variant * 137) % Math.max(1, bitmap.width - TILE_WIDTH);
      const originY = (variant * 211) % Math.max(1, bandHeight - TILE_HEIGHT);

      for (let frame = 0; frame < frames; frame++) {
        // Every frame samples the same spot within its own band, so an animated
        // tile ripples in place instead of sliding across the water.
        const bandTop = frame * bandHeight;
        const slot = variant * frames + frame;

        for (let y = 0; y < TILE_HEIGHT; y++) {
          for (let x = 0; x < TILE_WIDTH; x++) {
            // Inside the diamond when the Manhattan distance from the centre,
            // normalised per axis, is within one.
            const inside =
              Math.abs(x - TILE_WIDTH / 2) / (TILE_WIDTH / 2) +
                Math.abs(y - TILE_HEIGHT / 2) / (TILE_HEIGHT / 2) <=
              1.001;
            if (!inside) continue;

            const sy = bandTop + ((originY + y) % bandHeight);
            const source = sy * bitmap.width + ((originX + x) % bitmap.width);
            const target = ((slot * TILE_HEIGHT + y) * TILE_WIDTH + x) * 4;
            strip[target] = bitmap.pixels[source * 4] as number;
            strip[target + 1] = bitmap.pixels[source * 4 + 1] as number;
            strip[target + 2] = bitmap.pixels[source * 4 + 2] as number;
            strip[target + 3] = 255;
          }
        }
      }
    }

    const out = `terrain/${kind}.png`;
    writeFileSync(join(outDir, out), encodePng(TILE_WIDTH, height, strip));
    manifest.terrain[String(kind)] = { file: out, variants: variantCount, frames };
  }
}

// --- Sound -------------------------------------------------------------------

/**
 * Which original clip plays for each of the engine's audio cues.
 *
 * The keys are the engine's `SoundId`s, not Tzar's own naming: the engine has
 * to work with no audio at all, so its cue list is the fixed side of this.
 */
const SOUND_CUES: Readonly<Record<string, readonly string[]>> = {
  'unit-trained': ['SOUND\\NOTIFY\\UNITDONE.WAV'],
  'unit-died': ['SOUND\\DIE\\H DIE 1.WAV', 'SOUND\\DIE\\DIE1.WAV'],
  'hero-named': ['SOUND\\NOTIFY\\UPGRDONE.WAV'],
  attack: ['SOUND\\ATTACKS\\H SWORD 1.WAV'],
  projectile: ['SOUND\\ATTACKS\\ARROW 1.WAV'],
  'building-placed': ['SOUND\\WORK\\HIT 1.WAV'],
  'building-complete': ['SOUND\\NOTIFY\\BLDGDONE.WAV'],
  'building-destroyed': ['SOUND\\EFFECTS\\DESTROY BUILDING.WAV'],
  'research-complete': ['SOUND\\NOTIFY\\TECHDONE.WAV'],
  'resource-delivered': ['SOUND\\WORK\\CHOP 1.WAV'],
  spell: ['SOUND\\EFFECTS\\LIGHTING.WAV'],
  rejected: ['SOUND\\NOTIFY\\CHAT.WAV'],
  defeat: ['SOUND\\EFFECTS\\DESTROY MINE.WAV'],
};

function extractSounds(
  sounds: Archive,
  outDir: string,
  manifest: Manifest,
  problems: string[],
): void {
  console.log('sounds…');
  for (const [cue, candidates] of Object.entries(SOUND_CUES)) {
    let written = false;
    for (const candidate of candidates) {
      const entry = sounds.find(candidate);
      if (!entry) continue;
      const file = `sounds/${safeName(cue)}.wav`;
      writeFileSync(join(outDir, file), sounds.read(entry));
      manifest.sounds[cue] = file;
      written = true;
      break;
    }
    if (!written) problems.push(`sound ${cue}: no candidate clip found`);
  }
}

main();
