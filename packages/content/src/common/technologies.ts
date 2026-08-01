/**
 * Upgrades every race can research.
 *
 * Effects are declarative rather than coded so that the simulation, the UI and
 * (eventually) the AI all read the same description. A tech that needed bespoke
 * simulation code would be a tech the AI could not evaluate.
 */

import { defineTech } from '../builders.js';
import type { TechDef } from '../types.js';

export const COMMON_TECHNOLOGIES: readonly TechDef[] = [
  // --- Military tiers -------------------------------------------------------
  defineTech({
    id: 'feudal-levy',
    name: 'Feudal Levy',
    race: 'common',
    cost: { food: 200, gold: 50 },
    researchSeconds: 60,
    researchedAt: ['barracks'],
    effects: [{ kind: 'unlock-unit', unit: 'footman' }],
  }),

  defineTech({
    id: 'crossbow-mechanism',
    name: 'Crossbow Mechanism',
    race: 'common',
    cost: { wood: 180, gold: 90 },
    researchSeconds: 70,
    researchedAt: ['archery-range'],
    effects: [{ kind: 'unlock-unit', unit: 'crossbowman' }],
  }),

  defineTech({
    id: 'siege-engineering',
    name: 'Siege Engineering',
    race: 'common',
    cost: { wood: 250, stone: 100, gold: 120 },
    researchSeconds: 90,
    researchedAt: ['siege-workshop'],
    effects: [{ kind: 'unlock-unit', unit: 'catapult' }],
  }),

  // --- Blacksmith lines -----------------------------------------------------
  //
  // Two tiers each rather than the usual three: with the experience system
  // already growing every unit's stats, a third tier stacks into numbers that
  // make early units worthless rather than merely outdated.
  defineTech({
    id: 'forged-blades',
    name: 'Forged Blades',
    race: 'common',
    cost: { food: 120, gold: 60 },
    researchSeconds: 55,
    researchedAt: ['blacksmith'],
    effects: [
      {
        kind: 'unit-stat',
        stat: 'damage',
        multiplyPercent: 15,
        appliesTo: { categories: ['infantry', 'cavalry'] },
      },
    ],
  }),

  defineTech({
    id: 'tempered-steel',
    name: 'Tempered Steel',
    race: 'common',
    cost: { food: 240, gold: 140 },
    researchSeconds: 80,
    researchedAt: ['blacksmith'],
    requiresTech: ['forged-blades'],
    effects: [
      {
        kind: 'unit-stat',
        stat: 'damage',
        multiplyPercent: 15,
        appliesTo: { categories: ['infantry', 'cavalry'] },
      },
    ],
  }),

  defineTech({
    id: 'scale-armour',
    name: 'Scale Armour',
    race: 'common',
    cost: { food: 140, gold: 60 },
    researchSeconds: 55,
    researchedAt: ['blacksmith'],
    effects: [
      { kind: 'unit-stat', stat: 'armourMelee', add: 2, appliesTo: { categories: ['infantry', 'cavalry'] } },
      { kind: 'unit-stat', stat: 'armourPierce', add: 1, appliesTo: { categories: ['infantry', 'cavalry'] } },
    ],
  }),

  defineTech({
    id: 'plate-armour',
    name: 'Plate Armour',
    race: 'common',
    cost: { food: 260, gold: 160 },
    researchSeconds: 85,
    researchedAt: ['blacksmith'],
    requiresTech: ['scale-armour'],
    effects: [
      { kind: 'unit-stat', stat: 'armourMelee', add: 3, appliesTo: { categories: ['infantry', 'cavalry'] } },
      { kind: 'unit-stat', stat: 'armourPierce', add: 2, appliesTo: { categories: ['infantry', 'cavalry'] } },
    ],
  }),

  defineTech({
    id: 'fletching',
    name: 'Fletching',
    race: 'common',
    cost: { wood: 150, gold: 70 },
    researchSeconds: 60,
    researchedAt: ['blacksmith'],
    effects: [
      { kind: 'unit-stat', stat: 'damage', multiplyPercent: 15, appliesTo: { categories: ['ranged'] } },
      { kind: 'unit-stat', stat: 'range', add: 1, appliesTo: { categories: ['ranged'] } },
    ],
  }),

  // --- Economy --------------------------------------------------------------
  defineTech({
    id: 'crop-rotation',
    name: 'Crop Rotation',
    race: 'common',
    cost: { wood: 120, food: 80 },
    researchSeconds: 50,
    researchedAt: ['castle'],
    effects: [{ kind: 'gather-rate', resource: 'food', multiplyPercent: 20 }],
  }),

  defineTech({
    id: 'two-man-saw',
    name: 'Two-Man Saw',
    race: 'common',
    cost: { wood: 160, gold: 50 },
    researchSeconds: 55,
    researchedAt: ['sawmill'],
    effects: [{ kind: 'gather-rate', resource: 'wood', multiplyPercent: 25 }],
  }),

  defineTech({
    id: 'deep-shafts',
    name: 'Deep Shafts',
    race: 'common',
    cost: { wood: 180, stone: 80 },
    researchSeconds: 65,
    researchedAt: ['mine'],
    effects: [
      { kind: 'gather-rate', resource: 'gold', multiplyPercent: 25 },
      { kind: 'gather-rate', resource: 'stone', multiplyPercent: 20 },
    ],
  }),

  // --- Defensive ------------------------------------------------------------
  defineTech({
    id: 'masonry',
    name: 'Masonry',
    race: 'common',
    cost: { stone: 200, gold: 80 },
    researchSeconds: 75,
    researchedAt: ['castle'],
    effects: [
      { kind: 'building-stat', stat: 'maxHealth', multiplyPercent: 25 },
      { kind: 'building-stat', stat: 'armourMelee', add: 3 },
      { kind: 'building-stat', stat: 'armourPierce', add: 3 },
    ],
  }),

  defineTech({
    id: 'murder-holes',
    name: 'Murder Holes',
    race: 'common',
    cost: { stone: 150, gold: 60 },
    researchSeconds: 60,
    researchedAt: ['watchtower'],
    effects: [
      { kind: 'building-stat', stat: 'damage', multiplyPercent: 20 },
      { kind: 'building-stat', stat: 'range', add: 1 },
    ],
  }),
];
