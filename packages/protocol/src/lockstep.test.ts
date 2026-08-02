import { describe, expect, it } from 'vitest';
import { Vec2 } from '@tzar/core';
import type { Command } from '@tzar/sim';
import { asEntityId } from '@tzar/sim';
import { TICKS_PER_TURN } from './constants.js';
import { LockstepScheduler, TurnCollector, turnOfTick } from './lockstep.js';
import { decodeClientMessage, encode, sanitiseText } from './serialization.js';

function moveCommand(x: number, y: number): Command {
  return {
    kind: 'move',
    units: [asEntityId(1)],
    target: Vec2.tileCenter(x, y),
    queued: false,
  };
}

describe('turn mapping', () => {
  it('maps ticks onto turns consistently', () => {
    for (let tick = 0; tick < 30; tick++) {
      expect(turnOfTick(tick)).toBe(Math.floor(tick / TICKS_PER_TURN));
    }
  });
});

describe('LockstepScheduler', () => {
  it('refuses to advance without the turn it needs', () => {
    const scheduler = new LockstepScheduler(0);
    expect(scheduler.canAdvance()).toBe(false);
    // Executing anyway would run a tick without another player's input, which
    // is a desync by construction — so it must throw rather than guess.
    expect(() => scheduler.advance()).toThrow(/has not arrived/);
  });

  it('advances once the turn arrives', () => {
    const scheduler = new LockstepScheduler(0);
    scheduler.receiveTurn({ turn: 0, commands: [] });
    expect(scheduler.canAdvance()).toBe(true);
    expect(() => scheduler.advance()).not.toThrow();
  });

  it('delivers a turn commands on its first tick only', () => {
    const scheduler = new LockstepScheduler(0);
    scheduler.receiveTurn({
      turn: 0,
      commands: [{ player: 0, command: moveCommand(5, 5) }],
    });

    const first = scheduler.advance();
    expect(first).toHaveLength(1);

    for (let i = 1; i < TICKS_PER_TURN; i++) {
      expect(scheduler.advance()).toHaveLength(0);
    }
  });

  it('orders commands by player slot regardless of arrival order', () => {
    const scheduler = new LockstepScheduler(0);
    scheduler.receiveTurn({
      turn: 0,
      commands: [
        { player: 2, command: moveCommand(1, 1) },
        { player: 0, command: moveCommand(2, 2) },
        { player: 1, command: moveCommand(3, 3) },
      ],
    });

    const applied = scheduler.advance();
    expect(applied.map((entry) => entry.player)).toEqual([0, 1, 2]);
  });

  it('keeps submission order within one player', () => {
    const scheduler = new LockstepScheduler(0);
    scheduler.receiveTurn({
      turn: 0,
      commands: [
        { player: 1, command: moveCommand(9, 9) },
        { player: 1, command: moveCommand(8, 8) },
        { player: 0, command: moveCommand(7, 7) },
      ],
    });

    const applied = scheduler.advance();
    const playerOne = applied.filter((entry) => entry.player === 1);
    expect(playerOne).toHaveLength(2);
    expect(playerOne[0]!.command).toEqual(moveCommand(9, 9));
    expect(playerOne[1]!.command).toEqual(moveCommand(8, 8));
  });

  it('submits every turn, even with nothing to say', () => {
    const scheduler = new LockstepScheduler(0, 2);
    const turns: number[] = [];

    for (let i = 0; i < 3; i++) {
      const submission = scheduler.takeSubmission();
      if (submission) turns.push(submission.turn);
    }

    // Silence is indistinguishable from a stall, so an idle player must still
    // send an empty submission for each turn.
    expect(turns).toEqual([0, 1, 2]);
  });

  it('attaches queued local commands to the next submission', () => {
    const scheduler = new LockstepScheduler(3);
    scheduler.submitLocalCommand(moveCommand(4, 4));

    const submission = scheduler.takeSubmission();
    expect(submission?.commands).toHaveLength(1);
    expect(submission?.commands[0]!.player).toBe(3);

    // Taken, not copied: the next submission starts empty.
    expect(scheduler.takeSubmission()?.commands).toHaveLength(0);
  });

  it('prunes executed turns without discarding upcoming ones', () => {
    const scheduler = new LockstepScheduler(0);
    for (let turn = 0; turn < 20; turn++) {
      scheduler.receiveTurn({ turn, commands: [] });
    }

    for (let tick = 0; tick < 10 * TICKS_PER_TURN; tick++) scheduler.advance();
    expect(scheduler.currentTurn).toBe(10);

    scheduler.pruneBefore(scheduler.currentTurn);

    // Everything from here on must still be executable.
    for (let tick = 0; tick < 9 * TICKS_PER_TURN; tick++) {
      expect(scheduler.canAdvance()).toBe(true);
      scheduler.advance();
    }
    expect(scheduler.currentTurn).toBe(19);
  });

  it('never prunes a turn the simulation has not executed yet', () => {
    const scheduler = new LockstepScheduler(0);
    for (let turn = 0; turn < 20; turn++) {
      scheduler.receiveTurn({ turn, commands: [] });
    }

    // A caller passing a turn far ahead of the simulation must not be able to
    // delete input that is still needed — that would stall the client forever
    // in a way indistinguishable from a network problem.
    scheduler.pruneBefore(18);
    expect(scheduler.canAdvance()).toBe(true);
  });
});

