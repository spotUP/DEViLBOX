---
date: 2026-12-16
status: pilot implemented (chapters 1 and 2 wired; 3 to 10 text only)
topic: In-depth interactive format tutorial, pilot for GT Ultra (SID)
---

# Format tutorial pilot: GT Ultra (SID)

A deep, music-production tutorial for one format, built on the existing interactive
tour. It is the template for later formats.

## Owner decisions (fixed)

1. Format: GT Ultra / SID.
2. Structure: one long tutorial in chapters that compose one real song from an empty
   song to export. Each step advances only when the user has done the action (checked
   from app state/stores, not a timer), plus a "Show Me" button that performs the action
   for them. Production tips and format quirks sit inside the steps where they matter
   (SID 3 voices and how to share them, hard restart/ADSR bug, gate timing,
   wave/pulse/filter tables, filter shared across voices, test bit, arpeggio via
   wavetable, speed/tempo tables, 6581 vs 8580, mixing with only 3 voices,
   bass/drum/lead voice planning, export quirks). Content must be correct for GT Ultra
   as implemented in DEViLBOX: read the code and the existing GT Ultra help texts
   (public/data/format-docs/ for GoatTracker, plus any GT Ultra help sidebar in
   src/components/gtultra/) and never invent behaviour; where unsure, check the code.
3. Context help: a "?" button per GT Ultra panel (instrument editor, tables, pattern
   editor, order list, song settings, any other GT Ultra panel). It opens the tutorial
   chapter for that panel at the step for what is on screen, as a side panel, without
   resetting or loading a song. One entry point per panel; if a help button already
   exists there, extend it rather than adding a second one.
4. Narration: text only now. Keep the step data shaped so Kokoro narration can be
   rendered later the same way the tour does (see tools/render-tour-narration.ts and
   src/engine/tour/spokenForms.ts), but do not render audio.

## Files

| File | Role |
|------|------|
| `src/engine/tour/tutorial.ts` | Pure core: types, `flattenTutorial`, `stepDone`, `resolveHelpStep`, `gateState`, `bindTutorial` |
| `src/engine/tour/tutorials/gtUltraTutorial.ts` | GT Ultra data: all text, pure checks on a snapshot type |
| `src/engine/tour/tutorials/gtUltraTutorialRuntime.ts` | GT Ultra runtime: snapshot from the stores, store subscription, Show Me actions |
| `src/engine/tour/tutorials/index.ts` | Registry: tutorial id to lazy loader |
| `src/engine/tour/TourEngine.ts` | `startTutorial`, `tutorialGoTo`, `tutorialNext`, `tutorialBack`, `tutorialShowMe`, `closeTutorial` (same engine as the tour, no second engine) |
| `src/stores/useTourStore.ts` | `tutorial`, `tutorialOpen`, `tutorialStep`, `tutorialDone`, `tutorialContext`, `setTutorial` |
| `src/components/tour/TutorialPanel.tsx` | Right side panel (glue only) |
| `src/components/tour/TutorialHelpButton.tsx` | "?" button and (`openTutorial(id, panel?)` is in tutorials/index.ts) |
| `src/engine/tour/__tests__/tutorial.test.ts` | Gate rules, "?" mapping, GT Ultra checks |

## Step data shape

```ts
interface TutorialStep<S, K extends string> {
  id: string;          // unique, stable: narration file key later
  narration: string;   // the spoken text later; shown as the step body now
  title: string;
  tips?: string[];     // production tips and format quirks; shown, never narrated
  goal?: string;       // one line: what the user must do ("To do: ..." / "Done: ...")
  panel?: string;      // panel whose "?" button can open this step
  onScreen?: (s: S) => boolean;  // "?" picks this step when true
  done?: (s: S) => boolean;      // action gate; absent = text-only step
  showMe?: K;          // key of the runtime action that performs the step
}
```

`id` + `narration` is the same pair `tools/render-tour-narration.ts` reads from
`TOUR_SCRIPT`, so narration can be rendered later by pointing that tool at the
flattened steps (and `spokenForms.ts` for the pronunciation of SID terms). No audio is
rendered in the pilot.

