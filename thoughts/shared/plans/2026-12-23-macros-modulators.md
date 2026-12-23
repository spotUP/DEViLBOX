---
date: 2026-12-23
topic: Macro knobs and modulators (W12 steps 2 and 3)
tags: [automation, macros, modulators, lfo, wobble-bass, drafts]
status: draft
---

# Macro knobs and modulators

Owner's question: "how does modern daws let the users modify for example the wobble bass while it plays?"
Owner's decision (2026-12-21): "all 3": record knob moves, macro knobs, modulators. Nothing here is built.
The owner picks from the draft page first.

- Draft page: `http://localhost:5174/?quiet&drafts&draft=macros` (unseen on screen: written without a browser)
- Draft code: `src/components/drafts/MacroModulatorDraft.tsx`, `src/components/drafts/macroModulatorDraftState.ts`,
  test `src/components/drafts/__tests__/macroModulatorDraft.test.tsx`
- Ledger row: WOBBLEBASS-LIVE-MODULATION in `thoughts/spot/todos.md`
- Read with: `thoughts/shared/research/gf4-automation-2026-12-22.md`, `thoughts/shared/plans/2026-12-22-automation-lanes-look.md`

## 1. Step 1 as it stands today (read from code, nothing run, nothing fixed)

The three facts in the ledger row of 2026-12-21 are out of date. Commit fa73918248 fixed them.

Works:

| What | Where |
|------|-------|
| An editor knob turned while the song plays is reported as a knob in the hand | `src/hooks/useAutomationRecording.ts:119-128` (instrument store subscription, `knobLaneMoves`) |
| A MIDI knob is reported the same way | `src/midi/performance/parameterRouter.ts:1272-1281` (`noteKnobMove`), called at `:1325` |
| The move is written on every channel that plays the edited instrument, not on the first channel | `src/hooks/useAutomationRecording.ts:106-111` |
| One undo step per recording pass | `src/hooks/useAutomationRecording.ts:66-71` |
| Proof of the above | `src/hooks/__tests__/instrumentKnobRecordsItsLane.test.ts:35` (on a PolySynth, not on Wobble Bass) |
| Wobble Bass has lane names for wobble rate and depth, cutoff, resonance, distortion | `src/engine/tone/toneParameterPath.ts:77-80`, list `src/midi/performance/synthParameterMaps.ts:428-437` |
| A lane value is held on the playing instance without touching the stored knob | `src/engine/AutomationPlayer.ts:357` (`holdToneParameter`), `src/engine/tone/SynthParameterUpdates.ts:627-643` |
| Wobble Bass takes it while it sounds | `applyConfig` in `src/engine/factories/CommunitySynthFactory.ts:708-712` |

Still missing:

1. **Wobble rate in tempo steps.** The rate lane writes `wobbleLFO.rate` in Hz. The synth ignores that value unless
   sync is `free` (`CommunitySynthFactory.ts:352`). Most presets are synced, so on them the rate lane does nothing.
   There is no lane name for `wobbleLFO.sync` (`toneParameterPath.ts:77-80`). The ledger asked for "wobble rate as
   tempo steps per row".
2. **Only 8 of the Wobble Bass knobs have a lane name** (`synthParameterMaps.ts:428-437`). The editor has about 30
   (`src/constants/synthLayouts/wobbleBass.ts`). A knob without a lane name records nothing: `knobLaneMoves` walks the
   lane name list only (`parameterRouter.ts:1296-1307`). Formant morph, filter drive, FM amount, unison spread and
   sub level are the ones a wobble player would miss.
3. **No test on Wobble Bass itself.** The recording test uses a PolySynth. Nothing was heard or seen in this pass.

## 2. What is built: three kinds of things

- **Macro knob**: a knob that owns no sound of its own. It has a value 0 to 100 % and a list of routes.
- **Modulator**: makes its own values over time. Three kinds: LFO, envelope, step sequencer.
- **Route**: "this source moves that parameter by this much". One amount from -100 to +100 % of the knob's travel;
  the sign is the direction. (A From and a To value per route is the other choice; see section 8.)

A macro and a modulator are both a *source*. The draft, the store and the sum treat them alike.

## 3. Where the values live

One new store, `src/stores/useModulationStore.ts`, shaped like `useAutomationStore`:

```ts
interface ModSource {
  id: string;
  instrumentId: number;            // sources belong to one instrument (section 8, question 4)
  kind: 'macro' | 'lfo' | 'envelope' | 'steps';
  name: string;
  value?: number;                  // macro: 0..1
  shape?: 'sine' | 'triangle' | 'saw' | 'square' | 'sampleHold';   // lfo
  sync?: boolean; division?: string; rateHz?: number;               // lfo, steps
  attackMs?: number; decayMs?: number;                              // envelope
  steps?: number[];                                                 // steps: 0..1 each
}
interface ModRoute { sourceId: string; parameter: string; amount: number }  // parameter = a lane name, amount -1..1
```

