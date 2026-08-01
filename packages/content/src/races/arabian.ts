/**
 * The Arabian race.
 *
 * The economic race. Cheaper buildings and the strongest trade path mean an
 * Arabian player can afford a mistake the other two cannot, and janissaries
 * turn that surplus gold into gunpowder faster than anyone can turn food into
 * knights.
 *
 * Magic summons genies: expensive, short-lived, and the only summon that heals
 * as well as fights.
 */

import { armour, defineSpell, defineTech, defineUnit, meleeAttack, rangedAttack, tiles } from '../builders.js';
import { seconds } from '../constants.js';
import type { RaceDef } from '../types.js';

const units = [
  defineUnit({
    id: 'janissary',
    name: 'Janissary',
    race: 'arabian',
    category: 'ranged',
    armourClass: 'ranged',
    cost: { gold: 110, food: 50 },
    buildSeconds: 34,
    maxHealth: 80,
    speedTenths: 8,
    armour: armour(2, 2),
    lineOfSight: 11,
    trainedAt: ['archery-range', 'barracks'],
    requiresTech: ['gunpowder'],
    // Gunpowder ignores most armour, which is what lets a gold-heavy economy
    // answer the European armour tier without matching it piece for piece.
    attack: rangedAttack({
      damage: 26,
      damageType: 'siege',
      rangeTenths: 70,
      cooldownSeconds: 3,
      windupSeconds: 0.6,
      projectileId: 'musket-ball',
      arcing: false,
      bonuses: [{ against: 'infantry', bonus: 8 }],
    }),
  }),

  defineUnit({
    id: 'jihad-warrior',
    name: 'Jihad Warrior',
    race: 'arabian',
    category: 'infantry',
    armourClass: 'infantry',
    cost: { food: 50, gold: 20 },
    buildSeconds: 16,
    maxHealth: 90,
    speedTenths: 12,
    armour: armour(1, 0),
    trainedAt: ['barracks'],
    requiresTech: ['gunpowder'],
    // Cheap and quick to train rather than individually strong: the Arabian
    // answer to pressure is more bodies, sooner.
    attack: meleeAttack({ damage: 14, cooldownSeconds: 0.9 }),
  }),

  defineUnit({
    id: 'camel-rider',
    name: 'Camel Rider',
    race: 'arabian',
    category: 'cavalry',
    armourClass: 'cavalry',
    cost: { food: 90, gold: 50 },
    buildSeconds: 30,
    populationCost: 2,
    maxHealth: 175,
    speedTenths: 13,
    radiusTenths: 5,
    armour: armour(3, 3),
    lineOfSight: 10,
    trainedAt: ['stable'],
    requiresTech: ['gunpowder'],
    attack: meleeAttack({
      damage: 17,
      cooldownSeconds: 1.1,
      // Horses shy from camels. The one hard counter to enemy cavalry that is
      // itself cavalry, so an Arabian player is never forced into pikes.
      bonuses: [{ against: 'cavalry', bonus: 20 }],
    }),
  }),

  defineUnit({
    id: 'desert-archer',
    name: 'Desert Archer',
    race: 'arabian',
    category: 'ranged',
    armourClass: 'ranged',
    cost: { wood: 40, gold: 35 },
    buildSeconds: 24,
    maxHealth: 55,
    speedTenths: 11,
    armour: armour(0, 1),
    lineOfSight: 11,
    trainedAt: ['archery-range'],
    attack: rangedAttack({ damage: 10, rangeTenths: 60, cooldownSeconds: 1.5 }),
  }),

  // --- Magic summons --------------------------------------------------------
  defineUnit({
    id: 'genie',
    name: 'Genie',
    race: 'arabian',
    category: 'summon',
    armourClass: 'monster',
    cost: {},
    buildSeconds: 0,
    populationCost: 0,
    maxHealth: 420,
    speedTenths: 12,
    radiusTenths: 7,
    armour: armour(6, 8, 0, 14),
    lineOfSight: 12,
    maxMana: 100,
    manaRegen: 120,
    requiresElitePath: 'magic',
    lifetime: seconds(60),
    spells: ['heal'],
    attack: meleeAttack({
      damage: 32,
      cooldownSeconds: 1.4,
      bonuses: [{ against: 'monster', bonus: 20 }],
    }),
  }),
] as const;

const spells = [
  defineSpell({
    id: 'summon-genie',
    name: 'Summon Genie',
    race: 'arabian',
    manaCost: 130,
    cooldownSeconds: 50,
    castSeconds: 3,
    rangeTenths: 45,
    targeting: 'point',
    effects: [{ kind: 'summon', unit: 'genie', count: 1 }],
  }),

  defineSpell({
    id: 'sandstorm',
    name: 'Sandstorm',
    race: 'arabian',
    manaCost: 85,
    cooldownSeconds: 35,
    castSeconds: 2,
    rangeTenths: 85,
    targeting: 'point',
    effects: [
      { kind: 'damage-area', damage: 45, damageType: 'magic', radius: tiles(50) },
      // Blinds as well as burns: the area is large and the damage moderate, so
      // it breaks a siege line rather than deleting it.
      { kind: 'buff', stat: 'lineOfSight', multiplyPercent: -60, radius: tiles(50), duration: seconds(10) },
    ],
  }),
] as const;

const technologies = [
  defineTech({
    id: 'gunpowder',
    name: 'Gunpowder',
    race: 'arabian',
    cost: { food: 220, gold: 220 },
    researchSeconds: 85,
    researchedAt: ['castle'],
    effects: [
      { kind: 'unlock-unit', unit: 'janissary' },
      { kind: 'unlock-unit', unit: 'jihad-warrior' },
      { kind: 'unlock-unit', unit: 'camel-rider' },
    ],
  }),

  defineTech({
    id: 'caravanserai',
    name: 'Caravanserai',
    race: 'arabian',
    cost: { wood: 200, gold: 120 },
    researchSeconds: 70,
    researchedAt: ['market'],
    effects: [
      { kind: 'gather-rate', resource: 'gold', multiplyPercent: 20 },
      { kind: 'population-cap', add: 15 },
    ],
  }),
] as const;

export const ARABIAN: RaceDef = {
  id: 'arabian',
  name: 'Arabian',
  description:
    'Gold over steel. The cheapest expansion and the strongest trade path, ' +
    'converting an economic lead into gunpowder the other races cannot match.',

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
      units: ['wizard', 'genie'],
      buildings: ['tower-of-magic'],
      technologies: [],
      spells: ['firestorm', 'summon-genie', 'sandstorm'],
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
      technologies: ['caravanserai'],
      spells: [],
    },
  },

  startingBuilding: 'castle',
  startingWorker: 'peasant',

  heroNames: [
    'Anwar', 'Badr', 'Dahab', 'Farid', 'Ghalib', 'Hakim',
    'Idris', 'Jamil', 'Kamal', 'Layla', 'Mansur', 'Nadir',
    'Omar', 'Qasim', 'Rashid', 'Salim', 'Tariq', 'Umar',
    'Wasim', 'Yusuf', 'Zahir', 'Amina', 'Sabah', 'Nasir',
  ],

  spriteNamespace: 'arabian',
};
