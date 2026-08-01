/**
 * The four elite paths.
 *
 * A player commits to exactly one per match and cannot switch. This is the
 * central strategic fork in Tzar: it decides what your late game looks like
 * long before you meet the enemy, and it is the reason two players of the same
 * race can play completely different games.
 *
 * Only the generic shape lives here. What a *race* actually gets from each path
 * is declared on the race itself — the European magic player summons giants,
 * the Asian one dragons, the Arabian one genies.
 */

import type { ElitePathDef, ElitePathId } from './types.js';

export const ELITE_PATHS: readonly ElitePathDef[] = [
  {
    id: 'religion',
    name: 'Religion',
    description:
      'Priests who heal and convert, and spies who see what they should not. ' +
      'Wins battles that were never fought.',
    gatewayBuilding: 'cathedral',
    icon: 'elite/religion',
  },
  {
    id: 'magic',
    name: 'Magic',
    description:
      'Wizards and the creatures they summon. Devastating against massed ' +
      'armies, which makes it the natural answer to a player taking the war path.',
    gatewayBuilding: 'tower-of-magic',
    icon: 'elite/magic',
  },
  {
    id: 'war',
    name: 'War',
    description:
      'Veteran soldiers and hired mercenaries. Troops arrive already blooded ' +
      'rather than levelling from scratch.',
    gatewayBuilding: 'war-academy',
    icon: 'elite/war',
  },
  {
    id: 'trade',
    name: 'Trade',
    description:
      'Markets, caravans and galleons. Converts a strong economy directly into ' +
      'whatever resource is scarce.',
    gatewayBuilding: 'trade-guild',
    icon: 'elite/trade',
  },
];

export const ELITE_PATH_IDS: readonly ElitePathId[] = ELITE_PATHS.map((path) => path.id);

export const ELITE_PATHS_BY_ID: ReadonlyMap<ElitePathId, ElitePathDef> = new Map(
  ELITE_PATHS.map((path) => [path.id, path]),
);

export function isElitePathId(value: string): value is ElitePathId {
  return ELITE_PATH_IDS.includes(value as ElitePathId);
}
