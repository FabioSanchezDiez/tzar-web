# Assets

This repository contains no art, audio or data from *Tzar: The Burden of the
Crown*. It never will.

The game's rights belong to TalonSoft, Inc. and Take-Two Interactive. It is not
abandonware — it is still sold — so redistributing its files would be
straightforward infringement no matter how the repository were licensed. What
this project ships is an engine. The data comes from your own copy, the same
arrangement OpenRA and ScummVM use.

Everything under `packages/client/public/game/` is generated locally from your
installation and is gitignored, along with `*.wdt` and `*.rle`.

## Extracting

```
npm run extract -- "/path/to/your/Tzar"
```

Point it at the folder containing `Tzar.exe`, or at the `Packs` folder inside
it. It reads `images.wdt`, `terrains.wdt` and `sounds.wdt` and writes PNG sheets,
terrain tiles, sound clips and a `manifest.json` into
`packages/client/public/game/`. Roughly 35 MB, a couple of minutes.

Reload the client. It looks for the manifest on start-up and, if it is missing,
carries on with generated placeholder art — the game is fully playable either
way, which is what lets people contribute without owning a copy.

Re-run it whenever the mapping in `packages/assets/src/mapping.ts` changes.

## The file formats

None of this is documented by the publisher. The readers in `packages/assets`
were written by reading the files, and each one carries the layout in its header
comment. The short version:

### WDT — the archive

An HMMSYS PackFile, usually wrapped in a block-wise LZSS:

```
"LZSS" | u32 rawSize | u32 blockSize (0x8000) | u16 flags
       | u32 blockOffset[ceil(rawSize / blockSize)]
```

Every block decompresses independently, which is what makes a 60 MB archive
seekable — the game pulls one sprite without touching the rest. `sounds.wdt`
skips compression and stores the PackFile raw.

Each block is an MSB-first bitstream over a 4096-byte ring buffer primed at
`r = N - 18`. A `1` bit introduces an 8-bit literal; a `0` bit introduces a
12-bit ring position **relative to the write cursor**, then a 4-bit length
biased by 2.

That relative position is the one detail that matters. Read as an absolute ring
index — which is what the textbook Okumura decoder does — the output is *almost*
right: file names survive, structure survives, and short back-references quietly
resolve to the wrong bytes. Two independent checks pin it down: a correct
decoder consumes exactly one compressed block per 32768 bytes of output, and it
never references a ring cell it has not written yet.

Inside, the PackFile is a header then prefix-compressed directory entries:

```
"HMMSYS PackFile\n" 0x1a | padding to 0x20
u32 fileCount | u32 directoryEnd
entry: u8 nameLength | u8 sharedPrefix
     | char[nameLength - sharedPrefix] | u32 offset | u32 size
```

### RLE — the sprites

```
0     "rle " (a little-endian dword, so the bytes read back reversed)
4     u32 pixel format — 8 for palettised, otherwise 16-bit
8     u32 framesPerDirection
16    "RLE\0"
20    u16 frameWidth
22    u16 rowCount            — frames x frameHeight
38    palette[256] (palettised only) — R, G, B, pad
...   u32 rowOffset[rowCount], relative to itself; row data follows
```

Units are palettised, which is how the game recolours them per player.
Buildings and scenery are direct 16-bit X1R5G5B5 with no palette at all, so
their row table starts at 38 where the palette would have been. `rowOffset[0]`
always equals the table's own byte length — the cheapest way to tell the two
layouts apart without guessing.

Rows alternate transparent runs and literal runs until `frameWidth` pixels are
placed, then a zero byte closes the row. An offset per *row* rather than per
frame is why a mostly-empty sprite costs two bytes a line.

The frame count is not in the header. A companion `.DAT` holds four `int16` per
frame — the bounding box of the pixels that frame uses — after a 10-byte header.
Units have eight facings laid out frame-block by frame-block. Buildings put
something else in their `.DAT` entirely, so the reader falls back to
`framesPerDirection` when the DAT's count does not divide `rowCount`.

### BMP — terrain and animation strips

Ordinary Windows BMP, always 16-bit `BI_RGB`, which means X1R5G5B5. Terrain
sheets are grids of 32x32 cells; `GRASS.TERRAIN.INI` and its siblings name the
terrain indices and which sheet covers each transition. Trees are one long strip
with a colour key taken from the top-left pixel.

## What is mapped

`packages/assets/src/mapping.ts` is the seam between the engine's content and
Tzar's file names. The engine's content is deliberately its own thing — it has
to work with no original data at all — so this table is where the two meet.

Adding a race means adding a prefix there and a file in `content/races`. Nothing
else in the pipeline needs to know the race exists.

## Music

The soundtrack is MIDI (`MUSIC/*.MID` in `sounds.wdt`). Browsers have no MIDI
synthesiser, so it is extracted but not played. Wiring it up needs a soft synth
and a soundfont, neither of which can be shipped here either.
