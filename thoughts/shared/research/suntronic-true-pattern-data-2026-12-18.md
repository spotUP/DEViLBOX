---
date: 2026-12-18
topic: SunTronic pattern grid versus the real replayer
status: in progress (agent af574b1a, budget-limited; resume from "Plan")
recipe: docs/FORMAT_REPLAYER_DECODE_RECIPE.md
---

# SunTronic: true pattern data (owner 2026-12-18: "suntronics, it lies")

## 1. Two families, two different replayers

A SunTronic module carries its own 68k replayer. The corpus has two families and they do
not share one grammar:

| Family | Files in `public/data/songs/suntronic` | Detected by | Replayer source we hold |
|---|---|---|---|
| Raw rips (`.sun`), generations A, B, C | 5: `msx-cracktro 2.sun` (C), `msx-cracktro.sun` (B), `msx-intro.sun`, `shades2.sun`, `shades.sun` (A) | `isSunTronicRawRip` | nuade C port `third-party/nuade/players/suntronic/` (one build entry per file, `sun_module.c:21-75`, keyed by a hash of the replayer code) and the Andy Silva DeliPlayer assembly `docs/formats/Replayers/DeliPlayers/AndySilva/DP_Suntronic.s` |
| V1.3 "Delirium" hunk executables (`.src`, `.pc`) | 219 | `isSunTronicV13Format` | No source. The TypeScript port `src/engine/suntronic/SunTronicPlayer.ts` was disassembled from the loaded `gliders.src` binary. Format document `public/data/format-docs/sunTronic/sunTronic.md.txt` section 4 lists the extra commands |
| Neither | `pseudo oops.sun`, `unknown.sun` (and `public/data/songs/tsm/pseudo oops.cus`) | - | - |

Counts are from a vitest classification over the two folders with the two detectors
(first check) and from the nuade build table, which names one file per build (second
check: the five raw rips are exactly the five builds nuade models).

Other sources checked:
- `third-party/uade-3.05/amigasrc/players/suntronic/suntronic_mod.asm`: eagleplayer wrapper only (check, relocation, song end); the replayer is in the module.
- `public/templates/sunTronic.src`: an AmigaOS load-seg executable (a V1.3 module used as template), not assembly text.
- `tools/suntronic-re/`, `public/amiga-adf/SUN-Tronic.adf`: not read in this pass.

## 2. Grammar of the raw-rip generations (A, B, C)

Source of every rule: nuade `sun_module.c` / `suntronic.c` (line numbers below), checked
against `DP_Suntronic.s` `GETNEXTNOTE` (lines 498-592) and the row sequencer (lines 300-345).
The assembly file is a generation A replayer; it agrees with nuade on every rule below.

Pattern stream, one voice (`sun_read_item`, `sun_module.c:509-527`):

| Byte | Meaning | Source |
|---|---|---|
| `0x00` | end of row | `sun_module.c:512`; `.s` 498 loop exit |
| `0x01..0x7f` | instrument select. `0x40+n` = synth record n of the synth table; other values = a sample instrument or a record behind the table | `suntronic.c:351-368`; `.s` 505-530 (bit 6 test, `-0x40` times record size; else `-1` times `0x1c`) |
| `>= 0xb8` (A, B), `>= 0xc4` (C) | note. Semitone = `~byte - voice transpose` (A, B), `~byte` (C). Pitch = semitone << 8. Generation A also restarts the last instrument | `sun_module.c:476-478`, `suntronic.c:372-380`; `.s` 532-545 |
| `0x9c` + 1 | period-table row select (arpeggio row), column reset | `suntronic.c:385-388`; `.s` -> `$0e`, clears `$0f` |
| `0x9b` + 2 (A) / + 1 (B, C) | pitch slide: signed word (A) or signed byte (B, C) | `sun_module.c:488-489`, `suntronic.c:389-392` |
| `0x9a` + 1 | volume slide, signed | `suntronic.c:393-395` |
| `0x99` + 1 | volume: `arg << 1` (A, B), `arg` (C); clears the volume slide | `suntronic.c:396-399`; `.s` `<<1` into `$0c`, clears `$0d` |
| `0x98` + 1 | speed (ticks per row), global | `suntronic.c:400-402`; `.s` -> `flg3` |
| `0x97` + 2 (A only) | random seed word | `suntronic.c:410-413`; `.s` -> `rndnum` |
| `0x96` (A only) | restart envelope | `suntronic.c:417-419` |
| `0x95` (A only) | restart morph | `suntronic.c:414-416` |
| `0x94` + 1 (A only) | set pitch without a trigger (`~arg - transpose`) | `suntronic.c:420-423` |
| `0x93` + 2 (A only) | master fade: step, reload | `suntronic.c:424-427` |
| `0x92` + 1 (A only) | master volume (ignored by the `shades.sun` build) | `suntronic.c:428-433` |
| any other `0x80..` below the first note | no arguments, skipped | `sun_module.c:506-507` comment, `command_arguments` returns 0 |

