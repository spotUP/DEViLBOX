---
date: 2026-12-20
topic: Pac-Land (Jason Brooke) song position does not count up
status: done, no timing defect found
---

# Pac-Land: "song position does not count up", "pattern empty after row 10"

## Report

Owner, 2026-12-20, on `public/data/songs/jason-brooke/pacland.jb`: the song position does not count up while
playing; position 1 shows notes to pattern row 10, then the rest of the pattern is empty. Question: are the
patterns too long?

## Measurements

Offline grid (`buildJasonBrookeGrid`, version B, tempo byte at `songs + 10*subsong + 1`):

| Subsong (index) | Sequencer steps | rowTicks | Positions (64 rows each) |
|---|---|---|---|
| 0 | 30 | 5 | 1 (30 rows) |
| 1 | 168 | 7 | 3 (64, 64, 40) |
| 2 | 192 | 6 | 3 |
| 3 | 384 | 4 | 6 |
| 4 | 192 (rowSteps 2) | 12 | 2 |
| 5, 6, 7, 9 | 32 / 32 / 32 / 64 | - | 1 |
| 8 | 132 | 2 | 3 |

Live, real Chrome, `localhost:5174/?quiet`, Nuade engine, followBy 'tick':

- A plain load opens subsong index 0. It is a 30-row, 150-tick (3 s) jingle with one position. Notes at rows
  0, 4, 7, 8 and 10; a chord held rows 10-25; note-offs at row 26. The player itself loops at tick 150 (the
  existing per-tick test asserts this). So playback wraps inside position 0: there is no second position.
- Subsong index 1: 71 rows in 10 s = 7.1 rows/s = 7 ticks a row at 50 Hz. Position 0 -> 1, engine position matches.
- Subsong index 3: 25 rows per 2 s = 12.5 rows/s = 4 ticks a row at 50 Hz. Position reached 2 (global row 187 at about 14 s).

## Conclusion

No timing defect in any layer. Grid row time equals player time, positions advance on the multi-position
subsongs. The owner's view is subsong index 0, a 3 s jingle in a single 30-row position: "notes to row 10,
then empty" is the held chord after row 10, and the position cannot count up because there is only one.
Patterns are not too long.

Open UX point (owner decision, not changed): the file's default subsong is the jingle, so the main tunes need
a subsong switch. Memory rule "subsongs: live switch, never at load" applies.

## Regression test

`src/engine/nuade/__tests__/jasonBrookeGridMatchesPlayer.test.ts` now also asserts grid time is audio time:
for every row r, the player reaches tick `r * initialSpeed` at output frame `r * initialSpeed * (RATE*2.5/initialBPM)`
(allowance one tick plus one render block). 16/16 songs pass, version A (Ikari Warriors) included.

## Sibling formats

The Nuade followBy 'tick' path (`nuadeFormats.ts`, about 85 formats) and `tickGridFollow.ts` are unchanged,
so before and after are identical for all siblings.

## Grid jitter (owner: "jitters up/down while playing", appeared with the note-data fix)

Measured on the shared tab, which is hidden (rAF does not run, so the drawn frames could not be captured).
Pac-Land subsong index 3 (order 0..5, 64 rows each, 4 ticks per row, 80 ms rows):

- Engine to store (`useWasmPositionStore`, row changes): 8 s live, 101 changes, 0 steps other than +1,
  gaps 80 ms +- 4 ms (93 of 100 in the 80 ms bin). An earlier 40 s run had 1 non-+1 step: the song loop wrap 5:63 -> 0:0.
- `useTrackerStore` during 6 s of play: `patterns` reference never changes (no worker 'patterns' re-post,
  no LayoutHold), `currentPatternIndex` changes once at the position boundary.
- Main thread: 80.7% idle over 5 s (`profile_main_thread`), React commits 17%.
- Editor path: Pac-Land opens in classic mode (no `formatColumns`), so the canvas takes the
  `wasmPos.active` branch: row and pattern from the one engine clock plus `createRowProgressClock`.
  The format-mode two-clock branch is not used by Jason Brooke.
- `createRowProgressClock` with row changes quantized to display frames (simulation, 1400 frames):
  0 backward steps at 50 Hz and 60 Hz for 80 ms and 100 ms rows; per-frame step deviation p95 0.059 rows
  at 60 Hz / 80 ms, 0.000 at 50 Hz.

Result: no backward step or two-source flip found in any layer that can be measured from a hidden tab.
The drawn frames need a visible tab. Open: owner screen recording, or a visible-tab per-frame log of the
'playback' messages the canvas posts to the worker (row, smoothOffset, patternIndex).
