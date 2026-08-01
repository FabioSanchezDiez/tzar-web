import { describe, expect, it } from 'vitest';
import { ContentRegistry, getContentRegistry } from './registry.js';
import { ELITE_PATHS } from './elitePaths.js';
import { RACES } from './races/index.js';
import { EXPERIENCE_THRESHOLDS, bonusesForLevel, levelForExperience } from './experience.js';
import { MAX_UNIT_LEVEL } from './constants.js';

describe('content integrity', () => {
  it('has no dangling cross-references', () => {
    expect(new ContentRegistry().validate()).toEqual([]);
  });

  it('builds the default registry without throwing', () => {
    expect(() => getContentRegistry()).not.toThrow();
  });

  it('gives every race all four elite paths', () => {
    for (const race of RACES) {
      for (const path of ELITE_PATHS) {
        expect(race.elitePaths[path.id]?.path).toBe(path.id);
      }
    }
  });

  it('gives every race a distinct magic summon', () => {
    const registry = getContentRegistry();
    const summonsByRace = RACES.map((race) =>
      registry
        .eliteUnitsFor(race.id, 'magic')
        .filter((unit) => unit.category === 'summon')
        .map((unit) => unit.id),
    );
    for (const summons of summonsByRace) expect(summons.length).toBeGreaterThan(0);

    // The summons are what make the magic path feel like a race choice rather
    // than a shared button, so no two races may share one.
    const all = summonsByRace.flat();
    expect(new Set(all).size).toBe(all.length);
  });
});

describe('handles', () => {
  it('assigns handles by sorted id, not declaration order', () => {
    const registry = getContentRegistry();
    const ids = registry.allUnits().map((unit) => unit.id);
    expect(ids).toEqual([...ids].sort());
  });

  it('round-trips a handle back to its definition', () => {
    const registry = getContentRegistry();
    for (const unit of registry.allUnits()) {
      expect(registry.unit(registry.unitHandle(unit.id)).id).toBe(unit.id);
    }
  });

  it('throws on an unknown id rather than returning undefined', () => {
    const registry = getContentRegistry();
    expect(() => registry.unitHandle('does-not-exist')).toThrow(/unknown unit/);
  });

  it('keeps handles stable when unrelated content is added', () => {
    // Simulates a mod appending a race: existing ids must keep their handles
    // as long as nothing sorts before them.
    const registry = getContentRegistry();
    const before = registry.unitHandle('peasant');
    const extended = new ContentRegistry(RACES);
    expect(extended.unitHandle('peasant')).toBe(before);
  });
});

describe('content hash', () => {
  it('is stable across registry instances', () => {
    expect(new ContentRegistry().contentHash()).toBe(new ContentRegistry().contentHash());
  });

  it('changes when a simulation-relevant stat changes', () => {
    const baseline = new ContentRegistry().contentHash();

    const tweaked = RACES.map((race) =>
      race.id !== 'european'
        ? race
        : {
            ...race,
            units: race.units.map((unit) =>
              unit.id === 'knight' ? { ...unit, maxHealth: unit.maxHealth + 1 } : unit,
            ),
          },
    );
    expect(new ContentRegistry(tweaked).contentHash()).not.toBe(baseline);
  });

  it('ignores display-only changes so translated clients can play together', () => {
    const baseline = new ContentRegistry().contentHash();

    const translated = RACES.map((race) => ({
      ...race,
      name: `${race.name} (traducido)`,
      description: 'Descripción traducida',
      units: race.units.map((unit) => ({ ...unit, name: `${unit.name} traducido` })),
    }));
    expect(new ContentRegistry(translated).contentHash()).toBe(baseline);
  });
});

describe('experience curve', () => {
  it('runs from level 1 to the cap', () => {
    expect(levelForExperience(0)).toBe(1);
    expect(levelForExperience(EXPERIENCE_THRESHOLDS[MAX_UNIT_LEVEL] as number)).toBe(MAX_UNIT_LEVEL);
    expect(levelForExperience(Number.MAX_SAFE_INTEGER)).toBe(MAX_UNIT_LEVEL);
  });

  it('increases monotonically', () => {
    for (let level = 2; level <= MAX_UNIT_LEVEL; level++) {
      expect(EXPERIENCE_THRESHOLDS[level] as number).toBeGreaterThan(
        EXPERIENCE_THRESHOLDS[level - 1] as number,
      );
    }
  });

  it('grants no bonuses at level 1 and meaningful ones at the cap', () => {
    expect(bonusesForLevel(1)).toEqual({
      healthPercent: 0,
      damagePercent: 0,
      armourFlat: 0,
      lineOfSightFlat: 0,
    });

    const hero = bonusesForLevel(MAX_UNIT_LEVEL);
    expect(hero.healthPercent).toBe(88);
    expect(hero.damagePercent).toBe(55);
    // Health must outgrow damage, or veterans start deleting their counters.
    expect(hero.healthPercent).toBeGreaterThan(hero.damagePercent);
  });
});
