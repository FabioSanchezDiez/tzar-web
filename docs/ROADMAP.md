# Roadmap

## Done

**Determinism.** Q16.16 fixed-point maths, a seeded xorshift128 RNG with stream
forking, integer `sqrt` and table-driven trigonometry. No floats, clocks or
`Math.random` anywhere in the simulation.

**Simulation.** Units, buildings, resources, orders, grid A* with an octile
heuristic, a uniform-grid spatial index, vision and fog, combat with armour
classes and damage bonuses, construction, research, garrisoning, projectiles.
The universal experience system — every unit levels 1 to 12, level 12 units earn
a name, no hero cap.

**Content.** Three races (European, Asian, Arabian) with their own units,
technologies and spells, on a shared base of common units and buildings. Elite
paths. All plain data, indexed by handles assigned from sorted ids.

**Multiplayer.** Deterministic lockstep over a WebSocket relay, with a turn
scheduler, FNV-1a world checksums for desync detection, and a content hash
exchanged at handshake so mismatched clients are rejected in the lobby rather
than mid-match. Proven end to end by `packages/server/src/relay.test.ts`, which
drives two real clients to an identical digest.

**Rendering.** Depth-sorted isometric renderer with interpolated movement, fog
of war, selection, control groups, context orders, a minimap, and a DOM HUD with
production menus.

**Assets.** Readers for Tzar's WDT archives, RLE sprites and BMP sheets, and an
extractor that turns a player's own installation into web-ready art, terrain and
sound. See [ASSETS.md](ASSETS.md).

## Next

**Terrain transitions.** Tiles are drawn from authentic textures but each tile
is independent, so grass meets sand with a hard edge. Tzar ships transition
sheets for every pair of terrain indices (`12.bmp`, `23.bmp` and so on) and
names them in `<set>.TERRAIN.INI`; wiring those up is the single biggest
remaining visual gap.

**Water animation.** `00.bmp` is five frames, and `Tzar.ini` sets `WATERFPS=4`.
Currently only the first frame is used.

**Shadows.** Every building and most units have a matching `_S` sprite. They are
extracted by name but not yet drawn.

**Construction and damage states.** Buildings have `_BUILD` and `_DEMOL`
sprites; unfinished buildings currently just render translucent.

**Lobby UI.** The protocol supports match listing, race selection and readiness,
but the client takes the first open match and the host starts at two players.

**AI.** None. The original's `.AI` scripts are in `data.wdt` and are readable
plain text, which is a decent starting point for behaviour if not for
implementation.

**Music.** Extracted as MIDI, not played — browsers have no MIDI synthesiser.
Needs a soft synth and a soundfont, neither of which can be shipped here.

**Campaign.** The `.wcm` files have not been looked at.

## Not planned

Redistributing any original game data, in any form, ever. See
[ASSETS.md](ASSETS.md).