- **Saved with the song**: one more field beside `automation` in `src/lib/song/snapshotSong.ts:88`,
  `src/lib/song/savedSong.ts:40` and `src/lib/song/applySong.ts` (the curve list is read and written whole there;
  sources and routes go the same way). A song without the field loads with none. No localStorage key changes.
- **Undo**: `useHistoryStore` already has `pushCurvesAction` (`src/stores/useHistoryStore.ts:245`), a before and
  after copy of the whole list. Add the same for the modulation lists. One step per add, remove, or knob gesture.
- **Instrument presets**: a preset may carry its sources and routes, so "Wobble Bass with Macro 1 = Growl" can ship.
  Loading a preset replaces that instrument's sources. Later step, not needed for the first build.

## 4. How a knob, a lane, a macro and a modulator combine

One order, for every parameter, all in 0..1 of the knob's travel:

1. **Knob**: the stored value. This is the base.
2. **Song lane, then pattern lane**, each with its own mode (Replace, Add, Multiply). This exists:
   `blendLane` in `src/types/automation.ts:84`, base read by `src/engine/automation/laneBase.ts:18`.
3. **Macros**: add `amount x macro value` for each route.
4. **Modulators**: add `amount x output` for each route. LFO output is -1..1, envelope and steps 0..1.
5. **Stop at the ends**: clamp to 0..1. Then the value goes out.

Rules that follow:

- A macro's own value is a parameter named `macro.<id>`. It has a knob, a MIDI binding and a lane like any other,
  so steps 1 and 2 apply to it first. That is how a macro is recorded.
- A modulator may move a macro. A macro or modulator may not move a modulator's settings in the first build
  (no rate modulation of an LFO by another LFO). That keeps the sum one pass with no loops.
- A hand on the knob moves the base. Macros and modulators keep adding on top, as an Add lane does today
  (`followsKnob`, `src/engine/AutomationPlayer.ts:190-197`). The knob's own lane still stands down.
- The stored knob value never changes because of a macro or modulator. The song saves the base and the routes.

The sum is one pure function, `src/engine/modulation/modulationSum.ts`. The draft's `modulation()` in
`macroModulatorDraftState.ts` shows the idea; product code does not import it.

## 5. How the value reaches the synth

No new route. The sum's result takes the path a lane value takes today:

- `AutomationPlayer.applyParameter` (`src/engine/AutomationPlayer.ts:184`), which already splits by target:
  - Tone.js synths and the block synths (Wobble Bass, SuperSaw, Organ...): `holdToneParameter`
    (`SynthParameterUpdates.ts:627`), held on the live instance, stored config untouched.
  - WASM and other synths with `set(name, value)`: `instrument.set(shortName, value)` (`AutomationPlayer.ts:361`).
  - Mixer, dub bus, master effects, whole-song replayers: their branches in the same function.
- The on-screen knob follows through `fireParamLiveSubscribers` (`parameterRouter.ts:1946`) and the knob's
  `paramKey` fast path (`src/components/controls/Knob.tsx:59`), no React render.
- Where a parameter has no lane name, it cannot be a route target. The fix for that is section 1, item 2: more lane
  names, not a second path.

When the song is stopped: the sum still has to run for macros (turn Macro 1, hear it while playing notes by hand).
Macros are event driven: a macro move recomputes its routed parameters once. Modulators need a clock; whether they
run while stopped is question 6 in section 8.

## 6. Cost per tick

- The player already calls `processPatternRow` once per row and between rows (`src/engine/TrackerReplayer.ts:1477`).
  The sum joins that call. No new timer while the song plays.
- Work per call: one pass over the routes of the instruments in the pattern. Per route: one multiply and add; per
  LFO one `sin` or a table read. 8 modulators and 32 routes are about 40 small operations per tick.
- The cost that matters is the apply, not the sum. `holdToneParameter` returns early when the value is unchanged
  (`SynthParameterUpdates.ts:633`); a moving value on a block synth calls `applyConfig`, which walks the changed
  section. So: quantise the outgoing value to 1/256 of the travel and send only on change.
- Row and tick rate is coarse for a fast LFO: at speed 6 and 125 BPM a tick is 20 ms, so a 10 Hz LFO gets five
  values per cycle. Good enough for cutoff sweeps and wobble depth, steppy for fast vibrato. Where the target is an
  AudioParam the apply can ramp to the next tick (`timing` is already passed down for master effects). A true
  audio-rate modulator is not in this plan.
