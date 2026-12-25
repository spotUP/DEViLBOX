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

## 8. Per-tick oracle over the whole V1.3 corpus (agent a33690, 2026-12-18)

Oracle: `src/engine/__tests__/sunTronicTickExactUade.test.ts`. For each of the 219 hunk
executables in `public/data/songs/suntronic` it runs UADE for 1500 vblanks (30 s), logs every
Paula AUDxPER write per voice, and compares on each row where the replayer fires a note:
the grid cell against the note of the period the file's own PERIODS table holds for the decoded
index (`periodToGridNote`, 428 = C-2), the TypeScript player's period against UADE's period on that
vblank, and the grid row time (speed x row) against the vblank the replayer decodes the row on.
Resumable: `SUN_ORACLE_OUT=<json>` writes one verdict per song, `SUN_ORACLE_ONLY=a,b` re-runs named songs.

### What lied

1. **Every note in every V1.3 grid.** `sunPitchToNote(raw) = raw + 13` was a hand-made base and it
   ran the wrong way. The PERIODS table (dumped from mic-0001, mule, aliens: identical) is
   62, 71, 75, 80 ... 428 at index 32 ... 4064 at index 71: index 0 is the HIGHEST pitch, so
   note = 57 - index. The grid showed each melody mirrored (a rising line drawn falling) and in the
   wrong octave. Before the fix, grid note == heard note on the 8-song sample: aliens 0/18,
   analgestic2 0/301, ballblaser 0/52, gliders 5/137, jingle 0/379, mic-0001 0/257, mule 0/232,
   tank1 3/322. The existing tests could not see it because both sides used the same function.
   Fix: `SUN_PERIODS` + `periodToGridNote` in `SunTronicV13.ts`; codec and reproject now work in
   table-index space (`noteToSunPitch`).
2. **Speed.** Hardcoded 6. Real row length (vblanks between voice 1's row decodes) over the corpus:
   6 in 146 songs, 5 in 19, 8 in 9, 7 in 6, 2 in 3, 4 in 3, 10 in 2, 3 in 1. Now taken from the walk.
3. **Instrument names** "SunTronic N" were invented. Now blank.
4. Songs whose grid still cannot be true get the notice (no grid, scope view), 36 songs:
   17 fire a table index above 68 (periods 3624..4064, below the lowest note the grid can name;
   tank1 also fires index 255, outside the table), 11 change row length during the song,
   2 run voices on different row clocks, 6 fire notes that are not at their row in the grid
   (Lightforce, R-DEMO-II, shadowfire, sound2.winter, winter_games, tank1: voice 1 decodes far fewer
   rows than the other voices in 30 s, so the shared row index does not hold).

### Result after the fix

183 songs show a grid: note 100 % and row time 100 % against the oracle. In 3 of them the
TypeScript player's period differs from UADE on a few note-on vblanks (MIC-sound-1 2/4,
Techno0 24/27, st-up 6/8): the grid is right, the native player is not exact there (open).
5 files hold more than one subsong; only subsong 0 is decoded.
`deltas` = heard pitch minus typed pitch in semitones: nonzero where the instrument's arp row
(`drin` phase 0) or vibrato moves the pitch at note-on. That is instrument behaviour, not the typed note.

Songs with a notice, a player difference or a nonzero delta (all others: every note, every row, delta 0):

