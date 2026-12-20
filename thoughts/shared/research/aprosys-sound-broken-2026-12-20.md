---
date: 2026-12-20
topic: Why AProSys songs and keys sounded broken after 4f825161c7 and 1367a641b8
tags: [aprosys, uade, hybrid-playback, keyboard-voice, regression]
status: fixed in 9dfe77253b, owner retest pending
---

# AProSys songs sounded broken

## Cause (songs)

Hybrid playback (`TrackerReplayer.fireHybridNotesForRow`) plays the instruments the user swapped for another synth on
top of the song's own player. `isReplacedInstrument` decides which ones those are. `AProSysSynth`, the keyboard voice
the importer gives to generated instruments, was not excluded.

This had no effect until 4f825161c7. Before that commit no row of an AProSys song on UADE reached hybrid playback.
The commit made the rows follow the player's tick count, so every row fired its `AProSysSynth` notes a second time on
the one-voice nuade keyboard player, while UADE played the same notes.

Measured offline, first 15 s, raw engine levels (left channel, not the app's final gains):

| Song | Notes fired twice | Extra sound against the UADE level | After the fix |
|---|---|---|---|
| cliffs | 112 of 112 | 222.6 % | 0, 0.0 % |
| cmolviolin | 164 of 164 | 209.6 % | 0, 0.0 % |
| mercenary | 4 of 203 | 275.3 % | 0, 0.0 % |

Grid count over the folder (counted per file name): 27 of 28 songs had doubled notes, 24 of them on every note.
slowevolution had none, mercenary and tune0 few. In those three the doubling explains little of a "broken" verdict.

The automatic master effects were off in all these measurements, so the songs were broken without them.

## Fix

9dfe77253b. `AProSysSynth` and the whole-song engine voices never count as replaced. The Medley, SynTracker, LME,
GlueMon and SunTronic voices do not count as replaced when the song has its own Amiga module. Medley, GlueMon and LME
had the same live fault. For SynTracker, SunTronic and Ron Klaren it was not checked that rows reach hybrid playback.

Known limit: the module's format is not compared, so one of those five voices added by hand to an Amiga song of
another format is silent in its patterns.

Test: `src/engine/__tests__/songInstrumentsSoundOnce.test.ts` (in `test:ci`). Without the fix 8 of its run's 9 cases
failed; with it all pass.

## Keys

No defect found in a key played while the song is stopped:

- Nuade.wasm of 36cea91179 against the current one: 642 keys (30 files, every instrument, three octaves), 0.75 s held
  plus 0.25 s release, left channel: 0 differ.
- Writing unedited instruments into the module (`writeAProSysInstruments`): 0 of 30 files altered.
- The 15 plain-sample instruments moved from the Sampler to the nuade voice in 1367a641b8: the nuade key at C-2 matches
  the sample played at 8287 Hz, which is the Sampler's rate for that key (correlation 0.99 to 1.00).
- Silent on a key at C-2 in both builds: actionfiltersound 5, effects 3, 4 and 5, thenewworld 6. Not a regression;
  whether the song ever sounds them was not checked.

While a song played, its doubled notes used the same single key voice and cut the owner's keys. That follows from the
code and is removed by the same fix, but it was not reproduced as a key test. The cause of the key complaint is
therefore likely, not proven.

## Other leads

- Auto FX was on from the saved setting `devilbox-auto-fx`, in every format. It makes the sound worse but is not the
  cause. The main session owns that change.
- The engine starts, stops and starts again at load (cmolviolin: 260937, 260989, 261084 ms). Cause not found.
- `public/uade` did not change between the commits. No chip-RAM write was logged at load.
- Not checked: whether channels routed through isolation slots are heard twice; any of this by ear or in the live tab.
