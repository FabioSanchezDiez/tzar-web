/**
 * The game loop.
 *
 * Fixed-timestep simulation, decoupled render. The simulation advances in whole
 * 50 ms ticks and never in fractions; the renderer draws as often as the
 * display allows and interpolates between the last two ticks.
 *
 * The coupling to the network is the important part. In a multiplayer match the
 * loop may only step a tick once the lockstep scheduler has that turn's input
 * from every player. When it does not, the game visibly freezes. That is
 * correct behaviour, not a bug to paper over: running ahead and reconciling
 * later is impossible here, because no client is authoritative and there is
 * nothing to reconcile *against*.
 */

import { MS_PER_TICK, getContentRegistry } from '@tzar/content';
import type { ContentRegistry } from '@tzar/content';
import type { LockstepScheduler } from '@tzar/protocol';
import {
  Simulation,
  World,
  asPlayerId,
  checksumWorld,
  generateSkirmishMap,
  populateResources,
  shouldChecksum,
  type Command,
  type PlayerCommand,
  type SimEvent,
} from '@tzar/sim';
import type { Connection } from './net/connection.js';
import { AudioEngine } from './audio/audio.js';
import { InputController } from './input/input.js';
import { Minimap } from './render/minimap.js';
import { Renderer } from './render/renderer.js';

export interface GameOptions {
  readonly canvas: HTMLCanvasElement;
  readonly minimapCanvas: HTMLCanvasElement;
  readonly mapWidth: number;
  readonly mapHeight: number;
  readonly seed: number;
  readonly startingWorkers: number;
  readonly players: readonly { race: string; team: number; name: string }[];
  readonly localPlayer: number;
  /** Absent for a local game against nobody; present for a networked match. */
  readonly network?: {
    readonly connection: Connection;
    readonly scheduler: LockstepScheduler;
  };
}

/**
 * How far behind real time the loop will try to catch up in one frame.
 *
 * Without a cap, a tab that was backgrounded for a minute would try to run
 * 1200 ticks in one frame and lock the browser. Dropping the excess means the
 * match effectively pauses while backgrounded, which is what players expect.
 */
const MAX_CATCHUP_TICKS = 8;

export class Game {
  readonly simulation: Simulation;
  readonly renderer: Renderer;
  readonly minimap: Minimap;
  readonly input: InputController;
  readonly audio = new AudioEngine();
  readonly registry: ContentRegistry;
  readonly localPlayer: number;

  private readonly options: GameOptions;
  private accumulatorMs = 0;
  private lastFrameAt = 0;
  private running = false;
  private frameHandle = 0;

  /** Set when the loop is waiting on the network rather than on time. */
  stalledOnNetwork = false;
  lastEvents: readonly SimEvent[] = [];

  constructor(options: GameOptions) {
    this.options = options;
    this.registry = getContentRegistry();
    this.localPlayer = options.localPlayer;

    const map = generateSkirmishMap({
      width: options.mapWidth,
      height: options.mapHeight,
      playerCount: options.players.length,
      seed: options.seed,
    });

    const world = new World({
      map,
      registry: this.registry,
      seed: options.seed,
      players: options.players.map((player) => ({
        race: player.race,
        team: player.team,
        name: player.name,
      })),
    });
    populateResources(world, this.registry);
    world.placeStartingForces(options.startingWorkers);

    this.simulation = new Simulation(world);
    this.renderer = new Renderer(options.canvas, world, this.registry);
    this.minimap = new Minimap(options.minimapCanvas, world);

    this.input = new InputController({
      world,
      registry: this.registry,
      camera: this.renderer.camera,
      canvas: options.canvas,
      localPlayer: options.localPlayer,
      send: (command) => this.sendCommand(command),
    });

    // Open on the player's own castle rather than the map centre.
    const start = map.metadata.startPositions[options.localPlayer];
    if (start) this.renderer.camera.centreOnTile(start.tx, start.ty);
  }

  /**
   * Look for assets extracted from the player's own copy of the game.
   *
   * Deliberately not awaited by the caller before the first frame: a player
   * without extracted assets should not wait on a request that is going to 404,
   * and one with them sees placeholders for a few frames at worst.
   */
  async loadAssets(): Promise<boolean> {
    const found = await this.renderer.library.load();
    if (!found) return false;

    this.renderer.atlas.useLibrary(this.renderer.library);
    await this.audio.loadSamples(this.renderer.library.soundFiles);
    return true;
  }

