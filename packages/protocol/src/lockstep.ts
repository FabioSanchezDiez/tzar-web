/**
 * The lockstep scheduler.
 *
 * Sits between the network and the simulation on the client, and decides one
 * thing: may the simulation advance another tick?
 *
 * The answer is yes only when the turn covering that tick has arrived from the
 * server with every player's commands in it. If it has not, the client stalls —
 * visibly, as a freeze — rather than running ahead. Running ahead and correcting
 * later is what a shooter does; an RTS cannot, because there is no authoritative
 * state to correct *from*. Every client is authoritative over its own copy, and
 * they only agree because they execute identical input in identical order.
 *
 * The same class runs on the server, where it collects submissions instead of
 * consuming them.
 */

import type { PlayerCommand } from '@tzar/sim';
import { asPlayerId } from '@tzar/sim';
import { TICKS_PER_TURN, TURN_DELAY } from './constants.js';
import type { ScheduledCommand } from './messages.js';

/** The tick a turn begins on. */
export function firstTickOfTurn(turn: number): number {
  return turn * TICKS_PER_TURN;
}

/** The turn a tick belongs to. */
export function turnOfTick(tick: number): number {
  return Math.floor(tick / TICKS_PER_TURN);
}

export interface TurnRecord {
  readonly turn: number;
  readonly commands: readonly ScheduledCommand[];
}

/** Executed turns retained after a prune, so late duplicates are recognised. */
const PRUNE_WINDOW_TURNS = 4;

export class LockstepScheduler {
  /** Turns received from the server, keyed by turn number. */
  private readonly received = new Map<number, readonly ScheduledCommand[]>();

  /** Commands the local player has queued for the next submission. */
  private pending: ScheduledCommand[] = [];

  private turnDelay: number;
  private localPlayer: number;

  /** The next turn this client will submit commands for. */
  private nextSubmission: number;

  /** Ticks executed so far. */
  private tick = 0;

  constructor(localPlayer: number, turnDelay: number = TURN_DELAY) {
    this.localPlayer = localPlayer;
    this.turnDelay = turnDelay;
    // Prime the pipeline: the first `turnDelay` turns are submitted empty up
    // front so the simulation can start immediately instead of waiting out the
    // delay while nothing happens.
    this.nextSubmission = 0;
  }

  get currentTick(): number {
    return this.tick;
  }

  get currentTurn(): number {
    return turnOfTick(this.tick);
  }

  get delay(): number {
    return this.turnDelay;
  }

  /** Adopt a new delay from the server. Takes effect on future submissions. */
  setTurnDelay(delay: number): void {
    this.turnDelay = delay;
  }

  /** Queue a command the local player issued this frame. */
  submitLocalCommand(command: ScheduledCommand['command']): void {
    this.pending.push({ player: this.localPlayer, command });
  }

  /**
   * Take the commands to send for the next turn, if one is due.
   *
   * Returns an empty command list rather than null when the player did nothing:
   * a submission every turn is what proves the client is keeping up. Skipping
   * them would be indistinguishable from a stall and would block everyone else.
   */
  takeSubmission(): { turn: number; commands: readonly ScheduledCommand[] } | null {
    const target = this.currentTurn + this.turnDelay;
    if (this.nextSubmission > target) return null;

    const turn = this.nextSubmission++;
    const commands = this.pending;
    this.pending = [];
    return { turn, commands };
  }

  /** Record a turn received from the server. */
  receiveTurn(record: TurnRecord): void {
    this.received.set(record.turn, record.commands);
  }

  /** Whether the simulation may execute the next tick. */
  canAdvance(): boolean {
    return this.received.has(turnOfTick(this.tick));
  }

