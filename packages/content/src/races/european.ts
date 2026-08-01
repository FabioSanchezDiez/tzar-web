/**
 * The European race.
 *
 * Heavy armour and staying power. Knights are the best line-breakers in the
 * game and the only cavalry that survives a pike wall long enough to matter;
 * the trade-off is the slowest, most expensive military tier of the three.
 *
 * Magic summons giants and bats: one enormous body that walks into a formation,
 * and a cheap swarm that ignores terrain.
 */

import { armour, defineSpell, defineTech, defineUnit, meleeAttack, rangedAttack } from '../builders.js';
import { seconds } from '../constants.js';
import type { RaceDef } from '../types.js';

const units = [
  defineUnit({
    id: 'knight',
    name: 'Knight',
    race: 'european',
    category: 'cavalry',
    armourClass: 'cavalry',
    cost: { food: 120, gold: 80 },
    buildSeconds: 40,
    populationCost: 2,
    maxHealth: 210,
    speedTenths: 12,
    radiusTenths: 5,
    armour: armour(7, 5, 0, 1),
    lineOfSight: 9,
    trainedAt: ['stable'],
    requiresTech: ['chivalry'],
    attack: meleeAttack({
      damage: 22,
      cooldownSeconds: 1.2,
      bonuses: [
        { against: 'ranged', bonus: 12 },
        { against: 'siege', bonus: 10 },
      ],
    }),
  }),

  defineUnit({
    id: 'halberdier',
    name: 'Halberdier',
    race: 'european',
    category: 'infantry',
    armourClass: 'infantry',
    cost: { food: 80, wood: 40, gold: 20 },
    buildSeconds: 28,
    maxHealth: 115,
    speedTenths: 8,
    armour: armour(4, 2),
    trainedAt: ['barracks'],
    requiresTech: ['chivalry'],
    attack: meleeAttack({
      damage: 13,
      rangeTenths: 13,
      bonuses: [
        { against: 'cavalry', bonus: 30 },
        { against: 'monster', bonus: 18 },
      ],
    }),
  }),

  defineUnit({
    id: 'longbowman',
    name: 'Longbowman',
    race: 'european',
    category: 'ranged',
    armourClass: 'ranged',
    cost: { wood: 60, gold: 55 },
    buildSeconds: 30,
    maxHealth: 65,
    speedTenths: 8,
    armour: armour(1, 1),
    lineOfSight: 12,
    trainedAt: ['archery-range'],
    requiresTech: ['chivalry'],
    attack: rangedAttack({ damage: 13, rangeTenths: 80, cooldownSeconds: 2 }),
  }),

  // --- Magic summons --------------------------------------------------------
  defineUnit({
    id: 'giant',
    name: 'Giant',
    race: 'european',
    category: 'summon',
    armourClass: 'monster',
    cost: {},
    buildSeconds: 0,
    populationCost: 0,
    maxHealth: 600,
    speedTenths: 8,
    radiusTenths: 8,
    armour: armour(10, 12, 0, 0),
    lineOfSight: 10,
    requiresElitePath: 'magic',
    // Summons expire. Without a lifetime, a magic player accumulates a
    // permanent second army for free and the path stops being a spike.
    lifetime: seconds(90),
    attack: meleeAttack({
      damage: 40,
      cooldownSeconds: 2,
      windupSeconds: 0.6,
      bonuses: [{ against: 'building', bonus: 30 }],
    }),
  }),

  defineUnit({
    id: 'bat-swarm',
    name: 'Bat Swarm',
    race: 'european',
    category: 'summon',
    armourClass: 'monster',
    cost: {},
    buildSeconds: 0,
    populationCost: 0,
    maxHealth: 70,
    speedTenths: 18,
    radiusTenths: 3,
    armour: armour(0, 6),
    lineOfSight: 12,
    requiresElitePath: 'magic',
    lifetime: seconds(45),
    attack: meleeAttack({
      damage: 7,
      cooldownSeconds: 0.7,
      bonuses: [{ against: 'ranged', bonus: 6 }],
    }),
  }),
] as const;

const spells = [
  defineSpell({
    id: 'summon-giant',
    name: 'Summon Giant',
    race: 'european',
    manaCost: 120,
    cooldownSeconds: 45,
    castSeconds: 3,
    rangeTenths: 40,
    targeting: 'point',
    effects: [{ kind: 'summon', unit: 'giant', count: 1 }],
  }),

  defineSpell({
    id: 'summon-bats',
    name: 'Summon Bats',
    race: 'european',
    manaCost: 60,
    cooldownSeconds: 25,
    castSeconds: 1.5,
    rangeTenths: 50,
    targeting: 'point',
    effects: [{ kind: 'summon', unit: 'bat-swarm', count: 4 }],
  }),
] as const;

const technologies = [
  // One gateway tech per race unlocks the whole distinctive tier at once. It
  // makes the moment a race "becomes itself" a single legible decision instead
  // of three separate unlocks the opponent has to track individually.
  defineTech({
    id: 'chivalry',
    name: 'Chivalry',
    race: 'european',
    cost: { food: 300, gold: 200 },
    researchSeconds: 90,
    researchedAt: ['castle'],
    effects: [
      { kind: 'unlock-unit', unit: 'knight' },
      { kind: 'unlock-unit', unit: 'halberdier' },
      { kind: 'unlock-unit', unit: 'longbowman' },
    ],
  }),
] as const;

export const EUROPEAN: RaceDef = {
  id: 'european',
  name: 'European',
  description:
    'Armoured and deliberate. Knights break lines that nothing else can, and ' +
    'European castles outlast anything short of dedicated siege.',

  units,
  buildings: [],
  technologies,
  spells,

  elitePaths: {
    religion: {
      path: 'religion',
      units: ['priest', 'spy'],
      buildings: ['cathedral'],
      technologies: [],
      spells: ['heal', 'convert', 'reveal-area'],
    },
    magic: {
      path: 'magic',
      units: ['wizard', 'giant', 'bat-swarm'],
      buildings: ['tower-of-magic'],
      technologies: [],
      spells: ['firestorm', 'summon-giant', 'summon-bats'],
    },
    war: {
      path: 'war',
      units: ['mercenary'],
      buildings: ['war-academy'],
      technologies: [],
      spells: [],
    },
    trade: {
      path: 'trade',
      units: ['caravan', 'galleon', 'trade-cart'],
      buildings: ['trade-guild', 'market'],
      technologies: [],
      spells: [],
    },
  },

  startingBuilding: 'castle',
  startingWorker: 'peasant',

  heroNames: [
    'Aldric', 'Baldwin', 'Cedric', 'Dunstan', 'Edmund', 'Fulk',
    'Godfrey', 'Hugh', 'Ivo', 'Jocelyn', 'Konrad', 'Lambert',
    'Maurice', 'Norbert', 'Odo', 'Percival', 'Raoul', 'Siegfried',
    'Theobald', 'Ulric', 'Vitus', 'Waleran', 'Ysoria', 'Zelda',
  ],

  spriteNamespace: 'european',
};
