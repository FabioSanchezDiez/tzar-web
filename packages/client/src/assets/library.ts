/**
 * Assets extracted from the player's own copy of the game.
 *
 * `npm run extract` writes a manifest and a pile of PNGs into
 * `public/game/`; this loads them. When that folder is absent — which is the
 * default, since the repository ships no game data — every lookup misses and
 * the atlas falls back to generated placeholders. The game is playable either
 * way, so nothing here may ever be on a critical path.
 *
 * Sheets load lazily. A full extraction is tens of megabytes and a skirmish
 * touches a fraction of it, so fetching a sheet the first time something needs
 * it beats blocking the main menu on all of them.
 */

import type { Sprite } from './atlas.js';

interface ManifestSprite {
  readonly file: string;
  readonly width: number;
  readonly height: number;
  readonly directions: number;
  readonly framesPerDirection: number;
  readonly anchorX: number;
  readonly anchorY: number;
}

interface Manifest {
  readonly version: number;
  readonly sprites: Readonly<Record<string, ManifestSprite>>;
  readonly terrain: Readonly<
    Record<string, { readonly file: string; readonly variants: number; readonly frames?: number }>
  >;
  readonly sounds: Readonly<Record<string, string>>;
}

/**
 * One terrain kind's pre-cut diamonds, stacked vertically.
 *
 * Laid out variant-major: slot `variant * frames + frame`. Ground has a single
 * frame; water has several, and cycling them is what makes the sea move.
 */
export interface TerrainTiles {
  readonly image: CanvasImageSource;
  readonly variants: number;
  readonly frames: number;
  readonly width: number;
  readonly height: number;
}

const BASE = 'game/';

export class AssetLibrary {
  private manifest: Manifest | null = null;
  private readonly sheets = new Map<string, Sprite>();
  private readonly pending = new Set<string>();
  private readonly terrainTiles = new Map<number, TerrainTiles>();

  /** True once a manifest has been found and parsed. */
  get available(): boolean {
    return this.manifest !== null;
  }

  get soundFiles(): Readonly<Record<string, string>> {
    return this.manifest?.sounds ?? {};
  }

  /**
   * Look for extracted assets.
   *
   * Resolves either way: a missing manifest is the normal case for anyone who
   * has not run the extractor, not an error worth surfacing.
   */
  async load(): Promise<boolean> {
    try {
      const response = await fetch(`${BASE}manifest.json`, { cache: 'no-cache' });
      if (!response.ok) return false;

      const manifest = (await response.json()) as Manifest;
      if (typeof manifest?.version !== 'number' || !manifest.sprites) return false;
      this.manifest = manifest;
    } catch {
      return false;
    }

    await this.loadTerrain();
    return true;
  }

  /**
   * Fetch a sprite sheet, or start fetching it.
   *
   * Returns null until the image has decoded. Callers draw a placeholder in the
   * meantime rather than stalling the frame — a sheet arriving two frames late
   * is invisible; a dropped frame is not.
   */
  sprite(key: string): Sprite | null {
    const manifest = this.manifest;
    if (!manifest) return null;

    const ready = this.sheets.get(key);
    if (ready) return ready;

    const entry = manifest.sprites[key];
    if (!entry || this.pending.has(key)) return null;

    this.pending.add(key);
    const image = new Image();
    image.decoding = 'async';
    image.addEventListener('load', () => {
      this.sheets.set(key, {
        image,
        width: entry.width,
        height: entry.height,
        anchorX: entry.anchorX,
        anchorY: entry.anchorY,
        directions: entry.directions,
        framesPerDirection: entry.framesPerDirection,
      });
      this.pending.delete(key);
    });
    image.addEventListener('error', () => this.pending.delete(key));
    image.src = BASE + entry.file;
    return null;
  }

  /** Does the manifest claim this key at all? Used to pick animation states. */
  has(key: string): boolean {
    return this.manifest?.sprites[key] !== undefined;
  }

  tilesFor(terrain: number): TerrainTiles | undefined {
    return this.terrainTiles.get(terrain);
  }

  get hasTerrain(): boolean {
    return this.terrainTiles.size > 0;
  }

  private async loadTerrain(): Promise<void> {
    const terrain = this.manifest?.terrain;
    if (!terrain) return;

    // Terrain is the one thing worth waiting for: it covers the whole screen,
    // so streaming it in mid-match would be far more obvious than a late unit.
    await Promise.all(
      Object.entries(terrain).map(
        ([kind, entry]) =>
          new Promise<void>((resolve) => {
            const image = new Image();
            image.addEventListener('load', () => {
              const variants = Math.max(1, entry.variants);
              const frames = Math.max(1, entry.frames ?? 1);
              this.terrainTiles.set(Number(kind), {
                image,
                variants,
                frames,
                width: image.naturalWidth,
                height: image.naturalHeight / (variants * frames),
              });
              resolve();
            });
            image.addEventListener('error', () => resolve());
            image.src = BASE + entry.file;
          }),
      ),
    );
  }
}
