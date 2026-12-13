# Unedited XM/IT/S3M songs re-serialised on native export

Date: 2026-12-13. Ledger: OPENMPT-UNEDITED-RESERIALISED, XM-RENAME-UNMAPPED-FIRST-SAMPLE.

## Cause (one class, measured)

Corpus: every XM/IT/S3M under ~/Downloads/mods and server/data/modland-cache/files, 524 files (522 parsed, 2 XM
return null from our parser: `e!ghtBM - Prod.e.u.s.mechafx-4001.xm`, `#88terror !break!.xm`). Per song: load
(tryPCTrackerParse + adoptOpenMPTModule), compare module vs song (channels, pattern count, rows per pattern, order
list), export through exportNativeSong, compare bytes with the file.

Before: 32 re-serialised, every one with an order-list difference only, no channel/pattern/row difference:
- 30 IT with "+++" skip markers (soundlib 0xFFFE) between orders (Krii, Tricolore, Placid, Skaven bookworm, ...).
- 2 with a "---" end marker (0xFFFF) mid-list: Krembo `orbiter.it`, Skaven `catch that goblin!!.s3m`.

The suspected converter filter is not the bug: dropping markers from `songPositions` is the editor's model (Bxx is
remapped with it, `orderMarkers.ts`). The bug was `shapeModule` in `OpenMPTEditBridge.ts`: it compared the positions
slot by slot with the module's order list, which keeps the markers, so it reported an order edit, compacted the
module list and the export saved the module instead of the loaded bytes.

Fix (commit 3f9cda0663): `shapeModule` leaves the order list alone while the positions equal the module's list read
as an importer reads it (markers dropped, or skips dropped and cut at the first end). An order edit still rewrites it.
After: 0 of 524 re-serialised unedited (522 same bytes, 2 null parses).
Test: `src/lib/export/__tests__/orderMarkersNativeExport.test.ts` (bookworm-skaven.it, rance 4.1 - bird.s3m;
unedited bytes 2 fail before / pass after; order edit reaches the export).

## Open, found on the way (not fixed)

- Bxx in a song with markers: the editor's cells hold Bxx as positions (remapped), the module as file slots. Cells the
  bridge writes into the module (edits, stale patterns) carry position numbers into a slot-numbered list, so an edited
  pattern's Bxx can point at the wrong order in playback and in the saved file. Before this fix an order "edit"
  compacted the list, which broke the unedited patterns' Bxx instead. Needs a position->slot map in writePatternCells.
- `furnaceKeyOn.ts` (untracked, not ours) fails `npm run type-check` (TS2345); our files are clean.

## XM-RENAME-UNMAPPED-FIRST-SAMPLE (findings only, needs a wasm build)

`osl_set_instrument_name` (openmpt-soundlib-wasm/src/openmpt_soundlib_bridge.cpp:723) renames the instrument's lowest
*mapped* sample (`ins->GetSamples()`, keyboard only). The editor shows the instrument's first sample *in the file*.
When that sample is on no key, the rename goes to another sample and the reload shows the old name. The existing
`smp - 1` check only covers the unedited case. The soundlib loses which slot is the instrument's first file sample:
`AllocateXMSamples` (third-party/openmpt-master/soundlib/Load_xm.cpp:145, used at :837) assigns `sampleSlots`
sequentially, but unmapped trailing samples make it underivable from keyboards. Fix: DEVILBOX_SOUNDLIB patch at
Load_xm.cpp:837 records `sampleSlots[0]` per instrument (bridge table), `osl_set_instrument_name` uses it for XM;
then one OpenMPTSoundlib wasm build through buildq and a test on "Organic - Lez Rok.xm" (2) and
"Nagz - Jungle Benz (Short).xm" (17) (~/Downloads/mods; copy one into public/data/songs/xm for the test).
