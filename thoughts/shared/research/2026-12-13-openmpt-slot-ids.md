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
