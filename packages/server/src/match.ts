/**
 * A match: the lobby, and then the lockstep relay.
 *
 * The server never simulates. It collects each player's commands for a turn,
 * waits until every player has submitted, and broadcasts the merged set. That
 * is the entire job — which is why one modest VPS can relay a very large number
 * of concurrent matches, and why an authoritative-server design would be a
 * completely different (and far more expensive) project.
 *
 * The consequence is that the server cannot detect cheating by inspecting
 * state, because it has none. It compares the checksums clients report instead:
 * a client that modifies its simulation diverges and is caught on the next
 * checksum.
 */

import {
  CLIENT_TIMEOUT_MS,
  MAX_PLAYERS_PER_MATCH,
  MAX_TURN_DELAY,
  MIN_TURN_DELAY,
  TURN_DELAY,
  TurnCollector,
} from '@tzar/protocol';
import type {
  LobbySlot,
  MatchId,
  MatchSettings,
  ScheduledCommand,
  ServerMessage,
  StartingPlayer,
} from '@tzar/protocol';
import type { RaceId } from '@tzar/content';
import type { Client } from './client.js';

interface Seat {
  readonly client: Client;
  race: RaceId;
  team: number;
  ready: boolean;
  /** Turns this player has been the one holding everybody up. */
  stalls: number;
}

export type MatchState = 'lobby' | 'running' | 'finished';

const AVAILABLE_RACES: readonly RaceId[] = ['european', 'asian', 'arabian'];

/** Turns a player may hold up the match before being dropped. */
const MAX_CONSECUTIVE_STALLS = 200;

export class Match {
  readonly id: MatchId;
  settings: MatchSettings;
  state: MatchState = 'lobby';

  private readonly seats: Seat[] = [];
  private hostId: string;

  private readonly collector = new TurnCollector();
  /** The next turn to broadcast once every player has submitted. */
  private nextBroadcastTurn = 0;
  private turnDelay = TURN_DELAY;
  private stalledSince: number | null = null;

  /** Reported checksums, keyed by tick then by slot. */
  private readonly checksums = new Map<number, Map<number, number>>();
  private desyncReported = false;

  constructor(id: MatchId, host: Client, settings: MatchSettings) {
    this.id = id;
    this.settings = settings;
    this.hostId = host.id;
    this.addClient(host);
  }

  // --- Lobby ----------------------------------------------------------------

  get playerCount(): number {
    return this.seats.length;
  }

  get isFull(): boolean {
    return this.seats.length >= MAX_PLAYERS_PER_MATCH;
  }

  get hostName(): string {
    return this.seats.find((seat) => seat.client.id === this.hostId)?.client.name ?? 'unknown';
  }

  addClient(client: Client): boolean {
    if (this.isFull || this.state !== 'lobby') return false;

    this.seats.push({
      client,
      // Rotate through the races so a fresh lobby is not three identical
      // players who all have to change it by hand.
      race: AVAILABLE_RACES[this.seats.length % AVAILABLE_RACES.length] as RaceId,
      team: this.seats.length,
      ready: false,
      stalls: 0,
    });
    client.matchId = this.id;
    client.slot = this.seats.length - 1;
    return true;
  }

  removeClient(client: Client, reason: 'quit' | 'timeout' | 'desync'): void {
    const index = this.seats.findIndex((seat) => seat.client.id === client.id);
    if (index < 0) return;

    if (this.state === 'running') {
      // Mid-match: the slot stays so that every other client's player indices,
      // entity ownership and replay stay valid. Renumbering would invalidate
      // every command already scheduled.
      this.broadcast({ type: 'player-left', player: index, reason });
      this.seats[index]!.ready = false;
      this.substituteRemainingTurns(index);
      return;
    }

    this.seats.splice(index, 1);
    for (let i = 0; i < this.seats.length; i++) this.seats[i]!.client.slot = i;

    client.matchId = null;
    client.slot = -1;

    if (client.id === this.hostId && this.seats.length > 0) {
      this.hostId = this.seats[0]!.client.id;
    }
    this.broadcastLobby();
  }

