/**
 * Mouse and keyboard input.
 *
 * Turns gestures into `Command`s and hands them to a sink — normally the
 * lockstep scheduler. It never mutates the world directly: a client that
 * applied its own orders locally would be a tick ahead of everybody else, which
 * is a desync.
 *
 * The selection lives here rather than in the simulation. Who a player has
 * selected is their own business and no other client needs to know, so keeping
 * it out of the world keeps it out of the checksum too.
 */

import { Fixed, Vec2 } from '@tzar/core';
import type { BuildingTypeHandle, ContentRegistry } from '@tzar/content';
import { UnitState, type Command, type EntityId, type World } from '@tzar/sim';
import type { Camera } from '../render/camera.js';

export type CommandSink = (command: Command) => void;

export interface InputOptions {
  readonly world: World;
  readonly registry: ContentRegistry;
  readonly camera: Camera;
  readonly canvas: HTMLCanvasElement;
  readonly localPlayer: number;
  readonly send: CommandSink;
}

/** Pixels of movement before a click becomes a drag-select. */
const DRAG_THRESHOLD = 5;

/** Pixels from the window edge that trigger camera scrolling. */
const EDGE_SCROLL_MARGIN = 24;
const EDGE_SCROLL_SPEED = 900;

export class InputController {
  readonly selection = new Set<EntityId>();

  /** The building the player is currently placing, if any. */
  placingBuilding: BuildingTypeHandle | null = null;

  dragRect: { x0: number; y0: number; x1: number; y1: number } | null = null;

  private readonly options: InputOptions;
  private readonly keysDown = new Set<string>();
  private pointerDownAt: { x: number; y: number } | null = null;
  private panning = false;
  private lastPointer = { x: 0, y: 0 };
  private mouseInside = false;

  /** Saved selections, recalled with the number keys. */
  private readonly controlGroups = new Map<number, EntityId[]>();

  constructor(options: InputOptions) {
    this.options = options;
    this.attach();
  }

  private attach(): void {
    const canvas = this.options.canvas;

    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    canvas.addEventListener('pointerdown', (event) => this.onPointerDown(event));
    canvas.addEventListener('pointermove', (event) => this.onPointerMove(event));
    canvas.addEventListener('pointerup', (event) => this.onPointerUp(event));
    canvas.addEventListener('pointerleave', () => {
      this.mouseInside = false;
    });
    canvas.addEventListener('pointerenter', () => {
      this.mouseInside = true;
    });
    canvas.addEventListener('wheel', (event) => this.onWheel(event), { passive: false });

    window.addEventListener('keydown', (event) => this.onKeyDown(event));
    window.addEventListener('keyup', (event) => this.keysDown.delete(event.key.toLowerCase()));
    window.addEventListener('blur', () => this.keysDown.clear());
  }

  // --- Pointer --------------------------------------------------------------

  private onPointerDown(event: PointerEvent): void {
    const point = this.localPoint(event);
    this.lastPointer = point;

    if (event.button === 1) {
      this.panning = true;
      this.options.canvas.setPointerCapture(event.pointerId);
      return;
    }

    if (event.button === 2) {
      this.issueContextCommand(point, event.shiftKey);
      return;
    }

    if (this.placingBuilding !== null) {
      this.confirmPlacement(point, event.shiftKey);
      return;
    }

    this.pointerDownAt = point;
    this.options.canvas.setPointerCapture(event.pointerId);
  }

  private onPointerMove(event: PointerEvent): void {
    const point = this.localPoint(event);

    if (this.panning) {
      this.options.camera.panByScreen(point.x - this.lastPointer.x, point.y - this.lastPointer.y);
    } else if (this.pointerDownAt) {
      const dx = point.x - this.pointerDownAt.x;
      const dy = point.y - this.pointerDownAt.y;
      if (Math.abs(dx) > DRAG_THRESHOLD || Math.abs(dy) > DRAG_THRESHOLD) {
        this.dragRect = {
          x0: this.pointerDownAt.x,
          y0: this.pointerDownAt.y,
          x1: point.x,
          y1: point.y,
        };
      }
    }

    this.lastPointer = point;
    this.mouseInside = true;
  }

  private onPointerUp(event: PointerEvent): void {
    const point = this.localPoint(event);

    if (event.button === 1) {
      this.panning = false;
      return;
    }
    if (event.button !== 0 || !this.pointerDownAt) return;

    if (this.dragRect) {
      this.selectInRect(this.dragRect, event.shiftKey);
      this.dragRect = null;
    } else {
      this.selectAt(point, event.shiftKey, event.ctrlKey);
    }
    this.pointerDownAt = null;
  }

  private onWheel(event: WheelEvent): void {
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
    this.options.camera.zoomAt(this.localPoint(event), factor);
  }

