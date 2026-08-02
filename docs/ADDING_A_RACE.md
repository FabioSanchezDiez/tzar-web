# Adding a race

A race is one file plus one line. The content layer is shaped around this, so if
adding a race means touching the simulation, something has gone wrong and the
simulation is the thing to fix.

## 1. Write the file

Create `packages/content/src/races/<id>.ts`, modelled on `european.ts`. A race
supplies its own units, technologies and spells; the shared ones in
`content/common` — peasants, footmen, archers, castles, farms — come free.

```ts
import { armour, defineSpell, defineTech, defineUnit, meleeAttack } from '../builders.js';
import type { RaceDef } from '../types.js';

const units = [
  defineUnit({
    id: 'housecarl',
    name: 'Housecarl',
    race: 'norse',
    category: 'infantry',
    armourClass: 'infantry',
    cost: { food: 70, gold: 25 },
    buildSeconds: 24,
    maxHealth: 130,
    speedTenths: 9,
    armour: armour(5, 3),
    trainedAt: ['barracks'],
    attack: meleeAttack({ damage: 14, cooldownSeconds: 1.1 }),
  }),
];

export const norse: RaceDef = {
  id: 'norse',
  name: 'Norse',
  description: 'Cheap infantry in numbers. Fragile economy, brutal early game.',
  spriteNamespace: 'norse',
  units,
  technologies,
  spells,
};
```

The builders fill in derived fields and convert the readable units — seconds,
tenths of a tile — into the fixed-point values the simulation uses. Never write
fixed-point literals by hand in content.

## 2. Register it

Add it to `packages/content/src/races/index.ts`:

```ts
export const RACES: readonly RaceDef[] = [european, asian, arabian, norse];
```

That is the whole engine-side change. Handles are assigned by sorted id, so the
new race's units slot in without renumbering anything, and the menu's race list
is built from `RACES` at load.

## 3. Check it

```
npm test
```

`registry.test.ts` runs `validate()`, which walks every cross-reference — a unit
trained at a building that does not exist, a technology that requires itself, a
spell with no caster. It reports every problem at once rather than throwing on
the first, because a typo in `trainedAt` would otherwise surface much later as a
building with no buttons.

Note that adding a race changes `contentHash()`, so every client in a match
needs the same build. That is the intended behaviour: the handshake rejects
mismatched clients in the lobby rather than desyncing mid-match.

## 4. Art (optional)

Without art, the race renders with generated placeholders and plays fine.

To use original sprites, add a prefix to `RACE_PREFIX` and entries to `UNITS`
and `BUILDINGS` in `packages/assets/src/mapping.ts`, then re-run
`npm run extract`. The atlas resolves `<race>/<id>` first and falls back to
`common/<id>`, so a race only needs entries for what actually differs.

## Balance

Nothing here enforces balance, and the validator will happily accept a unit that
beats everything for ten food. The three shipped races are deliberately
asymmetric — European staying power, Asian speed, Arabian raiding — and a fourth
should have an equally clear identity rather than being an average of them.

Tzar's universal experience system applies to every race automatically: every
unit levels 1 to 12, and a level 12 unit earns a name. There is no hero cap and
no per-race opt-out, so a new race inherits it whether or not it asks.
