---
date: 2026-12-13
topic: ProTrekkr grid gaps, live edit and native export
status: export done (81699d8273); live edit route and grid gaps open
---

# ProTrekkr edit and export

## Done (commit 81699d8273)

- Vendored `Save_Ptk` now builds in the replayer under `DEVILBOX_SAVE` (protrekkr-wasm/CMakeLists.txt).
  Patches in `files/files.cpp` (Write_Mod_Data*, Write_Data*, Save_Ptk, Pack_Data guards widened;
  fopen/status box/Save_Ptp left out), `files/reverbs.cpp` (Save_Reverb_Data out of the WINAMP guard),
  `files/include/reverbs.h` (declaration fixed to `FILE *out`, rePlayer had changed only the declaration).
  Noted in protrekkr-wasm/PROVENANCE.md.
- Shim exports: `ptk_set_cell(pattern,row,track,bytes42)` writes RawPatterns and stores the edit in
  `g_edits`, re-applied after every `open_file` (restart and song end). `ptk_save()` / `ptk_saved()`
  give "PROTREKV\0" + depack size + zlib(Save_Ptk WRITEMEM output). Mod_Memory is saved/restored.
- src/lib/export/ProTrekkrExporter.ts: merge encode. Starts from raw base bytes, overwrites a field only
  when the grid value differs from what the importer decodes from the base. Raw notes >= 108,
  hidden note/effect columns and panning under a set volume survive an export.
- src/lib/export/nativeExportRouter.ts: entry `proTrekkr` (matches `song.protrekkrFileData`),
  label "ProTrekkr (.ptk)". Same route as every other native export.
- Test src/lib/export/__tests__/protrekkrExportRoundTrip.test.ts (primitive.ptk, money.ntk): unedited
  export reloads to the same grid and order; edited cell reads back equal; live edit survives restart.
  14/14 pass with protrekkrWasmGridMatchesPlayer.test.ts. Full type-check rc=0.

## Why not byte-identical

Save_Ptk repacks with zlib best compression (source packer settings differ), writes the newest
format (a NoiseTrekker .ntk becomes PROTREKV), and recomputes the pattern count. So the proof is
reload equality of order + grid, not bytes.

## Open

1. Live edit route: C++ side exists (`ptk_set_cell`, kept across restart). Missing:
   ProTrekkrEngine.setCell, a 'setCell' message in public/protrekkr/ProTrekkr.worklet.js calling
   `_ptk_set_cell`, and a 'protrekkr-module' route in src/engine/replayer/liveCellEdits.ts that
   encodes with `encodeProTrekkrCell` against the current raw bytes. Also gridProvenance rows
   LIVE_EDIT / EXPORT_ROUND_TRIP.
2. Inactive tracks (`Chan_Active_State[pos][track]`) still show notes. Counts: devenirunpoulet 4727,
   robot-ballet 2866, money 992, d.m.turner remix 756, unit5 2. Patterns are shared between
   positions, so the state is per position, not per pattern: needs a design choice (per-position
   mute shown in order view, or blank cells in a position-expanded layout).
3. Raw note 108+ shows as note off. No local song has one (measured over all local ptk/ntk).
   Fix: per-song display shift, or document the limit. Export already keeps the raw byte.
4. Panning shows only where volume is empty. Only primitive.ptk has both (406 cells). Fix: decode
   byte 33 into `cell.pan` once the pan column render is confirmed for this format.
5. No isolation slots.
