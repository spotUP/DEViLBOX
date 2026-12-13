---
date: 2026-12-13
topic: Vertical resize handle in every view with stacked editors; canvas text stretching during a drag
status: font fix committed (7f2d548145), not yet human-tested; inventory complete, no view left to wire outside the excluded GT Ultra files
---

# Resize in all views

## Font stretch during a drag (fixed, 7f2d548145)

Root cause: `PatternEditorCanvas` (the pattern grid and, through `SongOrderMatrix`, every order/position
matrix) draws in `tracker-render.worker.ts` on an OffscreenCanvas. Its ResizeObserver set the canvas's CSS
`width`/`height` at once, but the buffer only changed when the layout message reached the worker and the
worker's frame loop ran (one or more frames later). For those frames the browser scaled the old bitmap into
the new box, so text stretched for the whole drag.

Fix: the worker posts `{ type: 'drawn', w, h }` after it draws a frame at a new size; the main thread sets
the canvas box only then (`data-sized-by-worker` tells the ResizeObserver to keep its hands off). The
container is `overflow-hidden`, so while the worker catches up the grid is clipped or shows a thin
background band, never scaled. Residual risk (unverified, needs a live look): the worker's commit and the
main thread's handling of the message can land one frame apart, so at most a single-frame mismatch per
step remains, against the continuous one before.

Other canvases checked:
- Main-thread 2D path (iOS, `TrackerCanvas2DRenderer`): resizes the buffer in the same ResizeObserver
  callback, so no stretch (at worst one cleared frame).
- GT Ultra DAW arrangement / piano roll (`GTDAWView`): set buffer and CSS box together at draw time, so no
  stretch (excluded file anyway).
- `ReadOnlyPatternCanvas` (DJ decks): own worker, not inside any resizable split; not changed.

## Inventory: every vertical split between editors

Format views come from the `formatViews` map in `TrackerView.tsx` (12 entries) plus the default tracker
layout. Checked from that map and from every `<SongOrderMatrix` caller (handle shows when the caller passes
`height` + `onToggleCollapse`).

| View | Split | Handle |
|------|-------|--------|
| Default tracker (MOD/XM/IT/S3M, Future Composer, Fred, Music Assembler, ProTrekkr...) | `SongPositionTable` above pattern grid | yes (orderMatrixHeight) |
| Furnace | `FurnaceOrderEditor` above grid | yes |
| Hively / AHX | `HivelyPositionEditor` above grid | yes |
| TFMX | `TFMXTrackstepMatrix` (+ strip) above grid | yes |
| SunTronic | `SunTronicPositionEditor` above grid | yes |
| Klystrack | `KlysPositionEditor` above grid | yes |
| MusicLine | track table above patterns | yes |
| GoatTracker Ultra (tracker mode) | `GTOrderMatrix` above grid | yes |
| GoatTracker Ultra DAW | arrangement above piano roll; bottom panel below | yes (orderMatrixHeight, gtDawBottomPanelHeight) |
| GoatTracker Ultra Studio | pattern area above `GTTableEditor` (fixed `STUDIO_TABLE_SHARE` 0.45) | NO, follow-up (file excluded while another agent works in `GTUltraView.tsx`) |
| SID Factory II, CheeseCutter | matrix beside grid (horizontal) | n/a |
| JamCracker, MaxTrax, Sc68 | single editor, no vertical split | n/a |
| Tracker view modes matrix / grid / piano roll | one editor each, nothing stacked | n/a |
| Instrument list | right side panel (horizontal) | n/a |
| Toolbar, instrument knobs, scopes, editor controls, pattern bottom bar, chop strip | content-sized bars | n/a |
| Dub Deck strip (below grid) | content height with a glide animation, capped at 75cqh | NO, owner decision: a drag height would override the content-height glide |
| DJ / Drumpad / VJ main views | not editor stacks (DJ has its own layout-fit system) | n/a |
| `StudioCanvasView`, `SequenceMatrixEditor` | not imported anywhere (dead code) | n/a |

## Remaining

1. GT Ultra Studio split: replace `STUDIO_TABLE_SHARE` with a persisted `gtStudioTableHeight` in useUIStore,
   `VerticalResizeHandle growsUpward` above `GTTableEditor`, clamp via `clampPanelHeight` in
   `orderMatrixHeight.ts`. Blocked until the other agent leaves `GTUltraView.tsx`.
2. Dub Deck: decide whether a user height should replace the content-height glide.
