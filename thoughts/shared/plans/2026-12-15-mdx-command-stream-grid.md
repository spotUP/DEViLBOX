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
2. [open] Structural edits (a note on an empty row, deleting a note, duration change): need the
   recipe proper, per-channel `blockRows` carriers (one TrackerCell per MML command, cutoff=len,
   period=b0, pan=b1, extra bytes for 3+ byte commands 0xF3/0xF5/0xEC..0xEA) and a carrier encoder
   that re-emits the stream with fixed-up repeat/loop offsets. Edited cells with no note byte today
   are reported as "not saved" warnings.
3. [open] Move the decoder to C++/wasm (memory rule "Importers are C++ in wasm"): command-length
   table + carrier decode in the MDXmini wasm module, TS only calls it.
4. [open] Parser correctness seen while reading (not touched, would move playback/grid): repeat
   offsets read little-endian (MDX is big-endian), 0x80 treated as rest (it is note o0d+, rests are
   0x00-0x7F), notes above grid note 96 clamped (top MDX octave not editable).

Typed-note rule (docs/FORMAT_TYPED_NOTE_GRID.md): MDX has no tracker editor (MML compiled by MXDRV
tools); notes are the MML note numbers with a constant +36 base, no transpose is folded into cells.
