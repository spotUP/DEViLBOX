---
date: 2026-11-28
topic: djDeckAtNeutralIsFlat "through the mixer" fails with "DJMixerEngine is not a constructor"
status: fixed (test layer), uncommitted
---

# DJMIXER-CTOR-TEST

## Symptom
`src/engine/dj/__tests__/djDeckAtNeutralIsFlat.test.ts`, case "through the mixer", threw
`TypeError: DJMixerEngine is not a constructor`. It blocked the pre-commit hook for the cue-sync and
crossfader commits.

## Root cause
- Violated invariant: a dynamic `import()` must resolve to a fully evaluated module.
- `src/midi/performance/parameterRouter.ts:25` runs a fire-and-forget
  `Promise.all([import(DJEngine), import(DJActions)])` at load time (deliberate on-demand DJ load, commit b6007cd4a3).
- The test imported DeckEngine first. The deck graph reaches parameterRouter, so DJEngine -> DJMixerEngine ->
  InstrumentFactory (slow) starts evaluating in the background.
- Cycle: DJMixerEngine -> InstrumentFactory -> SunVoxModularSynth -> useInstrumentStore -> TrackerReplayer -> ...
  -> parameterRouter -(dynamic)-> DJEngine -> DJMixerEngine.
- The test's own `import('../DJMixerEngine')` then hit the vite 7.3.2 module runner circular shortcut
  (`node_modules/vite/dist/node/module-runner.js:1045`, `cachedRequest`): `callstack.includes(id) ||
  isCircularModule(mod) || isCircularImport(importers, id)` with `mod.exports` set returns the half-evaluated
  exports. The key `DJMixerEngine` existed with value undefined; about 5 s later it became the class.
- Not a vi.mock problem (the test mocks only ToneEngine).
- Production is not affected: browser ESM makes a dynamic import wait for an in-flight module.

## Fix
Test layer only. `throughDeck` imports DJMixerEngine before DeckEngine
(`djDeckAtNeutralIsFlat.test.ts:32-37`, comment gives the why). Assertions unchanged; the case renders for real.
Not changed: parameterRouter.ts (deliberate preload; other uncommitted work in it), DJMixerEngine.ts,
DJCueEngine.ts, DJEngine.ts, DJAutoDJ.ts, the 4 staged foreign files.

## Proof
`nice -n 19 npx vitest run ... --maxWorkers=2`: 4 files, 9 tests passed, rc 0. Line:
"through the mixer (crossfader on the deck, master 1) the song still reaches the output at unity 871ms".
Log: /private/tmp/claude-501/-Users-spot-Code-DEViLBOX/035f09cf-b4c9-4f4e-be95-600c81d39165/scratchpad/t4.log (scratchpad).
Stderr "[DeckKeyLock] Stretcher init failed... addModule" is the known bypass-wire fallback.

## Tried and reverted
Static cycle break DeckEngine <-> DJEngine (drop DeckEngine imports of DJAutoSync.ts:19, DJQuantizedFX.ts:20,
djScratch.ts:37; new leaves djBeatSnap.ts, djScratchGuard.ts). Same failure: DJEngine is reached through the
parameterRouter dynamic import, not the static edge. Patch kept as optional after-gig cleanup:
/private/tmp/claude-501/-Users-spot-Code-DEViLBOX/035f09cf-b4c9-4f4e-be95-600c81d39165/scratchpad/deck-cycle-break.patch, /private/tmp/claude-501/-Users-spot-Code-DEViLBOX/035f09cf-b4c9-4f4e-be95-600c81d39165/scratchpad/djBeatSnap.ts, /private/tmp/claude-501/-Users-spot-Code-DEViLBOX/035f09cf-b4c9-4f4e-be95-600c81d39165/scratchpad/djScratchGuard.ts.

## Open: type-check gate red (foreign files)
`npm run type-check` rc=2, 6 errors, none in this change:
- `src/engine/dj/__tests__/autoDJTransitionScratchThroughTheAutoDJ.test.ts` (modified, 3 errors, e.g. :65 TS6133 'fieldsTouchedBy').
- `src/engine/dj/__tests__/autoScratchFiresOnlyAtTheRightMoment.test.ts` (untracked, 3 errors, TS2339 'bar' on ScratchEvent).
These block the pre-commit hook if it runs the type-check.
