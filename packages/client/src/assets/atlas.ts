/**
 * The sprite atlas.
 *
 * Resolves a definition's sprite key to something drawable, trying the owning
 * race's namespace before the shared fallback. That is what lets one `barracks`
 * definition serve all three races with three different buildings on screen.
 *
 * When the player has supplied original game data, sprites come from there.
 * When they have not — which is the default, since we ship no assets — the
 * placeholder generator stands in. The game is fully playable either way, and
 * developing against placeholders means nobody needs a copy of a twenty-five
 * year old game to contribute.
 */

import type { ContentRegistry, RaceId } from '@tzar/content';
import { buildPlaceholder, type PlaceholderKind } from './placeholders.js';

export interface Sprite {
  readonly image: CanvasImageSource;
  readonly width: number;
  readonly height: number;
  /**
   * Pixel offset from the sprite's top-left to its ground anchor.
   *
   * Isometric sprites are drawn from the point where the unit's feet touch the
   * tile, not from the image corner — otherwise tall buildings float and short
   * units sink.
   */
  readonly anchorX: number;
  readonly anchorY: number;
  /** Number of facing directions this sprite provides. 1 means non-directional. */
  readonly directions: number;
}

export interface SpriteRequest {
  readonly key: string;
  readonly race: RaceId;
  readonly kind: PlaceholderKind;
  /** Distinguishing size hint for the placeholder, in tiles. */
  readonly footprint?: number;
  /** Player colour, applied to the placeholder's banner. */
  readonly colour?: string;
}

export class SpriteAtlas {
  private readonly registry: ContentRegistry;
  private readonly cache = new Map<string, Sprite>();
  private readonly loaded = new Map<string, Sprite>();

  constructor(registry: ContentRegistry) {
    this.registry = registry;
  }

  /**
   * Register a sprite decoded from player-supplied original data.
   *
   * Called by the original-asset loader. Anything registered here wins over the
   * placeholder for the same key.
   */
  register(key: string, sprite: Sprite): void {
    this.loaded.set(key, sprite);
    this.cache.clear();
  }

  get hasOriginalAssets(): boolean {
    return this.loaded.size > 0;
  }

  /** Resolve a sprite, generating a placeholder if nothing real is loaded. */
  resolve(request: SpriteRequest): Sprite {
    const cacheKey = `${request.race}|${request.key}|${request.colour ?? ''}`;
    const cached = this.cache.get(cacheKey);
    if (cached) return cached;

    for (const candidate of this.registry.spriteKeysFor(request.race, request.key)) {
      const found = this.loaded.get(candidate);
      if (found) {
        this.cache.set(cacheKey, found);
        return found;
      }
    }

    const placeholder = buildPlaceholder({
      kind: request.kind,
      seed: request.key,
      footprint: request.footprint ?? 1,
      colour: request.colour ?? '#c8c8c8',
    });
    this.cache.set(cacheKey, placeholder);
    return placeholder;
  }

  clear(): void {
    this.cache.clear();
    this.loaded.clear();
  }
}