- Wobble Bass has its own audio-rate wobble LFO. The modulators do not replace it; they move its rate and depth.

## 7. Reuse, and build order

Reuse:

| Piece | Path |
|-------|------|
| Lane names per synth (the list of assignable targets, with name, range, unit) | `src/midi/performance/synthParameterMaps.ts` (`getNKSParametersForSynth`) |
| Value to synth | `src/engine/AutomationPlayer.ts:184` (`applyParameter`), `src/engine/tone/SynthParameterUpdates.ts:627` |
| Base value under a lane | `src/engine/automation/laneBase.ts:18` |
| Blend modes | `src/types/automation.ts:84` |
| Knob in the hand, recording, undo of a pass | `src/engine/ManualOverrideManager.ts:48`, `src/hooks/useAutomationRecording.ts` |
| MIDI learn and bindings | `src/stores/useMIDIStore.ts:56` (`ccMappings`), type `CCMapping` in `src/midi/types.ts:429` |
| Live knob redraw without render | `src/midi/performance/parameterRouter.ts:1926` (`subscribeToParamLiveValue`), `Knob` `paramKey` |
| One movement to several values with a range each (closest sibling of a macro) | `src/stores/useXyPadStore.ts`, `src/engine/xypad/XyPadEngine.ts`, `src/midi/drumpadXYMap.ts` |
| LFO shapes as a table | `wobbleLfoLoop` in `src/engine/factories/CommunitySynthFactory.ts:328` |
| Tempo divisions | `WOBBLE_SYNC_DIVISOR` in `src/engine/factories/CommunitySynthFactory.ts:318` (move to a shared constant) |
| Song save and load, undo | `src/lib/song/snapshotSong.ts:88`, `savedSong.ts:40`, `applySong.ts`, `src/stores/useHistoryStore.ts:245` |
| Controls | `Knob`, `Toggle`, `CustomSelect`, `Button` |

New: `useModulationStore`, `modulationSum.ts`, the panel component, the travel bar under a modulated knob.

Build order. Each step is testable alone.

0. **Close step 1** (section 1): a lane name for the wobble sync step; lane names for the missing Wobble Bass
   knobs; a recording test on Wobble Bass. Test: per knob, a lane value changes the value the live instance holds.
1. **Store, save, load, undo.** No sound. Test: a song with two sources and three routes survives save and load;
   undo of add and remove.
2. **The sum.** Pure function. Test: the order of section 4 on fixed inputs, clamp at both ends, negative amount.
3. **Macros to sound.** A macro move recomputes its routed parameters and sends them through `applyParameter`.
   Test: Macro 1 routed to cutoff and distortion changes both held values on a live Wobble Bass, and the stored
   config is unchanged.
4. **Macro as a parameter.** `macro.<id>` as lane name and MIDI target; recording a macro writes one lane.
   Test: a recorded macro lane plays back to the same held values.
5. **Modulators.** Outputs per tick inside `processPatternRow`, tempo sync from the transport BPM, envelope start on
   the instrument's note-on. Test: per-tick values of each kind against a table; sync follows a BPM change.
6. **The panel**, in the layout the owner picked, and the travel bar on modulated knobs. Then the human test.
7. **Exports.** Macros and modulators cannot be pattern cells: name them in the "not saved" warning, as blended
   lanes are (`src/lib/export/AutomationBaker.ts`). A "write to lane" action that bakes a modulator into a lane is a
   later extra.

## 8. Decisions for the owner

1. **Assigning: from the source or from the knob?**
   - A. From the source (recommended): pick a source, press Add under each knob. One press per knob.
   - B. From the knob: open a knob, add sources from a list. Starts where you look, two presses each, one more panel.
2. **What does a modulated knob show?**
   - The knob stays at your value; a bar under it shows the travel and the value now (recommended). You always see
     what you set.
   - The knob itself turns. Livelier, but your own value is hidden while it moves, and grabbing a moving knob is hard.
3. **Amount of a route**
   - One Amount, -100 to +100 % (recommended). One knob per route, direction by sign.
   - A From and a To value. Exact end points, two knobs per route, more to explain.
4. **Who owns sources?**
   - Each instrument has its own (recommended). Travels with a preset, copies with the instrument.
   - One set per song. One macro can move knobs on several instruments, but presets cannot carry it.
   - Both. Most freedom, two places to look.
5. **How many macros per instrument?**
   - Four (recommended): fits a phone row and a small controller.
   - Eight: matches eight-knob controllers, needs a second row on a phone.
   - As many as you add: no limit, no fixed MIDI layout.
