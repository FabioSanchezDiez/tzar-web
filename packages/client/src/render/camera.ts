/**
 * The isometric camera.
 *
 * Tzar draws on a 2:1 isometric grid — a tile is twice as wide as it is tall,
 * and the world is rotated 45°. Every coordinate conversion in the client goes
 * through this class, so the projection is defined in exactly one place.
 *
 * The camera is *not* simulation state. It is per-client by definition: two
 * players look at different parts of the same battle. Nothing here may ever be
 * read by `@tzar/sim`.
 */

import { Fixed } from '@tzar/core';
import type { Vec2Value } from '@tzar/core';

/** Width of one tile in screen pixels at zoom 1. */
export const TILE_WIDTH = 64;
/** Height of one tile in screen pixels at zoom 1. Half the width: 2:1 isometric. */
export const TILE_HEIGHT = 32;

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 2.5;

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

export class Camera {
  /** Centre of the view, in world tiles. */
  centreX = 0;
  centreY = 0;
  zoom = 1;

  viewportWidth = 1;
  viewportHeight = 1;

  private readonly mapWidth: number;
  private readonly mapHeight: number;

  constructor(mapWidth: number, mapHeight: number) {
    this.mapWidth = mapWidth;
    this.mapHeight = mapHeight;
    this.centreX = mapWidth / 2;
    this.centreY = mapHeight / 2;
  }

  resize(width: number, height: number): void {
    this.viewportWidth = width;
    this.viewportHeight = height;
  }

  /** Move the camera by a screen-space delta, in pixels. */
  panByScreen(dx: number, dy: number): void {
    // Invert the projection so dragging feels attached to the ground rather
    // than to the axes.
    const scaleX = (TILE_WIDTH / 2) * this.zoom;
    const scaleY = (TILE_HEIGHT / 2) * this.zoom;
    this.centreX -= dx / (2 * scaleX) + dy / (2 * scaleY);
    this.centreY -= dy / (2 * scaleY) - dx / (2 * scaleX);
    this.clamp();
  }

  centreOn(world: Vec2Value): void {
    this.centreX = Fixed.toFloat(world.x);
    this.centreY = Fixed.toFloat(world.y);
    this.clamp();
  }

  centreOnTile(tx: number, ty: number): void {
    this.centreX = tx;
    this.centreY = ty;
    this.clamp();
  }

  /** Zoom about a screen point, keeping the world position under it fixed. */
  zoomAt(screen: ScreenPoint, factor: number): void {
    const before = this.screenToWorld(screen);
    this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.zoom * factor));
    const after = this.screenToWorld(screen);
    this.centreX += before.x - after.x;
    this.centreY += before.y - after.y;
    this.clamp();
  }

  /** Project a world position (in tiles, as floats) to screen pixels. */
  worldToScreen(wx: number, wy: number): ScreenPoint {
    const halfWidth = (TILE_WIDTH / 2) * this.zoom;
    const halfHeight = (TILE_HEIGHT / 2) * this.zoom;
    return {
      x: (wx - wy) * halfWidth + this.viewportWidth / 2 - (this.centreX - this.centreY) * halfWidth,
      y: (wx + wy) * halfHeight + this.viewportHeight / 2 - (this.centreX + this.centreY) * halfHeight,
    };
  }

  /** Project a fixed-point world position. */
  project(position: Vec2Value): ScreenPoint {
    return this.worldToScreen(Fixed.toFloat(position.x), Fixed.toFloat(position.y));
  }

  /** Unproject a screen point back to world tiles. */
  screenToWorld(screen: ScreenPoint): { x: number; y: number } {
    const halfWidth = (TILE_WIDTH / 2) * this.zoom;
    const halfHeight = (TILE_HEIGHT / 2) * this.zoom;

    const dx = screen.x - this.viewportWidth / 2 + (this.centreX - this.centreY) * halfWidth;
    const dy = screen.y - this.viewportHeight / 2 + (this.centreX + this.centreY) * halfHeight;

    return {
      x: (dx / halfWidth + dy / halfHeight) / 2,
      y: (dy / halfHeight - dx / halfWidth) / 2,
    };
  }

  /** The tile under a screen point. */
  screenToTile(screen: ScreenPoint): { tx: number; ty: number } {
    const world = this.screenToWorld(screen);
    return { tx: Math.floor(world.x), ty: Math.floor(world.y) };
  }

  /**
   * The axis-aligned tile rectangle covering the viewport.
   *
   * Generously padded: a diamond viewport does not map onto a tidy rectangle in
   * tile space, and a building anchored just off-screen still has to be drawn
   * because its sprite reaches into view.
   */
  visibleTileBounds(): { minX: number; minY: number; maxX: number; maxY: number } {
    const corners = [
      this.screenToWorld({ x: 0, y: 0 }),
      this.screenToWorld({ x: this.viewportWidth, y: 0 }),
      this.screenToWorld({ x: 0, y: this.viewportHeight }),
      this.screenToWorld({ x: this.viewportWidth, y: this.viewportHeight }),
    ];

    const padding = 4;
    return {
      minX: Math.max(0, Math.floor(Math.min(...corners.map((c) => c.x))) - padding),
      minY: Math.max(0, Math.floor(Math.min(...corners.map((c) => c.y))) - padding),
      maxX: Math.min(this.mapWidth - 1, Math.ceil(Math.max(...corners.map((c) => c.x))) + padding),
      maxY: Math.min(this.mapHeight - 1, Math.ceil(Math.max(...corners.map((c) => c.y))) + padding),
    };
  }

  private clamp(): void {
    this.centreX = Math.max(0, Math.min(this.mapWidth, this.centreX));
    this.centreY = Math.max(0, Math.min(this.mapHeight, this.centreY));
  }
}
