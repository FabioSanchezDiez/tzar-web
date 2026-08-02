/**
 * The relay connection.
 *
 * A thin, typed wrapper over the WebSocket that surfaces messages as events.
 * Everything about *what* to do with a message lives in the lobby or game code;
 * this layer only concerns itself with getting bytes across reliably and not
 * throwing when the socket dies mid-send.
 */

import {
  PROTOCOL_VERSION,
  decodeServerMessage,
  encode,
} from '@tzar/protocol';
import type { ClientMessage, ServerMessage } from '@tzar/protocol';
import { getContentRegistry } from '@tzar/content';

export type ConnectionState = 'connecting' | 'open' | 'closed' | 'failed';

type Listener = (message: ServerMessage) => void;

export class Connection {
  private socket: WebSocket | null = null;
  private readonly listeners = new Set<Listener>();
  private stateListeners = new Set<(state: ConnectionState) => void>();

  state: ConnectionState = 'closed';
  clientId = '';
  lastError = '';

  /** Connect and complete the handshake. Resolves once the server says hello. */
  async connect(url: string, playerName: string): Promise<void> {
    this.close();
    this.setState('connecting');

    const socket = new WebSocket(url);
    this.socket = socket;

    await new Promise<void>((resolve, reject) => {
      const failed = (reason: string): void => {
        this.lastError = reason;
        this.setState('failed');
        reject(new Error(reason));
      };

      socket.addEventListener('error', () => failed('could not reach the relay'), { once: true });
      socket.addEventListener('open', () => {
        this.send({
          type: 'hello',
          protocolVersion: PROTOCOL_VERSION,
          // The server compares this against its own and refuses a mismatch.
          // Catching it here means a modded or stale client gets a clear error
          // instead of desyncing twelve minutes into a match.
          contentHash: getContentRegistry().contentHash(),
          name: playerName,
        });
      });

      const onFirst = (event: MessageEvent): void => {
        const message = decodeServerMessage(String(event.data));
        if (!message) return;

        if (message.type === 'welcome') {
          socket.removeEventListener('message', onFirst);
          this.clientId = message.clientId;
          this.setState('open');
          this.attach(socket);
          resolve();
          return;
        }

        if (message.type === 'rejected') {
          socket.removeEventListener('message', onFirst);
          failed(message.detail || message.reason);
        }
      };

      socket.addEventListener('message', onFirst);
    });
  }

  private attach(socket: WebSocket): void {
    socket.addEventListener('message', (event) => {
      const message = decodeServerMessage(String(event.data));
      if (!message) return;

      // Answered here rather than by the game layer: latency measurement must
      // keep working while the player sits in a menu.
      if (message.type === 'ping') {
        this.send({ type: 'pong', nonce: message.nonce });
        return;
      }

      for (const listener of this.listeners) listener(message);
    });

    socket.addEventListener('close', () => this.setState('closed'));
    socket.addEventListener('error', () => this.setState('failed'));
  }

  send(message: ClientMessage): void {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    try {
      socket.send(encode(message));
    } catch {
      // The close handler reports the disconnection; a failed send is not
      // separately actionable.
    }
  }

  onMessage(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onStateChange(listener: (state: ConnectionState) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  close(): void {
    if (!this.socket) return;
    try {
      this.socket.close();
    } catch {
      // Already gone.
    }
    this.socket = null;
    this.setState('closed');
  }

  private setState(state: ConnectionState): void {
    if (this.state === state) return;
    this.state = state;
    for (const listener of this.stateListeners) listener(state);
  }
}

/** The relay URL, derived from where the client is served. */
export function defaultRelayUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}
