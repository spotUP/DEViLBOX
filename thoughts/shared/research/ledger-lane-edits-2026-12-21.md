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

## SynTracker knob edits are heard late (SYNTRACKER-EDIT-DELAY), open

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

Possible fix for 1: send the first edit at once, then at a steady rate, then the last. Late in a song this is not enough,
because a newer module replaces one that is still catching up. Part 2 needs a direct write of the instrument record into
the playing module, or a saved player state to start from. Neither was examined.
