/**
 * The hub: connection handling, the handshake, and routing to matches.
 */

import { randomUUID } from 'node:crypto';
import {
  CLIENT_TIMEOUT_MS,
  HEARTBEAT_INTERVAL_MS,
  MAX_CHAT_LENGTH,
  MAX_PLAYERS_PER_MATCH,
  PROTOCOL_VERSION,
  decodeClientMessage,
  sanitiseText,
} from '@tzar/protocol';
import type { ClientMessage, MatchSettings, MatchSummary } from '@tzar/protocol';
import { getContentRegistry } from '@tzar/content';
import type { WebSocket } from 'ws';
import { Client } from './client.js';
import { Match } from './match.js';

const CONTENT_HASH = getContentRegistry().contentHash();

/** How often the watchdog runs. Fine-grained enough to react, cheap to run. */
const WATCHDOG_INTERVAL_MS = 250;

export class Hub {
  private readonly clients = new Map<string, Client>();
  private readonly matches = new Map<string, Match>();
  private pingNonce = 1;
  private timer: ReturnType<typeof setInterval> | null = null;

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), WATCHDOG_INTERVAL_MS);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  accept(socket: WebSocket): void {
    const client = new Client(randomUUID(), socket);
    this.clients.set(client.id, client);

    socket.on('message', (data: unknown) => {
      const raw = typeof data === 'string' ? data : String(data);
      this.handleRaw(client, raw);
    });
    socket.on('close', () => this.disconnect(client, 'quit'));
    socket.on('error', () => this.disconnect(client, 'quit'));
  }

  private handleRaw(client: Client, raw: string): void {
    client.touch(Date.now());

    const message = decodeClientMessage(raw);
    if (!message) {
      // Malformed input is not fatal — a client on a slightly different build
      // may send something we do not understand. Tell it and carry on.
      client.send({ type: 'error', detail: 'malformed message' });
      return;
    }

    if (!client.handshaken && message.type !== 'hello') {
      client.reject('protocol-mismatch', 'expected hello first');
      return;
    }

    try {
      this.handle(client, message);
    } catch (error) {
      // One client's bad input must never take down the process and with it
      // every other match on the server.
      const detail = error instanceof Error ? error.message : 'internal error';
      client.send({ type: 'error', detail });
    }
  }

  private handle(client: Client, message: ClientMessage): void {
    switch (message.type) {
      case 'hello':
        this.handleHello(client, message);
        return;

      case 'list-matches':
        client.send({ type: 'match-list', matches: this.summaries() });
        return;

      case 'create-match':
        this.createMatch(client, message.settings);
        return;

      case 'join-match':
        this.joinMatch(client, message.matchId);
        return;

      case 'leave-match':
        this.leaveMatch(client, 'quit');
        return;

      case 'set-race':
        this.matchOf(client)?.setRace(client, message.race);
        return;

      case 'set-team':
        this.matchOf(client)?.setTeam(client, message.team);
        return;

      case 'set-ready':
        this.matchOf(client)?.setReady(client, message.ready);
        return;

      case 'start-match': {
        const match = this.matchOf(client);
        if (!match) return;
        if (!match.isHost(client)) {
          client.reject('not-host', 'only the host may start the match');
          return;
        }
        if (!match.canStart()) {
          client.send({ type: 'error', detail: 'not everybody is ready' });
          return;
        }
        match.start();
        return;
      }

      case 'turn-commands':
        this.matchOf(client)?.submitTurn(client, message.turn, message.commands.map((command) => ({
          player: client.slot,
          command,
        })));
        return;

      case 'checksum':
        this.matchOf(client)?.reportChecksum(client, message.tick, message.digest);
        return;

      case 'chat': {
        const match = this.matchOf(client);
        if (!match) return;
        match.broadcast({
          type: 'chat',
          from: client.id,
          name: client.name,
          text: sanitiseText(message.text, MAX_CHAT_LENGTH),
        });
        return;
      }

      case 'pong':
        client.completePing(message.nonce, Date.now());
        return;
    }
  }

  private handleHello(client: Client, message: Extract<ClientMessage, { type: 'hello' }>): void {
    if (message.protocolVersion !== PROTOCOL_VERSION) {
      client.reject(
        'protocol-mismatch',
        `server speaks protocol ${PROTOCOL_VERSION}, client speaks ${message.protocolVersion}`,
      );
      return;
    }

    // Different content means a guaranteed desync on the first contested tick.
    // Refusing here turns a baffling mid-match divergence into a clear message
    // before anybody has played.
    if (message.contentHash !== CONTENT_HASH) {
      client.reject(
        'content-mismatch',
        'client and server have different game content; update one of them',
      );
      return;
    }

    client.setName(message.name);
    client.handshaken = true;
    client.send({ type: 'welcome', clientId: client.id, protocolVersion: PROTOCOL_VERSION });
    client.send({ type: 'match-list', matches: this.summaries() });
  }

  private createMatch(client: Client, settings: MatchSettings): void {
    this.leaveMatch(client, 'quit');

    const match = new Match(randomUUID().slice(0, 8), client, normaliseSettings(settings));
    this.matches.set(match.id, match);
    match.broadcastLobby();
  }

  private joinMatch(client: Client, matchId: string): void {
    const match = this.matches.get(matchId);
    if (!match) {
      client.send({ type: 'rejected', reason: 'match-not-found', detail: matchId });
      return;
    }
    if (match.state !== 'lobby') {
      client.send({ type: 'rejected', reason: 'match-in-progress', detail: matchId });
      return;
    }
    if (match.isFull) {
      client.send({ type: 'rejected', reason: 'match-full', detail: matchId });
      return;
    }

    this.leaveMatch(client, 'quit');
    match.addClient(client);
    match.broadcastLobby();
  }

  private leaveMatch(client: Client, reason: 'quit' | 'timeout' | 'desync'): void {
    const match = this.matchOf(client);
    if (!match) return;

    match.removeClient(client, reason);
    if (match.isEmpty) this.matches.delete(match.id);
  }

  private disconnect(client: Client, reason: 'quit' | 'timeout' | 'desync'): void {
    this.leaveMatch(client, reason);
    this.clients.delete(client.id);
  }

  private matchOf(client: Client): Match | undefined {
    return client.matchId ? this.matches.get(client.matchId) : undefined;
  }

  private summaries(): MatchSummary[] {
    return [...this.matches.values()].map((match) => ({
      matchId: match.id,
      hostName: match.hostName,
      playerCount: match.playerCount,
      maxPlayers: MAX_PLAYERS_PER_MATCH,
      inProgress: match.state === 'running',
    }));
  }

  private tick(): void {
    const now = Date.now();

    for (const match of this.matches.values()) {
      match.tickWatchdog(now);
      if (match.state === 'finished' || match.isEmpty) this.matches.delete(match.id);
    }

    // Heartbeat and timeout sweep, aligned so a ping goes out roughly every
    // HEARTBEAT_INTERVAL_MS without needing a second timer.
    if (now % HEARTBEAT_INTERVAL_MS < WATCHDOG_INTERVAL_MS) {
      const nonce = this.pingNonce++;
      for (const client of this.clients.values()) {
        if (now - client.lastSeenAt > CLIENT_TIMEOUT_MS) {
          this.disconnect(client, 'timeout');
          client.close();
          continue;
        }
        client.startPing(nonce, now);
      }
    }
  }

  get stats(): { clients: number; matches: number } {
    return { clients: this.clients.size, matches: this.matches.size };
  }
}

/** Clamp settings so a hostile or buggy client cannot request a 10000² map. */
function normaliseSettings(settings: MatchSettings): MatchSettings {
  return {
    mapWidth: clamp(settings.mapWidth ?? 128, 64, 256),
    mapHeight: clamp(settings.mapHeight ?? 128, 64, 256),
    seed: Number.isInteger(settings.seed) ? settings.seed | 0 : (Math.random() * 2 ** 31) | 0,
    startingWorkers: clamp(settings.startingWorkers ?? 5, 1, 20),
    ...(settings.forcedElitePath ? { forcedElitePath: settings.forcedElitePath } : {}),
  };
}

function clamp(value: number, lo: number, hi: number): number {
  if (!Number.isFinite(value)) return lo;
  return Math.max(lo, Math.min(hi, Math.round(value)));
}
