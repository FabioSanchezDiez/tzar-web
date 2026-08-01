# Contributing

## Commit convention

This repository uses [Conventional Commits](https://www.conventionalcommits.org/),
in English, one feature per commit.

```
<type>(<scope>): <subject in imperative mood, lowercase, no trailing period>
```

Types: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `chore`, `build`.

Scopes match the package or subsystem being touched: `core`, `content`, `sim`,
`protocol`, `server`, `client`, `render`, `net`, `audio`, `assets`, `repo`.

```
feat(sim): add flow-field pathfinding for group movement
fix(net): drop commands scheduled for an already-executed turn
docs(assets): document the WDT archive layout
```

## The one rule that matters

**Never break simulation determinism.** Everything in `@tzar/sim` and
`@tzar/core` must produce bit-identical results on every machine, in every
browser, forever. Read [docs/DETERMINISM.md](docs/DETERMINISM.md) before you
open a file in those packages. A desync bug found a month later is far more
expensive than the five minutes it takes to read that page.

## Before pushing

```bash
npm run typecheck
npm test
```

## Never commit game assets

Files extracted from the original game must not enter this repository, not
even in tests, not even "temporarily". `.gitignore` blocks the common cases,
but the responsibility is yours.