6. **Do modulators run when the song is stopped?**
   - Yes, on a free clock at the song tempo (recommended): you hear the LFO while trying notes by hand. Needs one
     timer while a modulated instrument sounds.
   - Only while the song plays. No extra timer, but sound design is done blind.
7. **Close step 1 first (section 7, step 0)?**
   - Yes (recommended): without lane names a knob cannot be a target, so most Wobble Bass knobs would be missing
     from the assign list.
   - No, macros first on the eight knobs that have names.

## 9. Owner's answers (2026-12-23), all seven decided
1. Assign from the source: pick a macro or LFO, press Add under each knob.
2. A modulated knob stays at the set value; a bar under it shows the travel and the value now.
3. One amount per route, -100 to +100 %.
4. Sources belong to the instrument and are saved with it.
5. Four macro knobs per instrument.
6. Modulators also run when the song is stopped and keys are played.
7. Close the two recording gaps of section 1 first (wobble rate in tempo steps, all Wobble Bass knobs), then build.

## 10. Store and engine as built (2026-12-23), and what the UI calls

Changed from section 3: there is no separate store. The four macros, the modulators and the routes are the
`modulators` field of the instrument (`src/types/instrument/modulators.ts`). Save, load, clone and delete of an
instrument carry them with no extra code. The field does not exist until the first edit, so an instrument without
macros saves the same bytes as before.

Read, `src/hooks/useInstrumentModulators.ts`:

| Hook | Gives |
|------|-------|
| `useInstrumentModulators(instrumentId)` | `{ sources, routes }`; four empty macros when the instrument has none |
| `useModulationReading(instrumentId, parameter, draw)` | calls `draw({ under, low, high, now })`, each 0..1 of the knob travel, or `draw(null)` when nothing is routed. Up to 50 calls a second: write the DOM in `draw`, set no React state |
| `modulationTargets(instrument)` | the knobs that can show an Add button: `{ parameter, name }[]`. `macro.<id>` is also a target, for modulators only |

Write, `src/stores/instrumentModulators.ts` (each call is one undo step; `id` is the instrument id):

| Action | Note |
|--------|------|
| `setMacroValue(id, macroId, value, gesture?)` | value 0..1, ids `macro1`..`macro4` |
| `renameModulationSource(id, sourceId, name)` | macros and modulators |
| `addModulator(id, 'lfo' \| 'envelope' \| 'steps')` | returns the new source id, or null |
| `updateModulator(id, sourceId, kind, change, gesture?)` | shape, sync, rateHz, attackMs, decayMs, steps |
| `removeModulator(id, sourceId)` | takes its routes along; macros cannot be removed |
| `setModulationRoute(id, sourceId, parameter, amount, gesture?)` | adds or changes; amount -1..1 (show -100 to +100 %) |
| `removeModulationRoute(id, sourceId, parameter)` | |

`gesture` is any text that stays the same from knob down to knob up and differs for the next drag. Without it every
step of a drag is its own undo step. Do not call `writeModulators` (undo uses it) or `turnMacroParameter` (MIDI uses
it) from the UI, and never write a modulated value with `updateInstrument`.

`macro.macro1`..`macro.macro4` are parameters: they are offered in the lane list when the instrument has modulators,
and `routeParameterToEngine` accepts them from a controller. A macro Knob takes `paramKey="macro.macro1"`.

Sum: `src/engine/modulation/modulationSum.ts` (pure), `modulationState.ts` (per sounding instance),
`modulationRuntime.ts` (20 ms timer, runs only while an instrument has a route from a modulator).
`useInstrumentStore.ts` starts the runtime at its end and passes in the store, the engine and the way to the synth, so
macros sound before the first play and the runtime stays out of the store's import cycle.

Known limits:
- The timer sends every 20 ms: an envelope can open up to 20 ms late, and a square LFO edge can be up to 20 ms late.
- An LFO locks to the song position on rows that the TypeScript player steps. Songs played by a WASM replayer keep the
  free-running phase, at the right tempo.
- Audio export (song, pattern, stems) records the live synths, so macros and modulators are in the file:
  `modulationIsInTheExportedWav.test.ts` reads them back from the WAV. The capture tap itself runs in real time and is
  not in that test. The raw module render (`raw: true`, UADE) has no macros, as it has no other instrument edits.
- Exports to MOD, XM, IT, .fur and native formats do not yet say that macros and modulators are left out (build order
  step 7; the place is `laneDropWarnings` in `src/lib/export/AutomationBaker.ts` and its callers).
