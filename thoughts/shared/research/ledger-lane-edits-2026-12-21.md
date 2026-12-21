---
date: 2026-12-21
topic: Instrument edits that are silent, lost or late (Modular synth, Amiga synth editors, SynTracker)
tags: [modular-synth, instrument-editor, realtime-dispatch, syntracker, nuade]
status: partial
---

# Instrument edits that are silent, lost or late

## Modular synth patch edits were silent (MODULARSYNTH-EDITS-SILENT)

Invariant: an edit in the store must reach the engine that plays the instrument. `updateInstrumentRealtime` had no route
for `modularSynth`. Confirmed by tests before the fix.

Fix level: the engine. `ModularSynth.applyConfig(patch)` compares the new patch with the playing one:

- a parameter change goes to the shared modules and to every voice, without a rebuild;
- a change of modules or wiring re-wires;
- a change of voice count rebuilds the voices;
- a change of the view only does nothing.

A store-only fix (rebuild on each edit) was rejected: it cuts the sound at every knob step and on view moves.

State: in the checkout, not committed. The pre-commit hook runs `realtimeDispatchParity.test.ts`, whose AProSysSynth case
fails independently of this change (ledger row APROSYS-PARITY-PROBE). Not yet listened to in the browser.

## Two quick edits lost the first (AMIGA-SYNTH-QUICK-EDITS)

Invariant: an edit builds on the previous edit, not on the last render. `updateAmigaSynth` merged into the rendered
instrument. `mergeLatest` in `SynthTypeDispatcher.tsx` now keeps the latest instrument in a ref, resynced on render, so
undo and selecting another instrument still work. Commit d6bbcc3441. The test covers 18 formats, and all 18 fail with the
old merge.

## SynTracker knob edits are heard late (SYNTRACKER-EDIT-DELAY), fixed, not heard in the browser

Not the merge above. Two delays add up. Measured in Node with `autumn melodies.synmod`, by temporary tests that are deleted:

| Step | Measured |
|---|---|
| One edit until `swapModule` is called | 310 to 313 ms: 300 ms debounce, about 10 ms export and parse |
| 40 edits, 50 ms apart | one send, 312 ms after the last edit |
| Worklet catch-up, edit at 10 s | 43 ms of audio |
| Worklet catch-up, edit at 60 s | 267 ms of audio |
| Worklet catch-up, edit at 180 s | 803 ms of audio |

1. `debouncedWasmEngineReexport` in `useTrackerStore.ts` restarts its timer at every edit, so nothing is sent while the
   knob turns.
2. `Nuade.worklet.js` renders the edited module silently up to the playing position, with a budget of 0.75 ms per audio
   quantum. The time grows with the position in the song and depends on the computer.

Not measured: the browser, and the UADE route.

Fix for 1 (265114f077): the first edit is sent at once, then one export per 300 ms while edits keep coming, then the last.

Fix for 2 (18eb589e15). The violated invariant: every edit sent, or a newer one, reaches the output within a bounded time,
also while more edits arrive, and always from a state the real player reached by playing. A new module replaced the one
still catching up, so sends closer together than the catch-up never took over. Now the running catch-up finishes and the
newest module sent meanwhile follows it. An edit waits for at most one other catch-up, so the longest delay is about twice
the times in the table. `nuadeSteadyEditsReachTheOutput.test.ts` sends 15 modules one minute into the song, three per
catch-up: none took over while sending before the fix; the final output equals a single swap of the last module.

Judged and not done: saving the replayer state at intervals and catching up from there. The saved state belongs to the
unedited module, and an edited record may already have changed voices, counters or samples before that point, so the state
is not one the real player would reach. It would also need C changes (`nuade_arena.c` holds one playing and one next song).

Other engines on the same send path, by reading: Sonix and Hippel/CoSo (TFMX worklet) do the whole catch-up inside one
message. They cannot starve, but they may drop audio late in a song (ledger row SWAP-CATCH-UP-BLOCKS-AUDIO). 8 Voices
replaces the bytes in place. AProSys plays on nuade and gets this fix.