  setRace(client: Client, race: RaceId): void {
    const seat = this.seatOf(client);
    if (!seat || this.state !== 'lobby') return;
    seat.race = race;
    this.broadcastLobby();
  }

  setTeam(client: Client, team: number): void {
    const seat = this.seatOf(client);
    if (!seat || this.state !== 'lobby') return;
    seat.team = Math.max(0, Math.min(MAX_PLAYERS_PER_MATCH - 1, team | 0));
    this.broadcastLobby();
  }

  setReady(client: Client, ready: boolean): void {
    const seat = this.seatOf(client);
    if (!seat || this.state !== 'lobby') return;
    seat.ready = ready;
    this.broadcastLobby();
  }

  isHost(client: Client): boolean {
    return client.id === this.hostId;
  }

  canStart(): boolean {
    return this.state === 'lobby' && this.seats.length >= 1 && this.seats.every((seat) => seat.ready);
  }

  /**
   * Begin the match.
   *
   * Sets the initial turn delay from the worst measured latency. Starting at a
   * delay the connection cannot sustain means stalling from the first second;
   * starting too high means needless input lag for everybody.
   */
  start(): void {
    if (this.state !== 'lobby') return;
    this.state = 'running';
    this.nextBroadcastTurn = 0;
    this.turnDelay = this.delayForLatency(this.worstLatency());

    const players: StartingPlayer[] = this.seats.map((seat) => ({
      clientId: seat.client.id,
      name: seat.client.name,
      race: seat.race,
      team: seat.team,
    }));

    for (let slot = 0; slot < this.seats.length; slot++) {
      this.seats[slot]!.client.send({
        type: 'match-start',
        matchId: this.id,
        settings: this.settings,
        players,
        localPlayer: slot,
        turnDelay: this.turnDelay,
      });
    }
  }

  // --- Relay ----------------------------------------------------------------

  /** Record a player's commands for a turn and broadcast anything now ready. */
  submitTurn(client: Client, turn: number, commands: readonly ScheduledCommand[]): void {
    if (this.state !== 'running') return;

    const slot = this.seats.findIndex((seat) => seat.client.id === client.id);
    if (slot < 0) return;
    // Turns already broadcast cannot be changed. A late duplicate is dropped
    // rather than applied, which would give one client different input from
    // everybody else.
    if (turn < this.nextBroadcastTurn) return;

    // Commands are re-stamped with the slot the server knows this client
    // occupies. Trusting the client's own claim would let anyone issue orders
    // as another player.
    const stamped = commands.map((entry) => ({ player: slot, command: entry.command }));
    this.collector.submit(turn, slot, stamped);
    this.flushReadyTurns();
  }

  /** Broadcast every turn whose submissions are complete. */
  private flushReadyTurns(): void {
    const active = this.activeSlots();

    while (this.collector.isComplete(this.nextBroadcastTurn, active)) {
      const turn = this.nextBroadcastTurn;
      this.broadcast({
        type: 'turn',
        turn,
        commands: this.collector.collect(turn),
        turnDelay: this.turnDelay,
      });
      this.collector.release(turn);
      this.nextBroadcastTurn++;
      this.stalledSince = null;
      for (const seat of this.seats) seat.stalls = 0;
    }
  }

