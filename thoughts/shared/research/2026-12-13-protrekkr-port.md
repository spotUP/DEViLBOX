# ProTrekkr and NoiseTrekker songs (.ptk, .ntk)

Both formats play through ProTrekkr's own replayer in WASM. The pattern grid is read from the data that replayer loaded. Editing and `.ptk` export are not started.

## What was vendored

- `protrekkr-wasm/protrekkr/`: ProTrekkr 2.8.2 loader and replayer (BSD 2-clause) from rePlayer, commit e3bf02cb41a40cdaebf8dc80efc0ae5ac488dc38.
- `protrekkr-wasm/bbmp/`: bbmp's engine wrapper (GPL-3.0-or-later), commit dabb44b4ee7919d0f030335900831a53006c9488. Its bounds checks against damaged files are applied to `protrekkr/`.
- Kept from bbmp: NoiseTrekker songs play 14 dB lower, NoiseTrekker 1 synthesizer instruments get volume 64, and songs whose samples are packed with a Windows codec (GSM, MP3, ATRAC3) are refused with that reason.
- Own files: `ptk_shim.cpp`, `CMakeLists.txt`, and two hooks in `replay.cpp` (marked `DEViLBOX`) that report note starts and track levels. Every patch is listed in `protrekkr-wasm/PROVENANCE.md`.

## Check of all 67 Modland songs

NoiseTrekker 3, NoiseTrekker 2 9, ProTrekkr 14, ProTrekkr 2.0 41. The first 30 seconds of each were rendered in Node with the shipped WASM.

Result: 67 of 67 play. None is refused, none crashes, no sample is NaN or infinite.

- "Likeness" is the correlation of each sample with the next one: near 0 is white noise, near 1 is music.
- "Notes" is the number of notes the engine started that match the grid cell on the same position, row, track and note column: 28482 of 28482.
- This check runs from engine to grid. The reverse direction (every grid note is played) is tested on five songs, see below.
- A peak of 1.00 means the replayer's own limiter was reached.