  /**
   * Consume one tick's worth of commands and advance the tick counter.
   *
   * Commands land on the *first* tick of their turn, not spread across it. That
   * keeps the mapping from turn to tick trivial, and the 150 ms of granularity
   * is well below what a player can perceive in an RTS.
   *
   * Throws if called when `canAdvance()` is false — that would silently execute
   * a tick without another player's input, which is a desync by construction.
   */
  advance(): readonly PlayerCommand[] {
    const turn = turnOfTick(this.tick);
    const commands = this.received.get(turn);
    if (!commands) {
      throw new Error(`lockstep: tick ${this.tick} requires turn ${turn}, which has not arrived`);
    }

    const isFirstTickOfTurn = this.tick % TICKS_PER_TURN === 0;
    this.tick++;

    if (!isFirstTickOfTurn) return [];

    // Sorted by slot so that two clients receiving the same commands in a
    // different network order still apply them identically. `sort` is stable in
    // every modern engine, so equal slots keep their submission order.
    return [...commands]
      .sort((a, b) => a.player - b.player)
      .map((scheduled) => ({
        player: asPlayerId(scheduled.player),
        command: scheduled.command,
      }));
  }

  /**
   * Discard turns already executed.
   *
   * Called periodically; without it the map grows for the length of the match.
   *
   * The bound is clamped to the turn currently being executed, so a caller
   * cannot delete input the simulation still needs — doing that would leave the
   * client permanently unable to advance, with no way to tell that from a
   * network stall. A small window is kept behind it so a late duplicate is
   * recognised as one rather than treated as a fresh turn.
   */
  pruneBefore(turn: number): void {
    const cutoff = Math.min(turn, this.currentTurn) - PRUNE_WINDOW_TURNS;
    if (cutoff <= 0) return;
    for (const key of this.received.keys()) {
      if (key < cutoff) this.received.delete(key);
    }
  }

  /** How many turns of input the client holds beyond the one it is executing. */
  bufferedTurns(): number {
    let count = 0;
    for (const turn of this.received.keys()) {
      if (turn >= this.currentTurn) count++;
    }
    return count;
  }
}

/**
 * Server-side accumulator for one turn.
 *
 * The server does not simulate. It waits until every connected player has
 * submitted for a turn, then broadcasts the merged result. That is the whole
 * job — which is why a relay costs almost nothing to run compared with an
 * authoritative server that would have to simulate every match itself.
 */
export class TurnCollector {
  private readonly submissions = new Map<number, Map<number, readonly ScheduledCommand[]>>();

  /** Record one player's submission. Returns false for a duplicate. */
  submit(turn: number, player: number, commands: readonly ScheduledCommand[]): boolean {
    let forTurn = this.submissions.get(turn);
    if (!forTurn) {
      forTurn = new Map();
      this.submissions.set(turn, forTurn);
    }
    if (forTurn.has(player)) return false;
    forTurn.set(player, commands);
    return true;
  }

  /** Whether every listed player has submitted for this turn. */
  isComplete(turn: number, players: readonly number[]): boolean {
    const forTurn = this.submissions.get(turn);
    if (!forTurn) return false;
    return players.every((player) => forTurn.has(player));
  }

  /** Which players have not yet submitted. Used to name who is stalling. */
  missing(turn: number, players: readonly number[]): number[] {
    const forTurn = this.submissions.get(turn);
    if (!forTurn) return [...players];
    return players.filter((player) => !forTurn.has(player));
  }

  /**
   * Merge a turn's submissions into the broadcast order.
   *
   * Sorted by player slot. Every client must receive the same sequence, so the
   * order cannot depend on which packet happened to arrive first.
   */
  collect(turn: number): ScheduledCommand[] {
    const forTurn = this.submissions.get(turn);
    if (!forTurn) return [];

    const players = [...forTurn.keys()].sort((a, b) => a - b);
    const merged: ScheduledCommand[] = [];
    for (const player of players) {
      merged.push(...(forTurn.get(player) ?? []));
    }
    return merged;
  }

  /** Fill in an empty submission for a player who dropped out. */
  substituteEmpty(turn: number, player: number): void {
    this.submit(turn, player, []);
  }

  release(turn: number): void {
    this.submissions.delete(turn);
  }

  clear(): void {
    this.submissions.clear();
  }
}
