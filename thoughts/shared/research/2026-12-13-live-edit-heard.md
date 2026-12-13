---
date: 2026-12-13
topic: Why 23 cases of liveEditHeard.test.ts failed
---

# Live edit heard: the 23 failing cases

The product faults below exist in HEAD without the uncommitted edits of the earlier session. Those edits added the
`viaLibopenmpt` measurement and corrected some table values, which made the faults visible.

| Case | Cause | Kind | Fix or reason open |
|---|---|---|---|
| unic, mtm, 669, far, plm, ult, stm, stx, ptm, stp, mdl, easyTrax, madTracker2, composer667, fmTracker | A: corrupted soundlib heap | product | 2940b44419 |
| imagoOrpheus | A, and the test reloaded exported XM/IT bytes under the `.imf` name | product and test | 2940b44419; the test uses the exported file name |
| symphoniePro, chuckBiscuits, ams | B: table said 'n/a', libopenmpt plays the edited module | table | measured 'pass' |
| richardJoseph | C: a note inside a held row was refused in looping songs | product | 79b3c01b19 |
| fcBsi | D: no table row; the edit is heard, a note on an empty row is not saved | product, open | row added as 'pass' / 'fail'; LIVE-EDIT-FCBSI-ADD |
| dtl | E: no table row, and the test did not serve its wasm bundle | test | row added as 'n/a', proof below |
| live-edit table is complete | fcBsi and dtl rows missing | table | rows added |
| dirkBialluch (extra) | F: a note on a row where the voice idles was not stored | product | d34ebe3b24 |

## A. Corrupted soundlib heap

`osl_set_pattern_cell` in `openmpt_soundlib_bridge.cpp` wrote to a row without checking it against the pattern. A MOD
module refuses a resize to another length than 64 rows, so cells past row 64 went into the WASM heap. Import, edit
bridge and preview share one module instance. After the overwrite every later soundlib load failed until a page reload,
and songs fell back to the TypeScript importers. `openMptPatternBounds.test.ts` fails with the old wasm and passes with the new one.

The fault also hid ten passing cases: amf, psm, gdm, rtm, dtm, cdfm67, mod, xm, it, s3m. They measured 'n/a' only
because the soundlib was broken by then. All ten now measure heard=pass, add=yes. amf, psm, gdm and rtm first measured
add=no, because vitest cannot resolve the site-root import of their exporter modules. The test now supplies the modules
from `public/`, as the export tests of these formats do.

## Why 'n/a' is true for dtl

`DtlParser` makes a song of format 'XM' on the sample engine, so the TypeScript scheduler plays the grid itself
(`nativeExportRouter.ts`, around line 370, routes it to `DtlExporter`, which writes the whole grid). No module bytes are played.

## Open

- **fcBsi, note on an empty row.** A pattern is 256 fixed bytes at `1028 + pattern * 256`. A note holds exactly the
  current default duration D (`0x80|d`, 0 means 64; it persists across patterns). For a blank row k steps inside a note,
  replace `note` by `0x80|k, note, 0x80|((D-k)&0x3F), newByte, 0x80|(D&0x3F)`, four bytes more, and shift the rest up to
  the 0xFF. Refuse without four free bytes, with k outside 1..D-1, or when D is not certain. The `growCell` and
  `relayout` hooks of `layoutPatch.ts` fit. Player source: `third-party/nuade/players/fcbsi/fcbsi.c`.
- **Richard Joseph sample loops.** `RichardJosephParser.ts` reads sample descriptor +16 as loop start, +18 as one-shot
  length, +20 as loop length. Martin Bazley's description says +16 initial offset, +18 initial length, +20 loop offset,
  +22 loop length (words, 1 = no loop). Over 3656 samples in 77 songs, +22 is 1 in 2781 and +20 is 0 in 3154, which
  supports the description. It affects keyboard and preview notes, not song playback. Ledger: RJP-SAMPLE-LOOP-FIELDS.
- **`oplEventsToPatterns`** (`AdPlugParser.ts`) has no limit on ticks: non-IMF bytes named `.imf` build patterns without end.
- **MOD and S3M export** (`OpenMPTExporter.ts`, around line 140) does not check the result of `resizePattern`. Rows past
  64 are dropped without a warning. Before 2940b44419 they damaged the heap.
- **Unproven:** one run showed the previous song's module reshaped for a foreign song. The suspect is the `_slotIds`
  guard in `OpenMPTEditBridge.ts` when pattern ids of two songs collide. Not reproduced.

## Limits of the measurement

For libopenmpt songs "heard" means that the module handed to the engine on the next play differs from the unedited
serialization. The sound was not rendered for these songs. Nothing was checked in the browser.