Sequencer (`suntronic.c:583-618`; `.s` 300-345):
- Every `speed` ticks one row; all four voices read one row each.
- A step is 16 rows, fixed (`SUN_ROWS_PER_STEP`, `sun_internal.h:19`; `.s` compares `flg2` with `0x10`).
- Step entry: 4 long pattern addresses, then 4 transpose bytes in A and B (stride 20); C has no transposes (stride 16) (`sun_module.c:404-406`).
- A step whose first pattern is 0 ends the table; play wraps to step 0.
- Voices share the step and the row clock. There is no per-voice speed and no variable row count in these generations.

Unknown in this pass: where the initial speed comes from (`reset_song`, `suntronic.c:623-665`, not read).

## 3. Grammar of the V1.3 generation

Not re-derived in this pass. The decoder in use is `src/lib/import/formats/SunTronicV13.ts`
+ `sunGroupCodec.ts`, and the grid is built from `walkSunTronic` (`src/engine/suntronic/SunTronicWalk.ts`),
which runs the TypeScript port of the replayer. Earlier research:
`thoughts/shared/research/2026-07-13_suntronic-v13-score-layout.md`, `2026-07-14_suntronic-gate2-note-timing.md`.
V1.3 differs from A/B/C: rows per position are variable (`0x8c`, `0x8b`), voices advance
positions on their own, more commands (`0x8b..0x96`), volume is not shifted.

## 4. Where the grid lies or is unproven (guess versus player)

| # | What the app shows | What the player does | Where |
|---|---|---|---|
| 1 | Raw rips: a 64-row empty, editable-looking pattern, speed 6, BPM 125, and no notice | Plays a full score (section 2) | `src/lib/import/formats/SunTronicParser.ts:327-440` (no `gridUnmatchedReason`) |
| 2 | Raw rips: instruments named `SunTronic 1..N` when the pointer scan finds none | No such names exist in the module | `SunTronicParser.ts:318-323` |
| 3 | V1.3: only subsong 0 is decoded | Every subsong has its own position lists | `SunTronicParser.ts:547`, `:626` |
| 4 | V1.3: `0x8c` (rows per position, all voices) is applied to the reading voice at once | Applied to all voices at its playback tick | `SunTronicParser.ts:525` ("Display approximation") |
| 5 | V1.3: patterns are 64-row slices of the walk; `trackMap` takes the block of each slice's first row | The song's unit is the position (variable row count) | `SunTronicParser.ts:509` (`V13_ROWS_PER_PATTERN`), pattern builder below `walkV13Voice` |
| 6 | V1.3: `initialSpeed 6`, `initialBPM 125` for every song | Speed and CIA tempo come from the module (`0x98`, `0x8f`, `0x8e`) | `SunTronicParser.ts` V1.3 song object |
| 7 | V1.3: the voice transpose is baked into the shown note | Transpose is play-time state; `docs/FORMAT_TYPED_NOTE_GRID.md` wants it in `playTranspose` | `walkV13Voice` via `decodeSunGroup` |
| 8 | Proof compares the grid with the TypeScript walk, last fired note of a group only, subsong 0 only | - | `src/engine/__tests__/sunTronicGridMatchesPlayer.test.ts` |
| 9 | Proof of the TypeScript port against UADE is ">= 90 % period agreement per voice over 800 vblanks" | The recipe asks for a per-tick note-on match | same test |

