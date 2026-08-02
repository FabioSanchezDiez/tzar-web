/**
 * A connected client.
 *
 * Wraps the socket so the rest of the server never touches `ws` directly, and
 * so a dead socket cannot throw its way up into the match loop and take
 * everybody else's game down with it.
 */

import type { WebSocket } from 'ws';
import { encode, sanitiseText, MAX_NAME_LENGTH } from '@tzar/protocol';
import type { ClientId, MatchId, RejectionReason, ServerMessage } from '@tzar/protocol';

export class Client {
  readonly id: ClientId;
  readonly socket: WebSocket;

  name = 'Player';
  /** Set once the client has completed the `hello` handshake. */
  handshaken = false;
  matchId: MatchId | null = null;
  /** Slot in the running match, or -1 while in the lobby. */
  slot = -1;

  latencyMs = 0;
  lastSeenAt: number;
  private pendingPing: { nonce: number; sentAt: number } | null = null;

  constructor(id: ClientId, socket: WebSocket) {
    this.id = id;
    this.socket = socket;
    this.lastSeenAt = Date.now();
  }

  setName(raw: string): void {
    this.name = sanitiseText(raw, MAX_NAME_LENGTH) || 'Player';
  }

  send(message: ServerMessage): void {
    // A send to a socket that is closing throws. That must never propagate:
    // one player pulling their network cable would otherwise abort the loop
    // broadcasting to everyone else.
    if (this.socket.readyState !== this.socket.OPEN) return;
    try {
      this.socket.send(encode(message));
    } catch {
      // The close handler will clean this client up.
    }
  }

  reject(reason: RejectionReason, detail: string): void {
    this.send({ type: 'rejected', reason, detail });
    this.close();
  }

  close(): void {
    try {
      this.socket.close();
    } catch {
      // Already gone.
    }
  }

  startPing(nonce: number, now: number): void {
    this.pendingPing = { nonce, sentAt: now };
    this.send({ type: 'ping', nonce });
  }

  /** Record a pong and update the measured latency. */
  completePing(nonce: number, now: number): void {
    if (!this.pendingPing || this.pendingPing.nonce !== nonce) return;
    // Smoothed rather than raw: a single delayed packet should not make the
    // adaptive turn delay lurch.
    const sample = now - this.pendingPing.sentAt;
    this.latencyMs = this.latencyMs === 0 ? sample : Math.round(this.latencyMs * 0.7 + sample * 0.3);
    this.pendingPing = null;
  }

  touch(now: number): void {
    this.lastSeenAt = now;
  }
}