  private localPoint(event: MouseEvent): { x: number; y: number } {
    const rect = this.options.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  // --- Selection ------------------------------------------------------------

  /**
   * Select the entity under the cursor.
   *
   * Units win over buildings when both are under the pointer: a unit standing
   * in a doorway is the thing the player meant, and a building is far easier to
   * click on afterwards than a unit is.
   */
  private selectAt(point: { x: number; y: number }, additive: boolean, selectSameType: boolean): void {
    const { world, camera, localPlayer } = this.options;
    const world2d = camera.screenToWorld(point);
    const target = Vec2.vec2(Fixed.fromFloat(world2d.x), Fixed.fromFloat(world2d.y));

    if (!additive) this.selection.clear();

    let picked: EntityId | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;

    for (const unit of world.units.values()) {
      if (unit.garrisonedIn !== 0 || unit.state === UnitState.Dead) continue;
      const radius = this.options.registry.unit(unit.type).radius;
      const distance = Vec2.distanceSquaredRaw(target, unit.position);
      const reach = Fixed.mulInt(radius, 2);
      if (distance <= reach * reach && distance < bestDistance) {
        picked = unit.id;
        bestDistance = distance;
      }
    }

    if (picked === null) {
      for (const building of world.buildings.values()) {
        const tile = Vec2.toTile(target);
        if (
          tile.tx >= building.tileX &&
          tile.tx < building.tileX + building.footprint &&
          tile.ty >= building.tileY &&
          tile.ty < building.tileY + building.footprint
        ) {
          picked = building.id;
          break;
        }
      }
    }

    if (picked === null) return;
    this.selection.add(picked);

    // Ctrl-click selects every visible unit of the same type, the standard RTS
    // shortcut for "all my archers".
    if (selectSameType) {
      const source = world.units.get(picked);
      if (source && source.owner === localPlayer) {
        for (const unit of world.units.values()) {
          if (unit.owner === localPlayer && unit.type === source.type) this.selection.add(unit.id);
        }
      }
    }
  }

  private selectInRect(
    rect: { x0: number; y0: number; x1: number; y1: number },
    additive: boolean,
  ): void {
    const { world, camera, localPlayer } = this.options;
    if (!additive) this.selection.clear();

    const minX = Math.min(rect.x0, rect.x1);
    const maxX = Math.max(rect.x0, rect.x1);
    const minY = Math.min(rect.y0, rect.y1);
    const maxY = Math.max(rect.y0, rect.y1);

    // Box-select picks only your own units. Dragging over a battle and getting
    // the enemy's army in your selection would make every group command a
    // gamble.
    for (const unit of world.units.values()) {
      if (unit.owner !== localPlayer || unit.garrisonedIn !== 0) continue;
      const screen = camera.project(unit.position);
      if (screen.x >= minX && screen.x <= maxX && screen.y >= minY && screen.y <= maxY) {
        this.selection.add(unit.id);
      }
    }
  }

  private ownedSelection(): EntityId[] {
    const { world, localPlayer } = this.options;
    const owned: EntityId[] = [];
    for (const id of this.selection) {
      const unit = world.units.get(id);
      if (unit && unit.owner === localPlayer) owned.push(id);
    }
    return owned;
  }

  // --- Commands -------------------------------------------------------------

  /**
   * Right click: the context-sensitive order.
   *
   * One button that means move, attack, gather or repair depending on what is
   * under it. Making the player pick the verb first is the single biggest way
   * an RTS control scheme goes wrong.
   */
  private issueContextCommand(point: { x: number; y: number }, queued: boolean): void {
    const { world, camera, localPlayer, registry, send } = this.options;

    if (this.placingBuilding !== null) {
      this.placingBuilding = null;
      return;
    }

    const units = this.ownedSelection();
    if (units.length === 0) return;

    const world2d = camera.screenToWorld(point);
    const target = Vec2.vec2(Fixed.fromFloat(world2d.x), Fixed.fromFloat(world2d.y));
    const tile = Vec2.toTile(target);

    for (const node of world.resourceNodes.values()) {
      if (
        tile.tx >= node.tileX &&
        tile.tx < node.tileX + node.footprint &&
        tile.ty >= node.tileY &&
        tile.ty < node.tileY + node.footprint
      ) {
        send({ kind: 'gather', units, node: node.id, queued });
        return;
      }
    }

    for (const building of world.buildings.values()) {
      if (
        tile.tx < building.tileX ||
        tile.tx >= building.tileX + building.footprint ||
        tile.ty < building.tileY ||
        tile.ty >= building.tileY + building.footprint
      ) {
        continue;
      }

      if (world.areHostile(localPlayer as never, building.owner)) {
        send({ kind: 'attack', units, target: building.id, queued });
      } else if (!building.complete) {
        send({ kind: 'build', units, building: building.type, tileX: building.tileX, tileY: building.tileY, queued });
      } else {
        send({ kind: 'repair', units, target: building.id, queued });
      }
      return;
    }

    for (const unit of world.units.values()) {
      if (!world.areHostile(localPlayer as never, unit.owner)) continue;
      const radius = registry.unit(unit.type).radius;
      const reach = Fixed.mulInt(radius, 2);
      if (Vec2.distanceSquaredRaw(target, unit.position) <= reach * reach) {
        send({ kind: 'attack', units, target: unit.id, queued });
        return;
      }
    }

    send({ kind: 'move', units, target, queued });
  }

  private confirmPlacement(point: { x: number; y: number }, queued: boolean): void {
    const building = this.placingBuilding;
    if (building === null) return;

    const tile = this.placementTile(point);
    if (!tile) return;

    const units = this.ownedSelection().filter((id) => {
      const unit = this.options.world.units.get(id);
      return unit ? this.options.registry.unit(unit.type).gather?.canBuild === true : false;
    });
    if (units.length === 0) return;

    this.options.send({
      kind: 'build',
      units,
      building,
      tileX: tile.tileX,
      tileY: tile.tileY,
      queued,
    });

    // Shift keeps the building selected so a player can lay a row of walls
    // without re-picking it each time.
    if (!queued) this.placingBuilding = null;
  }

  /** The footprint preview under the cursor, or null if not placing. */
  placementPreview(): { tileX: number; tileY: number; footprint: number; valid: boolean } | null {
    if (this.placingBuilding === null) return null;
    const tile = this.placementTile(this.lastPointer);
    if (!tile) return null;

    const def = this.options.registry.building(this.placingBuilding);
    return {
      tileX: tile.tileX,
      tileY: tile.tileY,
      footprint: def.footprint,
      valid: this.options.world.map.canPlaceFootprint(tile.tileX, tile.tileY, def.footprint),
    };
  }

  private placementTile(point: { x: number; y: number }): { tileX: number; tileY: number } | null {
    if (this.placingBuilding === null) return null;
    const def = this.options.registry.building(this.placingBuilding);
    const tile = this.options.camera.screenToTile(point);
    // Centre the footprint on the cursor rather than anchoring its corner
    // there — the player is pointing at where the building should be.
    return {
      tileX: tile.tx - Math.floor(def.footprint / 2),
      tileY: tile.ty - Math.floor(def.footprint / 2),
    };
  }

  // --- Keyboard -------------------------------------------------------------

  private onKeyDown(event: KeyboardEvent): void {
    const key = event.key.toLowerCase();
    this.keysDown.add(key);

    if (event.target instanceof HTMLInputElement) return;

    const units = this.ownedSelection();

    if (key >= '0' && key <= '9') {
      const group = Number(key);
      if (event.ctrlKey) {
        this.controlGroups.set(group, units);
      } else {
        const saved = this.controlGroups.get(group);
        if (saved) {
          this.selection.clear();
          for (const id of saved) {
            if (this.options.world.units.has(id)) this.selection.add(id);
          }
        }
      }
      event.preventDefault();
      return;
    }

    switch (key) {
      case 'escape':
        this.placingBuilding = null;
        this.selection.clear();
        break;
      case 's':
        if (units.length > 0) this.options.send({ kind: 'stop', units });
        break;
      case 'h':
        if (units.length > 0) this.options.send({ kind: 'hold-position', units });
        break;
      case 'a':
        // Attack-move to the cursor, the one command that makes an army fight
        // its way somewhere rather than walk past everything.
        if (units.length > 0) {
          const world2d = this.options.camera.screenToWorld(this.lastPointer);
          this.options.send({
            kind: 'attack-move',
            units,
            target: Vec2.vec2(Fixed.fromFloat(world2d.x), Fixed.fromFloat(world2d.y)),
            queued: event.shiftKey,
          });
        }
        break;
      case 'p':
        if (units.length > 0) {
          const world2d = this.options.camera.screenToWorld(this.lastPointer);
          this.options.send({
            kind: 'patrol',
            units,
            target: Vec2.vec2(Fixed.fromFloat(world2d.x), Fixed.fromFloat(world2d.y)),
          });
        }
        break;
      case 'delete':
        if (units.length > 0) this.options.send({ kind: 'delete', units });
        break;
      default:
        break;
    }
  }

  /** Apply edge scrolling and arrow-key panning. Called once per frame. */
  updateCamera(deltaSeconds: number): void {
    const camera = this.options.camera;
    const speed = EDGE_SCROLL_SPEED * deltaSeconds;

    let dx = 0;
    let dy = 0;

    if (this.keysDown.has('arrowleft')) dx += speed;
    if (this.keysDown.has('arrowright')) dx -= speed;
    if (this.keysDown.has('arrowup')) dy += speed;
    if (this.keysDown.has('arrowdown')) dy -= speed;

    if (this.mouseInside && !this.panning) {
      if (this.lastPointer.x < EDGE_SCROLL_MARGIN) dx += speed;
      if (this.lastPointer.x > camera.viewportWidth - EDGE_SCROLL_MARGIN) dx -= speed;
      if (this.lastPointer.y < EDGE_SCROLL_MARGIN) dy += speed;
      if (this.lastPointer.y > camera.viewportHeight - EDGE_SCROLL_MARGIN) dy -= speed;
    }

    if (dx !== 0 || dy !== 0) camera.panByScreen(dx, dy);
  }
}