Rows 4 to 9 mean the V1.3 grid is not proven against the real replayer per tick. Whether
it is wrong on a given song is measured by the probe in section 5.

## 5. Measurement: V1.3 grid walk versus UADE Paula writes

See "Results" at the end of this file (filled in when the probe ran).

## 6. Plan (in order)

1. Raw rips: decode the score with the section 2 grammar. Preferred layer: C next to the
   nuade player (`sun_module_open` already proves the song fits the model and gives the
   step table and patterns; add an export that walks steps x 16 rows x 4 voices and emits
   items), built into `nuade-wasm`; TypeScript only calls it. One pattern per step, 16 rows.
   Proof: `sunTronicRawTickExactUade` test, grid note-ons (row x speed ticks) against
   UADE Paula note-ons (`gridOracle.ts` `PaulaSession`), all 5 files.
2. V1.3: write `sunTronicTickExactUade` with `gridNoteOnsMs` / `uadeNoteOnsMs` / `matchOnsets`
   from `src/engine/__tests__/gridOracle.ts` over the whole corpus; every song that fails
   gets `gridUnmatchedReason` until its cause is fixed.
3. V1.3: decode per subsong (`uadeEditableSubsongs`), one pattern per position where the
   voices share the row count, real initial speed, transpose into `playTranspose`.
4. Remove the `SunTronic N` placeholder names (row 2).

## Results (2026-12-18)

### Probe: V1.3 walk note-on rows versus UADE Paula writes (40 s, temporary test, deleted)

Songs: analgestic2, gliders, mic-0001, ballblaser, jingle, aliens (`.src`). Per voice: times of
UADE `AUDxLCH` writes against the walk's rows with a fired note (step x 20.02 ms).

- Sampled voices: the intervals agree to the millisecond, with one constant start offset per
  song (the replayer's start-up ticks). analgestic2 voice 2: UADE 107, 467, 587, 827, 1068, 1428,
  1548, 1788, 1908, 2028, 2389 ms; walk 20, 380, 500, 741, 981, 1341, 1461, 1701, 1822, 1942,
  2302 ms (offset 87). mic-0001 voice 2: UADE 65, 185, 305, 425, 545, 665, 785; walk 20, 140, 260,
  ... (offset 45); voice 1 first note 30814 against 30766; voice 3 7752 against 7707.
  gliders voices 2 and 3: first notes 189 and 309 against 140 and 260 (offset 49).
- Synth voices: the replayer writes the waveform pointer every tick (every 20 ms), so an `LCH`
  write is not a note-on there. This probe proves nothing for synth voices; a per-tick proof
  must use the volume/period restart or a replayer-state trace instead.
- No timing disagreement was found on these six songs. The V1.3 grid is therefore not shown
  wrong by this probe; rows 3 to 9 of section 4 remain unproven, not disproven.

Open question for the owner: which song and which cells look wrong. The measured candidates
are the raw rips (no data at all), subsongs above 0, and the 64-row slicing of V1.3.

### Fixed and proven in this pass

- Raw rips now carry `gridUnmatchedReason` (scope view with the reason) instead of an empty
  grid shown as data. Test: `src/lib/import/formats/__tests__/sunTronicV13Parse.test.ts`,
  "SunTronic raw rips (early replayer generations)", all 5 files.

### Not done

Plan items 1 to 4 of section 6. Item 1 (raw-rip decode in C next to nuade) is the one with a
complete, sourced grammar and is the next step; it needs a `nuade-wasm` build.
