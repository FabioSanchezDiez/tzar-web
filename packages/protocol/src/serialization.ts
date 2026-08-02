/**
 * Encoding and validation of wire messages.
 *
 * Everything arriving from the network is untrusted, including from a client
 * you wrote yourself: a malformed message must produce a rejection, never an
 * exception that takes down the relay and with it everybody else's match.
 *
 * Validation here is structural, not semantic. Whether a command is *legal* is
 * decided by `applyCommand` inside the simulation, on every client
 * identically — checking it here as well would risk the server and the clients
 * disagreeing, which is exactly the failure lockstep exists to avoid.
 */

import { MAX_CHAT_LENGTH, MAX_NAME_LENGTH } from './constants.js';
import type { ClientMessage, ServerMessage } from './messages.js';

export function encode(message: ClientMessage | ServerMessage): string {
  return JSON.stringify(message);
}

/** Parse and structurally validate a client message. Returns null if invalid. */
export function decodeClientMessage(raw: string): ClientMessage | null {
  const value = parseJson(raw);
  if (!isRecord(value) || typeof value['type'] !== 'string') return null;

  switch (value['type']) {
    case 'hello':
      if (
        !isFiniteInt(value['protocolVersion']) ||
        !isFiniteInt(value['contentHash']) ||
        !isValidName(value['name'])
      ) {
        return null;
      }
      return value as unknown as ClientMessage;

    case 'create-match':
      return isRecord(value['settings']) ? (value as unknown as ClientMessage) : null;

    case 'join-match':
      return typeof value['matchId'] === 'string' ? (value as unknown as ClientMessage) : null;

    case 'set-race':
      return typeof value['race'] === 'string' ? (value as unknown as ClientMessage) : null;

    case 'set-team':
      return isFiniteInt(value['team']) ? (value as unknown as ClientMessage) : null;

    case 'set-ready':
      return typeof value['ready'] === 'boolean' ? (value as unknown as ClientMessage) : null;

    case 'turn-commands':
      if (!isFiniteInt(value['turn']) || value['turn'] < 0) return null;
      if (!Array.isArray(value['commands'])) return null;
      // Each command must at least be an object with a string `kind`; the
      // simulation validates the rest when it applies them.
      if (!value['commands'].every((c) => isRecord(c) && typeof c['kind'] === 'string')) return null;
      return value as unknown as ClientMessage;

    case 'checksum':
      return isFiniteInt(value['tick']) && isFiniteInt(value['digest'])
        ? (value as unknown as ClientMessage)
        : null;

    case 'chat':
      return typeof value['text'] === 'string' && value['text'].length <= MAX_CHAT_LENGTH
        ? (value as unknown as ClientMessage)
        : null;

    case 'pong':
      return isFiniteInt(value['nonce']) ? (value as unknown as ClientMessage) : null;

    case 'leave-match':
    case 'list-matches':
    case 'start-match':
      return value as unknown as ClientMessage;

    default:
      return null;
  }
}

/** Parse a server message. Clients trust the server rather less than nothing. */
export function decodeServerMessage(raw: string): ServerMessage | null {
  const value = parseJson(raw);
  if (!isRecord(value) || typeof value['type'] !== 'string') return null;

  if (value['type'] === 'turn') {
    if (!isFiniteInt(value['turn']) || !Array.isArray(value['commands'])) return null;
  }
  return value as unknown as ServerMessage;
}

export function isValidName(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= MAX_NAME_LENGTH;
}

/**
 * Strip control characters and clamp length.
 *
 * Applied to every string that gets displayed — names and chat. A control
 * character in a name would let one player scramble everybody else's UI.
 */
export function sanitiseText(value: string, maxLength: number): string {
  let clean = '';
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    // C0 controls, DEL, and the C1 block. Filtered by code point rather than by
    // a regex literal so the source file contains no control bytes of its own.
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) continue;
    clean += character;
    if (clean.length >= maxLength) break;
  }
  return clean.trim();
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value);
}