  get world(): World {
    return this.simulation.world;
  }

  /**
   * Send a command.
   *
   * In a networked match it goes to the scheduler and takes effect a couple of
   * turns later. In a local game it is applied on the next tick. Either way it
   * is never applied here and now — keeping the two paths identical is what
   * stops single-player-only bugs from hiding until the first online match.
   */
  sendCommand(command: Command): void {
    const network = this.options.network;
    if (network) {
      network.scheduler.submitLocalCommand(command);
      return;
    }
    this.localQueue.push({ player: asPlayerId(this.localPlayer), command });
  }

  private readonly localQueue: PlayerCommand[] = [];

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastFrameAt = performance.now();
    this.frameHandle = requestAnimationFrame((now) => this.frame(now));
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.frameHandle);
  }

  private frame(now: number): void {
    if (!this.running) return;

    const deltaMs = Math.min(250, now - this.lastFrameAt);
    this.lastFrameAt = now;
    this.accumulatorMs += deltaMs;

    this.input.updateCamera(deltaMs / 1000);

    let ticksThisFrame = 0;
    while (this.accumulatorMs >= MS_PER_TICK && ticksThisFrame < MAX_CATCHUP_TICKS) {
      if (!this.stepOnce()) break;
      this.accumulatorMs -= MS_PER_TICK;
      ticksThisFrame++;
    }

    // Drop any backlog beyond what we are willing to catch up on, or the loop
    // spends every subsequent frame trying to pay off a debt it cannot clear.
    if (this.accumulatorMs > MS_PER_TICK * MAX_CATCHUP_TICKS) {
      this.accumulatorMs = MS_PER_TICK;
    }

    const alpha = Math.max(0, Math.min(1, this.accumulatorMs / MS_PER_TICK));
    this.render(alpha);

    this.frameHandle = requestAnimationFrame((next) => this.frame(next));
  }

  /** Advance one tick if allowed. Returns false when blocked on the network. */
  private stepOnce(): boolean {
    const network = this.options.network;

    if (!network) {
      this.renderer.captureSnapshot(this.world);
      const commands = this.localQueue.splice(0, this.localQueue.length);
      this.lastEvents = this.simulation.step(commands).events;
      this.audio.handleEvents(this.lastEvents, this.localPlayer);
      return true;
    }

    const { scheduler, connection } = network;

    // Always submit, even with nothing to say: an empty submission is how the
    // relay knows this client is alive and keeping up.
    const submission = scheduler.takeSubmission();
    if (submission) {
      connection.send({
        type: 'turn-commands',
        turn: submission.turn,
        commands: submission.commands.map((entry) => entry.command),
      });
    }

    if (!scheduler.canAdvance()) {
      this.stalledOnNetwork = true;
      return false;
    }
    this.stalledOnNetwork = false;

    this.renderer.captureSnapshot(this.world);
    const commands = scheduler.advance();
    const result = this.simulation.step(commands);
    this.lastEvents = result.events;
    this.audio.handleEvents(result.events, this.localPlayer);

    if (result.checksum !== null) {
      connection.send({ type: 'checksum', tick: result.tick, digest: result.checksum });
    }
    if (shouldChecksum(result.tick)) scheduler.pruneBefore(scheduler.currentTurn);

    return true;
  }

  private render(alpha: number): void {
    const team = this.world.player(asPlayerId(this.localPlayer)).team;

    this.renderer.render(
      this.world,
      {
        viewTeam: team,
        selection: this.input.selection as ReadonlySet<number>,
        dragRect: this.input.dragRect,
        placement: this.input.placementPreview(),
        showGrid: false,
      },
      alpha,
    );

    this.minimap.render(team, this.renderer.camera);
  }

  /** Recompute the checksum on demand, for the debug overlay. */
  debugChecksum(): string {
    return checksumWorld(this.world).toString(16).padStart(8, '0');
  }

  resize(width: number, height: number): void {
    this.renderer.resize(width, height, window.devicePixelRatio || 1);
  }
}
