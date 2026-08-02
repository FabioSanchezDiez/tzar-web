/**
 * End-to-end lockstep test.
 *
 * Two real WebSocket clients connect to a real relay, negotiate a lobby, start
 * a match and drive two independent simulations through the turn scheduler.
 * If they finish on the same checksum, the multiplayer design works: no world
 * state ever crossed the wire, only commands.
 *
 * This is the test that would catch a determinism regression before players do.
 */

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket, WebSocketServer } from 'ws';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getContentRegistry } from '@tzar/content';
import { Vec2 } from '@tzar/core';
import {
  LockstepScheduler,
  PROTOCOL_VERSION,
  TICKS_PER_TURN,
  decodeServerMessage,
  encode,
} from '@tzar/protocol';
import type { ClientMessage, MatchSettings, ServerMessage } from '@tzar/protocol';
import {
  Simulation,
  World,
  checksumWorld,
  generateSkirmishMap,
  populateResources,
  type Command,
} from '@tzar/sim';
import { Hub } from './hub.js';

const registry = getContentRegistry();

let http: Server;
let wss: WebSocketServer;
let hub: Hub;
let url = '';

beforeEach(async () => {
  hub = new Hub();
  hub.start();
  http = createServer();
  wss = new WebSocketServer({ server: http });
  wss.on('connection', (socket) => hub.accept(socket));

  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const address = http.address() as AddressInfo;
  url = `ws://127.0.0.1:${address.port}`;
});

afterEach(async () => {
  hub.stop();
  // Terminate rather than close: `http.close` waits for open sockets, and a
  // test that left one connected would hang the whole suite in teardown.
  for (const socket of wss.clients) socket.terminate();
  await new Promise<void>((resolve) => wss.close(() => resolve()));
  await new Promise<void>((resolve) => http.close(() => resolve()));
});

/** A minimal test client: connects, buffers messages, and awaits by type. */
class TestClient {
  private readonly socket: WebSocket;
  private readonly inbox: ServerMessage[] = [];
  private readonly waiters: Array<{ type: string; resolve: (message: ServerMessage) => void }> = [];

  constructor(socket: WebSocket) {
    this.socket = socket;
    socket.on('message', (data) => {
      const message = decodeServerMessage(String(data));
      if (!message) return;

      // Answer pings automatically so the relay's timeout sweep never fires
      // mid-test.
      if (message.type === 'ping') {
        this.send({ type: 'pong', nonce: message.nonce });
        return;
      }

      const waiterIndex = this.waiters.findIndex((waiter) => waiter.type === message.type);
      if (waiterIndex >= 0) {
        const [waiter] = this.waiters.splice(waiterIndex, 1);
        waiter!.resolve(message);
        return;
      }
      this.inbox.push(message);
    });
  }

  static async connect(target: string, name: string): Promise<TestClient> {
    const socket = new WebSocket(target);
    await new Promise<void>((resolve, reject) => {
      socket.once('open', () => resolve());
      socket.once('error', reject);
    });

    const client = new TestClient(socket);
    client.send({
      type: 'hello',
      protocolVersion: PROTOCOL_VERSION,
      contentHash: registry.contentHash(),
      name,
    });
    await client.waitFor('welcome');
    return client;
  }

  send(message: ClientMessage): void {
    this.socket.send(encode(message));
  }

