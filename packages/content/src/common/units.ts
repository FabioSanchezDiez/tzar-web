/**
 * Units every race fields.
 *
 * In Tzar the three races share a common backbone — peasants, footmen, pikemen,
 * archers, siege engines — and diverge at the elite tier. Modelling that
 * literally, rather than duplicating a near-identical roster three times, means
 * a balance change to pikemen is one edit instead of three that drift apart.
 *
 * Races still *look* different: the client resolves a sprite by trying
 * `<race namespace>/<id>` before falling back to `common/<id>`, so a European
 * barracks and an Asian one can share this definition and different art.
 *
 * The numbers below are a coherent, playable baseline authored for this engine.
 * They are not extracted from the original game's data files.
 */

import { defineUnit, armour, meleeAttack, rangedAttack } from '../builders.js';
import type { UnitDef } from '../types.js';

export const COMMON_UNITS: readonly UnitDef[] = [
  // --- Economy --------------------------------------------------------------
  defineUnit({
    id: 'peasant',
    name: 'Peasant',
    race: 'common',
    category: 'worker',
    armourClass: 'infantry',
    cost: { food: 50 },
    buildSeconds: 20,
    maxHealth: 45,
    speedTenths: 9,
    lineOfSight: 6,
    trainedAt: ['castle'],
    // Peasants fight badly but they do fight; an undefended economy that can
    // swarm a lone scout is part of what makes early harassment a gamble.
    attack: meleeAttack({ damage: 3, cooldownSeconds: 1.5 }),
    gather: {
      canGather: ['food', 'wood', 'stone', 'gold'],
      rate: { food: 40, wood: 35, stone: 25, gold: 25 },
      capacity: 10,
      canBuild: true,
      canRepair: true,
    },
  }),

  defineUnit({
    id: 'trade-cart',
    name: 'Trade Cart',
    race: 'common',
    category: 'trade',
    armourClass: 'siege',
    cost: { wood: 80, gold: 40 },
    buildSeconds: 25,
    maxHealth: 90,
    speedTenths: 8,
    radiusTenths: 5,
    armour: armour(0, 4),
    lineOfSight: 5,
    trainedAt: ['market'],
    requiresElitePath: 'trade',
  }),

  // --- Infantry -------------------------------------------------------------
  defineUnit({
    id: 'militia',
    name: 'Militia',
    race: 'common',
    category: 'infantry',
    armourClass: 'infantry',
    cost: { food: 45, gold: 15 },
    buildSeconds: 18,
    maxHealth: 60,
    speedTenths: 9,
    armour: armour(1, 0),
    trainedAt: ['barracks'],
    attack: meleeAttack({ damage: 7 }),
  }),

  defineUnit({
    id: 'footman',
    name: 'Footman',
    race: 'common',
    category: 'infantry',
    armourClass: 'infantry',
    cost: { food: 60, gold: 25 },
    buildSeconds: 24,
    maxHealth: 95,
    speedTenths: 9,
    armour: armour(3, 1),
    trainedAt: ['barracks'],
    requiresTech: ['feudal-levy'],
    attack: meleeAttack({
      damage: 11,
      bonuses: [{ against: 'ranged', bonus: 4 }],
    }),
  }),

  defineUnit({
    id: 'pikeman',
    name: 'Pikeman',
    race: 'common',
    category: 'infantry',
    armourClass: 'infantry',
    cost: { food: 55, wood: 25 },
    buildSeconds: 22,
    maxHealth: 80,
    speedTenths: 8,
    armour: armour(2, 0),
    trainedAt: ['barracks'],
    // The anti-cavalry leg of the triangle. Reach beats a horse; nothing else
    // about a pikeman is impressive, which is the point.
    attack: meleeAttack({
      damage: 8,
      rangeTenths: 12,
      bonuses: [
        { against: 'cavalry', bonus: 22 },
        { against: 'monster', bonus: 12 },
      ],
    }),
  }),

  // --- Ranged ---------------------------------------------------------------
  defineUnit({
    id: 'archer',
    name: 'Archer',
    race: 'common',
    category: 'ranged',
    armourClass: 'ranged',
    cost: { wood: 45, gold: 25 },
    buildSeconds: 22,
    maxHealth: 50,
    speedTenths: 9,
    armour: armour(0, 1),
    lineOfSight: 9,
    trainedAt: ['archery-range'],
    attack: rangedAttack({ damage: 8, rangeTenths: 55 }),
  }),

  defineUnit({
    id: 'crossbowman',
    name: 'Crossbowman',
    race: 'common',
    category: 'ranged',
    armourClass: 'ranged',
    cost: { wood: 50, gold: 45 },
    buildSeconds: 28,
    maxHealth: 60,
    speedTenths: 8,
    armour: armour(1, 2),
    lineOfSight: 10,
    trainedAt: ['archery-range'],
    requiresTech: ['crossbow-mechanism'],
    attack: rangedAttack({
      damage: 14,
      rangeTenths: 65,
      cooldownSeconds: 2.4,
      bonuses: [{ against: 'infantry', bonus: 5 }],
    }),
  }),

  // --- Cavalry --------------------------------------------------------------
  defineUnit({
    id: 'scout',
    name: 'Scout',
    race: 'common',
    category: 'cavalry',
    armourClass: 'cavalry',
    cost: { food: 70 },
    buildSeconds: 20,
    maxHealth: 75,
    speedTenths: 16,
    radiusTenths: 4,
    lineOfSight: 12,
    trainedAt: ['stable'],
    attack: meleeAttack({ damage: 5, cooldownSeconds: 1.4 }),
  }),

  defineUnit({
    id: 'light-cavalry',
    name: 'Light Cavalry',
    race: 'common',
    category: 'cavalry',
    armourClass: 'cavalry',
    cost: { food: 85, gold: 30 },
    buildSeconds: 28,
    maxHealth: 120,
    speedTenths: 14,
    radiusTenths: 4,
    armour: armour(2, 1),
    lineOfSight: 9,
    trainedAt: ['stable'],
    attack: meleeAttack({
      damage: 12,
      cooldownSeconds: 1.1,
      bonuses: [{ against: 'ranged', bonus: 8 }],
    }),
  }),

  // --- Siege ----------------------------------------------------------------
  defineUnit({
    id: 'battering-ram',
    name: 'Battering Ram',
    race: 'common',
    category: 'siege',
    armourClass: 'siege',
    cost: { wood: 140, gold: 40 },
    buildSeconds: 45,
    populationCost: 2,
    maxHealth: 220,
    speedTenths: 5,
    radiusTenths: 6,
    // Absurd pierce armour: arrows bounce off a shed on wheels. Melee still
    // works, so rams need an escort rather than being a solo win button.
    armour: armour(2, 18),
    lineOfSight: 5,
    trainedAt: ['siege-workshop'],
    attack: meleeAttack({
      damage: 12,
      cooldownSeconds: 3,
      windupSeconds: 1,
      bonuses: [{ against: 'building', bonus: 110 }],
    }),
  }),

  defineUnit({
    id: 'catapult',
    name: 'Catapult',
    race: 'common',
    category: 'siege',
    armourClass: 'siege',
    cost: { wood: 180, stone: 60, gold: 90 },
    buildSeconds: 60,
    populationCost: 3,
    maxHealth: 150,
    speedTenths: 4,
    radiusTenths: 6,
    armour: armour(0, 8),
    lineOfSight: 11,
    trainedAt: ['siege-workshop'],
    requiresTech: ['siege-engineering'],
    attack: rangedAttack({
      damage: 45,
      damageType: 'siege',
      rangeTenths: 90,
      cooldownSeconds: 5,
      windupSeconds: 1.5,
      projectileSpeedTenths: 60,
      projectileId: 'boulder',
      splashRadiusTenths: 12,
      bonuses: [{ against: 'building', bonus: 60 }],
    }),
  }),

  // --- Naval ----------------------------------------------------------------
  defineUnit({
    id: 'fishing-boat',
    name: 'Fishing Boat',
    race: 'common',
    category: 'naval',
    armourClass: 'ship',
    cost: { wood: 60 },
    buildSeconds: 22,
    maxHealth: 90,
    speedTenths: 10,
    radiusTenths: 6,
    lineOfSight: 6,
    trainedAt: ['dock'],
    gather: {
      canGather: ['food'],
      rate: { food: 55 },
      capacity: 15,
      canBuild: false,
      canRepair: false,
    },
  }),

  defineUnit({
    id: 'transport-ship',
    name: 'Transport Ship',
    race: 'common',
    category: 'naval',
    armourClass: 'ship',
    cost: { wood: 110 },
    buildSeconds: 30,
    maxHealth: 200,
    speedTenths: 11,
    radiusTenths: 8,
    armour: armour(0, 6),
    lineOfSight: 7,
    trainedAt: ['dock'],
  }),

  defineUnit({
    id: 'war-galley',
    name: 'War Galley',
    race: 'common',
    category: 'naval',
    armourClass: 'ship',
    cost: { wood: 150, gold: 60 },
    buildSeconds: 40,
    populationCost: 2,
    maxHealth: 260,
    speedTenths: 10,
    radiusTenths: 8,
    armour: armour(0, 8),
    lineOfSight: 11,
    trainedAt: ['dock'],
    attack: rangedAttack({
      damage: 16,
      rangeTenths: 70,
      cooldownSeconds: 2.5,
      bonuses: [{ against: 'ship', bonus: 10 }],
    }),
  }),
];
