/**
 * Shared per-tick context handed to every system.
 *
 * Systems are plain functions over this context rather than classes with their
 * own state. Anything a system needs to remember between ticks belongs on the
 * `World`, where it gets hashed and checked for desync — a private field inside
 * a system would be invisible state that could silently differ between clients.
 */

import type { ContentRegistry } from '@tzar/content';
import type { EntityId } from '../ids.js';
import type { PathFinder } from '../pathfinding/index.js';
import type { World } from '../world.js';

export interface SystemContext {
  readonly world: World;
  readonly registry: ContentRegistry;
  readonly pathfinder: PathFinder;

  /**
   * Entities that died this tick.
   *
   * Collected rather than removed on the spot: removing an entity while another
   * system iterates the same collection is the classic source of "it works
   * until two units die in the same frame" bugs. The simulation drains this at
   * one defined point in the tick.
   */
  readonly casualties: EntityId[];
}

export function markDead(context: SystemContext, id: EntityId): void {
  if (!context.casualties.includes(id)) context.casualties.push(id);
}
