---
date: 2026-12-13
topic: ProTrekkr live edit and panning carrier
ledger: 1302, 1305
---

# ProTrekkr live edit and panning

## Live edit (1302)

- Route: `liveEditRoute` returns `protrekkr-module` for descriptor key `ProTrekkr`
  (src/engine/replayer/liveCellEdits.ts). The case imports src/engine/protrekkr/protrekkrLiveEdits.ts.
- protrekkrLiveEdits opens the loaded file (`song.protrekkrFileData`) in the grid wasm, encodes each edited
  cell against the file's bytes with `protrekkrCellBytes` (shared with the exporter), and sends the 42 bytes
  through `ProTrekkrEngine.setCell` -> worklet `setCell` -> `_ptk_set_cell`. The shim keeps the edit across the
  restart at song end; `ptk_open` clears it. A cell edited back to the file's bytes is still sent (the replayer
  may hold an earlier edit).
- Edits made while stopped are already heard on the next Play through `editedModuleForPlay` (export + reload).
- No wasm rebuild needed: both ProTrekkr.js and ProTrekkrGrid.js already export `_ptk_set_cell`.
- Not measured here: audio of a live edit in the browser (the brief forbade the tab/MCP). The unit test proves
  the route sends the right bytes; the existing restart test proves the shim keeps them.

## Panning (1305)

- Parser: `cell.pan` = byte 33 when <= 128, on every cell. The volume column still shows Cx only where no volume
  is set (unchanged display).
- Exporter: pan written first from `cell.pan`, then the volume column, both diffed against the file's bytes.
  Clearing a shown Cx clears the panning; clearing a set volume keeps the hidden panning (a reload then shows
  that panning as Cx). Comment marked `shortcut:` in ProTrekkrExporter.ts.
- Pan column: none renders for ANY format. The WebGL grid (TrackerGLRenderer, worker-types CellSnapshot) has no
  pan field; `columnVisibility.pan` is read only by AutomationColumns.tsx, which nothing imports. `cell.pan` is
  otherwise only a hidden carrier (SunTronicV13, HippelCoSo, SymphoniePro). A real pan column is a shared
  renderer + cursor + input feature: owner decision, not done.

## Tests

src/lib/export/__tests__/protrekkrExportRoundTrip.test.ts: pan read + round trip on primitive.ptk, edited pan
reads back, route test (setCell args: pattern, row, track, 42 bytes with edited note/instrument, rest = file).
Before the change: parser set no `pan` (hidden-pan count 0 fails), and no `protrekkr-module` route existed.
