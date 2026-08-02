/**
 * Which original sprite stands in for which piece of content.
 *
 * The engine's content is its own thing — it has to be, since it must work with
 * no original data at all — so this table is the seam between the two. It maps a
 * sprite key (`european/knight`, `common/peasant`) onto the archive names Tzar
 * actually ships.
 *
 * Adding a race means adding a prefix here and a file in `content/races`.
 * Nothing else in the pipeline needs to know the race exists.
 */

/** How each race's sprites are named inside the archives. */
export const RACE_PREFIX: Readonly<Record<string, string>> = {
  european: 'EURO',
  arabian: 'ARAB',
  asian: 'ASIA',
};

/**
 * Buildings are one sprite per race, keyed by content id.
 *
 * `null` means the race has no building of its own and the shared entry is
 * used instead. Tzar's own naming is inconsistent — BARRACK against BARRACKS,
 * HARBOR against HARBOUR — so every race spells its own out.
 */
export const BUILDINGS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  european: {
    castle: 'EURO CASTLE',
    house: 'EURO HOUSES',
    farm: 'EURO FARM',
    sawmill: 'EURO LUMBERMILL',
    quarry: 'EURO STORAGE',
    mine: 'EURO STORAGE',
    blacksmith: 'EURO BLACKSMITH',
    inn: 'EURO TAVERN',
    market: 'EURO MARKET',
    barracks: 'EURO BARRACK',
    'archery-range': 'EURO OUTPOST',
    stable: 'EURO STABLES',
    'siege-workshop': 'EURO WORKSHOP',
    dock: 'EURO HARBOR',
    cathedral: 'EURO CATHEDRAL',
    'tower-of-magic': 'EURO MAGETOWER',
    'war-academy': 'EURO WARACADEMY',
    'trade-guild': 'EURO TCGUILD',
  },
  arabian: {
    castle: 'ARAB CASTLE',
    house: 'ARAB HOUSES',
    farm: 'ARAB FARM',
    sawmill: 'ARAB LUMBERMILL',
    quarry: 'ARAB STORAGE',
    mine: 'ARAB STORAGE',
    blacksmith: 'ARAB BLACKSMITH',
    inn: 'ARAB TAVERN',
    market: 'ARAB MARKET',
    barracks: 'ARAB BARRACKS',
    'archery-range': 'ARAB OUTPOST',
    stable: 'ARAB STABLES',
    'siege-workshop': 'ARAB WORKSHOP',
    dock: 'ARAB HARBOUR',
    cathedral: 'ARAB MOSQUE',
    'tower-of-magic': 'ARAB MAGETOWER',
    'war-academy': 'ARAB WARACADEMY',
    'trade-guild': 'ARAB TC GUILD',
  },
  asian: {
    castle: 'ASIA CASTLE',
    house: 'ASIA HOUSES',
    farm: 'ASIA FARM',
    sawmill: 'ASIA LUMBERMILL',
    quarry: 'ASIA STORAGE',
    mine: 'ASIA STORAGE',
    blacksmith: 'ASIA BLACKSMITH',
    inn: 'ASIA TAVERN',
    market: 'ASIA MARKET',
    barracks: 'ASIA BARRACKS',
    'archery-range': 'ASIA OUTPOST',
    stable: 'ASIA STABLES',
    'siege-workshop': 'ASIA WORKSHOP',
    dock: 'ASIA HARBOR',
    cathedral: 'ASIAN MONASTERY',
    'tower-of-magic': 'ASIA WIZARDGUILD',
    'war-academy': 'ASIA WARGUILD',
    'trade-guild': 'ASIA TCGUILD',
  },
  common: {
    watchtower: 'EURO TOWER STONE',
    wall: 'WALLS\\STONE_HORZ',
    gate: 'WALLS\\STONE_TOWER',
  },
};

/**
 * One animation state to one archive name.
 *
 * Tzar splits a unit across files: the bare name is the walk cycle, with
 * `IDLE`, `ATTACK` and `DIE` beside it. The suffixes are not uniform either —
 * Europeans die in a `DEATH` file, everyone else in a `DIE` — so each entry
 * lists candidates and the extractor takes the first that exists.
 */
export interface UnitSpriteSet {
  readonly walk: readonly string[];
  readonly idle: readonly string[];
  readonly attack: readonly string[];
  readonly die: readonly string[];
}

function set(base: string, walkSuffix = ''): UnitSpriteSet {
  const walk = walkSuffix ? [`${base} ${walkSuffix}`, base] : [base, `${base} WALK`];
  return {
    walk,
    idle: [`${base} IDLE`, `${base} IDLE1`, ...walk],
    attack: [`${base} ATTACK`, `${base} ATTACK1`, `${base} SPELL`, `${base} CASTSPELL`, ...walk],
    die: [`${base} DIE`, `${base} DEATH`, ...walk],
  };
}

