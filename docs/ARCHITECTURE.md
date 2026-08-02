# Architecture

An npm workspaces monorepo with TypeScript project references. Dependencies run
strictly one way, and the shape of the graph is the point: the simulation cannot
reach the renderer, so it cannot accidentally depend on a clock or a canvas.

```
core ──> content ──> sim ──> protocol ──> server
                      │          │
                      └──────────┴──────> client
```

## The packages

**`@tzar/core`** — fixed-point maths, the seeded RNG, hashing, grid helpers.
No game concepts at all. `fixed.ts` is the foundation everything else stands on;
see [DETERMINISM.md](DETERMINISM.md).

**`@tzar/content`** — races, units, buildings, technologies, spells and elite
paths as plain data, plus the registry that indexes them. Handles are dense
integers assigned by *sorted string id*, so the simulation compares numbers
while the data stays readable, and adding a unit does not renumber the rest.
`contentHash()` produces the value clients exchange at handshake.

**`@tzar/sim`** — the game. World state, entities, orders, pathfinding, vision,
combat, economy, experience. `Simulation.step` runs the systems in a documented
order; that order is a contract, not an implementation detail. Its one output is
a list of events.

**`@tzar/protocol`** — the wire format and the lockstep scheduler. Commands are
submitted locally, gathered into turns, and executed a fixed delay later on
every client at once. `LockstepScheduler.advance` throws rather than guessing
when input is missing, because a client that guesses has already desynced.

**`@tzar/server`** — the relay. It matches players, forwards turns and compares
checksums. It does not simulate anything, which is what keeps hosting cheap and
means a bug in the relay cannot corrupt a match.

**`@tzar/client`** — canvas renderer, HUD, input, audio, minimap.

**`@tzar/assets`** — Node-only tooling that reads the player's own installation
and writes web-ready art. Not a dependency of the client bundle. See
[ASSETS.md](ASSETS.md).

## The loop

The simulation runs at a fixed 20 Hz. Rendering is decoupled and runs as fast as
the display does, interpolating between the last two ticks.

```
frame(now):
  accumulate elapsed time
  while a full tick is due and we are not blocked on the network:
      capture positions for interpolation
      step the simulation
      hand events to audio
  render with alpha = fraction of a tick elapsed
```

Catch-up is capped at `MAX_CATCHUP_TICKS`. Without a cap, a client returning
from a background tab would try to simulate a minute of game in one frame, lock
the tab, and fall further behind.

In a networked match `stepOnce` returns false when the next turn's commands have
not arrived. The HUD says so. It does not extrapolate — extrapolating is
desyncing with extra steps.

## Rendering

Isometric, 2:1, 64x32 tiles. Depth is `x + y`: a higher sum is nearer the
viewer, and sorting by it is what makes a unit correctly pass behind a building.

Everything draws through `Renderer.drawSprite`, which is the single choke point.
It takes a sheet, a direction row and a frame column; a generated placeholder is
simply a one-by-one sheet, so placeholder and original art follow an identical
path. Swapping in a batched WebGL renderer is a change to that one method.

The HUD is plain DOM over the canvas rather than drawn into it. It is text and
buttons — things the browser already does well, accessibly, at no per-frame cost
— and keeping it out of the canvas means the renderer only thinks about the
world.

## Extending it

Races are the extension seam the whole content layer is shaped around: a race is
one file in `content/races` plus one line in its index. See
[ADDING_A_RACE.md](ADDING_A_RACE.md).

New simulation behaviour is a system in `sim/systems`, added at a deliberate
point in `Simulation.step` — where it goes changes results, so it is a decision,
not a detail.
