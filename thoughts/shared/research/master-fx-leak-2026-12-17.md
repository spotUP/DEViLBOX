# Master FX leak at play start and on switch (2026-12-17)

Owner report: "when i play a song it first plays at high volume for a bit before
the master fx kick in, master effects leak audio when switched to."

## Root cause

`rebuildMasterEffects` (src/engine/tone/MasterEffectsChain.ts) creates fresh
effect nodes, then swaps them in at once. About 80 WASM effects (Maximizer,
Clipper, Exciter, EQ8Band, GEQ31, ...) start on a passthrough path and switch to
the worklet only when it posts 'ready' (`isWasmReady`). `createEffect` does not
await that. So after every full rebuild the master chain passes dry, unprocessed
audio for about 100 ms.

Why it shows "since some days": Auto FX (2026-12-10) aims master effects at
channels. With any channel-targeted effect, `rebuildForNewEngine`
(ChannelRoutedEffects.ts) runs a full global-chain rebuild at every play start,
and preset switches rebuild too. So the burst now hits every play and switch.
Not bisected; the passthrough design itself is older.

## Measurement (live tab, masterChannel muted, 220 Hz tone into masterEffectsInput, RMS at blepInput)

- Before fix: steady 0.17 RMS; after the swap 0.57-0.64 RMS for ~100 ms (3.5x, about +11 dB), then back to 0.16.
- After fix: not measured live. HMR swapped in a fresh engine module with an empty chain, and the tab held an unsaved project, so no reload. Unit test proves the ordering.

## Fix

`waitForEffectsReady` in MasterEffectsChain.ts: before the final version check,
wait until every new node's ready flag (`isWasmReady`, `isReady`, `_wasmReady`)
is true, the rebuild is superseded, or 2 s pass. The old chain keeps playing
until then. Nodes without a flag (Tone.js effects) count as ready.

Regression test: src/engine/tone/__tests__/masterFxRebuildWaitsForWorklets.test.ts
(fails on the old code: ready flags at swap `[false, false]`).

## Not covered

- Channel-slot effects for engines other than libopenmpt still arrive 50 ms+
  after play start (only LibopenmptEngine awaits settleChannelIsolationBeforeRender).
- Full rebuild on every play start (rebuildForNewEngine) is still wasteful; the
  global chain could be kept when only slots change.
