/**
 * Lockstep timing.
 *
 * The simulation runs at 20 Hz, but commands are not scheduled per tick — they
 * are grouped into *turns*. A turn is a batch of ticks whose commands are all
 * fixed before any of them execute.
 *
 * Why not one turn per tick? Because every client must have every other
 * client's input before it may advance. At one turn per tick that means a
 * network round trip every 50 ms, and any player over ~50 ms of latency stalls
 * the entire match. Batching ticks into turns and scheduling turns several
 * turns ahead buys the network time to deliver without the simulation ever
 * waiting.
 */

/** Simulation ticks per lockstep turn. Three ticks is 150 ms at 20 Hz. */
export const TICKS_PER_TURN = 3;

/**
 * How many turns ahead a command is scheduled.
 *
 * The input latency a player feels is `TURN_DELAY * TICKS_PER_TURN` ticks —
 * here 6 ticks, 300 ms. That is the real cost of lockstep and the reason RTS
 * games feel slightly heavier than shooters: it cannot be hidden by prediction,
 * because a mispredicted simulation is a desynchronised one.
 *
 * 300 ms is comfortable for players up to roughly 140 ms of round-trip latency.
 * The server raises it adaptively when someone is consistently late.
 */
export const TURN_DELAY = 2;

/** Lowest delay the adaptive scheduler will drop to, for a LAN game. */
export const MIN_TURN_DELAY = 1;

/** Highest delay before a player is dropped as unplayably laggy. */
export const MAX_TURN_DELAY = 10;

/**
 * Protocol version.
 *
 * Bumped whenever the wire format, the system order in `Simulation.step`, or
 * any simulation constant changes. Two clients on different versions cannot
 * play together — and finding that out in the lobby is far better than finding
 * it out as a desync twelve minutes in.
 */
export const PROTOCOL_VERSION = 1;

/** Ticks between checksum reports. Must match `@tzar/sim`'s interval. */
export const CHECKSUM_REPORT_INTERVAL = 20;

/** Milliseconds a client may be silent before the server considers it gone. */
export const CLIENT_TIMEOUT_MS = 20_000;

/** Milliseconds between server heartbeats. */
export const HEARTBEAT_INTERVAL_MS = 5_000;

export const MAX_PLAYERS_PER_MATCH = 8;
export const MAX_CHAT_LENGTH = 240;
export const MAX_NAME_LENGTH = 24;
