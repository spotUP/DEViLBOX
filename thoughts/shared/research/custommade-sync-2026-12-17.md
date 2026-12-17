---
date: 2026-12-17
topic: CustomMade grid vs UADE audio sync
status: fixed (shared cause in CustomMadeParser)
---

# CustomMade grid vs UADE audio sync

Measured with `src/engine/__tests__/customMadeGridMatchesUade.test.ts` (UADE Paula note-on log vs grid cells,
`CM_SONGS`, `CM_SECONDS`). Drift = best offset per 10 s window. Wrong = matched onset with a different note.
All 10 modland CustomMade files = 7 distinct songs (viking crack is in public 3 times).

| File | Matched | Wrong | Drift 10/30/60 s | Grid pass (ticks) | Notes |
|---|---|---|---|---|---|
| cm.viking_child | 1030/1033 | 0 | 40/100/200 ms | 3584 | v1: 3 cells without onset; 1 onset per voice at 73110 ms = song restart |
| battle squadron hiscore | 197/207 | 0 | 10/30/- ms | 2496 | was 640 padded rows (44755 ms) vs UADE restart 43710 ms: owner's off-sync |
| battle squadron end | 4061/4111 | 0 | 0/10/30 ms | 16384 | v4: 50 cells without onset |
| battle squadron ingame | 3513/3563 | 0 | 10/20/30 ms | 15072 | |
| battle squadron title | 4035/4093 | 0 | 10/50/100 ms | 15872 | |
| cyberblast hiscore | 787/798 | 0 | 10/40/90 ms | 3072 | voice 4 track runs to end of file (512 rows) |
| the plague game end | 1029/1055 | 0 | 0/-70/-180 ms | 3584 | voice 2 track runs to end of file (704 rows), 27 onsets after 54.4 s have no cell |

The 40-200 ms drift is in the oracle only: it converts ticks to ms with an integer BPM (stretch 1.0005-1.0030).
The app playhead is tick-driven (`playerTickGridPosition`), so it has no such drift.

## Root cause of the off-sync (shared, all files)

1. The last grid pattern was padded to 64 rows. The player restarts the song when all 4 voices have looped
   (SongEndTest in CustomMade_v1.asm), about 1 tick after the pass. On hiscore the grid looped 16 rows
   (1.1 s) late on every pass.
2. Voices shorter than the pass stopped and showed empty rows, but the replayer loops each voice list
   at its -1 marker.
3. No `uadePassTicks`, so the playhead did not wrap the tick count at the restart.

Fix in `CustomMadeParser.ts`: each voice walks (looping its list) until `passTicks` = the longest
first pass; the last pattern has `totalRows - p*64` rows; `uadePassTicks = passTicks + 1`.
Pin: `uadePlayerTickGridFollows.test.ts` on viking_child (80 s) and battle squadron hiscore (95 s).

## Other findings

- Viking "missing notes / jump": the chip-RAM readback ran `decodeModCell` on 1-byte CustomMade cells
  500 ms after play and overwrote notes and instruments. `UADEChipRAMPatternReader` now skips layouts
  without `decodeCell` whose cells are not 4 bytes.
- Not modelled: `$83`/`$85` (stop all voices) inside a voice should end the pass for all voices. Not seen in these 7 files.
