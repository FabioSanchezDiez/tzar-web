/**
 * The Asian race.
 *
 * Fast and fragile. Horse samurai hit harder per gold than any European
 * cavalry but fold under sustained fire, and ninjas trade a fight outright for
 * the ability to be somewhere they should not be.
 *
 * Magic summons dragons: fewer, costlier bodies than the European giant, with
 * splash breath that punishes anyone who clumps up to answer them.
 */

import { armour, defineSpell, defineTech, defineUnit, meleeAttack, rangedAttack, tiles } from '../builders.js';
import { seconds } from '../constants.js';
import type { RaceDef } from '../types.js';

const units = [
  defineUnit({
    id: 'horse-samurai',
    name: 'Horse Samurai',
    race: 'asian',
    category: 'cavalry',
    armourClass: 'cavalry',
    cost: { food: 100, gold: 70 },
    buildSeconds: 34,
    populationCost: 2,
    maxHealth: 165,
    speedTenths: 15,
    radiusTenths: 5,
    armour: armour(4, 2),
    lineOfSight: 10,
    trainedAt: ['stable'],
    requiresTech: ['bushido'],
    attack: meleeAttack({
      damage: 26,
      cooldownSeconds: 1,
      bonuses: [{ against: 'ranged', bonus: 14 }],
    }),
  }),

  defineUnit({
    id: 'samurai',
    name: 'Samurai',
    race: 'asian',
    category: 'infantry',
    armourClass: 'infantry',
    cost: { food: 70, gold: 45 },
    buildSeconds: 26,
    maxHealth: 105,
    speedTenths: 10,
    armour: armour(3, 1),
    trainedAt: ['barracks'],
    requiresTech: ['bushido'],
    attack: meleeAttack({
      damage: 18,
      cooldownSeconds: 1,
      bonuses: [{ against: 'infantry', bonus: 6 }],
    }),
  }),

  defineUnit({
    id: 'ninja',
    name: 'Ninja',
    race: 'asian',
    category: 'special',
    armourClass: 'infantry',
    cost: { food: 60, gold: 90 },
    buildSeconds: 30,
    maxHealth: 70,
    speedTenths: 17,
    lineOfSight: 13,
    trainedAt: ['barracks'],
    requiresTech: ['bushido'],
    // Enormous burst against a lone target, nothing against a formation. A
    // ninja deletes an unescorted wizard or a peasant line; it loses to two
    // pikemen paying attention.
    attack: meleeAttack({
      damage: 34,
      cooldownSeconds: 2.2,
      bonuses: [
        { against: 'ranged', bonus: 20 },
        { against: 'siege', bonus: 20 },
      ],
    }),
  }),

  defineUnit({
    id: 'fire-lancer',
    name: 'Fire Lancer',
    race: 'asian',
    category: 'ranged',
    armourClass: 'ranged',
    cost: { wood: 55, gold: 60 },
    buildSeconds: 30,
    maxHealth: 60,
    speedTenths: 9,
    armour: armour(0, 1),
    lineOfSight: 10,
    trainedAt: ['archery-range'],
    requiresTech: ['bushido'],
    attack: rangedAttack({
      damage: 16,
      damageType: 'siege',
      rangeTenths: 55,
      cooldownSeconds: 2.6,
      projectileId: 'fire-lance',
      arcing: false,
      splashRadiusTenths: 8,
    }),
  }),

  // --- Magic summons --------------------------------------------------------
  defineUnit({
    id: 'dragon',
    name: 'Dragon',
    race: 'asian',
    category: 'summon',
    armourClass: 'monster',
    cost: {},
    buildSeconds: 0,
    populationCost: 0,
    maxHealth: 520,
    speedTenths: 13,
    radiusTenths: 9,
    armour: armour(8, 10, 0, 6),
    lineOfSight: 14,
    requiresElitePath: 'magic',
    lifetime: seconds(75),
    attack: rangedAttack({
      damage: 48,
      damageType: 'magic',
      rangeTenths: 40,
      cooldownSeconds: 2.5,
      windupSeconds: 0.8,
      projectileId: 'dragon-breath',
      arcing: false,
      splashRadiusTenths: 20,
      bonuses: [{ against: 'building', bonus: 25 }],
    }),
  }),
] as const;

const spells = [
  defineSpell({
    id: 'summon-dragon',
    name: 'Summon Dragon',
    race: 'asian',
    manaCost: 140,
    cooldownSeconds: 55,
    castSeconds: 3.5,
    rangeTenths: 40,
    targeting: 'point',
    effects: [{ kind: 'summon', unit: 'dragon', count: 1 }],
  }),

  defineSpell({
    id: 'divine-wind',
    name: 'Divine Wind',
    race: 'asian',
    manaCost: 70,
    cooldownSeconds: 30,
    castSeconds: 1.5,
    rangeTenths: 60,
    targeting: 'point',
    // The Asian answer to their own fragility: outrun the fight you cannot win.
    effects: [
      { kind: 'buff', stat: 'speed', multiplyPercent: 45, radius: tiles(45), duration: seconds(15) },
    ],
  }),
] as const;

const technologies = [
  defineTech({
    id: 'bushido',
    name: 'Bushido',
    race: 'asian',
    cost: { food: 260, gold: 180 },
    researchSeconds: 80,
    researchedAt: ['castle'],
    effects: [
      { kind: 'unlock-unit', unit: 'samurai' },
      { kind: 'unlock-unit', unit: 'horse-samurai' },
      { kind: 'unlock-unit', unit: 'ninja' },
      { kind: 'unlock-unit', unit: 'fire-lancer' },
    ],
  }),
] as const;

export const ASIAN: RaceDef = {
  id: 'asian',
  name: 'Asian',
  description:
    'Speed over armour. Asian armies arrive first, hit hardest in the opening ' +
    'exchange, and lose any battle that turns into a grind.',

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
      units: ['wizard', 'dragon'],
      buildings: ['tower-of-magic'],
      technologies: [],
      spells: ['firestorm', 'summon-dragon', 'divine-wind'],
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
    'Akira', 'Botan', 'Chiyo', 'Daichi', 'Emiko', 'Fumio',
    'Genji', 'Haruko', 'Isamu', 'Jiro', 'Kaede', 'Riku',
    'Masaru', 'Nobu', 'Osamu', 'Rin', 'Satoshi', 'Takeshi',
    'Umeko', 'Yasuo', 'Yuki', 'Zenjiro', 'Hana', 'Kenta',
  ],

  spriteNamespace: 'asian',
};
