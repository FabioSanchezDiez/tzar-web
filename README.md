# tzar-web

An open-source, browser-based re-implementation of the engine behind
**Tzar: The Burden of the Crown** (Haemimont Games, 2000).

The goal is to run the classic isometric RTS in a modern browser — same
economy, same three races, same universal experience system — with online
multiplayer over deterministic lockstep.

> **This repository contains no game assets.** Sprites, sound and music from
> the original game are copyrighted by TalonSoft, Inc. / Take-Two Interactive
> and the game is still commercially sold. tzar-web follows the OpenRA /
> ScummVM model: we ship the *engine*, you supply data files from your own
> copy. See [docs/ASSETS.md](docs/ASSETS.md).

## Status

Early. The deterministic simulation, the content model for all three races,
the lockstep protocol and the isometric renderer are in place; a large amount
of original content and polish is not.

See [docs/ROADMAP.md](docs/ROADMAP.md) for what is done and what is not.

## Quick start

```bash
npm install
npm run build

# terminal 1 — lockstep relay + lobby
npm run dev:server

# terminal 2 — game client
npm run dev:client
```

Then open the URL Vite prints. Without original game data the client renders
with built-in placeholder graphics, which is enough to play and to develop
against.

If you own the game, point the extractor at your installation to play with its
own art and sound:

```bash
npm run extract -- "/path/to/your/Tzar"
```

It reads the archives, writes PNG sheets and sound clips into a gitignored
folder under the client, and the client picks them up on the next reload.
Nothing it produces is ever committed. See [docs/ASSETS.md](docs/ASSETS.md).

## Packages

| Package | Purpose |
| --- | --- |
| [`@tzar/core`](packages/core) | Deterministic primitives: fixed-point math, seeded RNG, hashing |
| [`@tzar/content`](packages/content) | Data-driven definitions: races, units, buildings, elite paths, spells |
| [`@tzar/sim`](packages/sim) | The deterministic simulation: world state, systems, pathfinding, commands |
| [`@tzar/protocol`](packages/protocol) | Wire messages and the lockstep turn scheduler |
| [`@tzar/server`](packages/server) | Node.js lobby and lockstep relay |
| [`@tzar/client`](packages/client) | Browser client: renderer, input, HUD, audio, asset loading |
| [`@tzar/assets`](packages/assets) | Node tooling that reads your own copy of the game's archives |

The dependency graph is strictly one-directional:

```
core ─┬─> content ─┬─> sim ─┬─> protocol ─┬─> server
      │            │        │             └─> client
      └────────────┴────────┴─────────────────>
```

`sim` never imports from `client` or `server`, and never touches the DOM,
`Date.now()`, or `Math.random()`. That is what makes multiplayer possible.

## Documentation

- [Architecture](docs/ARCHITECTURE.md) — how the pieces fit together
- [Determinism rules](docs/DETERMINISM.md) — **read before touching `@tzar/sim`**
- [Adding a race](docs/ADDING_A_RACE.md) — the extension path
- [Assets](docs/ASSETS.md) — using your own copy of the original game
- [Roadmap](docs/ROADMAP.md)

## Legal

tzar-web is an independent, non-commercial re-implementation. It is not
affiliated with, endorsed by, or sponsored by Haemimont Games, TalonSoft,
Take-Two Interactive, or any rights holder of Tzar: The Burden of the Crown.
"Tzar: The Burden of the Crown" is a trademark of its respective owner.

Engine source code is MIT licensed (see [LICENSE](LICENSE)). No original game
content is distributed here.
