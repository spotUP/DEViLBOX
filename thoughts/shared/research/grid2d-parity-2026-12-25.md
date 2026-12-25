# Pattern grid: what the WebGL renderer reads and the 2D renderer does not

Date: 2026-12-25. Ledger row: GRID2D-CHANNEL-ROWS (`thoughts/spot/todos.md`).
Renderers: `src/engine/renderer/TrackerGLRenderer.ts` and `src/engine/renderer/TrackerCanvas2DRenderer.ts`.
Method: both files and `worker-types.ts` were read in full; nothing here was measured on a screen.

The 2D renderer runs in the workers when WebGL2 is missing or lost, and on the main thread on phones.
The arithmetic of rows and places is now in `src/engine/renderer/cellPlacement.ts`; both renderers use it.

## Gaps that showed wrong rows, notes or cursor (repaired)

| Field | What the 2D renderer did before |
|---|---|
| `playback.channelRows` | Ignored: all channels showed the shared row. On phones the caller did not send it either. |
| `playback` of WASM engines (phones, `PatternEditorCanvas.tsx`) | The position came from the replayer, not from the engine as on the worker path. |
| `channel.ownRows` | A column did not run through its own rows; padding rows were drawn. |
| `channel.rowTops` | Rows of unequal height stood on the shared rows. |
| `channel.rowLanes`, `textLanes`, `laneEffectCols` | All text was drawn in one column; rows without room were drawn. |
| `ui.showGhostPatterns` | The patterns before and after were missing. |
| `layout.effectCols` beyond the first | Only the first effect column was drawn (now all that fit the channel width). |
| `flag1` to `flag4`, `probability`, `ornament` | Not drawn. |
| `channel.collapsed` | A folded channel drew all its columns, and the caret. |
| `ui.useHex` for instruments and probability | Always hexadecimal. |
| `ui.blankEmpty` | Empty cells were always dots. |
| `channel.volumeHex` | A volume byte outside 10..50 was shown as a volume. |
| Effect numbers 0x30 to 0x33 (OPL) and 0x50 to 0x54 (Symphonie) | Shown as `?`. |
| `selection.startChannel`, `endChannel` | The whole row was marked. Reversed ranges were not marked. |
| Cursor row while playing | The caret stood on the cursor's row, not in the edit-row bar. |
| Horizontal place of the text | Left edge + 2, so the text did not match the header and the pointer hit test, which count from the centre. |
| `playback.smoothOffset` on phones | In the caller's row height, while phones draw taller rows. |
| `theme.rowNumber`, `ui.showBeatLabels` | Row numbers always had three digits. |

## Gaps closed in the second pass (row GRID2D-GAPS)

| Field | What the 2D renderer draws now |
|---|---|
| `cell.highlight`, `dragOver` | The accent tint of the cell, as wide as its text column. Phones now also send `dragOver`. |
| `ui.perChannelRowNumbers` | The shared row's number at the left of every channel (`rowLabel` in `cellText.ts`, shared with the gutter). |
| `ui.partTints` | Auto Dub part tints, the first row stronger. Phones refresh them when the song or the setting changes. |
| `patternEdges` of the patterns before and after | Drawn, fainter. |
| Gutter divider, channel lines, stripe in the channel's colour | At the same places as WebGL; none for a hidden channel. |
| Extra note columns | Each takes the colour of its own instrument; a note-off always has the effect colour. |
| Mix columns, tie flag | The WebGL colours. |

The read-only pattern views were blank on iPhone and iPad because `ReadOnlyPatternCanvas.tsx` returned before it made
a canvas there; the Canvas2D fallback is inside the worker, which never started. They now draw on the page
(`src/workers/readonlyPatternView.ts`, shared with the worker). An iPad that names itself a Mac was not recognised at
all and got the worker that hangs; `offscreenCanvasSupport.ts` decides for both views now. Found by reading; no device was used.

## Gaps left open

| Field | Effect |
|---|---|
| `ui.trackerVisualBg` | Decorative: the row backgrounds stay opaque. |
| `theme.rowBevel`, `theme.rowGrad`, `theme.lineNumberBg`, `theme.cursorText` | Decorative. |
| Glow and bold on the heard row | Decorative. |
| Rows past a pattern break | The 2D renderer also dims their numbers and text a little. |
