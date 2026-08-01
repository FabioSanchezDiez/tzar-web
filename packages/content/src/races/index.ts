/**
 * The race roster.
 *
 * Adding a race is: write the file, import it, add it to this array. Nothing in
 * `@tzar/sim` needs to change — see docs/ADDING_A_RACE.md.
 */

import { ARABIAN } from './arabian.js';
import { ASIAN } from './asian.js';
import { EUROPEAN } from './european.js';
import type { RaceDef } from '../types.js';

export const RACES: readonly RaceDef[] = [EUROPEAN, ASIAN, ARABIAN];

export { EUROPEAN, ASIAN, ARABIAN };