| Modland folder | Song | Result | Tracks | BPM / ticks per beat | Seconds | RMS | Peak | Likeness | Notes |
|---|---|---|---|---|---|---|---|---|---|
| NoiseTrekker | d.m.turner remix.ntk | PLAYS | 6 | 144 / 4 | 215 | 0.087 | 0.61 | 0.998 | 415 / 415 |
| NoiseTrekker | robot-ballet.ntk | PLAYS | 6 | 125 / 4 | 246 | 0.091 | 0.43 | 0.988 | 529 / 529 |
| NoiseTrekker | sunday 18'30.ntk | PLAYS | 6 | 160 / 2 | 288 | 0.025 | 0.23 | 0.997 | 122 / 122 |
| NoiseTrekker 2 | brass tacks.ntk | PLAYS | 8 | 122 / 4 | 63 | 0.076 | 0.39 | 0.992 | 384 / 384 |
| NoiseTrekker 2 | c-masters.ntk | PLAYS | 8 | 139 / 4 | 276 | 0.047 | 0.29 | 0.992 | 389 / 389 |
| NoiseTrekker 2 | chemistry.ntk | PLAYS | 8 | 144 / 4 | 53 | 0.026 | 0.28 | 0.993 | 45 / 45 |
| NoiseTrekker 2 | dragon.ntk | PLAYS | 13 | 125 / 4 | 108 | 0.048 | 0.42 | 0.971 | 765 / 765 |
| NoiseTrekker 2 | dream weaver.ntk | PLAYS | 8 | 139 / 7 | 217 | 0.086 | 0.81 | 0.972 | 583 / 583 |
| NoiseTrekker 2 | jameson.ntk | PLAYS | 11 | 125 / 4 | 233 | 0.060 | 0.41 | 0.986 | 265 / 265 |
| NoiseTrekker 2 | money.ntk | PLAYS | 9 | 125 / 4 | 177 | 0.065 | 0.42 | 0.988 | 683 / 683 |
| NoiseTrekker 2 | round-a-bout.ntk | PLAYS | 8 | 125 / 6 | 271 | 0.119 | 0.48 | 0.997 | 476 / 476 |
| NoiseTrekker 2 | unionjack.ntk | PLAYS | 5 | 136 / 4 | 7 | 0.060 | 0.26 | 0.997 | 114 / 114 |
| ProTrekkr | 303 test.ptk | PLAYS | 4 | 120 / 4 | 72 | 0.185 | 1.00 | 0.998 | 318 / 318 |
| ProTrekkr | alterraid.ptk | PLAYS | 8 | 130 / 4 | 210 | 0.090 | 0.88 | 0.999 | 56 / 56 |
| ProTrekkr | bitchbiker.ptk | PLAYS | 8 | 136 / 4 | 176 | 0.158 | 1.00 | 0.988 | 308 / 308 |
| ProTrekkr | brass tacks.ptk | PLAYS | 8 | 122 / 4 | 63 | 0.181 | 1.00 | 0.994 | 384 / 384 |
| ProTrekkr | c-masters.ptk | PLAYS | 8 | 139 / 4 | 276 | 0.309 | 1.00 | 0.992 | 389 / 389 |
| ProTrekkr | chemistry.ptk | PLAYS | 8 | 144 / 4 | 53 | 0.086 | 1.00 | 0.989 | 45 / 45 |
| ProTrekkr | devenirunpoulet.ptk | PLAYS | 12 | 125 / 4 | 192 | 0.177 | 0.78 | 0.999 | 503 / 503 |
| ProTrekkr | dragon.ptk | PLAYS | 13 | 125 / 4 | 108 | 0.192 | 1.00 | 0.971 | 765 / 765 |
| ProTrekkr | dream weaver.ptk | PLAYS | 8 | 139 / 7 | 217 | 0.123 | 1.00 | 0.979 | 583 / 583 |
| ProTrekkr | jameson.ptk | PLAYS | 11 | 125 / 4 | 233 | 0.065 | 0.71 | 0.983 | 265 / 265 |
| ProTrekkr | money.ptk | PLAYS | 9 | 125 / 4 | 177 | 0.393 | 1.00 | 0.990 | 683 / 683 |
| ProTrekkr | ordinary-zero.ptk | PLAYS | 14 | 114 / 6 | 208 | 0.034 | 0.38 | 0.999 | 125 / 125 |
| ProTrekkr | primitive.ptk | PLAYS | 10 | 130 / 4 | 126 | 0.132 | 1.00 | 0.985 | 558 / 558 |
| ProTrekkr | round a bout.ptk | PLAYS | 8 | 125 / 6 | 271 | 0.188 | 1.00 | 0.995 | 476 / 476 |
| ProTrekkr 2.0 | 303 test.ptk | PLAYS | 5 | 136 / 3 | 85 | 0.129 | 0.90 | 0.999 | 211 / 211 |
| ProTrekkr 2.0 | acid trance.ptk | PLAYS | 8 | 142 / 8 | 250 | 0.235 | 1.00 | 0.995 | 657 / 657 |
| ProTrekkr 2.0 | alterraid.ptk | PLAYS | 8 | 130 / 4 | 210 | 0.128 | 1.00 | 0.999 | 56 / 56 |
| ProTrekkr 2.0 | amarillo.ptk | PLAYS | 8 | 210 / 4 | 85 | 0.117 | 0.72 | 0.993 | 532 / 532 |
| ProTrekkr 2.0 | aquarium.ptk | PLAYS | 8 | 250 / 4 | 384 | 0.124 | 0.75 | 0.998 | 1098 / 1098 |
| ProTrekkr 2.0 | aulral.ptk | PLAYS | 8 | 128 / 4 | 83 | 0.109 | 0.83 | 1.000 | 248 / 248 |
| ProTrekkr 2.0 | brass tacks.ptk | PLAYS | 8 | 122 / 4 | 63 | 0.229 | 1.00 | 0.997 | 384 / 384 |
| ProTrekkr 2.0 | c-masters.ptk | PLAYS | 8 | 139 / 4 | 276 | 0.155 | 1.00 | 0.988 | 389 / 389 |
| ProTrekkr 2.0 | chemistry.ptk | PLAYS | 6 | 144 / 4 | 53 | 0.092 | 0.88 | 0.988 | 45 / 45 |
| ProTrekkr 2.0 | comic bakery remix.ptk | PLAYS | 2 | 240 / 2 | 40 | 0.162 | 0.98 | 0.988 | 395 / 395 |
| ProTrekkr 2.0 | d.m.turner remix.ptk | PLAYS | 6 | 144 / 4 | 215 | 0.112 | 0.90 | 0.998 | 415 / 415 |
| ProTrekkr 2.0 | devenir un poulet.ptk | PLAYS | 12 | 125 / 4 | 192 | 0.248 | 1.00 | 0.998 | 503 / 503 |
| ProTrekkr 2.0 | dragon.ptk | PLAYS | 12 | 125 / 4 | 108 | 0.134 | 1.00 | 0.952 | 765 / 765 |
| ProTrekkr 2.0 | dream weaver.ptk | PLAYS | 8 | 139 / 7 | 217 | 0.140 | 1.00 | 0.985 | 583 / 583 |
| ProTrekkr 2.0 | elevator zax.ptk | PLAYS | 12 | 250 / 6 | 31 | 0.152 | 1.00 | 0.950 | 2304 / 2304 |
| ProTrekkr 2.0 | factory of hybrid brains.ptk | PLAYS | 8 | 250 / 4 | 181 | 0.266 | 1.00 | 0.999 | 615 / 615 |
| ProTrekkr 2.0 | flight.ptk | PLAYS | 8 | 250 / 1 | 192 | 0.078 | 0.68 | 0.998 | 59 / 59 |
| ProTrekkr 2.0 | goa.ptk | PLAYS | 8 | 250 / 4 | 273 | 0.089 | 0.98 | 0.984 | 137 / 137 |
| ProTrekkr 2.0 | gone tipsy.ptk | PLAYS | 10 | 204 / 4 | 90 | 0.112 | 1.00 | 0.994 | 148 / 148 |
| ProTrekkr 2.0 | jameson.ptk | PLAYS | 11 | 125 / 4 | 233 | 0.060 | 0.76 | 0.987 | 265 / 265 |
| ProTrekkr 2.0 | loop influenza.ptk | PLAYS | 8 | 131 / 6 | 98 | 0.190 | 1.00 | 0.985 | 758 / 758 |
| ProTrekkr 2.0 | love me daddy.ptk | PLAYS | 10 | 200 / 3 | 298 | 0.221 | 1.00 | 0.994 | 594 / 594 |
| ProTrekkr 2.0 | lunch with the gods.ptk | PLAYS | 5 | 125 / 4 | 61 | 0.113 | 0.81 | 0.997 | 402 / 402 |
| ProTrekkr 2.0 | money.ptk | PLAYS | 9 | 125 / 4 | 177 | 0.164 | 1.00 | 0.989 | 683 / 683 |
| ProTrekkr 2.0 | ordinary-zero.ptk | PLAYS | 14 | 114 / 6 | 208 | 0.047 | 0.59 | 0.998 | 125 / 125 |
| ProTrekkr 2.0 | our trip to syrius.ptk | PLAYS | 8 | 217 / 2 | 606 | 0.142 | 0.98 | 0.997 | 106 / 106 |
| ProTrekkr 2.0 | plastic elements.ptk | PLAYS | 8 | 184 / 3 | 275 | 0.144 | 0.83 | 0.999 | 266 / 266 |
| ProTrekkr 2.0 | primitive.ptk | PLAYS | 10 | 130 / 4 | 126 | 0.195 | 1.00 | 0.991 | 558 / 558 |
| ProTrekkr 2.0 | robot-ballet.ptk | PLAYS | 6 | 125 / 4 | 238 | 0.086 | 0.91 | 0.986 | 529 / 529 |
| ProTrekkr 2.0 | round a bout.ptk | PLAYS | 8 | 125 / 6 | 271 | 0.123 | 0.99 | 0.995 | 476 / 476 |
| ProTrekkr 2.0 | space game.ptk | PLAYS | 7 | 214 / 2 | 133 | 0.151 | 1.00 | 0.998 | 590 / 590 |
| ProTrekkr 2.0 | spinning.ptk | PLAYS | 6 | 210 / 4 | 155 | 0.170 | 1.00 | 0.996 | 557 / 557 |
| ProTrekkr 2.0 | sudoku padawan.ptk | PLAYS | 8 | 125 / 6 | 110 | 0.138 | 1.00 | 0.996 | 301 / 301 |
| ProTrekkr 2.0 | sunday 1830.ptk | PLAYS | 6 | 160 / 2 | 243 | 0.034 | 0.42 | 0.997 | 122 / 122 |
| ProTrekkr 2.0 | trip to exp.ptk | PLAYS | 8 | 250 / 2 | 382 | 0.104 | 0.92 | 0.997 | 394 / 394 |
| ProTrekkr 2.0 | unit5 (303s units test).ptk | PLAYS | 6 | 125 / 4 | 100 | 0.078 | 0.55 | 0.993 | 105 / 105 |
| ProTrekkr 2.0 | vacation climate.ptk | PLAYS | 8 | 125 / 3 | 326 | 0.101 | 0.79 | 0.996 | 52 / 52 |
| ProTrekkr 2.0 | warlock.ptk | PLAYS | 16 | 232 / 3 | 188 | 0.199 | 1.00 | 0.997 | 554 / 554 |
| ProTrekkr 2.0 | without performer.ptk | PLAYS | 7 | 250 / 3 | 51 | 0.174 | 1.00 | 0.988 | 236 / 236 |
| ProTrekkr 2.0 | wonderland.ptk | PLAYS | 8 | 250 / 2 | 158 | 0.181 | 1.00 | 0.998 | 116 / 116 |
| ProTrekkr 2.0 | wro3.ptk | PLAYS | 8 | 250 / 4 | 88 | 0.163 | 1.00 | 0.996 | 921 / 921 |