  async waitFor<T extends ServerMessage['type']>(
    type: T,
    timeoutMs = 5000,
  ): Promise<Extract<ServerMessage, { type: T }>> {
    const buffered = this.inbox.findIndex((message) => message.type === type);
    if (buffered >= 0) {
      const [message] = this.inbox.splice(buffered, 1);
      return message as Extract<ServerMessage, { type: T }>;
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timed out waiting for "${type}"`)), timeoutMs);
      this.waiters.push({
        type,
        resolve: (message) => {
          clearTimeout(timer);
          resolve(message as Extract<ServerMessage, { type: T }>);
        },
      });
    });
  }

  close(): void {
    this.socket.close();
  }
}

/**
 * Wait until the lobby reports every slot ready.
 *
 * Two clients sending `set-ready` produce two `lobby-state` broadcasts, and
 * there is no ordering guarantee between separate connections — so waiting for
 * a single one and then starting is a race the test would lose intermittently.
 */
async function awaitAllReady(client: TestClient, expectedSlots: number): Promise<void> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const lobby = await client.waitFor('lobby-state');
    if (lobby.slots.length === expectedSlots && lobby.slots.every((slot) => slot.ready)) return;
  }
  throw new Error('lobby never reached the all-ready state');
}

const SETTINGS: MatchSettings = {
  mapWidth: 96,
  mapHeight: 96,
  seed: 20260802,
  startingWorkers: 5,
};

/** Build the world exactly as `match-start` describes it. */
function buildSimulation(
  settings: MatchSettings,
  players: readonly { race: string; team: number; name: string }[],
): Simulation {
  const map = generateSkirmishMap({
    width: settings.mapWidth,
    height: settings.mapHeight,
    playerCount: players.length,
    seed: settings.seed,
  });
  const world = new World({
    map,
    registry,
    seed: settings.seed,
    players: players.map((player) => ({
      race: player.race,
      team: player.team,
      name: player.name,
    })),
  });
  populateResources(world, registry);
  world.placeStartingForces(settings.startingWorkers);
  return new Simulation(world);
}

describe('handshake', () => {
  it('accepts a matching protocol and content hash', async () => {
    const client = await TestClient.connect(url, 'Fabio');
    client.close();
  });

  it('refuses a client on a different protocol version', async () => {
    const socket = new WebSocket(url);
    await new Promise<void>((resolve) => socket.once('open', () => resolve()));

    const rejection = new Promise<ServerMessage>((resolve) => {
      socket.on('message', (data) => {
        const message = decodeServerMessage(String(data));
        if (message?.type === 'rejected') resolve(message);
      });
    });

    socket.send(
      encode({
        type: 'hello',
        protocolVersion: PROTOCOL_VERSION + 1,
        contentHash: registry.contentHash(),
        name: 'Old Client',
      }),
    );

    const message = await rejection;
    expect(message.type === 'rejected' && message.reason).toBe('protocol-mismatch');
    socket.close();
  });

  it('refuses a client whose content differs', async () => {
    const socket = new WebSocket(url);
    await new Promise<void>((resolve) => socket.once('open', () => resolve()));

    const rejection = new Promise<ServerMessage>((resolve) => {
      socket.on('message', (data) => {
        const message = decodeServerMessage(String(data));
        if (message?.type === 'rejected') resolve(message);
      });
    });

    // A modded or outdated client would desync on the first contested tick.
    // Catching it in the handshake is the difference between a clear error and
    // a baffling mid-match divergence.
    socket.send(
      encode({
        type: 'hello',
        protocolVersion: PROTOCOL_VERSION,
        contentHash: registry.contentHash() ^ 0xff,
        name: 'Modded',
      }),
    );

    const message = await rejection;
    expect(message.type === 'rejected' && message.reason).toBe('content-mismatch');
    socket.close();
  });
});

describe('lobby', () => {
  it('lets a second player find and join a match', async () => {
    const host = await TestClient.connect(url, 'Host');
    host.send({ type: 'create-match', settings: SETTINGS });
    await host.waitFor('lobby-state');

    const guest = await TestClient.connect(url, 'Guest');
    guest.send({ type: 'list-matches' });
    const list = await guest.waitFor('match-list');
    expect(list.matches).toHaveLength(1);

    guest.send({ type: 'join-match', matchId: list.matches[0]!.matchId });
    const lobby = await guest.waitFor('lobby-state');
    expect(lobby.slots).toHaveLength(2);
    expect(lobby.slots.map((slot) => slot.name)).toEqual(['Host', 'Guest']);

    host.close();
    guest.close();
  });

  it('refuses to start until everybody is ready', async () => {
    const host = await TestClient.connect(url, 'Host');
    host.send({ type: 'create-match', settings: SETTINGS });
    await host.waitFor('lobby-state');

    host.send({ type: 'start-match' });
    const error = await host.waitFor('error');
    expect(error.detail).toMatch(/ready/);

    host.close();
  });

  it('refuses a non-host trying to start the match', async () => {
    const host = await TestClient.connect(url, 'Host');
    host.send({ type: 'create-match', settings: SETTINGS });
    const lobby = await host.waitFor('lobby-state');

    const guest = await TestClient.connect(url, 'Guest');
    guest.send({ type: 'join-match', matchId: lobby.matchId });
    await guest.waitFor('lobby-state');

    guest.send({ type: 'start-match' });
    const rejection = await guest.waitFor('rejected');
    expect(rejection.reason).toBe('not-host');

    host.close();
  });
});

describe('lockstep relay', () => {
  it('drives two independent simulations to an identical state', async () => {
    const host = await TestClient.connect(url, 'Host');
    host.send({ type: 'create-match', settings: SETTINGS });
    const lobby = await host.waitFor('lobby-state');

    const guest = await TestClient.connect(url, 'Guest');
    guest.send({ type: 'join-match', matchId: lobby.matchId });
    await guest.waitFor('lobby-state');

    host.send({ type: 'set-ready', ready: true });
    guest.send({ type: 'set-ready', ready: true });
    await awaitAllReady(host, 2);

    host.send({ type: 'start-match' });
    const hostStart = await host.waitFor('match-start');
    const guestStart = await guest.waitFor('match-start');

    // Both clients must be told exactly the same thing about the world, and
    // differ only in which slot is theirs.
    expect(hostStart.settings).toEqual(guestStart.settings);
    expect(hostStart.players).toEqual(guestStart.players);
    expect(hostStart.localPlayer).toBe(0);
    expect(guestStart.localPlayer).toBe(1);

    const hostSim = buildSimulation(hostStart.settings, hostStart.players);
    const guestSim = buildSimulation(guestStart.settings, guestStart.players);

    const hostScheduler = new LockstepScheduler(0, hostStart.turnDelay);
    const guestScheduler = new LockstepScheduler(1, guestStart.turnDelay);

    const peers = [
      { client: host, scheduler: hostScheduler, simulation: hostSim, slot: 0 },
      { client: guest, scheduler: guestScheduler, simulation: guestSim, slot: 1 },
    ];

    const TOTAL_TURNS = 25;

    for (let round = 0; round < TOTAL_TURNS; round++) {
      // Each client issues a command of its own, so the turns actually carry
      // input from both sides rather than being empty.
      for (const peer of peers) {
        const units = [...peer.simulation.world.units.values()]
          .filter((unit) => unit.owner === peer.slot)
          .map((unit) => unit.id)
          .slice(0, 2);

        if (units.length > 0 && round % 4 === 0) {
          const command: Command = {
            kind: 'move',
            units,
            target: Vec2.tileCenter(20 + round + peer.slot * 3, 30 + round),
            queued: false,
          };
          peer.scheduler.submitLocalCommand(command);
        }

        const submission = peer.scheduler.takeSubmission();
        if (submission) {
          peer.client.send({
            type: 'turn-commands',
            turn: submission.turn,
            commands: submission.commands.map((entry) => entry.command),
          });
        }
      }

      // Both clients must receive the relayed turn before either may execute
      // it. That wait is lockstep.
      for (const peer of peers) {
        const turn = await peer.client.waitFor('turn');
        peer.scheduler.receiveTurn({ turn: turn.turn, commands: turn.commands });
      }

      for (const peer of peers) {
        while (peer.scheduler.canAdvance() && peer.scheduler.currentTurn <= round) {
          const commands = peer.scheduler.advance();
          peer.simulation.step(commands);
        }
      }
    }

    const hostDigest = checksumWorld(hostSim.world);
    const guestDigest = checksumWorld(guestSim.world);

    expect(hostSim.world.tick).toBe(guestSim.world.tick);
    expect(hostSim.world.tick).toBeGreaterThan(TOTAL_TURNS * TICKS_PER_TURN - TICKS_PER_TURN * 2);
    expect(hostDigest).toBe(guestDigest);

    host.close();
    guest.close();
  }, 30_000);

  it('re-stamps commands with the sender slot the server knows', async () => {
    const host = await TestClient.connect(url, 'Host');
    host.send({ type: 'create-match', settings: SETTINGS });
    const lobby = await host.waitFor('lobby-state');

    const guest = await TestClient.connect(url, 'Guest');
    guest.send({ type: 'join-match', matchId: lobby.matchId });
    await guest.waitFor('lobby-state');

    host.send({ type: 'set-ready', ready: true });
    guest.send({ type: 'set-ready', ready: true });
    await awaitAllReady(host, 2);
    host.send({ type: 'start-match' });
    await host.waitFor('match-start');
    await guest.waitFor('match-start');

    // The guest submits a command; the relay must attribute it to slot 1 no
    // matter what the client claims, or anybody could issue orders as another
    // player.
    guest.send({
      type: 'turn-commands',
      turn: 0,
      commands: [
        { kind: 'stop', units: [] } as Command,
      ],
    });
    host.send({ type: 'turn-commands', turn: 0, commands: [] });

    const turn = await host.waitFor('turn');
    expect(turn.commands).toHaveLength(1);
    expect(turn.commands[0]!.player).toBe(1);

    host.close();
    guest.close();
  }, 20_000);
});
