---
date: 2026-12-17
topic: MusicLine channel 7 stepped scroll + matrix/FT2 position mismatch
status: bug 1 fixed (unverified in browser), bug 2 root cause open
---

# MusicLine channel 7 stepping (MUSICLINE-CH7-STEP)

Owner's song could not be read: the DEViLBOX MCP failed to connect and no dev server was running
(ports 4003, 3011, 5174 not listening). No song-specific measurement was made.

## Bug 1: channel columns scroll in whole-row steps

Root cause (shared canvas layer, not MusicLine-specific data):

- `MusicLineView` gives every channel its own `PatternEditorCanvas` in format mode with
  `formatCurrentRow = perChannelRows[ch]`, an integer row from the worklet (`ml_get_channel_row`).
- MusicLine deliberately does not drive `FormatPlaybackState` (comment in `useMusicLineFormatData.ts`).
- `resolveFormatViewRow` (`src/lib/tracker/playbackNavigation.ts:82`) sets `rideClock` only when the
  FormatPlaybackState clock plays. For MusicLine it is false, so the format loop in
  `PatternEditorCanvas.tsx` (main worker loop, around line 2840) posted `smoothOffset = 0` and the
  whole-number host row every frame. Every MusicLine column stepped one row at a time with smooth scrolling on.
  Slow channels (long speed per row, such as channel 7 in the owner's song) make it most visible.

Fix: `hostRowClockRef = createRowProgressClock()` in `PatternEditorCanvas`. When the view follows playback,
the rows are pattern rows (not positions), no scratch is active and the FormatPlaybackState clock is not
ridden, the canvas measures its own row length from +1 row steps and derives `rowProgress` and
`smoothOffset`. Each channel canvas has its own clock, so each column glides at its own rate.
Clock-driven formats (Hively, Klystrack, JamCracker, GTUltra, UADE, SF2, TFMX) are unchanged: the new
branch is the `else` of the `rideClock` branch.

Not covered: the WebGL-unsupported fallback loop (around line 2494) treats a non-clock format as
not playing, so it still steps. Only reached without WebGL2.

Not done: headless before/after test on the real song (budget ran out). Owner test needed.

## Bug 2: matrix and FT2 toolbar show different positions

Facts:

- Both read `useWasmPositionStore.songPos`, which is channel 0's `m_TunePos` (`ml_get_position`).
- `m_TunePos` points at the current track entry (it advances only at part end, `channel.cpp` ~150-176),
  so no off-by-one between "playing" and "next".
- Toolbar clamps to `patternOrder.length - 1` (`FT2Toolbar.tsx:452`); `patternOrder` is channel 0's track
  table (`MusicLineParser.ts` `songPositions = mappedTrackTables[0]`).
- Matrix clamps to `maxPositions - 1`, the longest channel table (`MusicLineTrackTableEditor.tsx` ~155).

The clamps only differ when channel 0's `m_TunePos` is past its own table end, so they do not explain a
general mismatch. Open hypotheses (unverified):

1. Each MusicLine channel has its own position (`channelPositions`); the owner may be reading channel 7's
   highlighted entry in the matrix while the toolbar shows channel 0's position. If so, "current song
   position" has no single value in MusicLine, and the toolbar should say which channel it reports.
2. Channel 0 hits a jump/wait/end command and its `m_TunePos` leaves its table, so the two clamps diverge.

Next step: with the owner's song loaded, read `useWasmPositionStore.getState()` (`songPos`,
`channelPositions`) read-only while the mismatch is visible, and compare with both displays.
