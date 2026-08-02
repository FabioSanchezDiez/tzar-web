/**
 * Simulation events.
 *
 * The simulation is deliberately deaf and blind: it never plays a sound or
 * spawns a particle. Instead it appends events to a per-tick buffer that the
 * presentation layer drains.
 *
 * This is not tidiness for its own sake. A client running ahead in a replay, or
 * catching up after a stall, executes ticks as fast as it can — if the sound
 * were played from inside the tick, a two-second catch-up would fire two
 * seconds of overlapping audio at once. Events let the presentation layer
 * decide what is still worth showing.
 *
 * Events are produced deterministically, so they are also a precise trace for
 * debugging a desync: diff two clients' event logs and the first difference is
 * the bug.
 */

import type { ResourceKind, UnitTypeHandle, BuildingTypeHandle, SpellHandle } from '@tzar/content';
import type { Vec2Value } from '@tzar/core';
import type { EntityId, PlayerId } from './ids.js';

export type SimEvent =
  | { readonly kind: 'unit-trained'; readonly unit: EntityId; readonly type: UnitTypeHandle; readonly owner: PlayerId; readonly at: Vec2Value }
  | { readonly kind: 'unit-died'; readonly unit: EntityId; readonly type: UnitTypeHandle; readonly owner: PlayerId; readonly at: Vec2Value; readonly killer: EntityId }
  | { readonly kind: 'unit-levelled'; readonly unit: EntityId; readonly level: number; readonly at: Vec2Value }
  /** A unit reached level 12 and was named. The moment worth a fanfare. */
  | { readonly kind: 'hero-named'; readonly unit: EntityId; readonly name: string; readonly owner: PlayerId; readonly at: Vec2Value }
  | { readonly kind: 'attack-landed'; readonly attacker: EntityId; readonly target: EntityId; readonly damage: number; readonly at: Vec2Value }
  | { readonly kind: 'projectile-fired'; readonly projectile: EntityId; readonly sprite: string; readonly from: Vec2Value; readonly to: Vec2Value }
  | { readonly kind: 'projectile-impact'; readonly projectile: EntityId; readonly at: Vec2Value; readonly splash: boolean }
  | { readonly kind: 'building-placed'; readonly building: EntityId; readonly type: BuildingTypeHandle; readonly owner: PlayerId; readonly at: Vec2Value }
  | { readonly kind: 'building-completed'; readonly building: EntityId; readonly type: BuildingTypeHandle; readonly owner: PlayerId; readonly at: Vec2Value }
  | { readonly kind: 'building-destroyed'; readonly building: EntityId; readonly type: BuildingTypeHandle; readonly owner: PlayerId; readonly at: Vec2Value }
  | { readonly kind: 'research-completed'; readonly owner: PlayerId; readonly tech: number }
  | { readonly kind: 'elite-path-chosen'; readonly owner: PlayerId; readonly path: string }
  | { readonly kind: 'resources-delivered'; readonly owner: PlayerId; readonly resource: ResourceKind; readonly amount: number; readonly at: Vec2Value }
  | { readonly kind: 'resource-exhausted'; readonly node: EntityId; readonly at: Vec2Value }
  | { readonly kind: 'spell-cast'; readonly caster: EntityId; readonly spell: SpellHandle; readonly at: Vec2Value }
  | { readonly kind: 'unit-converted'; readonly unit: EntityId; readonly from: PlayerId; readonly to: PlayerId; readonly at: Vec2Value }
  | { readonly kind: 'player-defeated'; readonly owner: PlayerId }
  /** A command was rejected. Surfaced to the issuing player as a UI hint. */
  | { readonly kind: 'command-rejected'; readonly owner: PlayerId; readonly reason: RejectReason };

export type RejectReason =
  | 'insufficient-resources'
  | 'population-cap'
  | 'missing-requirement'
  | 'invalid-placement'
  | 'wrong-elite-path'
  | 'elite-path-already-chosen'
  | 'not-owner'
  | 'unknown-target';

/**
 * A tick's worth of events.
 *
 * Cleared and reused between ticks rather than reallocated: this buffer sees
 * thousands of appends per second during a large battle.
 */
export class EventBuffer {
  private events: SimEvent[] = [];

  push(event: SimEvent): void {
    this.events.push(event);
  }

  /** The events of the current tick. Valid until `clear`. */
  drain(): readonly SimEvent[] {
    return this.events;
  }

  clear(): void {
    this.events.length = 0;
  }

  get length(): number {
    return this.events.length;
  }
}