| song | grid note ok | player == UADE | row time ok | speed | deltas (semitones: count) | shown as |
|---|---|---|---|---|---|---|
| Lightforce | 28/29 | 29/29 | 16/16 | 7 | {0:29} | notice: notes the replayer plays are not at their row in the grid (voice 1 row 16: grid note 0, table note 35 (period  |
| MIC-sound-1.src | 4/4 | 2/4 | 64/64 | 6 | {0:2,9:1,NaN:1} | grid |
| R-DEMO-II | 1/2 | 1/2 | 16/16 | 6 | {0:1,18:1} | notice: notes the replayer plays are not at their row in the grid (voice 1 row 16: grid note 0, table note 25 (period  |
| Techno0.src | 27/27 | 24/27 | 64/64 | 6 | {0:24,4:1,9:1,NaN:1} | grid |
| aliens.src | 18/18 | 18/18 | 187/187 | 8 | {0:4,2:6,-5:4,-4:2,-2:2} | grid |
| analgestic.src | 142/142 | 142/142 | 249/249 | 6 | {0:37,5:93,12:11,-17:1} | grid |
| analgestic2.src | 0/0 | 0/0 | 0/0 |  | {} | notice: 1 notes play below the lowest note the grid can name (periods 3624 to 4064) |
| comming.src | 393/393 | 393/393 | 249/249 | 6 | {0:391,7:2} | grid |
| comming0.src | 0/0 | 0/0 | 0/0 |  | {} | notice: 3 notes play below the lowest note the grid can name (periods 3624 to 4064) |
| energy.src | 179/179 | 179/179 | 249/249 | 6 | {0:85,6:48,7:24,8:12,11:10} | grid |
| final-mega.src | 0/0 | 0/0 | 0/0 |  | {} | notice: 1 notes play below the lowest note the grid can name (periods 3624 to 4064) |
| gliders1.src | 118/118 | 118/118 | 159/159 | 6 | {0:116,-5:2} | grid |
| gliders2.src | 373/373 | 373/373 | 175/175 | 6 | {0:362,-5:11} | grid |
| globe.src | 159/159 | 159/159 | 249/249 | 6 | {0:157,12:2} | grid |
| jingle.src | 0/0 | 0/0 | 0/0 |  | {} | notice: the row length changes during the song (6, 8 vblanks) and the grid shows one speed |
| klavierlehrerin.src | 0/0 | 0/0 | 0/0 |  | {} | notice: the row length changes during the song (5, 6 vblanks) and the grid shows one speed |
| kompo02.src | 5/5 | 5/5 | 299/299 | 5 | {0:3,12:2} | grid |
| kompo03.src | 58/58 | 58/58 | 299/299 | 5 | {0:56,12:2} | grid |
| kompo04-mix.src | 177/177 | 177/177 | 249/249 | 6 | {0:140,12:37} | grid |
| kompo05.src | 198/198 | 198/198 | 249/249 | 6 | {0:88,12:110} | grid |
| kompo2 | 58/58 | 58/58 | 299/299 | 5 | {0:56,12:2} | grid |
| kompo2.src | 58/58 | 58/58 | 299/299 | 5 | {0:56,12:2} | grid |
| magnum.src | 0/0 | 0/0 | 0/0 |  | {} | notice: the row length changes during the song (6, 10 vblanks) and the grid shows one speed |
| magnum2.src | 0/0 | 0/0 | 0/0 |  | {} | notice: the row length changes during the song (6, 10 vblanks) and the grid shows one speed |
| mic-0002.src | 19/19 | 19/19 | 249/249 | 6 | {0:18,7:1} | grid |
| mule.1 | 0/0 | 0/0 | 0/0 |  | {} | notice: 22 notes play below the lowest note the grid can name (periods 3624 to 4064) |
| mule.10 | 0/0 | 0/0 | 0/0 |  | {} | notice: 66 notes play below the lowest note the grid can name (periods 3624 to 4064) |
| mule.pc | 0/0 | 0/0 | 0/0 |  | {} | notice: 66 notes play below the lowest note the grid can name (periods 3624 to 4064) |
| mule.src | 0/0 | 0/0 | 0/0 |  | {} | notice: 66 notes play below the lowest note the grid can name (periods 3624 to 4064) |
| multi-arp-long.src | 355/355 | 355/355 | 249/249 | 6 | {1:287,-4:68} | grid |
| multi-arp.src | 370/370 | 370/370 | 249/249 | 6 | {1:300,7:2,-4:68} | grid |
| multi-arp2.src | 370/370 | 370/370 | 249/249 | 6 | {1:300,7:2,-4:68} | grid |
| my-one.src | 0/0 | 0/0 | 0/0 |  | {} | notice: the row length changes during the song (6, 9 vblanks) and the grid shows one speed |
| myplay7.s | 381/381 | 381/381 | 299/299 | 5 | {0:373,-2:8} | grid |
| myplay9.s | 433/433 | 433/433 | 249/249 | 6 | {0:276,12:157} | grid |
| nebulus-action.src | 444/444 | 444/444 | 249/249 | 6 | {0:397,12:15,-5:16,-4:8,-7:8} | grid |
| nebulus3.src | 360/360 | 360/360 | 249/249 | 6 | {0:296,6:2,7:62} | grid |
| nebulus4.src | 582/582 | 582/582 | 249/249 | 6 | {0:445,7:57,12:80} | grid |
| nebulus6.src | 444/444 | 444/444 | 249/249 | 6 | {0:397,12:15,-5:16,-4:8,-7:8} | grid |
| new.pc | 178/178 | 178/178 | 187/187 | 8 | {0:167,7:11} | grid |
| new.src | 178/178 | 178/178 | 187/187 | 8 | {0:167,7:11} | grid |
| newest_play | 381/381 | 381/381 | 299/299 | 5 | {0:373,-2:8} | grid |
| newplay.src | 381/381 | 381/381 | 299/299 | 5 | {0:373,-2:8} | grid |
| newplay0.src | 381/381 | 381/381 | 299/299 | 5 | {0:373,-2:8} | grid |
| ok-2.src | 0/0 | 0/0 | 0/0 |  | {} | notice: 5 notes play below the lowest note the grid can name (periods 3624 to 4064) |
| orbital-N1.src | 2/2 | 2/2 | 191/191 | 6 | {0:1,-5:1} | grid |
| orbital-mega.src | 55/55 | 55/55 | 249/249 | 6 | {0:28,-5:27} | grid |
| orbital2.src | 44/44 | 44/44 | 249/249 | 6 | {0:27,-5:17} | grid |
| orbital3.src | 51/51 | 51/51 | 249/249 | 6 | {0:15,5:16,-5:20} | grid |
| orbital30.src | 51/51 | 51/51 | 191/191 | 6 | {0:21,-5:30} | grid |
| ox2.src | 40/40 | 40/40 | 239/239 | 6 | {0:36,2:4} | grid |
| ox20.src | 40/40 | 40/40 | 239/239 | 6 | {0:36,2:4} | grid |
| paradroid-effects.src | 0/0 | 0/0 | 0/0 |  | {} | notice: 7 notes play below the lowest note the grid can name (periods 3624 to 4064) |
| paradroid.1 | 0/0 | 0/0 | 0/0 |  | {} | notice: 7 notes play below the lowest note the grid can name (periods 3624 to 4064) |
| paradroid.4 | 0/0 | 0/0 | 0/0 |  | {} | notice: 1 notes play below the lowest note the grid can name (periods 3624 to 4064) |
| paradroid.final | 0/0 | 0/0 | 0/0 |  | {} | notice: 1 notes play below the lowest note the grid can name (periods 3624 to 4064) |
| paradroid.src | 0/0 | 0/0 | 0/0 |  | {} | notice: 1 notes play below the lowest note the grid can name (periods 3624 to 4064) |
| perfect-endtime.src | 9/9 | 9/9 | 249/249 | 6 | {0:8,7:1} | grid |
| play | 381/381 | 381/381 | 299/299 | 5 | {0:373,-2:8} | grid |
| playroutine | 381/381 | 381/381 | 299/299 | 5 | {0:373,-2:8} | grid |
| prx | 433/433 | 433/433 | 249/249 | 6 | {0:276,12:157} | grid |
| prx.src | 433/433 | 433/433 | 249/249 | 6 | {0:276,12:157} | grid |
| ready | 381/381 | 381/381 | 299/299 | 5 | {0:373,-2:8} | grid |
| rob.src | 433/433 | 433/433 | 249/249 | 6 | {0:308,-35:125} | grid |
| rob2.src | 433/433 | 433/433 | 249/249 | 6 | {0:308,-35:125} | grid |
| rock-1 | 81/81 | 81/81 | 63/63 | 5 | {0:80,7:1} | grid |
| routine | 13/13 | 13/13 | 187/187 | 8 | {0:4,2:1,-5:4,-4:2,-2:2} | grid |
| shades-second-part.src | 208/208 | 208/208 | 128/128 | 8 | {0:136,2:24,4:40,5:8} | grid |
| shades-short.src | 320/320 | 320/320 | 187/187 | 8 | {0:239,2:27,4:54} | grid |
| shades.src | 0/0 | 0/0 | 0/0 |  | {} | notice: the row length changes during the song (7, 8 vblanks) and the grid shows one speed |
| shadowfire.src | 110/111 | 111/111 | 96/96 | 7 | {0:111} | notice: notes the replayer plays are not at their row in the grid (voice 1 row 96: grid note 0, table note 26 (period  |
| smooth | 0/0 | 0/0 | 0/0 |  | {} | notice: the voices run on different row clocks (per-voice speed): row 1 starts 3 steps apart on voice 2 against a row  |
| smooth.src | 0/0 | 0/0 | 0/0 |  | {} | notice: the voices run on different row clocks (per-voice speed): row 1 starts 3 steps apart on voice 2 against a row  |
| sound-test.src | 0/0 | 0/0 | 0/0 |  | {} | notice: 5 notes play below the lowest note the grid can name (periods 3624 to 4064) |
| sound1.s | 22/22 | 22/22 | 31/31 | 6 | {0:20,7:2} | grid |
| sound11.tn | 370/370 | 370/370 | 249/249 | 6 | {1:300,7:2,-4:68} | grid |
| sound12.tn | 305/305 | 305/305 | 249/249 | 6 | {0:22,1:233,2:1,7:2,-4:47} | grid |
| sound2.winter | 55/56 | 56/56 | 32/32 | 10 | {0:38,1:18} | notice: notes the replayer plays are not at their row in the grid (voice 1 row 32: grid note 0, table note 36 (period  |
| st-up | 8/8 | 6/8 | 299/299 | 5 | {0:6,2:2} | grid |
| sunshine.src | 360/360 | 360/360 | 249/249 | 6 | {0:296,6:2,7:62} | grid |
| suntronic-14 | 111/111 | 107/111 | 64/64 | 6 | {0:107,9:3,-2:1} | grid |
| suntronic-15 | 73/73 | 67/73 | 64/64 | 6 | {0:67,2:2,9:1,21:2,-2:1} | grid |
| suntronic-donner.src | 0/0 | 0/0 | 0/0 |  | {} | notice: the row length changes during the song (3, 6 vblanks) and the grid shows one speed |
| suntronic-good.src | 381/381 | 381/381 | 299/299 | 5 | {0:373,-2:8} | grid |
| suntronic-k1.src | 184/184 | 184/184 | 127/127 | 6 | {0:177,2:1,4:1,6:1,7:3,9:1} | grid |
| suntronic-k3.src | 0/0 | 0/0 | 0/0 |  | {} | notice: 3 notes play below the lowest note the grid can name (periods 3624 to 4064) |
| suntronic-k4.src | 0/0 | 0/0 | 0/0 |  | {} | notice: 35 notes play below the lowest note the grid can name (periods 3624 to 4064) |
| suntronic-mega | 0/0 | 0/0 | 0/0 |  | {} | notice: the row length changes during the song (3, 6 vblanks) and the grid shows one speed |
| suntronic-melody | 433/433 | 433/433 | 249/249 | 6 | {0:276,12:157} | grid |
| suntronic-melody.src | 433/433 | 433/433 | 249/249 | 6 | {0:276,12:157} | grid |
| suntronic-q3 | 381/381 | 381/381 | 299/299 | 5 | {0:373,-2:8} | grid |
| tank-special.src | 299/299 | 299/299 | 249/249 | 6 | {0:259,1:4,-5:36} | grid |
| tank1 | 318/322 | 318/322 | 249/249 | 6 | {0:318,-182:4} | notice: notes the replayer plays are not at their row in the grid (voice 2 row 0: grid note 0, table note 0 (period 0) |
| tank10 | 299/299 | 299/299 | 249/249 | 6 | {0:259,1:4,-5:36} | grid |
| tank2 | 348/348 | 348/348 | 249/249 | 6 | {0:287,-5:61} | grid |
| tank3 | 386/386 | 386/386 | 249/249 | 6 | {0:325,-5:61} | grid |
| tank4 | 386/386 | 386/386 | 249/249 | 6 | {0:325,-5:61} | grid |
| tank7 | 4/4 | 4/4 | 31/31 | 6 | {1:4} | grid |
| tank9 | 386/386 | 386/386 | 249/249 | 6 | {0:325,-5:61} | grid |
| techno.src | 157/157 | 157/157 | 249/249 | 6 | {0:154,7:3} | grid |
| time.2 | 40/40 | 40/40 | 249/249 | 6 | {0:32,-5:8} | grid |
| time.3 | 63/63 | 63/63 | 249/249 | 6 | {0:48,-5:15} | grid |
| time.5 | 0/0 | 0/0 | 0/0 |  | {} | notice: 66 notes play below the lowest note the grid can name (periods 3624 to 4064) |
| time0001.src | 0/0 | 0/0 | 0/0 |  | {} | notice: the row length changes during the song (1, 6 vblanks) and the grid shows one speed |
| time0004.src | 40/40 | 40/40 | 249/249 | 6 | {0:32,-5:8} | grid |
| time1.src | 0/0 | 0/0 | 0/0 |  | {} | notice: the row length changes during the song (1, 6 vblanks) and the grid shows one speed |
| time120.src | 9/9 | 9/9 | 63/63 | 6 | {0:8,12:1} | grid |
| time2.src | 0/0 | 0/0 | 0/0 |  | {} | notice: the row length changes during the song (1, 6 vblanks) and the grid shows one speed |
| tsm-first.src | 552/552 | 552/552 | 249/249 | 6 | {0:496,2:24,3:32} | grid |
| winter_games.src | 55/56 | 56/56 | 32/32 | 10 | {0:38,1:18} | notice: notes the replayer plays are not at their row in the grid (voice 1 row 32: grid note 0, table note 36 (period  |
| zoids.src | 79/79 | 79/79 | 249/249 | 6 | {0:18,12:53,-1:8} | grid |

### Remains (not done)

- Real positions/steps as patterns: the grid is still cut in 64-row slices.
- Position transpose is still baked into the cell; it belongs in the layout `playTranspose`.
- Subsongs beyond 0 (5 files) and the live subsong switch.
- Speed changes inside a song (11 songs) and per-voice clocks (2 + 6 songs): need per-row speed
  and per-voice rows; until then these show the notice.
- Table indices 69..71: the grid has no note name below B-(-1); 17 songs show the notice for it.
- Native TypeScript player vs UADE on MIC-sound-1, Techno0, st-up, tank1 (4 note-ons).
- Raw-rip decoder in C beside the nuade port (5 `.sun` files): not started.
- `tools/suntronic-re/*.ts` probes still use the old `- 13` arithmetic.
- Instrument keyboard preview pitch was not checked against the new mapping.

### Correction and close-out (a0605c07, 2026-12-19)

- The six songs Lightforce, R-DEMO-II, shadowfire, sound2.winter, winter_games and tank1 were judged wrongly
  above. In the first five voice 1 does NOT decode fewer rows: the song loops inside the 30 s window and the
  oracle compared the looped rows with padding rows after the song end. The oracle now maps a looped row to its
  first-pass grid row (`position:row`); these five show a grid and pass. tank1 keeps the notice for another
  reason: 4 notes outside the range the grid can name (table index above 68 or outside the table).
- Full corpus after the fixes: 219 songs, 186 grid, 33 notice, 0 bad. 37022 notes compared, all right in pitch and
  row time; the TypeScript player's period equals UADE's on 37002 of them.
- Real faults found in edit and write-back, all fixed in code:
  1. `sunReproject.ts`: a typed note with no table entry became a rest; now the nearest table note at or below.
  2. `SunTronicExporter.ts`: an effect- or instrument-only edit on a bare note (no instrument byte) lost the note.
  3. `sunGroupCodec.ts`: a note on the same row as a glide (0x94) was dropped when the row was re-encoded.
  4. `sunGroupCodec.ts`: 0x9a in the two-byte variant was written with one byte when the cell had no rate.
  5. `nativeExportRouter.ts`: saving a song with notes below C-0 was refused (newplay0.src); `sunTronic` is now in
     `holdsLowOctave`.
- Committed as c2f672d67d.
- Open limits of editing a row (unedited rows still write back byte for byte):
  - A row with an instrument select AFTER the sounding note, or an index-71 note, loses that part when edited
    (73 unique groups in 13 songs).
  - A slide rate in a 6th effect has no grid column (kompo04-mix.src, kompo05.src): an edited cell gets rate 1.
  - Padding rows after the song end are still shown in the last pattern.

### State at hand-back (a33690): not committed then; superseded by the section above

The edits are in the working tree, uncommitted: `SunTronicV13.ts`, `sunGroupCodec.ts`,
`sunReproject.ts`, `SunTronicParser.ts`, new `src/engine/__tests__/sunTronicTickExactUade.test.ts`,
and expectation edits in `sunReproject.test.ts`, `sunGroupCodec.test.ts`, `sunTronicGhostNotes.test.ts`,
`sunTronicV13Parse.test.ts`. `type-check:fast` is clean. The full `npm run type-check` gate was not run.
The corpus numbers above come from the oracle run before the "not at their row" notice was added;
the 6 songs it covers were not re-run through the oracle.

15 tests in 9 files are red (run: 20 SunTronic files, 82 pass). Not triaged; two groups:

- Fixture lost its grid to an honest notice (analgestic2: 1 note at table index above 68;
  mule: 66 such notes; suntronic-donner and shades.src: row length changes). These tests need a
  fixture that still has a grid (mic-0001.src, gliders.src, ballblaser.src, ox.src, snake.src pass
  the oracle) or the notice has to go once the grid can show these songs:
  sunTronicGhostNoteStream (analgestic2), sunTronicGhostNotes (analgestic2 provenance),
  sunTronicReprojectIdentity (shades.src, analgestic2), sunTronicRoundtrip (mule),
  sunTronicV13Parse (mule x2, donner), sunTronicPositionEditPlays (block change).
- Expectations written in the old `raw + 13` note space, or possibly a real fault in the new
  index-space edit path (not decided): sunGroupCodec ("transpose underflow wraps to a blank note":
  expected 0 to be greater than 0; "instrument mapping uses numSampled"), sunTronicEditWriteback
  ("decode back to the new note": 30 vs 36; "clamps to pool note 1": got 8),
  sunTronicGridMatchesPlayer (corpus test lists 20 songs; "shifted one row" test lists 40).

Failing lines of that run:

```
 FAIL  src/engine/__tests__/sunTronicGridMatchesPlayer.test.ts > SunTronic V1.3 grid is the replayer walk > every corpus song: notes, instruments and commands per voice per row equal the replayer walk
AssertionError: expected [ …(20) ] to deeply equal []
 FAIL  src/engine/__tests__/sunTronicGridMatchesPlayer.test.ts > SunTronic V1.3 grid is the replayer walk > a grid shifted one row off the walk is reported (the comparison has teeth)
AssertionError: expected [ …(40) ] to deeply equal []
 FAIL  src/engine/__tests__/sunTronicPositionEditPlays.test.ts > SunTronic: a position matrix edit is what the next play loads > a block change reaches the module bytes
TypeError: Cannot read properties of undefined (reading 'blocks')
 FAIL  src/lib/import/formats/__tests__/sunGroupCodec.test.ts > decodeSunGroup > transpose underflow wraps to a blank note, matching the player (no phantom)
AssertionError: expected 0 to be greater than 0
 FAIL  src/lib/import/formats/__tests__/sunGroupCodec.test.ts > decodeSunGroup > instrument mapping uses numSampled for synth select (sel >= 0x40)
 FAIL  src/lib/import/formats/__tests__/sunTronicEditWriteback.test.ts > SunTronic edited block re-encodes (writeback) > an edited note produces different bytes that decode back to the new note
AssertionError: expected 30 to be 36 // Object.is equality
 FAIL  src/lib/import/formats/__tests__/sunTronicEditWriteback.test.ts > SunTronic edited block re-encodes (writeback) > real note edit below transpose floor clamps to pool note 1 (not non-positive)
AssertionError: expected 8 to be 1 // Object.is equality
 FAIL  src/lib/import/formats/__tests__/sunTronicGhostNoteStream.test.ts > SunTronic V1.3 ghost-note oracle — grid onsets == player onsets > analgestic2.src — every voice matches the player fire order (no phantoms)
AssertionError: ch0 diverged at 0: grid 0 onsets, player 596 onsets: expected false to be true // Object.is equality
 FAIL  src/lib/import/formats/__tests__/sunTronicGhostNotes.test.ts > SunTronic provenance coverage — every played row is editable (short-block reuse) > analgestic2.src — every noted grid cell carries provenance resolving to its pool cell
AssertionError: sunTronicNative present: expected undefined to be truthy
 FAIL  src/lib/import/formats/__tests__/sunTronicReprojectIdentity.test.ts > SunTronic reproject identity on unchanged pool (glide-safe) > reprojecting shades.src on the unchanged pool changes no note
 FAIL  src/lib/import/formats/__tests__/sunTronicReprojectIdentity.test.ts > SunTronic reproject identity on unchanged pool (glide-safe) > reprojecting analgestic2.src on the unchanged pool changes no note
AssertionError: expected undefined to be truthy
 FAIL  src/lib/import/formats/__tests__/sunTronicRoundtrip.test.ts > SunTronic V1.3 variable-block round-trip (byte-exact carrier) > reproduces every unedited score block byte-for-byte from honest file offsets
AssertionError: V1.3 variable layout present: expected undefined to be truthy
 FAIL  src/lib/import/formats/__tests__/sunTronicV13Parse.test.ts > SunTronic V1.3 score decode (Delirium hunk executables) > mule.src: decodes real notes into the grid and loads the n-chord.x sidecar
AssertionError: notes/channel = 0,0,0,0: expected 0 to be greater than or equal to 3
 FAIL  src/lib/import/formats/__tests__/sunTronicV13Parse.test.ts > SunTronic V1.3 score decode (Delirium hunk executables) > suntronic-donner.src: all-sampled build (0 synth) whose synth/sampled LEAs coincide still decodes
 FAIL  src/lib/import/formats/__tests__/sunTronicV13Parse.test.ts > SunTronic V1.3 score decode (Delirium hunk executables) > mule.src: layout carriers are HONEST — blockRawBytes equals the file slice and the encoder reproduces it
AssertionError: variable layout present: expected undefined to be truthy
```

### Points 3, 6, 7, 8 and 9 (w11, 2026-12-23)

- Patterns are the real positions, notes are the typed bytes, the transpose is `playTranspose`. No padding rows.
- A song whose row length changes is a grid when `timeOrderPositions` gives every row the length the replayer ran.
- Tunes above the first go through `fileSubsongs.ts`. The number UADE gives those tunes was not checked.
- An edit changes only its own bytes of the group (`patchSunGroup`); the slide rate has the sixth effect column.
- Keyboard preview: C-2 = period 428.
- Corpus, 193 distinct files: 176 grid, 17 notice. Per tick against UADE, 9 gridded songs: 1713 of 1713 notes, all rows.
- Not done: raw-rip decoder, `tools/suntronic-re` probes.

### Point 1: raw rips of generations A, B and C (sunraw, 2026-12-23)

All five raw rips show their patterns. `nw_sun_walk` (`nuade-wasm/src/nuade_wasm.c`) runs nuade's player until a step
comes back and reads the pattern bytes with the player's own reader; `src/lib/import/formats/sunRawGrid.ts` turns that
into one 16-row pattern per step, with the typed note in the cell and the transpose in `playTranspose`. At import the grid
is compared with the walk row by row; a file where they differ, or that nuade refuses, keeps the notice.

Period per tick and voice against UADE's Paula writes, whole song (`src/engine/__tests__/sunTronicRawTickExactUade.test.ts`):

| Song | Generation | Rows | Notes | Patterns | Periods equal |
| --- | --- | --- | --- | --- | --- |
| msx-cracktro 2.sun | B | 512 | 674 | 32 | 10240 of 10240 |
| msx-cracktro.sun | C | 272 | 451 | 16 | 6528 of 6528 |
| msx-intro.sun | A | 1568 | 2052 | 98 | 37632 of 37632 |
| shades.sun | A | 384 | 654 | 24 | 12284 of 12284 |
| shades2.sun | A | 1376 | 1882 | 86 | 40151 of 40448 |

Section 1's table has the generations of the two cracktro songs the wrong way round.

The 297 differing ticks of shades2.sun have two causes, and neither is pattern data:

- 95: a pitch past the 72 entries of the period table reads the synth instruments' pointers as periods. Those words hold
  the module's load address (0xf000 in the port, 0x26000 in UADE); the same table index and fraction give both periods. UADE's address
  is inferred, not read from UADE: of all even addresses from 0x10000 to 0x60000 only 0x26000 explains all 29 sampled pairs (next best 14). 18 of
  the 95 are audible, one tick each.
- 202: step 83 points voice 2 at the 68k exception vectors, which select an instrument without a record. UADE's volume is 0.

Rows the file does not hold (that step, and rows past the end of msx-cracktro.sun) are shown empty and refuse edits.
An edit replaces bytes the row already has; a note, instrument or effect the row has no byte for is refused with the reason.

## suntronic5, 2026-12-25: tune numbers, the lowest notes, per-tick corpus

**Tune numbers.** UADE's tune number n is entry n of the module's own sequence table, counted from 0, as the app already sends it. No
app change was needed. Source: the DeliTracker player inside each V1.3 module. The tag DTP_SubSongRange ($80004462) points to hunk0+$128,
which returns first = 0 and last = the word at $10e. The init at hunk0+$132 counts the 0-terminated table at $db0 and stores count - 1
there. InitSound (hunk0+$18e) reads dtg_SndNum ($2c(a5)) and calls hunk1+$35c, which loads table[number * 4].
This answers the open point "The number UADE gives those tunes was not checked" above.

**The 17 files and 4 tunes with a notice.** 16 files and all 4 tunes (paradroid.4 and paradroid.final, tunes 2 and 5 counted from 0)
had one reason: notes at entries 69 to 71 of the player's period table (3624, 3840, 4064), which had no grid name. The table is in the
player, so the names follow from it: b_2, a+2, a_2 (grid values -13, -14, -15). They are now grids, and a typed or pasted note in that
range is written back as the same byte. Affected notes per file: comming0.src 10, final-mega.src 1, mule.1 22, mule.10 66, mule.pc 66,
mule.src 66, ok-2.src 10, paradroid-effects.src 11, paradroid.1 11, paradroid.4 1, paradroid.final 1, shades.src 60, sound-test.src 1,
suntronic-k3.src 3, suntronic-k4.src 45, time.5 66.

`smooth` keeps its notice. Command 0x8f sets speed 3 on voices 1 and 3 only, voices 2 and 4 stay at 6. 64 rows take 190 vblanks on two
voices and 379 on the others, so the four voices share no row clock. A grid for it needs a layout with a row length per voice.

Exports to MOD, XM, IT, S3M and Nano refuse a song with any note below C-0; before, notes of -13 and lower were not counted.