`S` is a plain snapshot type per format (`GTTutorialSnapshot`): only the state the
checks read. Checks are pure functions of it, so they are tested without stores.

## How a step checks the user action

- The runtime builds the snapshot from the stores and subscribes to them
  (`useGTUltraStore`, `useFormatStore`). No timer, no polling.
- On every store change the engine calls `runtime.isDone(step)` and applies
  `gateState(done, wasDone, context)`:
  - gate false: Next is disabled, status line reads "To do: <goal>".
  - gate turns false to true while the user is on the step: the engine advances.
  - gate already true on entry (the user did it before): no jump; Next is enabled and
    the status line reads "Done: <goal>".
  - step without `done` (text only): Next is always enabled.
  - context help (opened from a "?" button): never blocks, never advances.
- Back is always allowed. The chapter select jumps to the first step of a chapter.

## Show Me

`showMe` is a key into the runtime's action table. The action does the same thing the
user would do, through the same store actions and engine calls the UI uses (for
example `setRecordMode(true)`, `writeInstrument`, `writeProgram`,
`engine.setPatternCell` + `checkpointUndo`). The gate then turns true by itself and
the step advances; Show Me never sets the gate. Pattern writes go through the undo
checkpoint, so Undo removes them.

## How a "?" button maps panel + screen state to a step

`<TutorialHelpButton tutorialId="gt-ultra" panel="tables" label="tables" />` calls
`openTutorial(id, panel)`, which calls `engine.startTutorial(id, panel)`.
`resolveHelpStep(tutorial, panel, snapshot)` returns:

1. the first step with that `panel` whose `onScreen(snapshot)` is true, else
2. the first step with that `panel`, else
3. -1 (the tutorial opens at its current step).

The panel opens in context mode: no song is loaded or reset, nothing is gated. Next
and Back still work, so the user can read on from there.

GT Ultra panels and where the button is:

| Panel | Button | Steps picked by |
|-------|--------|-----------------|
| `instrument` | Studio header (`GTSoundDesigner`) | which pointer the selected instrument lacks (wave, pulse), filter in use |
| `tables` | table editor header (`GTTableEditor`) | open table tab: wave, pulse, filter, speed |
| `orders` | order matrix collapse bar (`GTOrderMatrix` via `SongOrderMatrix.headerActions`) | first orders step |
| `song` | toolbar (`GTToolbar`) | Pro view: tempo step; else the SID model step |
| `pattern` | the existing Keys sheet (`GTKeyHelp`) got a footer button; no second button on the pattern editor | Record off: record step; Record on: note entry step |

The full tutorial starts from the navigation bar, button "Tutorial", beside "Tour".
That is the only entry point for the full run.

## Chapter outline (one song, empty file to export)

1. **First notes** (wired): new GoatTracker song; Record on; four lead notes in
   channel 1; play; stop. Tips: three channels = three SID voices, note keys, edit step.
2. **A bass instrument** (wired): Studio view; select instrument 2; envelope (fast
   attack, high sustain); pulse start waveform with a wave program; pulse width sweep;
   the same sweep as pulse table bytes; timing (gate timer, hard restart, the ADSR bug);
   a bass line in channel 2. 
3. **Plan three voices** (text): bass / drums / lead split; sharing one voice between
   two parts (drums in the gaps of the bass, arpeggio instead of chords).
4. **Drums from the wave table** (text): wave table as a per-frame program (waveform
   + note offset or absolute note); kick from pulse/triangle pitch drop, snare with
   noise; test bit to reset the oscillator.
5. **Lead** (text): arpeggio chords through the wave table; vibrato through the speed
   table and vibrato delay.
6. **Filter** (text): one filter for the whole chip, routed per voice; filter table
   (mode, resonance, cutoff sweep); 6581 against 8580.
7. **Arrange** (text): order lists per channel, repeat and transpose commands, pattern
   reuse.
8. **Tempo** (text): tempo as frames per row, funk tempo through the speed table.
9. **Mix with three voices** (text): levels come from sustain and waveform, not
   faders; space from gate length, octave and pulse width.
10. **Save and export** (text): .sng for editing, packed player export and its limits.

## How a later format plugs in

