import { describe, expect, it } from 'vitest';
import { Fixed, Vec2 } from '@tzar/core';
import { getContentRegistry } from '@tzar/content';
import { checksumWorld } from './checksum.js';
import type { Command, PlayerCommand } from './commands.js';
import { asPlayerId, type EntityId } from './ids.js';
import { generateSkirmishMap, populateResources } from './mapgen.js';
import { Simulation } from './simulation.js';
import { World } from './world.js';

const registry = getContentRegistry();

function newMatch(seed: number, playerCount = 2): Simulation {
  const map = generateSkirmishMap({ width: 96, height: 96, playerCount, seed });
  const world = new World({
    map,
    registry,
    seed,
    players: Array.from({ length: playerCount }, (_unused, index) => ({
      race: (['european', 'asian', 'arabian'] as const)[index % 3]!,
      team: index,
      name: `Player ${index + 1}`,
    })),
  });
  populateResources(world, registry);
  world.placeStartingForces(5);
  return new Simulation(world);
}

/** The resource node closest to a player's castle. */
function nearestNodeTo(simulation: Simulation, owner: number): EntityId | null {
  const world = simulation.world;
  const castle = [...world.buildings.values()].find((building) => building.owner === owner);
  if (!castle) return null;

  let best: EntityId | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const node of world.resourceNodes.values()) {
    const distance = Vec2.distanceSquaredRaw(castle.position, node.position);
    if (distance < bestDistance) {
      best = node.id;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * A fixed, non-trivial script of commands.
 *
 * Deliberately exercises the paths most likely to diverge: pathfinding over a
 * generated map, gathering (which forks the RNG), training, and construction.
 */
function scriptedCommands(simulation: Simulation, tick: number): PlayerCommand[] {
  const world = simulation.world;
  const commands: PlayerCommand[] = [];

  if (tick === 1) {
    for (const player of world.players) {
      const workers = [...world.units.values()]
        .filter((unit) => unit.owner === player.id)
        .map((unit) => unit.id);
      const node = nearestNodeTo(simulation, player.id);
      if (node) {
        commands.push({
          player: player.id,
          command: { kind: 'gather', units: workers, node, queued: false },
        });
      }
    }
  }

  if (tick === 20) {
    for (const player of world.players) {
      const castle = [...world.buildings.values()].find((b) => b.owner === player.id);
      if (!castle) continue;
      commands.push({
        player: player.id,
        command: { kind: 'train', building: castle.id, unit: registry.unitHandle('peasant') },
      });
    }
  }

  if (tick === 40) {
    for (const player of world.players) {
      const units = [...world.units.values()]
        .filter((unit) => unit.owner === player.id)
        .map((unit) => unit.id)
        .slice(0, 3);
      commands.push({
        player: player.id,
        command: {
          kind: 'move',
          units,
          target: Vec2.tileCenter(48, 48),
          queued: false,
        },
      });
    }
  }

  return commands;
}

function runMatch(seed: number, ticks: number): number[] {
  const simulation = newMatch(seed);
  const checksums: number[] = [];

  for (let tick = 0; tick < ticks; tick++) {
    const result = simulation.step(scriptedCommands(simulation, tick));
    if (result.checksum !== null) checksums.push(result.checksum);
  }

  return checksums;
}

describe('determinism', () => {
  it('produces identical checksums for two runs of the same seed', () => {
    const a = runMatch(12345, 200);
    const b = runMatch(12345, 200);

    expect(a.length).toBeGreaterThan(5);
    expect(a).toEqual(b);
  });

  it('diverges for different seeds', () => {
    const a = runMatch(1, 200);
    const b = runMatch(2, 200);
    expect(a).not.toEqual(b);
  });

  it('reaches an identical world state, not merely an identical checksum', () => {
    const a = newMatch(999);
    const b = newMatch(999);

    for (let tick = 0; tick < 150; tick++) {
      a.step(scriptedCommands(a, tick));
      b.step(scriptedCommands(b, tick));
    }

    expect(a.world.units.size).toBe(b.world.units.size);
    expect(a.world.buildings.size).toBe(b.world.buildings.size);

    const unitsA = [...a.world.units.values()];
    const unitsB = [...b.world.units.values()];
    for (let i = 0; i < unitsA.length; i++) {
      expect(unitsA[i]!.position).toEqual(unitsB[i]!.position);
      expect(unitsA[i]!.health).toBe(unitsB[i]!.health);
      expect(unitsA[i]!.order.kind).toBe(unitsB[i]!.order.kind);
    }

    for (let i = 0; i < a.world.players.length; i++) {
      expect(a.world.players[i]!.resources).toEqual(b.world.players[i]!.resources);
    }
  });

  it('reaches the same state whether ticks are run singly or in a batch', () => {
    // A client in sync runs one tick per frame; a client catching up after a
    // stall runs a burst of them back to back. Both must land in the same place,
    // or a laggy player desyncs the moment their connection recovers.
    const singly = newMatch(777);
    const recorded: PlayerCommand[][] = [];
    for (let tick = 0; tick < 120; tick++) {
      const commands = scriptedCommands(singly, tick);
      recorded.push(commands);
      singly.step(commands);
    }

    const batched = newMatch(777);
    batched.stepMany(recorded);

    expect(checksumWorld(batched.world)).toBe(checksumWorld(singly.world));
  });
});

describe('economy', () => {
  it('gathers resources and delivers them to the castle', () => {
    const simulation = newMatch(4242);
    const player = simulation.world.players[0]!;
    const before = { ...player.resources };

    for (let tick = 0; tick < 600; tick++) {
      simulation.step(scriptedCommands(simulation, tick));
    }

    const gained =
      player.resources.food - before.food +
      (player.resources.wood - before.wood) +
      (player.resources.stone - before.stone) +
      (player.resources.gold - before.gold);
    expect(gained).toBeGreaterThan(0);
  });

  it('trains a unit and charges for it', () => {
    const simulation = newMatch(31337);
    const world = simulation.world;
    const player = world.players[0]!;
    const castle = [...world.buildings.values()].find((b) => b.owner === player.id)!;

    const unitsBefore = [...world.units.values()].filter((u) => u.owner === player.id).length;
    const foodBefore = player.resources.food;

    const command: Command = {
      kind: 'train',
      building: castle.id,
      unit: registry.unitHandle('peasant'),
    };
    simulation.step([{ player: player.id, command }]);

    expect(player.resources.food).toBeLessThan(foodBefore);

    const peasantDef = registry.unitById('peasant');
    for (let tick = 0; tick < peasantDef.buildTime + 5; tick++) simulation.step([]);

    const unitsAfter = [...world.units.values()].filter((u) => u.owner === player.id).length;
    expect(unitsAfter).toBe(unitsBefore + 1);
  });

  it('rejects training a unit the player cannot afford', () => {
    const simulation = newMatch(5150);
    const world = simulation.world;
    const player = world.players[0]!;
    const castle = [...world.buildings.values()].find((b) => b.owner === player.id)!;

    player.resources.food = 0;
    const result = simulation.step([
      {
        player: player.id,
        command: { kind: 'train', building: castle.id, unit: registry.unitHandle('peasant') },
      },
    ]);

    expect(
      result.events.some(
        (event) => event.kind === 'command-rejected' && event.reason === 'insufficient-resources',
      ),
    ).toBe(true);
    expect(castle.productionQueue).toHaveLength(0);
  });
});

describe('elite paths', () => {
  it('accepts one choice and refuses a second', () => {
    const simulation = newMatch(64);
    const player = simulation.world.players[0]!;

    simulation.step([
      { player: player.id, command: { kind: 'choose-elite-path', path: 'magic' } },
    ]);
    expect(player.elitePath).toBe('magic');

    const result = simulation.step([
      { player: player.id, command: { kind: 'choose-elite-path', path: 'war' } },
    ]);
    expect(player.elitePath).toBe('magic');
    expect(
      result.events.some(
        (event) => event.kind === 'command-rejected' && event.reason === 'elite-path-already-chosen',
      ),
    ).toBe(true);
  });
});

describe('commands', () => {
  it('ignores units the issuer does not own', () => {
    const simulation = newMatch(808);
    const world = simulation.world;
    const attacker = world.players[0]!;
    const victimUnit = [...world.units.values()].find((unit) => unit.owner !== attacker.id)!;
    const orderBefore = victimUnit.order.kind;

    simulation.step([
      {
        player: attacker.id,
        command: {
          kind: 'move',
          units: [victimUnit.id],
          target: Vec2.tileCenter(10, 10),
          queued: false,
        },
      },
    ]);

    expect(victimUnit.order.kind).toBe(orderBefore);
  });

  it('spreads a group move into distinct destinations', () => {
    const simulation = newMatch(2020);
    const world = simulation.world;
    const player = world.players[0]!;
    const units = [...world.units.values()]
      .filter((unit) => unit.owner === player.id)
      .map((unit) => unit.id);

    expect(units.length).toBeGreaterThan(2);

    simulation.step([
      {
        player: player.id,
        command: { kind: 'move', units, target: Vec2.tileCenter(50, 50), queued: false },
      },
    ]);

    const targets = units
      .map((id) => world.units.get(id)!)
      .filter((unit) => unit.order.kind === 'move')
      .map((unit) => (unit.order.kind === 'move' ? `${unit.order.target.x},${unit.order.target.y}` : ''));

    // Stacking every unit on one tile is what the formation spread exists to
    // prevent, so the destinations must actually differ.
    expect(new Set(targets).size).toBeGreaterThan(1);
  });

  it('does not let a stale entity id crash the simulation', () => {
    const simulation = newMatch(1234);
    const player = simulation.world.players[0]!;
    const ghost = 99999 as EntityId;

    expect(() =>
      simulation.step([
        {
          player: player.id,
          command: { kind: 'attack', units: [ghost], target: ghost, queued: false },
        },
      ]),
    ).not.toThrow();
  });
});

describe('map generation', () => {
  it('produces the same map for the same seed', () => {
    const a = generateSkirmishMap({ width: 64, height: 64, playerCount: 4, seed: 555 });
    const b = generateSkirmishMap({ width: 64, height: 64, playerCount: 4, seed: 555 });
    expect(Array.from(a.terrain.data)).toEqual(Array.from(b.terrain.data));
    expect(a.metadata.startPositions).toEqual(b.metadata.startPositions);
  });

  it('leaves every start position buildable', () => {
    for (let seed = 0; seed < 15; seed++) {
      const map = generateSkirmishMap({ width: 96, height: 96, playerCount: 4, seed });
      for (const start of map.metadata.startPositions) {
        expect(map.canPlaceFootprint(start.tx, start.ty, 4)).toBe(true);
      }
    }
  });

  it('spaces players evenly', () => {
    const map = generateSkirmishMap({ width: 128, height: 128, playerCount: 4, seed: 9 });
    const centre = { x: 64, y: 64 };
    const distances = map.metadata.startPositions.map((start) =>
      Math.round(Math.hypot(start.tx - centre.x, start.ty - centre.y)),
    );
    const spread = Math.max(...distances) - Math.min(...distances);
    expect(spread).toBeLessThanOrEqual(2);
  });
});

describe('fixed-point invariants in the simulation', () => {
  it('keeps every unit position inside the map', () => {
    const simulation = newMatch(4711);
    for (let tick = 0; tick < 300; tick++) simulation.step(scriptedCommands(simulation, tick));

    for (const unit of simulation.world.units.values()) {
      expect(Fixed.floorToInt(unit.position.x)).toBeGreaterThanOrEqual(-1);
      expect(Fixed.floorToInt(unit.position.y)).toBeGreaterThanOrEqual(-1);
      expect(Fixed.floorToInt(unit.position.x)).toBeLessThanOrEqual(simulation.world.map.width);
      expect(Fixed.floorToInt(unit.position.y)).toBeLessThanOrEqual(simulation.world.map.height);
    }
  });
});
