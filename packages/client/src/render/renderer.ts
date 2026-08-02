/**
 * The isometric renderer.
 *
 * Canvas 2D rather than WebGL, deliberately, for now. At a few hundred visible
 * entities `drawImage` from a cached offscreen canvas is fast enough, and the
 * code stays legible while the simulation underneath it — the part that is hard
 * to get right — is still settling. Swapping in a batched WebGL sprite renderer
 * is a contained change: everything below draws through `drawSprite`.
 *
 * Two things this file must never do: read the clock to decide anything the
 * simulation can see, or write to simulation state. It renders a snapshot;
 * that is all.
 */

import { Fixed, Vec2 } from '@tzar/core';
import type { Vec2Value } from '@tzar/core';
import type { ContentRegistry } from '@tzar/content';
import {
  Terrain,
  UnitState,
  Visibility,
  type Building,
  type ResourceNode,
  type Unit,
  type World,
} from '@tzar/sim';
import { SpriteAtlas, type Sprite } from '../assets/atlas.js';
import { Camera, TILE_HEIGHT, TILE_WIDTH, type ScreenPoint } from './camera.js';

/** Player colours, indexed by slot. */
export const PLAYER_COLOURS: readonly string[] = [
  '#4a7ec8', // blue
  '#c8503c', // red
  '#4aa050', // green
  '#c8a03c', // yellow
  '#8850b8', // purple
  '#40a8a8', // teal
  '#d07830', // orange
  '#b0b0b0', // grey
];

const TERRAIN_COLOURS: readonly string[] = [
  '#4a7a3a', // Grass
  '#6b5638', // Dirt
  '#c2ab72', // Sand
  '#dfe6ec', // Snow
  '#4f8fb8', // ShallowWater
  '#2c5e8a', // DeepWater
  '#6e6a63', // Rock
];

export interface RenderOptions {
  /** The team whose fog of war is applied. */
  readonly viewTeam: number;
  readonly selection: ReadonlySet<number>;
  /** Drag rectangle in screen pixels, while the player is box-selecting. */
  readonly dragRect: { x0: number; y0: number; x1: number; y1: number } | null;
  /** Building footprint preview under the cursor, if placing. */
  readonly placement: { tileX: number; tileY: number; footprint: number; valid: boolean } | null;
  readonly showGrid: boolean;
}