## Pitch and octave

The sound of single keys was measured with a pitch detector (YIN) on the engine's output.

| Raw note byte | ProTrekkr's name | Measured |
|---|---|---|
| 36 | C-3 | 16.4 Hz |
| 48 | C-4 | 32.7 Hz |
| 60 | C-5 | 65.4 Hz |

- The grid shows ProTrekkr's own names (`misc_draw.cpp:3260`), so raw 60 reads C-5. An instrument without detune sounds three octaves lower than the usual C-5 (523 Hz) would. Many instruments are detuned upwards by whole octaves, so a name does not give the sounding octave by itself.
- Grid pitch = raw - 11, shown with `noteDisplayOffset: 12`. The computer keyboard sends raw = MIDI note, so a typed note and a song's note of the same name sound the same.
- Notes per raw octave 0 to 9 over all songs: 708, 1491, 1774, 13478, 19896, 27695, 42570, 5983, 4467, 397.

## Tests

- `src/lib/import/__tests__/protrekkrWasmGridMatchesPlayer.test.ts`: one song per variant plus a song with several note columns. Grid and engine notes agree row by row in both directions, sound is present, raw 60 sounds at 65.4 Hz within 15 cents, damaged and foreign files are refused with a reason.
- `src/engine/__tests__/protrekkrKeyboard.test.ts`: the real worklet with the real WASM: silent until play, rows in order, stop, seek to a row, mute one and all tracks, keyboard preview.

