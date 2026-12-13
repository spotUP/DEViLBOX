---
date: 2026-12-13
topic: ProTrekkr per-position track state editable (TRACK STATE toggle)
ledger: 1320
status: done (unit-tested; not checked in the browser)
---

# ProTrekkr track state toggle

## What was done

- Shim `protrekkr-wasm/ptk_shim.cpp`: `ptk_set_active(pos, track, on)` writes `Chan_Active_State` and keeps the
  edit in `g_active_edits`, re-applied by `open_file` (restart, song end) like `g_edits`; `ptk_open` clears it.
  Save_Ptk already writes Chan_Active_State (files.cpp:1460), so the save carries it. Both ProTrekkr.wasm and
  ProTrekkrGrid.wasm rebuilt (one cmake build, both targets, emcmake Release; build tree in scratchpad, deleted).
- Live: `ProTrekkrEngine.setActive` -> worklet `setActive` -> `_ptk_set_active`.
- Source of truth: the format store's `positionTable` (On/Off text). `toggleProTrekkrTrackState(pos, track)` in
  `src/engine/protrekkr/protrekkrLiveEdits.ts` flips the store cell and sends setActive.
- Export: `liveTrackerSong` now carries `positionTable`; `protrekkrTrackStateEdits` (ProTrekkrExporter) diffs the
  table against the opened file and `buildProTrekkrFile` applies them with `_ptk_set_active` before `_ptk_save`.
- Play while stopped: `editedModuleForPlay` treats a ProTrekkr table that differs from the file as an edit, so the
  exported song (with the state) is what loads.
- UI: `PatternEditorCanvas.onFormatRowClick` now also passes the channel; `SongOrderMatrix.onPositionClick`
  forwards it; `SongPositionTable` passes the toggle only when `protrekkrFileData` is set. Other formats keep
  read-only tables (no handler). No new component, no colours.

## Tests

`src/lib/import/__tests__/protrekkrTrackStatePerPosition.test.ts`: toggle -> store flipped, engine.setActive called
with (pos, track, on) (route), export -> reload -> only that cell changed; ptk_set_active survives ptk_restart.
With protrekkrExportRoundTrip.test.ts: 11/11 pass. `npm run type-check` rc=0.

## Open / not checked

- Browser not used (brief). Owner check: LOCAL http://localhost:5174, load
  public/data/songs/protrekkr/devenirunpoulet.ptk, press a cell in TRACK STATE: PASS = On/Off flips, the track goes
  silent/audible at that position while playing, and an export reloads with the flip.
- Undo does not cover the toggle (store edit outside the history).
- Session restore: the toggle lives in the store's positionTable; whether it survives a page reload depends on
  whether the session saver persists positionTable (not checked).
