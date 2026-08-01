/**
 * Natural resource nodes and the starting economy.
 *
 * Tzar runs on four resources — food, wood, stone and gold — all of which are
 * carried back to a drop-off point rather than teleporting to the stockpile.
 * That walk is the whole reason base layout matters, so it is modelled
 * explicitly rather than abstracted into a per-second trickle.
 */

import type { ResourceAmounts, ResourceNodeDef } from './types.js';

export const RESOURCE_NODES: readonly ResourceNodeDef[] = [
  {
    id: 'forest',
    yields: 'wood',
    capacity: 200,
    footprint: 1,
    depletable: true,
  },
  {
    id: 'gold-vein',
    yields: 'gold',
    capacity: 1500,
    footprint: 2,
    // Mines stay on the map when exhausted: the terrain feature is part of how
    // players read a map, and having it vanish would be disorienting.
    depletable: false,
  },
  {
    id: 'stone-quarry',
    yields: 'stone',
    capacity: 1200,
    footprint: 2,
    depletable: false,
  },
  {
    id: 'berry-bush',
    yields: 'food',
    capacity: 250,
    footprint: 1,
    depletable: true,
  },
  {
    id: 'fish-shoal',
    yields: 'food',
    capacity: 600,
    footprint: 1,
    depletable: true,
  },
];

export const RESOURCE_NODES_BY_ID: ReadonlyMap<string, ResourceNodeDef> = new Map(
  RESOURCE_NODES.map((node) => [node.id, node]),
);

/** Stockpile every player begins a standard skirmish with. */
export const DEFAULT_STARTING_RESOURCES: ResourceAmounts = {
  food: 300,
  wood: 300,
  stone: 150,
  gold: 100,
};

/** Workers granted at match start. */
export const DEFAULT_STARTING_WORKERS = 5;
