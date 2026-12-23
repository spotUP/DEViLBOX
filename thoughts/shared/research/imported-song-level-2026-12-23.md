---
date: 2026-12-23
topic: Imported songs rebuilt at the level of our own songs (invisibility.dbm "super distorted")
status: fixed, not yet heard by the owner
ledger: DBM-DISTORTED
---

# Imported songs rebuilt from the grid clip

## Cause (proven by headless render)

`DigiBoosterProParser` returned no `libopenmptFileData`. `TrackerReplayer` Phase 5.4 then built a module
from the grid with `createModuleForSong`. `buildModule` set `builtSongSamplePreAmp()` (256 or more) on it.
That pre-amp is meant for DEViLBOX's own songs, whose Sampler must match its key level. An imported module has 48.

## Affected formats

Derived from the routing: the parsers' returned song, the router branches that set the bytes
(`AmigaFormatParsers.ts`, the PC route), and the Phase 5.4 conditions in `TrackerReplayer`.

| Format | Affected | Now |
|---|---|---|
| DigiBooster Pro (.dbm) | yes | plays the file's bytes |
| Digital Symphony (.dsym) | yes | plays the file's bytes |
| ProTracker 3.6 | only with the "native" parser preference | plays the file's bytes |
| Drum Traker (.dtl) | yes; libopenmpt cannot load it | built, at an imported module's level |

Not affected: XRNS, ZoundMonitor, Startrekker AM, FTM, XMF, STK, FAR, ULT, MDL, Composer 667 and the other PC
formats (the router sets the bytes), TCB and IMS (UADE), StoneTracker and Symphonie (own engines).

## Fix

- The three parsers/routes set `libopenmptFileData`.
- `buildModule` sets our own pre-amp only when no pattern has `importMetadata.sourceFile` (`isFromFile`).
- `adoptOpenMPTModule` finds the bridge format from one table (`ADOPTED`), also after a .dbx reload.
- The bridge keeps two things apart: how cells are numbered (`_format`) and the container an edited copy is
  saved in (`_saveAs`). libopenmpt cannot save DBM or DSYM, so both are saved as IT.
- `dbmEffectToOpenMPT` writes DBM effects back as `Load_dbm.cpp` reads them.
- `modExport.ts` reads restart position and names from the file's bytes only when they are a MOD.
- `gridProvenance.ts`: LIVE_EDIT and ADD_ON_EMPTY_ROW of both formats go from "n/a" to the measured "pass".

## Levels (peak / RMS)

"Before" at 30 s and for PT36 comes from the regression test run on the old code, which prints the peak only.

| Song | Seconds | Raw file | Before | After |
|---|---|---|---|---|
| invisibility.dbm | 60 | 0.830 / 0.1073 | 13.981 / 1.7709 | not rendered at 60 s |
| invisibility.dbm | 30 | 0.6121 / 0.0828 | 10.428 / - | 0.6121 / 0.0828 |
| drwho_final4.dsym | 48.1 | 0.429 / 0.1131 | 6.459 / 1.7441 | not rendered at 48.1 s |
| drwho_final4.dsym | 30 | 0.4290 / 0.1168 | 6.372 / - | 0.4290 / 0.1168 |
| libpt4-dyn_loop.mod wrapped as PT36 by the test | 10 | 0.4393 / 0.0175 | 3.717 / - | 0.4393 / 0.0175 |
| basic snare beat.dtl | 60 before, 30 after | cannot load | 4.049 / 0.4455 | 0.240 / 0.0264 |
| bass beat.dtl | 60 before, 30 after | cannot load | 3.279 / 0.5385 | 0.194 / 0.0319 |

The project holds one .dbm with sound (the template is silent), so three .dbm songs could not be measured.
It holds no real PT36 song.

## Edits

- Every grid cell written back and saved, first 60 s: no note or instrument differs (58752 cells DBM, 3584 DSYM).
  Median level difference: DBM 0.0001 dB, DSYM 0.98 dB.
- A typed note against the instrument's sample at the rate the grid names (correlation; in brackets the best of
  one semitone and one octave off): DBM 0.99 and 0.99 (0.11 and 0.12), DSYM 0.92 and 0.93 (0.77 and 0.82).

## Limits

- DBM's echo on/off command (Vxx) has no form in an IT file. After an edit the switch is lost in a song that
  uses it; echo parameters stay. invisibility.dbm does not use it.
- An edited Digital Symphony song differs by about 1 dB (median) from the original file.
- A .dbx saved before this fix has no original bytes. It is still built from the grid, now at the imported level.
- The write-back and pitch checks ran on one song per format.

Regression test: `src/engine/__tests__/importedSongPlaysAtFileLevel.test.ts`. All 12 cases fail on the old code
(10 with the parser, router and pre-amp changes undone, 2 with the MOD export check undone).