1. `src/engine/tour/tutorials/<format>Tutorial.ts`: snapshot type, pure checks, all text
   (`Tutorial<Snapshot, ShowMeKey>`). Step ids carry a format prefix.
2. `src/engine/tour/tutorials/<format>TutorialRuntime.ts`:
   `bindTutorial(DATA, { snapshot, subscribe, showMe })`.
3. One line in `LOADERS` in `src/engine/tour/tutorials/index.ts`.
4. `<TutorialHelpButton tutorialId="<id>" panel="..." label="..." />` in each panel of
   that format's editor (extend an existing help entry when there is one).
5. Tests: add the format's checks and "?" mapping to a test next to `tutorial.test.ts`.

No engine, store or panel change is needed for a new format. The navigation bar
"Tutorial" button starts `gt-ultra` only; with a second tutorial it must become a
choice (not built: one tutorial exists).

## Progress

- [x] Engine + store extension (action gate, Show Me, context help)
- [x] Side panel, "?" buttons (instrument, tables, orders, song), Keys sheet button
      (pattern), navigation bar entry
- [x] Chapter 1 First notes: wired (5 gated steps, each with Show Me)
- [x] Chapter 2 A bass instrument: wired (6 gated steps with Show Me; pulse bytes and
      timing are reading steps)
- [x] Chapter 3 Plan three voices: reading only (gt-3-plan, gt-3-share). No store
      state records a voice plan, so there is nothing to gate on.
- [x] Chapter 4 Drums: gt-4-snare gated (instrument 3, first wave row has the noise
      bit and an absolute note >= $81). gt-4-wavetable is reading: activeTable
      defaults to 0 (wave), so a gate on it would be done on entry.
- [x] Chapter 5 Lead: gt-5-arpeggio gated (instrument 4 wave program has 3 or more
      distinct relative notes); gt-5-vibrato gated (instrument 1 speedPtr > 0 and
      vibdelay > 0).
- [x] Chapter 6 Filter: gt-6-shared gated (bass filterPtr > 0). gt-6-table and
      gt-6-model are reading (same activeTable reason; the SID model choice has no
      tutorial-relevant state).
- [x] Chapter 7 Arrange: gt-7-orders gated (a channel has 2+ pattern entries before
      the end mark); gt-7-reuse gated (an order byte >= $D0, repeat or transpose,
      before the end mark). Show Me uses engine.insertOrder.
- [x] Chapter 8 Tempo: gt-8-tempo gated (command F with tempo >= 3); gt-8-funk gated
      (command E pointing at a non-zero speed table row).
- [x] Chapter 9 Mix: reading only. No mix-balance state exists to gate on.
- [x] Chapter 10 Save and export: reading only. No store records "saved" or
      "exported" (the export dialog keeps no state in the stores).
- [x] "?" button in the GT Ultra DAW view: arrangement panel, maps to panel "orders"
      (`GTDAWView.tsx`)
- Gate tests: `src/engine/tour/__tests__/tutorial.test.ts`, false before and true
  after Show Me for every gated step of chapters 4-8 (23 tests in the file).
- [ ] Narration audio: not rendered (by decision 4); `tools/render-tour-narration.ts`
      does not read tutorial steps yet
- [ ] Browser check by the owner (see the OWNER-TEST row in thoughts/spot/todos.md)

## Open points found while reading the code

- FIXED 2026-12-16: `GTSoundDesigner` Timing section had the gate timer bits swapped.
  Player core agrees with the readme: gtultra-wasm/src/gplay.c:186 skips the gate off
  when bit $40 is set, and the nested check at :190 skips the hard restart ADSR write
  when bit $80 is set (same pair at :1291/:1294; gsong.c:792 names $80 "No
  hardrestart"). Constants `GT_GATETIMER_NO_GATEOFF`/`GT_GATETIMER_NO_HARDRESTART` in
  GTVisualMapping.ts; regression test gtGateTimerBits.test.ts reads gplay.c.
- OPEN: `src/components/instruments/controls/GTUltraControls.tsx:147-148, 266-270`
  label bit $40 as "Hard Restart" and bit $80 as "Immediate". Labels wrong; not
  changed in this task.
- The side panel is a fixed 320 px column on the right and covers that part of the
  editor while open.
