/**
 * Wire messages.
 *
 * JSON over WebSocket. Deliberately not a binary format yet: at lockstep's
 * bandwidth — a few hundred bytes per turn per player — the saving would be
 * invisible, while a readable wire format means a desync can be diagnosed by
 * reading a log rather than by writing a decoder first. `serialization.ts`
 * isolates the encoding so a binary codec can replace it later without
 * touching anything else.
 */

import type { ElitePathId, RaceId } from '@tzar/content';
import type { Command } from '@tzar/sim';

export type MatchId = string;
export type ClientId = string;

// --- Lobby ------------------------------------------------------------------

export interface LobbySlot {
  readonly clientId: ClientId;
  readonly name: string;
  readonly race: RaceId;
  readonly team: number;
  readonly ready: boolean;
  /** Round-trip latency in milliseconds, as last measured. */
  readonly latencyMs: number;
}

export interface MatchSettings {
  readonly mapWidth: number;
  readonly mapHeight: number;
  readonly seed: number;
  readonly startingWorkers: number;
  /** Absent means players choose in-match. */
  readonly forcedElitePath?: ElitePathId;
}

// --- Client to server -------------------------------------------------------

export type ClientMessage =
  /**
   * First message on every connection.
   *
   * `contentHash` is checked against the server's. A client with modified or
   * outdated content would desync on the first contested tick; refusing it here
   * turns that into a clear error before anyone has played.
   */
  | {
      readonly type: 'hello';
      readonly protocolVersion: number;
      readonly contentHash: number;
      readonly name: string;
    }
  | { readonly type: 'create-match'; readonly settings: MatchSettings }
  | { readonly type: 'join-match'; readonly matchId: MatchId }
  | { readonly type: 'leave-match' }
  | { readonly type: 'list-matches' }
  | { readonly type: 'set-race'; readonly race: RaceId }
  | { readonly type: 'set-team'; readonly team: number }
  | { readonly type: 'set-ready'; readonly ready: boolean }
  | { readonly type: 'start-match' }
  /**
   * Commands for a future turn.
   *
   * Always sent, even when the player did nothing that turn — an empty
   * submission is how the server knows the client is alive and keeping up.
   * Silence is indistinguishable from a stall, and a stall blocks everyone.
   */
  | { readonly type: 'turn-commands'; readonly turn: number; readonly commands: readonly Command[] }
  | { readonly type: 'checksum'; readonly tick: number; readonly digest: number }
  | { readonly type: 'chat'; readonly text: string }
  | { readonly type: 'pong'; readonly nonce: number };

// --- Server to client -------------------------------------------------------

export type ServerMessage =
  | { readonly type: 'welcome'; readonly clientId: ClientId; readonly protocolVersion: number }
  /** The handshake failed. The connection closes after this. */
  | { readonly type: 'rejected'; readonly reason: RejectionReason; readonly detail: string }
  | { readonly type: 'match-list'; readonly matches: readonly MatchSummary[] }
  | {
      readonly type: 'lobby-state';
      readonly matchId: MatchId;
      readonly hostId: ClientId;
      readonly settings: MatchSettings;
      readonly slots: readonly LobbySlot[];
    }
  /**
   * The match is starting.
   *
   * Carries everything needed to construct an identical `World`: the seed, the
   * map dimensions, and the player list in slot order. No world state is ever
   * sent — that is the entire point of lockstep.
   */
  | {
      readonly type: 'match-start';
      readonly matchId: MatchId;
      readonly settings: MatchSettings;
      readonly players: readonly StartingPlayer[];
      /** The receiving client's own slot index. */
      readonly localPlayer: number;
      readonly turnDelay: number;
    }
  /**
   * Every player's commands for one turn.
   *
   * The client may not execute a turn until it has this message. Commands are
   * ordered by player slot and, within a slot, by submission order, so every
   * client applies them in exactly the same sequence.
   */
  | {
      readonly type: 'turn';
      readonly turn: number;
      readonly commands: readonly ScheduledCommand[];
      /** Delay for turns scheduled from now on; may have been raised. */
      readonly turnDelay: number;
    }
  | { readonly type: 'player-left'; readonly player: number; readonly reason: 'quit' | 'timeout' | 'desync' }
  /**
   * Checksums disagreed.
   *
   * The match is already broken by this point; the message exists so clients
   * can report the tick and their own digest instead of drifting apart in
   * silence.
   */
  | {
      readonly type: 'desync';
      readonly tick: number;
      readonly digests: readonly { readonly player: number; readonly digest: number }[];
    }
  | { readonly type: 'chat'; readonly from: ClientId; readonly name: string; readonly text: string }
  | { readonly type: 'ping'; readonly nonce: number }
  | { readonly type: 'error'; readonly detail: string };

export type RejectionReason =
  | 'protocol-mismatch'
  | 'content-mismatch'
  | 'match-full'
  | 'match-not-found'
  | 'match-in-progress'
  | 'invalid-name'
  | 'not-host';

export interface MatchSummary {
  readonly matchId: MatchId;
  readonly hostName: string;
  readonly playerCount: number;
  readonly maxPlayers: number;
  readonly inProgress: boolean;
}

export interface StartingPlayer {
  readonly clientId: ClientId;
  readonly name: string;
  readonly race: RaceId;
  readonly team: number;
}

/** A command tagged with the slot that issued it. */
export interface ScheduledCommand {
  readonly player: number;
  readonly command: Command;
}
