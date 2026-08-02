/**
 * Client entry point.
 *
 * Wires up the menu, starts a match — local or networked — and runs the loop.
 * Deliberately small: everything interesting lives in `game.ts`, the renderer
 * and the simulation.
 */

import './styles.css';
import { LockstepScheduler } from '@tzar/protocol';
import type { MatchSettings, ServerMessage } from '@tzar/protocol';
import { RACES } from '@tzar/content';
import { Game } from './game.js';
import { Hud } from './ui/hud.js';
import { Connection, defaultRelayUrl } from './net/connection.js';

const canvas = document.querySelector<HTMLCanvasElement>('#viewport');
const minimapCanvas = document.querySelector<HTMLCanvasElement>('#minimap');
const hudRoot = document.querySelector<HTMLElement>('#hud');
const menu = document.querySelector<HTMLElement>('#menu');

if (!canvas || !minimapCanvas || !hudRoot || !menu) {
  throw new Error('client markup is missing required elements');
}

let game: Game | null = null;
let hud: Hud | null = null;

const connection = new Connection();

function fitCanvas(): void {
  if (!game || !canvas) return;
  game.resize(window.innerWidth, window.innerHeight);
}

window.addEventListener('resize', fitCanvas);

/** Start a skirmish against nobody. Useful for developing without a relay. */
function startLocalGame(race: string): void {
  const settings: MatchSettings = {
    mapWidth: 128,
    mapHeight: 128,
    // A random seed per session rather than a fixed one, so the map is
    // different each time you press play.
    seed: (Math.random() * 2 ** 31) | 0,
    startingWorkers: 5,
  };

  launch(settings, [{ race, team: 0, name: 'You' }], 0, undefined);
}

function launch(
  settings: MatchSettings,
  players: readonly { race: string; team: number; name: string }[],
  localPlayer: number,
  network: { connection: Connection; scheduler: LockstepScheduler } | undefined,
): void {
  game?.stop();

  game = new Game({
    canvas: canvas as HTMLCanvasElement,
    minimapCanvas: minimapCanvas as HTMLCanvasElement,
    mapWidth: settings.mapWidth,
    mapHeight: settings.mapHeight,
    seed: settings.seed,
    startingWorkers: settings.startingWorkers,
    players,
    localPlayer,
    ...(network ? { network } : {}),
  });

  hud = new Hud(hudRoot as HTMLElement, game);
  fitCanvas();
  game.start();

  // Extracted original art, if the player has any. Started here rather than
  // awaited so the match is interactive immediately either way.
  void game.loadAssets().then((found) => {
    if (found) setStatus('');
  });

  (menu as HTMLElement).hidden = true;
  (hudRoot as HTMLElement).hidden = false;

  // Audio contexts may only be created from a user gesture, so the first click
  // in the world is where it happens.
  canvas!.addEventListener('pointerdown', () => game?.audio.unlock(), { once: true });

  const refreshHud = (): void => {
    hud?.update();
    requestAnimationFrame(refreshHud);
  };
  requestAnimationFrame(refreshHud);
}

// --- Menu -------------------------------------------------------------------

const raceSelect = document.querySelector<HTMLSelectElement>('#race');
if (raceSelect) {
  for (const race of RACES) {
    const option = document.createElement('option');
    option.value = race.id;
    option.textContent = `${race.name} — ${race.description.split('.')[0]}`;
    raceSelect.append(option);
  }
}

document.querySelector('#play-local')?.addEventListener('click', () => {
  startLocalGame(raceSelect?.value ?? 'european');
});

const statusNode = document.querySelector<HTMLElement>('#menu-status');
function setStatus(text: string): void {
  if (statusNode) statusNode.textContent = text;
}

document.querySelector('#play-online')?.addEventListener('click', () => {
  void joinOnline();
});

/**
 * Join or host an online match.
 *
 * Deliberately blunt for now: connect, take the first open match, or create one
 * if there is none. A real lobby browser is UI work on top of a protocol that
 * already supports it.
 */
async function joinOnline(): Promise<void> {
  const name = document.querySelector<HTMLInputElement>('#player-name')?.value.trim() || 'Player';
  const relay = document.querySelector<HTMLInputElement>('#relay-url')?.value.trim() || defaultRelayUrl();

  setStatus('connecting…');
  try {
    await connection.connect(relay, name);
  } catch (error) {
    setStatus(error instanceof Error ? error.message : 'connection failed');
    return;
  }

  setStatus('connected, looking for a match…');

  connection.onMessage((message) => handleServerMessage(message, raceSelect?.value ?? 'european'));
  connection.send({ type: 'list-matches' });
}

function handleServerMessage(message: ServerMessage, preferredRace: string): void {
  switch (message.type) {
    case 'match-list': {
      const open = message.matches.find((match) => !match.inProgress);
      if (open) {
        connection.send({ type: 'join-match', matchId: open.matchId });
      } else {
        connection.send({
          type: 'create-match',
          settings: {
            mapWidth: 128,
            mapHeight: 128,
            seed: (Math.random() * 2 ** 31) | 0,
            startingWorkers: 5,
          },
        });
      }
      return;
    }

    case 'lobby-state': {
      connection.send({ type: 'set-race', race: preferredRace });
      connection.send({ type: 'set-ready', ready: true });
      const ready = message.slots.filter((slot) => slot.ready).length;
      setStatus(`lobby ${message.matchId} — ${ready}/${message.slots.length} ready`);

      // The host starts once everybody is in. With no lobby UI yet, two players
      // is the trigger.
      if (message.hostId === connection.clientId && message.slots.length >= 2) {
        if (message.slots.every((slot) => slot.ready)) {
          connection.send({ type: 'start-match' });
        }
      }
      return;
    }

    case 'match-start': {
      const scheduler = new LockstepScheduler(message.localPlayer, message.turnDelay);
      launch(
        message.settings,
        message.players.map((player) => ({
          race: player.race,
          team: player.team,
          name: player.name,
        })),
        message.localPlayer,
        { connection, scheduler },
      );

      connection.onMessage((relayed) => {
        if (relayed.type === 'turn') {
          scheduler.setTurnDelay(relayed.turnDelay);
          scheduler.receiveTurn({ turn: relayed.turn, commands: relayed.commands });
        }
      });
      return;
    }

    case 'desync':
      // Nothing can be done about it once it has happened; say so plainly
      // rather than letting the two players quietly play different games.
      console.error('desync detected', message);
      setStatus(`desync at tick ${message.tick} — the match is no longer in sync`);
      return;

    case 'rejected':
      setStatus(`rejected: ${message.detail}`);
      return;

    case 'error':
      setStatus(message.detail);
      return;

    default:
      return;
  }
}

document.querySelector('#minimap')?.addEventListener('pointerdown', (event) => {
  if (!game) return;
  const pointer = event as PointerEvent;
  const target = pointer.currentTarget as HTMLCanvasElement;
  const rect = target.getBoundingClientRect();
  const tile = game.minimap.tileAt(pointer.clientX - rect.left, pointer.clientY - rect.top);
  game.renderer.camera.centreOnTile(tile.tx, tile.ty);
});
