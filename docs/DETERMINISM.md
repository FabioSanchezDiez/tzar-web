# Determinism

Read this before changing anything in `@tzar/sim`, `@tzar/core` or
`@tzar/content`.

## Why it matters

Multiplayer is deterministic lockstep. Only commands cross the wire — never
world state. Every client runs the same simulation over the same commands and
must arrive at bit-identical results. If two clients disagree by one unit of
health on tick 4000, the match is over: they are playing different games and
neither knows which is right.

This buys a lot. Bandwidth is a few hundred bytes a second regardless of army
size, replays are a command log, and there is no server authority to desync
from. The price is the rules below, and they are absolute.

## The rules

**No floating point.** All simulation arithmetic is Q16.16 fixed point, in
`@tzar/core/fixed`. Floating point is not the problem in itself — IEEE 754 is
well defined — but `Math.sin`, `Math.pow` and friends are explicitly
implementation-defined, and JIT tiers may contract operations differently. Fixed
point sidesteps the whole question.

**No `Math.sin`, `cos`, `sqrt`, `pow`, `atan2`.** Use `Fixed.sin`, `Fixed.cos`,
`Fixed.sqrt`, `Fixed.atan2`. The trig tables are built from a fixed-point Taylor
series at module load, not from `Math`. `Fixed.sqrt` is digit-by-digit integer
Newton, exact for every input it accepts.

**No `Math.random`.** Use the world's `Rng` (xorshift128, seeded from the match
settings). Fork a stream rather than sharing one when adding a system, so
inserting a new random draw does not shift every later one.

**No `Date.now`, `performance.now`, or any clock.** The simulation's only notion
of time is `world.tick`. Anything time-dependent belongs in the renderer.

**No iteration over unordered collections.** `Map` and `Set` preserve insertion
order in JavaScript, which is a guarantee — but insertion order must itself be
deterministic. Removal must preserve order too; the spatial index removes
order-preservingly for exactly this reason, at a cost that is worth paying.

**No content keyed by iteration order.** Handles are assigned by *sorted string
id*, so adding a unit does not renumber the others.

## Where the boundary is

The simulation is `@tzar/sim` plus what it reads from `@tzar/core` and
`@tzar/content`. Everything else — renderer, HUD, audio, input, minimap — is
outside and may use clocks, floats and randomness freely.

The renderer holds the clearest example: `previousPositions` and the
interpolation alpha live on the renderer, never on the world, precisely so
smooth movement cannot leak back into anything the simulation reads.

Commands are the only way in. A click does not move a unit; it produces a
command that the scheduler delivers on a future turn, and the simulation moves
the unit when that turn executes. Local matches take the same path, which is
what stops single-player-only bugs from hiding until the first online game.

## How it is checked

`checksumWorld` hashes the simulation-relevant state with FNV-1a every few
ticks. Clients send the digest to the relay, which compares them and reports a
desync with the tick number rather than letting the match quietly diverge.

Content is hashed too, at handshake: `contentHash()` covers the
simulation-relevant fields of every unit, building and technology, so a modified
or mismatched client is rejected in the lobby rather than at minute twenty.
Display names are deliberately excluded, so players running different
translations can still play together.

`packages/server/src/relay.test.ts` is the test that proves the whole claim: two
real WebSocket clients negotiate a lobby, start a match, drive two independent
`Simulation`s through the scheduler, and end on the same digest.

## When you find a desync

Do not "fix" it by loosening the checksum. The checksum is the only thing
standing between a bug and two players silently playing different games.

Bisect by tick: the digest that first differs names the tick, and the system
order in `Simulation.step` is a documented contract, so the culprit is almost
always a newly added draw from the RNG, an unordered iteration, or a float that
crept in.
