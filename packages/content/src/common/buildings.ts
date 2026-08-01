/**
 * Buildings every race raises.
 *
 * Same reasoning as the shared unit roster: the three races differ in
 * architecture, not in what a barracks does. Per-race art is resolved through
 * the sprite namespace, so a definition here serves all three.
 *
 * The four elite gateway buildings (cathedral, tower of magic, war academy,
 * trade guild) are also shared, but each is gated behind its own path, and each
 * race hangs different content off it.
 */

import { armour, defineBuilding, rangedAttack } from '../builders.js';
import type { BuildingDef } from '../types.js';

export const COMMON_BUILDINGS: readonly BuildingDef[] = [
  // --- Core -----------------------------------------------------------------
  defineBuilding({
    id: 'castle',
    name: 'Castle',
    race: 'common',
    category: 'town-center',
    cost: { wood: 300, stone: 200 },
    buildSeconds: 120,
    footprint: 4,
    maxHealth: 2400,
    armour: armour(10, 10, 0, 4),
    lineOfSight: 12,
    populationProvided: 10,
    acceptsResources: ['food', 'wood', 'stone', 'gold'],
    garrisonCapacity: 15,
    // The castle defends itself. Losing every unit is survivable; being unable
    // to hold your own courtyard is not, and a defenceless town centre makes
    // early rushes unanswerable.
    attack: rangedAttack({ damage: 12, rangeTenths: 75, cooldownSeconds: 2 }),
  }),

  defineBuilding({
    id: 'house',
    name: 'House',
    race: 'common',
    category: 'housing',
    cost: { wood: 50 },
    buildSeconds: 25,
    footprint: 2,
    maxHealth: 320,
    populationProvided: 5,
  }),

  // --- Economy --------------------------------------------------------------
  defineBuilding({
    id: 'farm',
    name: 'Farm',
    race: 'common',
    category: 'economy',
    cost: { wood: 60 },
    buildSeconds: 20,
    footprint: 3,
    maxHealth: 200,
    armour: armour(0, 0),
    acceptsResources: ['food'],
  }),

  defineBuilding({
    id: 'sawmill',
    name: 'Sawmill',
    race: 'common',
    category: 'economy',
    cost: { wood: 90 },
    buildSeconds: 35,
    footprint: 3,
    maxHealth: 480,
    acceptsResources: ['wood'],
  }),

  defineBuilding({
    id: 'quarry',
    name: 'Quarry',
    race: 'common',
    category: 'economy',
    cost: { wood: 100 },
    buildSeconds: 35,
    footprint: 3,
    maxHealth: 480,
    acceptsResources: ['stone'],
  }),

  defineBuilding({
    id: 'mine',
    name: 'Mine',
    race: 'common',
    category: 'economy',
    cost: { wood: 110 },
    buildSeconds: 40,
    footprint: 3,
    maxHealth: 520,
    acceptsResources: ['gold'],
  }),

  defineBuilding({
    id: 'blacksmith',
    name: 'Blacksmith',
    race: 'common',
    category: 'economy',
    cost: { wood: 140, stone: 40 },
    buildSeconds: 50,
    footprint: 3,
    maxHealth: 620,
  }),

  defineBuilding({
    id: 'inn',
    name: 'Inn',
    race: 'common',
    category: 'economy',
    cost: { wood: 120, gold: 40 },
    buildSeconds: 45,
    footprint: 3,
    maxHealth: 500,
    // Passing units rest here. Modelled as a garrison that heals, which reuses
    // the castle's mechanic rather than inventing a second one.
    garrisonCapacity: 8,
  }),

  defineBuilding({
    id: 'market',
    name: 'Market',
    race: 'common',
    category: 'economy',
    cost: { wood: 160, gold: 60 },
    buildSeconds: 55,
    footprint: 3,
    maxHealth: 640,
    acceptsResources: ['food', 'wood', 'stone', 'gold'],
  }),

  // --- Military -------------------------------------------------------------
  defineBuilding({
    id: 'barracks',
    name: 'Barracks',
    race: 'common',
    category: 'military',
    cost: { wood: 150 },
    buildSeconds: 50,
    footprint: 3,
    maxHealth: 700,
  }),

  defineBuilding({
    id: 'archery-range',
    name: 'Archery Range',
    race: 'common',
    category: 'military',
    cost: { wood: 160 },
    buildSeconds: 50,
    footprint: 3,
    maxHealth: 660,
  }),

  defineBuilding({
    id: 'stable',
    name: 'Stable',
    race: 'common',
    category: 'military',
    cost: { wood: 170, food: 50 },
    buildSeconds: 55,
    footprint: 3,
    maxHealth: 680,
  }),

  defineBuilding({
    id: 'siege-workshop',
    name: 'Siege Workshop',
    race: 'common',
    category: 'military',
    cost: { wood: 220, stone: 80 },
    buildSeconds: 70,
    footprint: 4,
    maxHealth: 780,
  }),

  defineBuilding({
    id: 'dock',
    name: 'Dock',
    race: 'common',
    category: 'naval',
    cost: { wood: 130 },
    buildSeconds: 45,
    footprint: 3,
    maxHealth: 560,
    acceptsResources: ['food'],
  }),

  // --- Defensive ------------------------------------------------------------
  defineBuilding({
    id: 'watchtower',
    name: 'Watchtower',
    race: 'common',
    category: 'defensive',
    cost: { wood: 40, stone: 120 },
    buildSeconds: 45,
    footprint: 2,
    maxHealth: 900,
    armour: armour(12, 14, 0, 2),
    lineOfSight: 13,
    garrisonCapacity: 5,
    attack: rangedAttack({
      damage: 15,
      rangeTenths: 80,
      cooldownSeconds: 1.8,
      bonuses: [{ against: 'ship', bonus: 8 }],
    }),
  }),

  defineBuilding({
    id: 'wall',
    name: 'Stone Wall',
    race: 'common',
    category: 'wall',
    cost: { stone: 15 },
    buildSeconds: 8,
    footprint: 1,
    maxHealth: 900,
    armour: armour(14, 16, 0, 0),
    lineOfSight: 3,
  }),

  defineBuilding({
    id: 'gate',
    name: 'Gate',
    race: 'common',
    category: 'wall',
    cost: { wood: 30, stone: 40 },
    buildSeconds: 20,
    footprint: 2,
    maxHealth: 1100,
    armour: armour(14, 16, 0, 0),
    lineOfSight: 5,
  }),

  // --- Elite gateways -------------------------------------------------------
  //
  // Raising one of these is what commits a player to a path. They are
  // deliberately expensive and slow: the decision should be felt, not drifted
  // into.
  defineBuilding({
    id: 'cathedral',
    name: 'Cathedral',
    race: 'common',
    category: 'elite',
    cost: { wood: 200, stone: 250, gold: 150 },
    buildSeconds: 100,
    footprint: 4,
    maxHealth: 1200,
    armour: armour(8, 10, 0, 8),
    lineOfSight: 10,
    requiresElitePath: 'religion',
  }),

  defineBuilding({
    id: 'tower-of-magic',
    name: 'Tower of Magic',
    race: 'common',
    category: 'elite',
    cost: { wood: 180, stone: 260, gold: 180 },
    buildSeconds: 100,
    footprint: 3,
    maxHealth: 1100,
    armour: armour(8, 10, 0, 12),
    lineOfSight: 14,
    requiresElitePath: 'magic',
  }),

  defineBuilding({
    id: 'war-academy',
    name: 'War Academy',
    race: 'common',
    category: 'elite',
    cost: { wood: 240, stone: 200, gold: 140 },
    buildSeconds: 100,
    footprint: 4,
    maxHealth: 1400,
    armour: armour(10, 10, 0, 2),
    lineOfSight: 9,
    requiresElitePath: 'war',
  }),

  defineBuilding({
    id: 'trade-guild',
    name: 'Trade Guild',
    race: 'common',
    category: 'elite',
    cost: { wood: 220, stone: 160, gold: 200 },
    buildSeconds: 100,
    footprint: 3,
    maxHealth: 1000,
    armour: armour(8, 8, 0, 2),
    lineOfSight: 9,
    acceptsResources: ['food', 'wood', 'stone', 'gold'],
    requiresElitePath: 'trade',
  }),
];