/** Content unit id to the archive base name, per race. */
export const UNITS: Readonly<Record<string, Readonly<Record<string, UnitSpriteSet>>>> = {
  european: {
    peasant: set('EURO PEASANT'),
    militia: set('EURO FOOTMAN'),
    footman: set('EURO FOOTMAN'),
    pikeman: set('EURO PIKEMAN'),
    archer: set('EURO ARCHER1'),
    crossbowman: set('EURO LONGBOWMAN'),
    scout: set('EURO SPY'),
    'light-cavalry': set('EURO KNIGHT'),
    knight: set('EURO KNIGHT'),
    halberdier: set('EURO PIKEMAN'),
    longbowman: set('EURO LONGBOWMAN'),
    giant: set('TROLL'),
    'bat-swarm': set('BAT'),
    priest: set('EURO PRIEST'),
    spy: set('EURO SPY'),
    wizard: set('EURO MAGE'),
    mercenary: set('EURO MACEMAN'),
  },
  arabian: {
    peasant: set('ARAB PEASANT'),
    militia: set('ARAB FOOTMAN'),
    footman: set('ARAB FOOTMAN'),
    pikeman: set('ARAB SPEARMAN'),
    archer: set('ARAB ARCHER'),
    crossbowman: set('ARAB ARCHER'),
    scout: set('ARAB HORSE ARCHER'),
    'light-cavalry': set('ARAB CAVALRY'),
    janissary: set('ARAB ENICHAR'),
    'jihad-warrior': set('ARAB JWARRIOR'),
    'camel-rider': set('ARAB CAVALRY'),
    'desert-archer': set('ARAB HORSE ARCHER'),
    genie: set('ARAB JINN'),
    priest: set('ARAB PRIEST'),
    spy: set('ARAB SATRAP'),
    wizard: set('ARAB MAGE'),
    mercenary: set('ARAB SATRAP'),
  },
  asian: {
    peasant: set('ASIAN PEASANT', 'WALK'),
    militia: set('ASIAN RONIN', 'WALK'),
    footman: set('ASIAN SAMURAI', 'WALK'),
    pikeman: set('ASIAN RONIN', 'WALK'),
    archer: set('ASIAN ARCHER', 'WALK'),
    crossbowman: set('ASIAN ARCHER', 'WALK'),
    scout: set('ASIAN NINJA', 'WALK'),
    'light-cavalry': set('ASIAN HORSARCHER', 'WALK'),
    'horse-samurai': set('ASIAN HORSAMURAI', 'WALK'),
    samurai: set('ASIAN SAMURAI', 'WALK'),
    ninja: set('ASIAN NINJA', 'WALK'),
    'fire-lancer': set('ASIAN CHARRIOT'),
    dragon: set('DRAGON'),
    priest: set('ASIAN PRIEST'),
    spy: set('ASIAN NINJA', 'WALK'),
    wizard: set('ASIAN MAGE', 'WALK'),
    mercenary: set('ASIAN MONK'),
  },
  common: {
    catapult: set('CATAPULT'),
    'battering-ram': set('BALLISTA'),
    caravan: set('CARAVAN'),
    'trade-cart': set('CARAVAN'),
    galleon: set('GALLEON'),
    'war-galley': set('XEBEC'),
    'transport-ship': set('BOAT'),
    'fishing-boat': set('BOAT'),
  },
};

/** Ore and stone piles, which are ordinary sprites in the image archive. */
export const RESOURCES: Readonly<Record<string, string>> = {
  'resource/gold': 'IMAGES\\SCENERY\\RES GOLD',
  'resource/stone': 'IMAGES\\SCENERY\\RES STONE',
};

/**
 * Trees live in the terrain archive as one long bitmap strip.
 *
 * `GRASS.TERRAIN.INI` names the species and how many of each there are: three
 * chopped stumps, then two bushes, then the trees proper. Index 5 is the first
 * whole tree, which is the one a forest node should look like.
 */
export const TREES = {
  file: 'IMAGES\\TERRAIN\\GRASS\\TREES.BMP',
  cellWidth: 96,
  cellHeight: 128,
  firstWholeTree: 5,
  variants: 4,
} as const;

/**
 * Which terrain sheet backs each of the simulation's terrain kinds.
 *
 * The engine has seven terrain values; Tzar ships four full tilesets of eight
 * indices each. `grass` is the closest match to the default map generator, and
 * the numbers are its own indices: 0 is sea, 2 and 3 grass, 4 and 6 rock.
 */
export const TERRAIN_TILES: readonly { readonly kind: number; readonly file: string }[] = [
  { kind: 0, file: '22' }, // Grass
  { kind: 1, file: '33' }, // Dirt
  { kind: 2, file: '11' }, // Sand
  { kind: 3, file: '77' }, // Snow
  { kind: 4, file: '00' }, // ShallowWater
  { kind: 5, file: '00' }, // DeepWater
  { kind: 6, file: '44' }, // Rock
];