- Run 2026-12-13: these two files and 19 existing test files that cover engines, registry and instruments: 359 of 361 tests pass. The 2 failures are both in `gridProvenanceGuard.test.ts`, because `src/lib/import/gridProvenance.ts` (edited by another agent) has no ProTrekkr row yet. Add this row to `WALK_GRIDS`: `protrekkr: 'src/lib/import/__tests__/protrekkrWasmGridMatchesPlayer.test.ts',`. `LIVE_EDIT`, `LIVE_WHILE_PLAYING` and `ADD_ON_EMPTY_ROW` need no row until editing exists.
- `npm run type-check` passes.

## Known limits

- A track can be switched off per song position (`Chan_Active_State`). The engine does not play its notes; the grid still shows them without a mark.
- Raw note 108 (C-9, about 189 cells) has the tracker's note-off value 97 and shows as a note off. Notes above it are stored past the normal range. The sound is right, because the engine plays the file.
- ProTrekkr has a volume column and a panning column; the tracker has one. Panning shows only where no volume is set, in 16 steps.
- Dub sends per track work. Isolation slots (a track taken out of the main mix for its own effects) do not: `supportsIsolationSlots` is false.
- Seeking to a row renders from the start of that song position, at most 60 seconds of sound.
- Effects show with ProTrekkr's own numbers, two hex digits each for the command and the value.
- Modland's four names need no wiring of their own: no list of Modland format names exists in `src/` or `server/src/`; songs are recognised by file extension and signature.

## Not checked

- The sound was not compared with the original tracker, by ear or by measurement. bbmp did not do it either.
- Not heard or seen in a browser; that includes the playhead, the instrument list and the file picker on screen.
- The Windows codec refusal: no Modland song uses one, so only the code path exists.
- Only the first 30 seconds of each song were rendered.

## Notes for editing and `.ptk` export

- Live edit: the replayer reads `RawPatterns` while playing (`ptk_cell(pattern, row, track)`, 42 bytes a cell: 16 note and instrument pairs, volume, panning, 4 effect and value pairs). A cell write is one store into that memory, so the same `ptk_set_cell` can serve the player and the exporter.
- Raw note 108 and above need a wider note range, and the cell needs a panning field, before an edit can round-trip.
- Writing a file: the writer is already vendored. `Save_Ptk` in `protrekkr-wasm/protrekkr/files/files.cpp` writes the song to memory (`SAVE_CALCLEN` for the size, then `SAVE_WRITEMEM`), and `Pack_Module` packs it and puts the header `PROTREKV` in front. Both sit inside `#if !defined(__WINAMP__)`, and our `CMakeLists.txt` defines `__WINAMP__`, so they are not compiled today. `Save_Ptk` refers to editor state and dialogs (`Status_Box`, `Dir_Mods`, `Save_Ptp`) that need stubs. There is one header, so an exported NoiseTrekker song becomes a ProTrekkr song; the 14 dB correction then has to be stored in the song's volume. None of this has been compiled or run.
- The simplest safe export of a pattern edit keeps the original file and replaces only its pattern block; patterns are packed, so block sizes change.
- Most used effects to label first: 03 volume (32526 cells), 1A (14367), 08 and 09 (11278 each), 21 (9194), 1D vibrato (6794), 05 glide (4157), 20 (2350).
