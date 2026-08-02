/**
 * The minimap.
 *
 * Terrain is baked once into an offscreen canvas — it never changes — and only
 * the entity and fog layers are redrawn. Repainting the whole terrain every
 * frame at 256x256 would cost more than the main view.
 */

import { Fixed, Vec2 } from '@tzar/core';
import { Terrain, Visibility, type World } from '@tzar/sim';
import { PLAYER_COLOURS } from './renderer.js';

const TERRAIN_COLOURS: readonly string[] = [
  '#3d6630',
  '#5a482f',
  '#a8945f',
  '#c8d0d6',
  '#427a9c',
  '#254e73',
  '#5c5952',
];

export class Minimap {
  private readonly canvas: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D;
  private readonly terrainLayer: HTMLCanvasElement;
  private readonly world: World;

  constructor(canvas: HTMLCanvasElement, world: World) {
    this.canvas = canvas;
    this.world = world;

    const context = canvas.getContext('2d');
    if (!context) throw new Error('2d canvas context unavailable');
    this.context = context;

    this.terrainLayer = document.createElement('canvas');
    this.terrainLayer.width = world.map.width;
    this.terrainLayer.height = world.map.height;
    this.bakeTerrain();
  }

  private bakeTerrain(): void {
    const context = this.terrainLayer.getContext('2d');
    if (!context) return;

    const { width, height } = this.world.map;
    const image = context.createImageData(width, height);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const terrain = this.world.map.terrainAt(x, y) as Terrain;
        const colour = TERRAIN_COLOURS[terrain] ?? '#000000';
        const offset = (y * width + x) * 4;
        image.data[offset] = Number.parseInt(colour.slice(1, 3), 16);
        image.data[offset + 1] = Number.parseInt(colour.slice(3, 5), 16);
        image.data[offset + 2] = Number.parseInt(colour.slice(5, 7), 16);
        image.data[offset + 3] = 255;
      }
    }
    context.putImageData(image, 0, 0);
  }

  /** Redraw the entity and fog layers. */
  render(viewTeam: number, camera: { centreX: number; centreY: number; zoom: number; viewportWidth: number; viewportHeight: number }): void {
    const context = this.context;
    const { width: mapWidth, height: mapHeight } = this.world.map;
    const scaleX = this.canvas.width / mapWidth;
    const scaleY = this.canvas.height / mapHeight;

    context.imageSmoothingEnabled = false;
    context.drawImage(this.terrainLayer, 0, 0, this.canvas.width, this.canvas.height);

    const vision = this.world.vision[viewTeam];

    if (vision) {
      context.fillStyle = 'rgba(0, 0, 0, 0.85)';
      for (let y = 0; y < mapHeight; y++) {
        for (let x = 0; x < mapWidth; x++) {
          const state = vision.visibilityAt(x, y);
          if (state === Visibility.Unexplored) {
            context.fillRect(x * scaleX, y * scaleY, scaleX + 1, scaleY + 1);
          }
        }
      }
    }

    for (const building of this.world.buildings.values()) {
      if (vision && !vision.isExplored(building.tileX, building.tileY)) continue;
      context.fillStyle = PLAYER_COLOURS[building.owner] ?? '#b0b0b0';
      context.fillRect(
        building.tileX * scaleX,
        building.tileY * scaleY,
        Math.max(2, building.footprint * scaleX),
        Math.max(2, building.footprint * scaleY),
      );
    }

    for (const unit of this.world.units.values()) {
      const tile = Vec2.toTile(unit.position);
      if (vision && !vision.isVisible(tile.tx, tile.ty)) continue;
      context.fillStyle = PLAYER_COLOURS[unit.owner] ?? '#b0b0b0';
      context.fillRect(tile.tx * scaleX, tile.ty * scaleY, Math.max(2, scaleX), Math.max(2, scaleY));
    }

    this.drawViewportRect(camera, scaleX, scaleY);
  }

  /**
   * Outline the area the main view is showing.
   *
   * The viewport is a diamond in tile space, but drawing its bounding box is
   * both cheaper and easier to read at minimap scale.
   */
  private drawViewportRect(
    camera: { centreX: number; centreY: number; zoom: number; viewportWidth: number; viewportHeight: number },
    scaleX: number,
    scaleY: number,
  ): void {
    const tilesAcross = camera.viewportWidth / (64 * camera.zoom);
    const tilesDown = camera.viewportHeight / (32 * camera.zoom);
    const halfSpan = tilesAcross + tilesDown;

    this.context.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    this.context.lineWidth = 1;
    this.context.strokeRect(
      (camera.centreX - halfSpan / 2) * scaleX,
      (camera.centreY - halfSpan / 2) * scaleY,
      halfSpan * scaleX,
      halfSpan * scaleY,
    );
  }

  /** Convert a click on the minimap to a world tile. */
  tileAt(offsetX: number, offsetY: number): { tx: number; ty: number } {
    return {
      tx: Math.floor((offsetX / this.canvas.clientWidth) * this.world.map.width),
      ty: Math.floor((offsetY / this.canvas.clientHeight) * this.world.map.height),
    };
  }
}

/** Re-exported so the HUD can format fixed-point values without importing core. */
export const toFloat = Fixed.toFloat;
