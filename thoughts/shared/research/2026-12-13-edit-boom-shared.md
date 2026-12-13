---
date: 2026-12-13
topic: editability census - four songs exporting the same SidMon1 BOOM file; sonic subspace.dtm 0xd33 regression
status: fixed (census harness)
---
# Census rows exporting BOOM / DTM 0xd33

## Violated invariant
A census row exports only the song it loaded. The app's load (applySong) rewrites the format store and the grid
baseline every time; the census parses most rows with parseModuleToSong, which touches neither.

## Root cause (layer: tools/editability-census.ts, harness state leak)
- d42b0e1e29 opened app-only song kinds through openSong. bugmon/BOOM (no extension) goes that way, so applySong left
  BOOM's bytes in useFormatStore.uadeEditableFileData and set the grid baseline from BOOM's 52 patterns.
- The next rows (chiptracker.cba, Contra Force Hit 1.dmc, aquatic games.sng) lacked uadeEditableFileData, so
  resolveNativeExportSong backfilled it from the store (the product contract: product callers always pass null and
  export the live song) -> SidMon1 magic / RJ descriptor wrote the BOOM file (16048 B). 454175a899 put descriptor rows
  on the resolved song too, which is why aquatic games joined.
- sonic subspace.dtm: editedCells diffed its grid against BOOM's baseline, so every cell counted as edited and was
  re-encoded; DTMEncoder writes (vol+1)<<2, so empty cells got volume field 1 (0x00 -> 0x04 at 0xd33 ...).
  Before d42b0e1e29 the baseline stayed null -> no edits -> byte-exact.

## Fix
measure() resets useFormatStore and sets the grid baseline from the loaded song (as applySong does) per row.
Regression test: src/lib/export/__tests__/editabilityCensusStaleState.test.ts (fails at HEAD with the 0xd33 diff).

## Results after fix (CENSUS_ONLY subset, vitest route)
- sonic subspace.dtm: byte-exact
- aquatic games.sng: byte-exact
- Contra Force Hit 1.dmc: no-exporter (a DPCM sample, not a song)
- chiptracker.cba: native chuckrock-intro.mod, differs at 0x2a (12468 vs 9016 B) - its own exporter, separate issue
- bugmon/BOOM: descriptor differs at 0x0 (16048 vs 19024 B) - SidMon1 exporter, pre-existing, separate issue

## Open (not fixed, product)
- DTMEncoder.encodeDTM204Cell writes volume field vol+1 even for volume 0, while DTMParser maps both field 0 and 1 to
  volume 0. An edited cell with no volume is saved as "set volume 0" (silences the note). Needs a parser/encoder
  volume convention fix (e.g. grid volume 0 = none -> field 0).
