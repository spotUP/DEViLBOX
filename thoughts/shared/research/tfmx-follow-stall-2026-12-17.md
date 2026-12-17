---
date: 2026-12-17
topic: TFMX pattern follow - column pause, chord burst, columns "fighting"
status: fixed, owner listen test pending
---

# TFMX follow: columns ran on a time model, not on the decoder

## Owner reports

1. "tfmx patter follow is still not 100% they made a pause and i heard several chords trigger"
2. "tfmx channels jumps as if they are fighting against something as well"

## Violated invariant

Each TFMX grid column shows the row its track is playing right now.

## Root cause (data-source level)

Native route, `src/engine/replayer/NativeEngineRouting.ts` (TFMX `onModulePosition` block, about line 830-856).
The centre row and pattern came from the decoder (`tfmxGridPositionAt`, first playing track only).
The per-column rows came from the parser's time model (`tfmxChannelRowsAt`: `gridChannelRuns`,
`gridRowTicks`, `gridJiffiesPerTick`), clocked from the first report of a trackstep.
Two sources for one picture. The model has no knowledge of what the decoder does inside a step:
track loops, tempo changes, wait commands, a track that ends early. So columns lagged, ran past a
loop point, or stood still while the track played on (the "pause"), then the notes sounded with the
columns elsewhere (the "chords"). At each new step the model was re-clocked and columns snapped
(the "fighting").

## Levels considered

- Presentation (canvas clock `createChannelRowsClock`, `sharedRowOfChannels`): smoothing or clamping
  there hides the disagreement, does not remove it. Band-aid, rejected.
- Algorithm (re-clock the time model more often, model loops and tempo in TypeScript): a second
  replayer in TypeScript; against the house rule and can never be exact. Rejected.
- Data source (decoder reports every track's position, columns read it): chosen. One source.

## Measurements

- Live, read-only, owner song "turrican 2 level 0-intro": no report gaps, no main-thread stalls.
  So the pause is not an audio or message stall.
- Offline, real wasm, old model against decoder per-track truth: tens of thousands of mismatching
  reports on three songs (t2l0, turrican_bonus, hbtitle).
- "Fight" metric over 240 s (back = column drops more than 1 row inside a step; flip = drop then
  rise within 3 reports): hbtitle old 547 back / 547 flip, new 550 back / 106 flip; t2l0 and
  turrican_bonus 0 flips both ways. The back-jumps that remain are real track loops. The 106 flips
  left in hbtitle are one track looping an 8-tick command in column 3 followed by normal scroll
  speed (about 2 rows per report); read from the dump, not confirmed by ear.

## Fix

- C++ `TFMXDecoder::getTrackPositions` (plus `Decoder`, `DecoderProxy`, `tfmxdec_get_track_positions`,
  `tfmx_module_track_positions` in `tfmx-wasm/src/tfmx_synth.cpp`): step, then per track the mdat
  offset of its command (or -1) and its wait counter. Held tracks (PT 0x80-0x8f) still report.
- `public/tfmx/TFMX.worklet.js`: posts `tracks` with each `modulePosition`.
- `src/engine/tfmx/tfmxPlayPosition.ts` `createTfmxTrackRows()`: offset to grid cell through
  `layout.getCellFileOffset`, plus wait ticks played, plus the fraction of the running tick.
  A column takes the track the grid assigns to it; a column with no track keeps its row.
- `NativeEngineRouting.ts`: uses it when `tracks` is present; the old model stays as fallback only.

## Regression test

`src/engine/tfmx/__tests__/tfmxColumnsFollowDecoderTracks.test.ts` (real wasm, turrican_bonus and
hbtitle, 120 s each). With the old model put back it fails on both songs
("step 16 column 0: row 14.93, tracks at 16+0").

## Siblings

- UADE-route TFMX (`tfmxTimingChannelRows`, `UADEEngine.ts:1087`): still on the time model. UADE
  gives no per-track positions. Not fixed. Same defect class when TFMX plays through UADE.
- Hippel / Hippel ST / CoSo on `TFMXEngine`: `getTrackPositions` returns 0, `tracks` absent, path unchanged.
- Sonix, Cinter4, other registry engines: generic `reportEnginePosition`, no TFMX column model (code reading only).

## Unverified

- Live in Chrome with the new wasm and worklet (needs a tab reload; the owner's song was unsaved).
- The audible "several chords" was not reproduced as audio; the fix removes the display cause only.
  If chords still double after this, the cause is in playback, not follow.

## 2026-12-17 (later) - review after reboot, agent a33690-tfmx-follow

The uncommitted work of the first agent survived the reboot. Reviewed and kept as is; the only edit
is a whitespace re-indent of four lines in the TFMX block of `NativeEngineRouting.ts`.

- `public/tfmx/TFMX.wasm` is newer than every `tfmx-wasm` source and `TFMX.js` carries the
  `_tfmx_module_track_positions` export, so the shipped binary matches the source. No rebuild.
- Offline probe, real wasm, 240 s per song, one report per 1024 samples, new code path
  (`createTfmxTrackRows`). Report gaps (position missing, step not in the grid, offset not a grid
  cell): 0 for turrican_bonus, hbtitle, "turrican 2 level 0-intro" (the owner's song) and
  "turrican 2 level 1-desert".
- Shared view row (highest column row, what `PatternEditorCanvas` scrolls to):
  - turrican_bonus: 0 backward jumps, 0 stalls.
  - hbtitle: 3 backward jumps, 1 stall of 1300 ms (pattern 6, column 1 parked on row 71 while its
    track sat on one command; the other tracks kept playing lower rows). Truthful to the decoder,
    not investigated further.
  - turrican 2 level 0-intro: 7 backward jumps, all in pattern 3 (19 rows) between 9.2 s and 17.1 s,
    row 16.5 to 0 every 1.3 s. This is the song repeating the same trackstep; 0 stalls.
  - turrican 2 level 1-desert: 3 backward jumps (pattern 38 repeating), 0 stalls.
- So with decoder-reported tracks there is no pause on the owner's song and every remaining backward
  move is a real loop in the music.
- Tests: `src/engine/tfmx/__tests__` 4 files, 10 tests pass. `npm run type-check:fast` clean.

Still unverified:

- Live Chrome. The dev stack was restarted while the measurement ran; the shared `?quiet` tab came
  back with another unsaved song ("mortimers chipdisko") in use, so no TFMX song was loaded over it.
  The page does serve the new worklet (`tracks` present) and the 316640-byte wasm.
- The regression test was not re-run against reverted code by this agent (first agent's note says it
  fails on the old model).
- Audible chord burst: not reproduced, not measured.
- UADE-route TFMX still uses the parser time model.
