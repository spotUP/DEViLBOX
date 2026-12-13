# Instrument names and rows past 64 in the OpenMPT exports

Date: 2026-12-13. Ledger: INSTR-NAME-NATIVE-EXPORT, MOD-S3M-EXPORT-ROWS-OVER-64.

## Names

Cause: a loaded XM, IT or S3M is kept as a soundlib module, and the export saves that module. Nothing wrote an
editor rename into it, because the soundlib wasm only had name getters. `exportWithOpenMPT` (module built from the
stores) wrote no names for any format. MOD through the router was already correct: it has its own writer.

Reproduced first: 12 of 17 new tests failed before the fix.

Fix:
- `osl_set_instrument_name` (C++ bridge) picks the name the editor shows. IT: the instrument. XM: the instrument's
  first sample, or the instrument where that sample has no name. S3M, MOD, sample mode: the sample.
- `OpenMPTEditBridge.syncInstrumentNames` runs before the save. A name the module already shows is not written, so a
  song with no edit still exports its original bytes.
- `OpenMPTExporter` names every instrument, cut to the format limit (`instrumentNameLimit`, commit f84a33e4c9).
- Vendor patch in `Load_xm.cpp` and `XMTools.cpp` (`DEVILBOX_SOUNDLIB` only): an XM name ends at its null byte. The
  loader turned the null into a space and kept the garbage after it ("ELECG2.WAV K" for "ELECG2.WAV"), so unedited
  songs looked renamed.
- Names pass out of the wasm as UTF-8 for bytes 0x80 and up.

## Rows

`resizePattern`'s result was ignored and a MOD or S3M keeps 64 rows. `droppedRowsWarnings` now adds one line per
pattern to the export `warnings`, on the router path and in `exportWithOpenMPT`. MOD shares the same function.

## Measured

- `src/lib/export/__tests__/instrumentNameNativeExport.test.ts`: MOD, XM, IT, S3M; load, rename, export, reload.
- Corpus, 548 songs parsed (350 XM, 136 IT, 62 S3M): load, compare, rename every instrument, save, reload. No
  unedited song looked renamed; 2 XM songs lost one name each. The XM songs ran on the committed wasm. The IT and S3M
  songs ran on the build before it, which differs only in the XM name read. The sweep test was temporary and is deleted.
- Two more XM files did not run: our parser returns null for `88terror !break!.xm` and
  `e!ghtBM - Prod.e.u.s.mechafx-4001.xm`. Not investigated.

## Known limits

- XM, first sample in the file not on the instrument's note map: the rename goes to the first mapped sample, and the
  reload can show another name. Seen in "Organic - Lez Rok.xm" (instrument 2) and "Nagz - Jungle Benz (Short).xm" (17).
- Clearing an XM sample name makes the reload show the instrument's own name.
- An instrument added past the module's count is not named by the edit bridge in an XM or IT with instruments.
- `lengthBytesUTF8` was missing from the wasm runtime exports, which `setMidiMacroString` calls. Added; no test runs it.
- Not checked in a browser.

## Found on the way

33 of the 548 songs are re-serialised on export without any edit, because `syncSongStructure` reports a change. It
did so before this work too. Suspected, not proven: `OpenMPTConverter.ts` drops order entries of 254 and up (skip and
end markers), so the editor's order list differs from the module's.
