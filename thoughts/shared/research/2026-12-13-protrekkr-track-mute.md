---
date: 2026-12-13
topic: ProTrekkr per-position track state in the order view
status: done (read-only display)
---

# ProTrekkr per-position track state

## What was done

- `src/lib/import/formats/ProTrekkrParser.ts` fills the song's existing `positionTable`
  (`PositionTable` in `src/types/tracker.ts`, the read-only per-position, per-voice table that
  FC / Fred Editor / Music Assembler / Sonic Arranger use). One voice per track, column `State`,
  text `On` / `Off` from `_ptk_active(pos, track)` (shim `ptk_active` = `Chan_Active_State[pos][track]`,
  already exported in public/protrekkr/ProTrekkrGrid.wasm, no rebuild). Title `TRACK STATE`,
  `followsSongPosition: true`, so it scrolls with playback.
- Display: `SongPositionTable` (above the pattern grid, classic editor mode, which ProTrekkr uses)
  draws it via `SongOrderMatrix`. No new store field, no new component; the store already copies
  `song.positionTable` on load (useFormatStore applyEditorMode).
- `PatternOrderList.tsx` is not rendered anywhere (no importer); the left `PatternOrderSidebar`
  is a one-column pattern list, so the position table is the view that can carry per-track state.
- Patterns keep their notes. Export unchanged: ProTrekkrExporter re-opens `protrekkrFileData`
  in the WASM and saves through Save_Ptk, so Chan_Active_State round-trips from the original bytes.
- Test: `src/lib/import/__tests__/protrekkrTrackStatePerPosition.test.ts` (devenirunpoulet.ptk has
  an `Off` cell and a track that is On at one position and Off at another). Passes; type-check rc=0.

## Open

- Read-only. A toggle needs: a `ptk_set_active(pos, track, on)` shim export (Grid + worklet builds),
  a worklet message so the playing replayer gets it, a store action that edits the bytes the
  exporter opens (or keeps an override list applied before `_ptk_save`), and an editable cell in
  SongOrderMatrix for position tables (today text only). Not done.
- Not checked in the browser (task said no tab/MCP). Owner check: LOCAL http://localhost:5174,
  load public/data/songs/protrekkr/devenirunpoulet.ptk; PASS = a TRACK STATE panel above the grid
  with one column per channel showing On/Off, highlighted row following playback.