  /**
   * Handle a turn nobody can complete.
   *
   * Called on a timer. A missing submission blocks everyone, so the response is
   * graduated: first raise the turn delay to give the slow client more room,
   * then — if it never recovers — drop it and continue without its input rather
   * than freezing the match forever.
   */
  tickWatchdog(now: number): void {
    if (this.state !== 'running') return;

    const active = this.activeSlots();
    if (active.length === 0) {
      this.state = 'finished';
      return;
    }
    if (this.collector.isComplete(this.nextBroadcastTurn, active)) {
      this.flushReadyTurns();
      return;
    }

    if (this.stalledSince === null) {
      this.stalledSince = now;
      return;
    }

    const missing = this.collector.missing(this.nextBroadcastTurn, active);
    for (const slot of missing) {
      const seat = this.seats[slot];
      if (seat) seat.stalls++;
    }

    // A brief stall is normal jitter. A sustained one means the delay is too
    // low for somebody's connection.
    if (now - this.stalledSince > 1500 && this.turnDelay < MAX_TURN_DELAY) {
      this.turnDelay++;
      this.stalledSince = now;
      return;
    }

    if (now - this.stalledSince > CLIENT_TIMEOUT_MS) {
      for (const slot of missing) {
        const seat = this.seats[slot];
        if (!seat) continue;
        seat.client.send({ type: 'error', detail: 'dropped: too far behind' });
        this.broadcast({ type: 'player-left', player: slot, reason: 'timeout' });
        this.substituteRemainingTurns(slot);
        seat.client.close();
      }
      this.stalledSince = null;
      this.flushReadyTurns();
    }
  }

  /**
   * Fill in empty submissions for a departed player.
   *
   * Their units simply stop taking orders. Removing them from the simulation
   * instead would be a state change the server cannot make — it has no state to
   * change — so the units stay, idle, until something kills them.
   */
  private substituteRemainingTurns(slot: number): void {
    for (let turn = this.nextBroadcastTurn; turn <= this.nextBroadcastTurn + MAX_TURN_DELAY; turn++) {
      this.collector.substituteEmpty(turn, slot);
    }
  }

  /**
   * Compare a reported checksum against the others for that tick.
   *
   * The first tick where two clients disagree is the tick the bug is on. Every
   * later difference is a consequence, so only the first is worth reporting.
   */
  reportChecksum(client: Client, tick: number, digest: number): void {
    if (this.state !== 'running' || this.desyncReported) return;

    const slot = this.seats.findIndex((seat) => seat.client.id === client.id);
    if (slot < 0) return;

    let forTick = this.checksums.get(tick);
    if (!forTick) {
      forTick = new Map();
      this.checksums.set(tick, forTick);
    }
    forTick.set(slot, digest);

    const digests = [...forTick.values()];
    if (digests.length < 2) return;

    if (new Set(digests).size > 1) {
      this.desyncReported = true;
      this.broadcast({
        type: 'desync',
        tick,
        digests: [...forTick.entries()].map(([player, value]) => ({ player, digest: value })),
      });
      return;
    }

    // Everyone agreed. Drop the record so memory does not grow with match
    // length; only unresolved ticks are worth keeping.
    if (digests.length >= this.activeSlots().length) this.checksums.delete(tick);
  }

  // --- Helpers --------------------------------------------------------------

  private activeSlots(): number[] {
    const slots: number[] = [];
    for (let i = 0; i < this.seats.length; i++) {
      const seat = this.seats[i]!;
      if (seat.client.socket.readyState === seat.client.socket.OPEN) slots.push(i);
    }
    return slots;
  }

  private seatOf(client: Client): Seat | undefined {
    return this.seats.find((seat) => seat.client.id === client.id);
  }

  private worstLatency(): number {
    return this.seats.reduce((worst, seat) => Math.max(worst, seat.client.latencyMs), 0);
  }

  /** Turn delay that covers a given round trip, with headroom for jitter. */
  private delayForLatency(latencyMs: number): number {
    const turns = Math.ceil(latencyMs / 150) + 1;
    return Math.max(MIN_TURN_DELAY, Math.min(MAX_TURN_DELAY, turns));
  }

  broadcast(message: ServerMessage): void {
    for (const seat of this.seats) seat.client.send(message);
  }

  broadcastLobby(): void {
    const slots: LobbySlot[] = this.seats.map((seat) => ({
      clientId: seat.client.id,
      name: seat.client.name,
      race: seat.race,
      team: seat.team,
      ready: seat.ready,
      latencyMs: seat.client.latencyMs,
    }));

    this.broadcast({
      type: 'lobby-state',
      matchId: this.id,
      hostId: this.hostId,
      settings: this.settings,
      slots,
    });
  }

  get isEmpty(): boolean {
    return this.seats.length === 0 || this.activeSlots().length === 0;
  }
}
