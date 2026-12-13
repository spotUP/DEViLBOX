---
date: 2026-12-13
topic: Vertical drag-resize between the order matrix and the pattern editor
status: implemented, not yet human-tested
---

# Editor vertical resize

## What changed

- One shared handle: `src/components/ui/VerticalResizeHandle.tsx` (role="separator", pointer-capture drag, double-click resets, ArrowUp/ArrowDown nudge 16 px).
- One persisted height: `useUIStore.orderMatrixHeight` (key `devilbox-ui-settings`, additive field, no version bump; bad values clamp to 200 in `merge`).
- Clamp rules: `src/lib/tracker/orderMatrixHeight.ts` (default 200 px, min 60 px, max = editor column height minus 160 px so the pattern editor keeps room, absolute max 1200 px).
- The handle lives in `SongOrderMatrix` (the shared matrix every view uses), under the Collapse bar, only while expanded. The pattern grid follows through its existing ResizeObserver.

## Views with a handle

Every view that stacks the shared matrix above the pattern editor and passes `onToggleCollapse`:
Furnace, Hively/AHX, TFMX, SunTronic, Klystrack, GoatTracker Ultra (was a 1:2 flex split, now fixed height), MusicLine (track table), and every view using `SongPositionTable` (standard tracker position table, Future Composer, Fred, Music Assembler, ProTrekkr TRACK STATE).

One height is shared by all views (same as the shared collapse flag).

GoatTracker Ultra DAW mode (`GTDAWView`): the arrangement timeline above the piano roll was a fixed 180 px; it now uses the same `orderMatrixHeight` with a handle under it (clamp measured from the arrangement + piano-roll column, so the bottom panel and toolbar are not counted). The arrangement shrinks (min 60 px) before the piano roll drops under 160 px when a taller height was stored by another view. Both canvases now redraw on a ResizeObserver tick (before, they redrew only on data changes, so a window resize also left them stale).

## Views without a handle, and why

- CheeseCutter (`CCOrderMatrix`), SID Factory II (`SF2OrderMatrix`): matrix sits beside the grid, not above; no vertical split to resize.
- TrackerView pattern-order sidebar: horizontal, left side.
- Dub deck strip: own collapse and container-query cap.
- Toolbar, instrument knob panel, scopes, editor controls, pattern bottom bar, chop strip: content-sized bars, nothing to trade space with.
- CheeseCutter, SID Factory II: re-checked 2026-12-13. Only toolbar + side-by-side matrix/grid; no table or instrument panel stacked above/below the grid. Not applicable (horizontal resize out of scope).
- JamCracker: toolbar + pattern editor only, no matrix. Not applicable.
- MaxTrax: toolbar + grid with a right-side controls panel (`w-56`). Not applicable.
- Sc68: `Sc68Visualizer` is a header + scope canvas, no editor. Not applicable.
- GoatTracker Ultra DAW bottom panel (fixed 220 px, mixer/steps/presets/scope tabs): stacked below, still fixed. Would need its own height setting; left open.
- `SequenceMatrixEditor` (shared/) still has `MATRIX_HEIGHT = 200` but nothing imports the component: dead code, no view affected.
- Popped-out windows: no `[data-tracker-editor]` ancestor, so only the 1200 px max applies.

## Owner test (LOCAL)

URL: http://localhost:5174/?quiet (after `npm run dev`).

1. Load a module with a matrix: a Hively/AHX, Furnace, GoatTracker, MusicLine, or a ProTrekkr / Future Composer song.
2. Find the thin bar directly under the matrix (below its Collapse button). Hover: it lights up, cursor becomes a row-resize arrow.
3. Drag it down and up. PASS: the matrix grows/shrinks live and the pattern grid below fills the rest, no blank band, no overlap. The matrix stops at 60 px and the pattern editor never gets squeezed below about 160 px.
4. Double-click the bar. PASS: height snaps back to 200 px.
5. Drag to a new height, reload the page. PASS: the height is kept. Switch to another format view: same height there.
6. Click the bar, press ArrowUp/ArrowDown. PASS: it moves 16 px per press.
7. Collapse the matrix. PASS: the bar disappears; expand brings it back at the stored height.