export class Renderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D;
  private readonly registry: ContentRegistry;
  readonly atlas: SpriteAtlas;
  readonly camera: Camera;

  /**
   * Positions as of the previous simulation tick, for interpolation.
   *
   * The simulation is the authority and runs at 20 Hz; interpolating toward the
   * newest position is purely presentational. It is kept here, on the renderer,
   * precisely so it can never leak back into anything the simulation reads.
   */
  private readonly previousPositions = new Map<number, { x: number; y: number }>();

  constructor(canvas: HTMLCanvasElement, world: World, registry: ContentRegistry) {
    this.canvas = canvas;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('2d canvas context unavailable');
    this.context = context;

    this.registry = registry;
    this.atlas = new SpriteAtlas(registry);
    this.camera = new Camera(world.map.width, world.map.height);
  }

  resize(width: number, height: number, devicePixelRatio: number): void {
    this.canvas.width = Math.floor(width * devicePixelRatio);
    this.canvas.height = Math.floor(height * devicePixelRatio);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.context.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    this.camera.resize(width, height);
  }

  /**
   * Record where everything is, immediately before the simulation steps.
   *
   * The game loop calls this so `render` has a "from" position to interpolate
   * out of. Entities that appeared this tick are simply absent and render at
   * their current position, which is correct — they had no previous one.
   */
  captureSnapshot(world: World): void {
    this.previousPositions.clear();
    for (const unit of world.units.values()) {
      this.previousPositions.set(unit.id, {
        x: Fixed.toFloat(unit.position.x),
        y: Fixed.toFloat(unit.position.y),
      });
    }
    for (const projectile of world.projectiles.values()) {
      this.previousPositions.set(projectile.id, {
        x: Fixed.toFloat(projectile.position.x),
        y: Fixed.toFloat(projectile.position.y),
      });
    }
  }

  /**
   * Draw one frame.
   *
   * `alpha` is the fraction of a tick elapsed since the last simulation step.
   * Without it the world visibly steps at 20 Hz however fast the display
   * refreshes; with it, movement is smooth on a 144 Hz monitor while the
   * simulation stays firmly at 20 Hz.
   */
  render(world: World, options: RenderOptions, alpha: number): void {
    const context = this.context;
    context.fillStyle = '#12100e';
    context.fillRect(0, 0, this.camera.viewportWidth, this.camera.viewportHeight);

    this.drawTerrain(world, options);
    this.drawEntities(world, options, alpha);
    this.drawFog(world, options);
    this.drawPlacement(options);
    this.drawDragRect(options);
  }

  // --- Terrain --------------------------------------------------------------

  private drawTerrain(world: World, options: RenderOptions): void {
    const context = this.context;
    const bounds = this.camera.visibleTileBounds();
    const vision = world.vision[options.viewTeam] ?? world.vision[0];

    const halfWidth = (TILE_WIDTH / 2) * this.camera.zoom;
    const halfHeight = (TILE_HEIGHT / 2) * this.camera.zoom;

    for (let ty = bounds.minY; ty <= bounds.maxY; ty++) {
      for (let tx = bounds.minX; tx <= bounds.maxX; tx++) {
        if (vision && vision.visibilityAt(tx, ty) === Visibility.Unexplored) continue;

        const terrain = world.map.terrainAt(tx, ty);
        const screen = this.camera.worldToScreen(tx + 0.5, ty + 0.5);

        context.fillStyle = TERRAIN_COLOURS[terrain] ?? '#000000';
        context.beginPath();
        context.moveTo(screen.x, screen.y - halfHeight);
        context.lineTo(screen.x + halfWidth, screen.y);
        context.lineTo(screen.x, screen.y + halfHeight);
        context.lineTo(screen.x - halfWidth, screen.y);
        context.closePath();
        context.fill();

        if (options.showGrid) {
          context.strokeStyle = 'rgba(0, 0, 0, 0.15)';
          context.lineWidth = 1;
          context.stroke();
        }

        // Rock is impassable cliff. A flat diamond would read as walkable
        // ground, so it gets a raised cap.
        if (terrain === Terrain.Rock) {
          context.fillStyle = '#8b867d';
          context.beginPath();
          context.moveTo(screen.x, screen.y - halfHeight - halfHeight * 0.7);
          context.lineTo(screen.x + halfWidth, screen.y - halfHeight * 0.7);
          context.lineTo(screen.x, screen.y + halfHeight - halfHeight * 0.7);
          context.lineTo(screen.x - halfWidth, screen.y - halfHeight * 0.7);
          context.closePath();
          context.fill();
        }
      }
    }
  }

  // --- Entities -------------------------------------------------------------

  /**
   * Draw everything sorted back to front.
   *
   * Isometric depth is `x + y`: a higher sum is nearer the viewer. Sorting by
   * it is what makes a unit correctly disappear behind a building it walks
   * behind, and is the one piece of the renderer that cannot be skipped.
   */
  private drawEntities(world: World, options: RenderOptions, alpha: number): void {
    const bounds = this.camera.visibleTileBounds();
    const vision = world.vision[options.viewTeam] ?? world.vision[0];

    interface Drawable {
      depth: number;
      draw: () => void;
    }
    const drawables: Drawable[] = [];

    for (const node of world.resourceNodes.values()) {
      if (node.tileX < bounds.minX || node.tileX > bounds.maxX) continue;
      if (node.tileY < bounds.minY || node.tileY > bounds.maxY) continue;
      if (vision && !vision.isExplored(node.tileX, node.tileY)) continue;
      drawables.push({
        depth: node.tileX + node.tileY,
        draw: () => this.drawResourceNode(node),
      });
    }

    for (const building of world.buildings.values()) {
      if (building.tileX + building.footprint < bounds.minX || building.tileX > bounds.maxX) continue;
      if (building.tileY + building.footprint < bounds.minY || building.tileY > bounds.maxY) continue;
      // Buildings stay visible once explored — a base you scouted does not
      // vanish from the map when your scout dies.
      if (vision && !vision.isExplored(building.tileX, building.tileY)) continue;
      drawables.push({
        depth: building.tileX + building.tileY + building.footprint,
        draw: () => this.drawBuilding(world, building, options),
      });
    }

    for (const unit of world.units.values()) {
      const tile = Vec2.toTile(unit.position);
      if (tile.tx < bounds.minX || tile.tx > bounds.maxX) continue;
      if (tile.ty < bounds.minY || tile.ty > bounds.maxY) continue;
      // Units, unlike buildings, need current vision: a remembered unit would
      // let players track an army they cannot see.
      if (vision && !vision.isVisible(tile.tx, tile.ty)) continue;
      drawables.push({
        depth: tile.tx + tile.ty + 0.5,
        draw: () => this.drawUnit(world, unit, options, alpha),
      });
    }

    for (const projectile of world.projectiles.values()) {
      const tile = Vec2.toTile(projectile.position);
      if (vision && !vision.isVisible(tile.tx, tile.ty)) continue;
      drawables.push({
        depth: tile.tx + tile.ty + 1,
        draw: () => this.drawProjectile(projectile.id, projectile.position, projectile.sprite, alpha),
      });
    }

    drawables.sort((a, b) => a.depth - b.depth);
    for (const drawable of drawables) drawable.draw();
  }

  private drawUnit(world: World, unit: Unit, options: RenderOptions, alpha: number): void {
    if (unit.garrisonedIn !== 0) return;

    const def = this.registry.unit(unit.type);
    const player = world.player(unit.owner);
    const colour = PLAYER_COLOURS[unit.owner] ?? '#b0b0b0';

    const sprite = this.atlas.resolve({
      key: def.sprite,
      race: player.race,
      kind: 'unit',
      colour,
    });

    const screen = this.interpolatedScreen(unit.id, unit.position, alpha);
    this.drawSprite(sprite, screen.x, screen.y);

    if (options.selection.has(unit.id)) {
      this.drawSelectionRing(screen.x, screen.y, Fixed.toFloat(def.radius) * 1.6, colour);
    }

    const maxHealth = def.maxHealth;
    if (unit.health < maxHealth) {
      this.drawHealthBar(screen.x, screen.y - sprite.height * this.camera.zoom * 0.8, unit.health / maxHealth, colour);
    }

    // Level pips: the experience system is Tzar's signature, so a veteran must
    // be identifiable at a glance rather than only in a tooltip.
    if (unit.level > 1) {
      this.drawLevelPips(screen.x, screen.y - sprite.height * this.camera.zoom * 0.9, unit.level);
    }

    if (unit.state === UnitState.Gathering && unit.carryingAmount > 0) {
      this.drawCarryDot(screen.x, screen.y - sprite.height * this.camera.zoom * 0.7);
    }
  }

  private drawBuilding(world: World, building: Building, options: RenderOptions): void {
    const def = this.registry.building(building.type);
    const player = world.player(building.owner);
    const colour = PLAYER_COLOURS[building.owner] ?? '#b0b0b0';

    const sprite = this.atlas.resolve({
      key: def.sprite,
      race: player.race,
      kind: 'building',
      footprint: def.footprint,
      colour,
    });

    const centre = this.camera.worldToScreen(
      building.tileX + building.footprint / 2,
      building.tileY + building.footprint / 2,
    );

    const context = this.context;
    // A foundation is drawn translucent, so an unfinished building reads as
    // unfinished without needing a separate sprite per construction stage.
    context.globalAlpha = building.complete ? 1 : 0.55;
    this.drawSprite(sprite, centre.x, centre.y);
    context.globalAlpha = 1;

    if (options.selection.has(building.id)) {
      this.drawSelectionRing(centre.x, centre.y, building.footprint * 0.7, colour);
    }

    if (!building.complete) {
      const progress = building.buildProgress / Math.max(1, def.buildTime * 100);
      this.drawHealthBar(centre.x, centre.y - sprite.height * this.camera.zoom * 0.5, progress, '#d8c070');
    } else if (building.health < def.maxHealth) {
      this.drawHealthBar(
        centre.x,
        centre.y - sprite.height * this.camera.zoom * 0.5,
        building.health / def.maxHealth,
        colour,
      );
    }
  }

  private drawResourceNode(node: ResourceNode): void {
    const nodeDef = this.registry.resourceNodes[node.nodeType];
    const colour =
      node.resource === 'gold' ? '#d4af37' : node.resource === 'stone' ? '#9a9a94' : '#7ab648';

    const sprite = this.atlas.resolve({
      key: `resource/${nodeDef?.id ?? 'forest'}`,
      race: 'common',
      kind: 'resource',
      footprint: node.footprint,
      colour,
    });

    const centre = this.camera.worldToScreen(
      node.tileX + node.footprint / 2,
      node.tileY + node.footprint / 2,
    );
    this.drawSprite(sprite, centre.x, centre.y);
  }

  private drawProjectile(
    id: number,
    position: Vec2Value,
    spriteKey: string,
    alpha: number,
  ): void {
    const sprite = this.atlas.resolve({
      key: `projectile/${spriteKey}`,
      race: 'common',
      kind: 'projectile',
      colour: '#e8e0c8',
    });
    const screen = this.interpolatedScreen(id, position, alpha);
    this.drawSprite(sprite, screen.x, screen.y);
  }

  // --- Fog ------------------------------------------------------------------

  /**
   * Darken explored-but-not-visible tiles.
   *
   * Drawn after entities so remembered buildings are dimmed along with the
   * ground they stand on, which is what makes "I saw this once" read
   * differently from "I can see this now".
   */
  private drawFog(world: World, options: RenderOptions): void {
    const vision = world.vision[options.viewTeam];
    if (!vision) return;

    const context = this.context;
    const bounds = this.camera.visibleTileBounds();
    const halfWidth = (TILE_WIDTH / 2) * this.camera.zoom;
    const halfHeight = (TILE_HEIGHT / 2) * this.camera.zoom;

    context.fillStyle = 'rgba(6, 8, 14, 0.55)';
    for (let ty = bounds.minY; ty <= bounds.maxY; ty++) {
      for (let tx = bounds.minX; tx <= bounds.maxX; tx++) {
        if (vision.visibilityAt(tx, ty) !== Visibility.Explored) continue;

        const screen = this.camera.worldToScreen(tx + 0.5, ty + 0.5);
        context.beginPath();
        context.moveTo(screen.x, screen.y - halfHeight);
        context.lineTo(screen.x + halfWidth, screen.y);
        context.lineTo(screen.x, screen.y + halfHeight);
        context.lineTo(screen.x - halfWidth, screen.y);
        context.closePath();
        context.fill();
      }
    }
  }

  // --- Overlays -------------------------------------------------------------

  private drawPlacement(options: RenderOptions): void {
    const placement = options.placement;
    if (!placement) return;

    const context = this.context;
    const halfWidth = (TILE_WIDTH / 2) * this.camera.zoom;
    const halfHeight = (TILE_HEIGHT / 2) * this.camera.zoom;

    context.fillStyle = placement.valid ? 'rgba(90, 220, 120, 0.35)' : 'rgba(230, 80, 60, 0.35)';
    for (let dy = 0; dy < placement.footprint; dy++) {
      for (let dx = 0; dx < placement.footprint; dx++) {
        const screen = this.camera.worldToScreen(
          placement.tileX + dx + 0.5,
          placement.tileY + dy + 0.5,
        );
        context.beginPath();
        context.moveTo(screen.x, screen.y - halfHeight);
        context.lineTo(screen.x + halfWidth, screen.y);
        context.lineTo(screen.x, screen.y + halfHeight);
        context.lineTo(screen.x - halfWidth, screen.y);
        context.closePath();
        context.fill();
      }
    }
  }

  private drawDragRect(options: RenderOptions): void {
    const rect = options.dragRect;
    if (!rect) return;

    const context = this.context;
    const x = Math.min(rect.x0, rect.x1);
    const y = Math.min(rect.y0, rect.y1);
    const width = Math.abs(rect.x1 - rect.x0);
    const height = Math.abs(rect.y1 - rect.y0);

    context.strokeStyle = 'rgba(230, 230, 200, 0.9)';
    context.lineWidth = 1;
    context.strokeRect(x + 0.5, y + 0.5, width, height);
    context.fillStyle = 'rgba(230, 230, 200, 0.12)';
    context.fillRect(x, y, width, height);
  }

  // --- Primitives -----------------------------------------------------------

  /** Project a position, blended from where it was one tick ago. */
  private interpolatedScreen(id: number, current: Vec2Value, alpha: number): ScreenPoint {
    const nowX = Fixed.toFloat(current.x);
    const nowY = Fixed.toFloat(current.y);

    const previous = this.previousPositions.get(id);
    if (!previous) return this.camera.worldToScreen(nowX, nowY);

    // Large jumps are teleports — a unit leaving a transport, or a summon
    // appearing. Interpolating those would draw a streak across the map, so
    // they snap instead.
    const dx = nowX - previous.x;
    const dy = nowY - previous.y;
    if (dx * dx + dy * dy > 4) return this.camera.worldToScreen(nowX, nowY);

    return this.camera.worldToScreen(previous.x + dx * alpha, previous.y + dy * alpha);
  }

  private drawSprite(sprite: Sprite, screenX: number, screenY: number): void {
    const zoom = this.camera.zoom;
    this.context.drawImage(
      sprite.image,
      screenX - sprite.anchorX * zoom,
      screenY - sprite.anchorY * zoom,
      sprite.width * zoom,
      sprite.height * zoom,
    );
  }

  private drawSelectionRing(x: number, y: number, radiusTiles: number, colour: string): void {
    const context = this.context;
    context.strokeStyle = colour;
    context.lineWidth = 2;
    context.beginPath();
    context.ellipse(
      x,
      y,
      radiusTiles * (TILE_WIDTH / 2) * this.camera.zoom,
      radiusTiles * (TILE_HEIGHT / 2) * this.camera.zoom,
      0,
      0,
      Math.PI * 2,
    );
    context.stroke();
  }

  private drawHealthBar(x: number, y: number, fraction: number, colour: string): void {
    const width = 26 * this.camera.zoom;
    const height = 4 * this.camera.zoom;
    const context = this.context;

    context.fillStyle = 'rgba(0, 0, 0, 0.65)';
    context.fillRect(x - width / 2, y, width, height);
    context.fillStyle = fraction > 0.5 ? colour : fraction > 0.25 ? '#d8a030' : '#c04030';
    context.fillRect(x - width / 2, y, width * Math.max(0, Math.min(1, fraction)), height);
  }

  private drawLevelPips(x: number, y: number, level: number): void {
    const context = this.context;
    const size = 2 * this.camera.zoom;
    const gap = 3 * this.camera.zoom;
    const shown = Math.min(level - 1, 11);
    const totalWidth = shown * gap;

    // Gold for a level 12 hero, plain for everything below it.
    context.fillStyle = level >= 12 ? '#ffd75e' : '#d8d8d0';
    for (let i = 0; i < shown; i++) {
      context.fillRect(x - totalWidth / 2 + i * gap, y, size, size);
    }
  }

  private drawCarryDot(x: number, y: number): void {
    const context = this.context;
    context.fillStyle = '#e0c060';
    context.beginPath();
    context.arc(x, y, 2.5 * this.camera.zoom, 0, Math.PI * 2);
    context.fill();
  }
}
