/**
 * The simulation driver.
 *
 * One `step()` is one tick. Given the same world and the same commands, it
 * produces the same next world on every machine — that guarantee is the entire
 * basis of the multiplayer, and everything in `@tzar/sim` exists to preserve it.
 *
 * **System order is part of the contract.** Reordering these calls changes
 * outcomes: whether a unit that dies this tick still fires the arrow it was
 * winding up, whether a building finished this tick can train immediately.
 * Two clients running different orders desync on the first contested tick. Do
 * not reorder without changing the protocol version.
 */

import type { ContentRegistry } from '@tzar/content';
import { applyCommand, type PlayerCommand } from './commands.js';
import { UnitState } from './entities.js';
import type { SimEvent } from './events.js';
import type { EntityId } from './ids.js';
import { PathFinder } from './pathfinding/index.js';
import { checksumWorld, shouldChecksum } from './checksum.js';
import type { SystemContext } from './systems/context.js';
import { updateCombat } from './systems/combat.js';
import { updateConstruction } from './systems/construction.js';
import { updateGarrison } from './systems/garrison.js';
import { updateGathering } from './systems/gathering.js';
import { updateMovement } from './systems/movement.js';
import { updateCasterUpkeep, updateProduction } from './systems/production.js';
import { updateProjectiles } from './systems/projectiles.js';
import { updateSpells, updateSummonLifetimes } from './systems/spells.js';
import { updateVision } from './systems/vision.js';
import type { World } from './world.js';

export interface StepResult {
  readonly tick: number;
  readonly events: readonly SimEvent[];
  /** Present only on checksum ticks. */
  readonly checksum: number | null;
}

export class Simulation {
  readonly world: World;
  private readonly registry: ContentRegistry;
  private readonly pathfinder: PathFinder;
  private readonly casualties: EntityId[] = [];

  constructor(world: World) {
    this.world = world;
    this.registry = world.registry;
    this.pathfinder = new PathFinder(world.map);
  }

  /**
   * Advance the world by one tick.
   *
   * `commands` are the commands scheduled for *this* tick by the lockstep
   * layer — already ordered by player id, then by arrival, so every client
   * applies them identically.
   */
  step(commands: readonly PlayerCommand[]): StepResult {
    const world = this.world;
    world.events.clear();
    this.casualties.length = 0;

    const context: SystemContext = {
      world,
      registry: this.registry,
      pathfinder: this.pathfinder,
      casualties: this.casualties,
    };

    // 1. Commands first. A player's orders take effect on the tick they were
    //    scheduled for, before anything else moves.
    for (const { player, command } of commands) {
      applyCommand(world, player, command);
    }

    // 2. Intent: what each unit is trying to do, and where that puts it.
    //
    //    Movement runs *before* order transitions, not after. A freshly issued
    //    move order arrives with no path yet; if transitions ran first they
    //    would see "no path, not moving" and retire the order on the very tick
    //    it was given. Letting movement path first means a transition only ever
    //    sees a genuinely finished or genuinely unreachable order.
    updateMovement(context);
    updateOrderTransitions(context);

    // 3. Resolution: combat, flight, and everything that deals damage.
    updateCombat(context);
    updateProjectiles(context);
    updateSpells(context);

    // 4. Economy. After combat, so a worker killed this tick does not also
    //    deliver its load.
    updateGathering(context);
    updateConstruction(context);
    updateProduction(context);
    updateGarrison(context);

    // 5. Upkeep: regeneration, buff expiry, summons timing out.
    updateCasterUpkeep(context);
    updateSummonLifetimes(context);

    // 6. Deaths, collected all tick and applied at one point so that no system
    //    ever walks a collection another system is mutating.
    this.removeCasualties();

    // 7. Derived state.
    updateVision(context);
    this.updateDefeat();

    world.tick++;

    return {
      tick: world.tick,
      events: world.events.drain(),
      checksum: shouldChecksum(world.tick) ? checksumWorld(world) : null,
    };
  }

  /** Run several ticks at once. Used for replay seeking and catch-up. */
  stepMany(ticks: readonly (readonly PlayerCommand[])[]): StepResult[] {
    return ticks.map((commands) => this.step(commands));
  }

  private removeCasualties(): void {
    const world = this.world;

    for (const id of this.casualties) {
      const unit = world.units.get(id);
      if (unit) {
        world.removeUnit(unit, findKiller(world.events.drain(), id));
        continue;
      }
      const building = world.buildings.get(id);
      if (building) world.removeBuilding(building);
    }

    // Anything reduced to zero health outside the combat path — deletion,
    // expired summons, a building crushed by its own destroyed foundation.
    for (const unit of world.units.values()) {
      if (unit.health <= 0 && unit.state !== UnitState.Dead) {
        world.removeUnit(unit, 0 as EntityId);
      }
    }
    for (const building of world.buildings.values()) {
      if (building.health <= 0) world.removeBuilding(building);
    }
  }

  /**
   * Mark players with nothing left as defeated.
   *
   * "Nothing left" means no units and no buildings — losing your castle is
   * survivable if you still have peasants, which is what makes a desperate
   * rebuild a real option rather than a formality.
   */
  private updateDefeat(): void {
    const world = this.world;
    for (const player of world.players) {
      if (player.defeated) continue;
      if (world.hasRemainingAssets(player.id)) continue;
      player.defeated = true;
      world.events.push({ kind: 'player-defeated', owner: player.id });
    }
  }
}

/**
 * Advance orders that complete without a dedicated system.
 *
 * Patrol flipping its endpoints, arrival on a plain `move`, and cleaning up
 * orders whose target no longer exists. Each of these is two lines; a system
 * per order kind would be more machinery than the behaviour deserves.
 */
function updateOrderTransitions(context: SystemContext): void {
  const { world } = context;

  for (const unit of world.units.values()) {
    if (unit.state === UnitState.Dead) continue;
    const order = unit.order;

    switch (order.kind) {
      case 'move':
        if (unit.path === null && unit.state === UnitState.Idle) {
          unit.order = unit.orderQueue.shift() ?? { kind: 'idle' };
        }
        break;

      case 'attack-move':
        if (unit.path === null && unit.state === UnitState.Idle) {
          unit.order = unit.orderQueue.shift() ?? { kind: 'idle' };
        }
        break;

      case 'patrol':
        // Reaching one end turns the unit around. Endpoints swap rather than a
        // "direction" flag so the order stays a pure description of intent.
        if (unit.path === null && unit.state === UnitState.Idle) {
          unit.order = { kind: 'patrol', from: order.to, to: order.from };
        }
        break;

      case 'attack': {
        const target = world.entity(order.target);
        if (!target || target.kind === 'projectile') {
          unit.order = unit.orderQueue.shift() ?? { kind: 'idle' };
        }
        break;
      }

      case 'follow':
        if (!world.units.has(order.target)) {
          unit.order = unit.orderQueue.shift() ?? { kind: 'idle' };
        }
        break;

      case 'idle':
        if (unit.orderQueue.length > 0) {
          unit.order = unit.orderQueue.shift() ?? { kind: 'idle' };
        }
        break;

      default:
        break;
    }
  }
}

/** Recover the killer id from this tick's events, for the death event. */
function findKiller(events: readonly SimEvent[], victim: EntityId): EntityId {
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i];
    if (event?.kind === 'attack-landed' && event.target === victim) return event.attacker;
  }
  return 0 as EntityId;
}
