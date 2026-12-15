---
date: 2026-12-15
topic: MDX (X68000) editable + byte-exact export
status: stage 1 landed, stages 2-4 open
---

# MDX: command-stream grid, byte-exact export

Owner decision 2026-12-15: MDX becomes editable with byte-exact unedited export, following
docs/FORMAT_COMMAND_STREAM_GRID.md. Test file: public/data/songs/mdx/1943kaia.mdx.

## Where things live today

- Parser: `src/lib/import/formats/MDXParser.ts` (TypeScript). `parseChannel` walks each channel's
  MML command stream and flattens repeats (0xF6/0xF5/0xF4) and the 0xF1 loop into a tick timeline;
  `eventsToPatterns` slices it at 12 ticks per row into 64-row patterns. Source bytes ride on
  `mdxminiFileData` (the MDXmini engine's file-data key).
- `src/lib/export/MDXExporter.ts`: grid -> MML rebuild, no repeats, not byte-exact, not routed.
  Left unwired: it is the wrong tool for the loaded-file case.
- Router: MDX is in `CHIP_DUMP_FORMATS`, so before this work it fell to `chipDumpFur` (edits out as .fur).

## Reused, not rebuilt

- `patchModuleByLayout` (`src/lib/export/layoutPatch.ts`): loaded module + each edited cell's bytes
  written where the layout says the cell lives. Sibling copied: the Digital Tracker `dtm` route in
  `nativeExportRouter.ts` (source bytes patched in place, unedited = source bytes).
- `UADEPatternLayout.getCellFileOffset` + `encodeOverStored`: MDX layout is 1 byte per cell, the
  offset of the 0x81-0xDF note byte that sounded on that row.
- `sharedCellEdits` (useTrackerStore): cells that share a file offset (one note played by several
  repeat passes) mirror each other's edit, as the format's own data does.
- `editedModuleForPlay` already rebuilds the MDXmini module through `exportNativeSong`, so the same
  route feeds the next play (unverified in browser).

## Stages

1. [done] Note-byte layout: parser records each placed note's file offset; `mdx` route patches the
   note byte in place. Unedited export = source bytes; a pitch edit keeps duration and every other
   byte. Census row fur-roundtrip -> byte-exact. Test: `src/lib/export/__tests__/mdxNoteEdit.test.ts`.
2. [done 2026-12-15, see note below] Structural edits (a note on an empty row, deleting a note, duration change): need the
   recipe proper, per-channel `blockRows` carriers (one TrackerCell per MML command, cutoff=len,
   period=b0, pan=b1, extra bytes for 3+ byte commands 0xF3/0xF5/0xEC..0xEA) and a carrier encoder
   that re-emits the stream with fixed-up repeat/loop offsets. Edited cells with no note byte today
   are reported as "not saved" warnings.
   Status 2026-12-15: not started (budget went to stage 4, which had to come first: the encoder needs the correct
   command table). Next: per channel, keep the command list from parseChannel (offset, length, tick) and re-emit the
   stream: non-note commands verbatim, note/rest runs regenerated from the grid between them, F5/F4/F1 offsets
   recomputed from the new positions. Unedited channels copied byte-for-byte so 1943kaia.mdx stays byte-exact.
   Done: `rebuildMDXChannels` (MDXParser.ts) re-emits only tracks with a structural edit, after the in-place pass:
   commands kept at their ticks, untouched notes keep byte + step, rests regenerated, F1 loop + header offset table
   recomputed; repeats in an edited track are unrolled. Grid fix found on the way: note-offs were placed before the
   next note and hid every note starting on the row the previous one ended; notes now go first, note-offs only where
   a rest follows. Tests: mdxNoteEdit.test.ts new note / delete / note-off each export and re-import to the same grid.
   Limits (shortcuts in code): a lengthened note stops at the next command and at 256 ticks (no F7 tie split);
   repeat unroll and an F1 target inside a repeat body are not exercised by a real file; shared track streams refused.
3. [open] Move the decoder to C++/wasm (memory rule "Importers are C++ in wasm"): command-length
   table + carrier decode in the MDXmini wasm module, TS only calls it.
4. [done 2026-12-15] Parser correctness. Root cause was wider than the three bugs: MDXParser.ts used a made-up
   command table and a little-endian header, so stage 1 cell addresses pointed into the offset table, not at notes
   (the stage-1 test passed only because parser and patcher agreed with each other). Now per MDXmini mdxfile.c +
   mdxmml_ym2151.c: header title to 0D 0A 1A, PDX name to 00, big-endian voice/track offsets, 9 tracks or 16 with E8;
   command operand lengths from the MDXmini table; F5/F4/F1 big-endian signed jumps (F5/F1 target = after+off,
   F4 = after+off+2); 0x80 is note o0 d+; grid base +4 (o4c = C-4), only o8 c..d (0xDD-0xDF) above the grid and
   left without a cell address. Tests in mdxNoteEdit.test.ts (first note 0xB4 at 0x68; every address is a note byte;
   0x80 decode / 96 encode). Not exercised by a real file: repeats (1943kaia.mdx has no F6/F5, the only MDX on disk).
   Instruments still come from FE register writes, not the voice block at voiceDataOffset (open).

Typed-note rule (docs/FORMAT_TYPED_NOTE_GRID.md): MDX has no tracker editor (MML compiled by MXDRV
tools); notes are the MML note numbers with a constant +36 base, no transpose is folded into cells.