describe('TurnCollector', () => {
  it('reports a turn complete only when everyone has submitted', () => {
    const collector = new TurnCollector();
    const players = [0, 1, 2];

    collector.submit(5, 0, []);
    expect(collector.isComplete(5, players)).toBe(false);
    expect(collector.missing(5, players)).toEqual([1, 2]);

    collector.submit(5, 1, []);
    collector.submit(5, 2, []);
    expect(collector.isComplete(5, players)).toBe(true);
    expect(collector.missing(5, players)).toEqual([]);
  });

  it('rejects a duplicate submission', () => {
    const collector = new TurnCollector();
    expect(collector.submit(1, 0, [])).toBe(true);
    expect(collector.submit(1, 0, [{ player: 0, command: moveCommand(1, 1) }])).toBe(false);
  });

  it('merges submissions in slot order', () => {
    const collector = new TurnCollector();
    collector.submit(0, 2, [{ player: 2, command: moveCommand(3, 3) }]);
    collector.submit(0, 0, [{ player: 0, command: moveCommand(1, 1) }]);
    collector.submit(0, 1, [{ player: 1, command: moveCommand(2, 2) }]);

    expect(collector.collect(0).map((entry) => entry.player)).toEqual([0, 1, 2]);
  });

  it('substitutes an empty submission for a dropped player', () => {
    const collector = new TurnCollector();
    collector.submit(7, 0, []);
    collector.substituteEmpty(7, 1);
    expect(collector.isComplete(7, [0, 1])).toBe(true);
  });
});

describe('serialization', () => {
  it('round-trips a valid message', () => {
    const message = { type: 'hello', protocolVersion: 1, contentHash: 42, name: 'Fabio' } as const;
    expect(decodeClientMessage(encode(message))).toEqual(message);
  });

  it('rejects malformed json instead of throwing', () => {
    expect(decodeClientMessage('{not json')).toBeNull();
    expect(decodeClientMessage('null')).toBeNull();
    expect(decodeClientMessage('[]')).toBeNull();
    expect(decodeClientMessage('"a string"')).toBeNull();
  });

  it('rejects a message with the wrong field types', () => {
    expect(
      decodeClientMessage(JSON.stringify({ type: 'hello', protocolVersion: '1', contentHash: 0, name: 'x' })),
    ).toBeNull();
    expect(decodeClientMessage(JSON.stringify({ type: 'turn-commands', turn: -1, commands: [] }))).toBeNull();
    expect(
      decodeClientMessage(JSON.stringify({ type: 'turn-commands', turn: 0, commands: [{ nope: 1 }] })),
    ).toBeNull();
  });

  it('rejects an unknown message type', () => {
    expect(decodeClientMessage(JSON.stringify({ type: 'drop-tables' }))).toBeNull();
  });

  it('accepts a well-formed turn submission', () => {
    const message = {
      type: 'turn-commands',
      turn: 12,
      commands: [moveCommand(3, 4)],
    };
    expect(decodeClientMessage(JSON.stringify(message))).not.toBeNull();
  });

  it('strips control characters from display text', () => {
    const nasty = `Fab${String.fromCharCode(7)}io${String.fromCharCode(27)}[2J`;
    expect(sanitiseText(nasty, 24)).toBe('Fabio[2J');
  });

  it('clamps display text to the requested length', () => {
    expect(sanitiseText('x'.repeat(100), 10)).toHaveLength(10);
  });

  it('keeps non-ascii names intact', () => {
    expect(sanitiseText('Muñoz — Ángel', 24)).toBe('Muñoz — Ángel');
  });
});
