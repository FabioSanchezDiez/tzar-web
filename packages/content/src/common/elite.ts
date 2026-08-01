/**
 * Elite-path content shared by all three races.
 *
 * Each path has a backbone every race gets — a priest is a priest — plus
 * race-specific units declared on the race itself. The summons are the clearest
 * case: every magic player gets a wizard from here, but what that wizard calls
 * down is European, Asian or Arabian.
 */

import { armour, defineSpell, defineUnit, meleeAttack, rangedAttack, tiles } from '../builders.js';
import { seconds } from '../constants.js';
import type { SpellDef, UnitDef } from '../types.js';

export const COMMON_ELITE_UNITS: readonly UnitDef[] = [
  // --- Religion -------------------------------------------------------------
  defineUnit({
    id: 'priest',
    name: 'Priest',
    race: 'common',
    category: 'caster',
    armourClass: 'infantry',
    cost: { gold: 120 },
    buildSeconds: 40,
    maxHealth: 55,
    speedTenths: 7,
    lineOfSight: 10,
    maxMana: 100,
    manaRegen: 60,
    trainedAt: ['cathedral'],
    requiresElitePath: 'religion',
    spells: ['heal', 'convert'],
  }),

  defineUnit({
    id: 'spy',
    name: 'Spy',
    race: 'common',
    category: 'special',
    armourClass: 'infantry',
    cost: { gold: 90, food: 40 },
    buildSeconds: 35,
    maxHealth: 45,
    speedTenths: 13,
    // A spy's whole value is the vision it buys; the range is the stat.
    lineOfSight: 16,
    maxMana: 60,
    manaRegen: 40,
    trainedAt: ['cathedral'],
    requiresElitePath: 'religion',
    spells: ['reveal-area'],
  }),

  // --- Magic ----------------------------------------------------------------
  defineUnit({
    id: 'wizard',
    name: 'Wizard',
    race: 'common',
    category: 'caster',
    armourClass: 'infantry',
    cost: { gold: 160, food: 60 },
    buildSeconds: 50,
    maxHealth: 60,
    speedTenths: 7,
    armour: armour(0, 0, 0, 8),
    lineOfSight: 11,
    maxMana: 150,
    manaRegen: 70,
    trainedAt: ['tower-of-magic'],
    requiresElitePath: 'magic',
    // The race supplies its own summon spell on top of this shared list.
    spells: ['firestorm'],
    attack: rangedAttack({
      damage: 10,
      damageType: 'magic',
      rangeTenths: 50,
      cooldownSeconds: 2.5,
      projectileId: 'magic-bolt',
      arcing: false,
    }),
  }),

  // --- War ------------------------------------------------------------------
  defineUnit({
    id: 'mercenary',
    name: 'Mercenary',
    race: 'common',
    category: 'infantry',
    armourClass: 'infantry',
    cost: { gold: 140 },
    buildSeconds: 30,
    maxHealth: 130,
    speedTenths: 10,
    armour: armour(4, 3),
    trainedAt: ['war-academy'],
    requiresElitePath: 'war',
    // Expensive in gold and cheap in time: the war path buys an army *now*,
    // which is what makes it the aggressive option rather than just a stronger
    // barracks.
    attack: meleeAttack({ damage: 16, cooldownSeconds: 1.1 }),
  }),

  // --- Trade ----------------------------------------------------------------
  defineUnit({
    id: 'caravan',
    name: 'Caravan',
    race: 'common',
    category: 'trade',
    armourClass: 'siege',
    cost: { wood: 100, gold: 80 },
    buildSeconds: 35,
    populationCost: 2,
    maxHealth: 160,
    speedTenths: 9,
    radiusTenths: 6,
    armour: armour(2, 6),
    lineOfSight: 6,
    trainedAt: ['trade-guild'],
    requiresElitePath: 'trade',
  }),

  defineUnit({
    id: 'galleon',
    name: 'Galleon',
    race: 'common',
    category: 'naval',
    armourClass: 'ship',
    cost: { wood: 260, gold: 180 },
    buildSeconds: 70,
    populationCost: 3,
    maxHealth: 420,
    speedTenths: 9,
    radiusTenths: 10,
    armour: armour(0, 12),
    lineOfSight: 13,
    trainedAt: ['trade-guild', 'dock'],
    requiresElitePath: 'trade',
    attack: rangedAttack({
      damage: 30,
      damageType: 'siege',
      rangeTenths: 90,
      cooldownSeconds: 3.5,
      projectileId: 'cannonball',
      splashRadiusTenths: 8,
      bonuses: [{ against: 'ship', bonus: 20 }],
    }),
  }),
];

export const COMMON_SPELLS: readonly SpellDef[] = [
  defineSpell({
    id: 'heal',
    name: 'Heal',
    race: 'common',
    manaCost: 30,
    cooldownSeconds: 4,
    castSeconds: 1,
    rangeTenths: 45,
    targeting: 'friendly-unit',
    effects: [{ kind: 'heal', amount: 60, radius: tiles(15) }],
  }),

  defineSpell({
    id: 'convert',
    name: 'Convert',
    race: 'common',
    manaCost: 80,
    cooldownSeconds: 20,
    castSeconds: 4,
    rangeTenths: 40,
    targeting: 'enemy-unit',
    // Capped by level so a priest cannot simply steal someone's level 12 hero,
    // which would make the religion path a coin flip rather than a strategy.
    effects: [{ kind: 'convert', maxLevel: 6 }],
  }),

  defineSpell({
    id: 'reveal-area',
    name: 'Reveal Area',
    race: 'common',
    manaCost: 25,
    cooldownSeconds: 15,
    castSeconds: 0.5,
    rangeTenths: 200,
    targeting: 'point',
    effects: [{ kind: 'reveal', radius: tiles(90), duration: seconds(12) }],
  }),

  defineSpell({
    id: 'firestorm',
    name: 'Firestorm',
    race: 'common',
    manaCost: 90,
    cooldownSeconds: 25,
    castSeconds: 2.5,
    rangeTenths: 80,
    targeting: 'point',
    // The reason magic counters massed armies: damage scales with how tightly
    // the enemy is packed, and a doom-stack is the tightest packing there is.
    effects: [{ kind: 'damage-area', damage: 70, damageType: 'magic', radius: tiles(35) }],
  }),
];
