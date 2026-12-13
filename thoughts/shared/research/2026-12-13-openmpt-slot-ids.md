---
date: 2026-12-13
topic: OpenMPT edit bridge reshaped the previous song's module for a foreign song (ledger row 1191)
status: fixed
---

# OPENMPT-BRIDGE-SLOT-IDS

## Reproduced: yes (headless, real soundlib wasm)

Test `src/engine/libopenmpt/__tests__/foreignSongKeepsOwnModule.test.ts`:
song A `public/data/songs/mod/a sleep so deep.mod` imported (bridge active, cell edit), song B
`public/data/songs/xm/flo boarding - level 1.xm` parsed beside it (as a restored session holds it),
then the store's structure sync for B. Before the fix `syncSongStructure(B)` returned `true`:
A's module took B's channel count, pattern lengths and order list, A's cells kept in slots
whose id matched (stale only for resized/new slots).

## Violated invariant

The bridge may shape/write only the module of the song the store holds. Its song identity check in
`syncSongStructure` was "the song shares a pattern id with `_slotIds`", but pattern ids are not song
identity: every OpenMPT import names patterns `pat-0, pat-1, ...` (OpenMPTConverter), and so do Klys,
SIDWizard and CheeseCutter. Any two songs collide.

## Why it was reachable

- `withSongLoad` -> `unloadSong` never released the bridge; `TrackerReplayer.loadSong` releases it
  only at the next play.
- `applySong` calls `tracker.loadPatterns` (store subscriber -> `syncSongStructure`) before
  `adoptStoredLibopenmptModule` re-adopts the new bytes, with many awaits between. For every
  non-import source (session restore, project, revision, tab, sync) the bridge still held song A.
- B a libopenmpt song: A's module reshaped, then replaced by the adopt (transient, but a save/export
  or play in the window read it). B a non-libopenmpt song with `pat-N` ids: adopt returns false, the
  bridge stayed active on A's reshaped module, `_slotIds` = B's ids, and B's cell edits were written
  into it until the next play.
- Import path was fine: parseWithOpenMPT / adoptOpenMPTModule mark the new song before applySong.

## Fix (root cause, one place per entry)

`releaseUnlessOwns(data)` in OpenMPTEditBridge (`if (!ownsSongData(data)) reset()`), called by
`applySong` before the patterns reach the store (with `song.engine.libopenmptFileData`), and by
`TrackerReplayer.loadSong` (replaces its inline copy). An import whose parse adopted the song owns
its buffer (songBranches passes the parsed song as `engine`), so it keeps the bridge; every other
song arrives with no bridge until adopted. `_slotIds` readers (shapeModule stale check,
syncSongStructure guard, buildModule, createModuleForSong save/restore, markLoaded, reset) unchanged:
the slot ids are now always the held song's, since every song change passes reset or markLoaded.

## Open gaps

- `syncSongStructure`'s id guard stays as a backstop; it is still not a song identity check.
- Browser confirmation not done (agent told not to touch the tab).

## Follow-up 2026-12-13: callers review (bridgecallers agent)

### (1) nativeExportRouter `openMpt` entry

Guarded by `bridge.ownsSongData(source) && getFormat() === format`, where `source` is the exported song's
`libopenmptFileData` or the format store's. Ownership is buffer identity (`_owned` WeakSet), not pattern ids, so the
sync + serialize only run when the bridge holds the very bytes the store's song names. After new_song / a tab /
a non-import load the format store's buffer is the new song's (applyEditorMode) or null, and applySong released the
bridge unless it owned that buffer: export falls to `exportWithOpenMPT` from the stores. A built module (fresh song,
createModuleForSong) lives only on the replayer's song, never in the format store, so export never serializes it.
Safe; no change.

### (2) Whole-song replacements outside applySong

`tracker.loadPatterns` call sites (grep of every `loadPatterns` reference incl. destructured, then each read):
7 store calls outside applySong's own (useExportDialog only passes the action through; SequencerEngine.loadPatterns
is another class). Count checked twice: once from the reference grep, once from the store interface member
(`useTrackerStore.ts:774`) reached only via getState()/selector/destructure, all in that list.

| Caller | What it replaces | Why safe |
|---|---|---|
| TFMXView subsong change | same TFMX file, other subsong | same song; TFMX plays natively, no libopenmpt bytes in the format store |
| subsongSwitch `furnace` | same .fur, other subsong | furnaceNative: no built module, bridge released at applySong |
| UnifiedFileLoader DB303 append | appends to the current song | same song, structural edit the bridge should follow |
| songBranches TD-3 append (non-replace) | appends, or replaces a blank song's patterns | same song; a built module declines the id-less sync and is rebuilt at the next play (loadSong release), never exported |
| UADEChipRAMPatternReader | UADE song's own grid | UADE song: no libopenmpt bytes, bridge released at applySong |
| UADEEngine deferred capture | UADE song's own grid | same |
| applySong | every opener | releaseUnlessOwns (749f12f2a0) |

Other paths: useTrackerStore.reset (FT2 toolbar Clear Song/Reset) clears format store libopenmptFileData, so export
and the next play (loadSong release) drop the bridge; its fresh pattern id shares nothing so the sync declines.
new_song / startNewSong / tabs (addTab, setActiveTab, closeTab) / project / revision / share / collaboration
(SongSyncLayer) / subsong reopen / switchFormatEngine all go through openSong / openSavedSong -> applySong.
History undo restores per-pattern edits of the same song, never a song replace. Other `useTrackerStore.setState`
writers are in-song edits.

### Gap found and fixed

`releaseUnlessOwns` called `reset()`, which is a no-op while `_foreignLoads > 0` (a DJ deck parse in
`isolateForeignLoad`). A tracker song load beside a deck parse kept song A's module active; B's patterns then
reached the store and the structure sync reshaped A (row 1191 again). Fix: `releaseUnlessOwns` clears the state
directly (`clearState`, the old `reset` body); `reset()` keeps the guard for the deck parse's own calls. The deck's
finally then sees `_loaded` false and does not restore A. Regression: second case in
`foreignSongKeepsOwnModule.test.ts` (fails before, passes after).

### Still open

- syncSongStructure's id guard is still not song identity (backstop only).
- Browser confirmation not done.
