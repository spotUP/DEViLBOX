---
date: 2026-12-22
topic: GF-8 clip launcher, replaces live mode
status: built (see "Left")
ledger: thoughts/spot/todos.md row GF-8
---
# Clip launcher (GF-8)

Owner decision (2026-12-19, reconfirmed 2026-12-20 "as drawn"): a clip is one channel of an existing pattern;
stutter, roll, fade and kill move from live mode into the launcher. Picture: `src/components/drafts/ClipLauncherDraft.tsx`.

## What live mode was (found by import and by registry, 2026-12-22)

| Piece | Where | What it did |
|---|---|---|
| Store | `src/stores/useLiveModeStore.ts`, exported from `stores/index.ts`, listed in `stores/__tests__/all-stores-import.test.ts` | `isLiveMode`, `pendingPatternIndex`, `queueMode`, `channelQueues` |
| Badge | `src/components/tracker/LiveModeIndicator.tsx` | imported by nothing (dead) |
| Shortcuts | `src/App.tsx` global keydown: `L` toggles, `1`-`9` queue a pattern | not in the keyboard command registry (`engine/keyboard/commands`), not in `globalKeys.ts` |
| Channel menu | `useChannelMenuItems.tsx` live branch (trigger, stutter, roll, filter sweep, fade, kill), red menu button in `ChannelContextMenu.tsx` | `queueChannelAction` |
| Pattern menu | `PatternContextMenu.tsx` "Queue Pattern" | `queuePattern` |
| Style | `.ft2-queue-indicator` in `index.css` | used by nothing |

Finding: nothing ever read the queues. `popChannelAction`, `pendingPatternIndex` (outside the menu label) and
`channelQueues` had no reader in the engine, so a queued pattern never started and stutter, roll, sweep and fade did
nothing; only Kill worked, because its menu item also toggled the channel mute. No MCP tool, no menu bar entry, no
persisted setting and no song field named live mode (the store had no persist layer). "Live" in `EditorHeader`
(`instrument.isLive`, zero-latency jamming) and in the VU meter code is something else and stays.

## How the replayer picks the pattern per channel

`TrackerReplayer.processTick` -> on tick 0 `processRowForSynths(time)`: reads `useTrackerStore.patterns[songPositions[songPos]]`
and, per channel, `rows[pattPos]`, then voices the cell (`processHybridRow`). This path runs only when the TS scheduler
voices the notes (`_suppressNotes` false). The launcher hooks in exactly there: `stepLauncher()` (store) returns, per
channel, the clip's cell, `null` (silent) or `undefined` (the song's own cell). The clip cell is the pattern's own row
object from the tracker store (no copy of the pattern), without the commands that move the song (Bxx, Dxx, Fxx, E6x, EEx).
No new playback code: the scheduler voices a clip cell as it voices a song cell.

## Which songs can do it

Only songs the row scheduler voices channel by channel: projects made of DEViLBOX instruments. A song played by a
whole-song engine (libopenmpt for MOD/XM/IT/S3M, every WASM replayer, Furnace and Hively natives, MusicLine's track
tables) plays all channels from one pattern inside the engine; the launcher refuses with the reason
(`launcherRefusal`, shown as a notice in the view and as a warning on every launch). The test is on the song's engine
data (`heldModuleBytes(formatStore)`, `libopenmptFileData`, `furnaceNative`, `hivelyNative`, `channelTrackTables`),
not on `songCapabilities`: that table knows the format's editor features, not which engine plays the song.

## Built

- `src/lib/launcher/clipLauncher.ts`: scenes, columns, quantise (`bar`, `beat`, `clip`, `now`), loop length, column
  actions, `fitScenes`, `launcherRefusal`. 16 rows = 1 bar, 4 rows = 1 beat.
- `src/stores/useClipLauncherStore.ts`: state, actions, `stepLauncher()`. Scenes are `null` until edited (one scene per
  pattern, every channel's clip from that pattern).
- `src/components/launcher/ClipLauncherView.tsx`: main view `launcher` (`uiViews.MAIN_VIEWS`, `viewOptions.VIEW_OPTIONS`,
  so the top bar and the phone menu list it with no edit of their own).
- Launch while the song plays: the column leaves the song and plays its clip; other channels keep the song. Launch from
  a standing transport: the launcher starts it, channels with no clip stay silent, and the last stop stops it.
- Stop or pause clears every launch, so the next Play is the song's own order. Leaving the view changes nothing.
- Saved with the song: `launcherScenes` in `SavedSongFields` (additive, absent when never edited), read in `applySong`.
- Keys in the view: 1-9 start a scene, 0 stops all.
- Old settings: a persisted `activeView: 'live'` or `isLiveMode: true` opens the launcher (`useUIStore` merge).

## Left

See the ledger row.
