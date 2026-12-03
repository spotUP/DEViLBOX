---
date: 2026-12-03
topic: Live chop editing in the pattern editor (range Variation / Fill Frequency, per-hit chop actions)
status: L1-L5 built; Adopt as Chop built (agent b3d107e0, uncommitted, tests pending)
ledger: thoughts/spot/todos.md row SLICER-LIVE-CHOP-PLAN
depends: 2026-12-02_breakbeat-slicer.md Round 2 Phase B and Phase C; ledger row SLICER-VARIATION-CONTROLS
---

# Live chop editing in the pattern editor

Owner question: "can we let the user adjust this live in the pattern editor as well to allow
for tweaking the beat? can he select a range of the pattern and adjust only that range? how
can we make live editing chops in our editors super nice and intuitive?"

Finish line for this plan: a generated chopped break can be re-shaped from the pattern
editor while the song plays. The user selects bars, turns Variation or Fill Frequency (or
picks a Character), hears the range change, and one undo brings the old beat back. Rows
outside the range and hits the user typed or changed by hand are never touched.

## 1. Verdict

Yes, both can be done, and the generator is already shaped for it: every bar draws from its
own random stream (`chopBarStream(seed, bar)`), so one bar can be regenerated without
disturbing its neighbours, and the same knob value always gives the same bar back.
The one thing missing is memory: today a generated pattern keeps nothing about the break,
seed or settings it came from. Recommended design: store a small "chop region" record on
each generated pattern (saved with the song), show a chop strip under the pattern editor
whenever the cursor is inside such a pattern, write cells live per knob move with one undo
step per gesture, and treat every hit the user changed by hand as locked automatically.
First version: range knobs + Character + Reroll + Next/Previous Slice keys. No new renderer work.

## 2. What exists today

### Selection
- `useCursorStore.selection: BlockSelection | null` (`src/stores/useCursorStore.ts:63`).
  `BlockSelection` holds `startChannel/endChannel/startRow/endRow` plus column range
  (`src/types/tracker.ts:513-521`). A selection lives in the current pattern only; there is
  no cross-pattern selection (verified from the type: it has no pattern index).
- Cursor moves clear the selection unless `preserveSelection` is passed
  (`useCursorStore.ts:267-269`).

### Undo
- `useHistoryStore` actions are exactly `pushAction`, `pushMultiAction`, `undo`, `redo`,
  `canUndo`, `canRedo`, `clearHistory`, `setMaxStackSize` and four getters (interface at
  `src/stores/useHistoryStore.ts:95-127`). There is no merge, amend or gesture grouping.
  Verified from the store interface, not from grep.
- Each step stores whole-pattern snapshots (`structuredClone` of before and after,
  `useHistoryStore.ts:150-153`), so any field on a `Pattern` is restored by undo for free.
- `multiPatternEdit(label, edit, instruments?)` (`src/stores/useTrackerStore.ts:2434-2455`)
  is the one-step, several-pattern edit the generator already uses. It pushes one history
  step, refuses wrong-kind cells, and calls `syncBulkEdit` per changed pattern so the
  playing engine hears the change (`useTrackerStore.ts:350-371`: OpenMPT full-pattern sync,
  Furnace per-cell sync, changed cells to the native replayer, debounced re-export).
- `Knob` has `onChange` only; no drag-start or drag-end callback (props at
  `src/components/controls/Knob.tsx:16-56`, read from the interface). It batches its own
  drag in a `requestAnimationFrame` (`Knob.tsx:404`).

### Existing "process selection" features (the siblings)
- Store actions on the selection: `transposeSelection`, `interpolateSelection`,
  `humanizeSelection`, `strumSelection`, `scaleVolume`, `amplifySelection`,
  `editSelectionValues` (invert / scale / transpose / randomize)
  (`useTrackerStore.ts:603-612, 674`; helpers in `src/stores/tracker/patternEditActions.ts`).
  All follow one shape: take the before pattern, mutate, `pushEditAction`, `syncBulkEdit`
  (`humanizeSelection`, `useTrackerStore.ts:1558-1570`).
- Their UI is modal and not live: `HumanizeDialog`, `ValueOpsDialog`, `InterpolateDialog`
  (`src/components/dialogs/`), opened through `useUIStore.openDialogCommand`
  (`TrackerView.tsx:297, 312`) from the cell context menu group "BLOCK OPERATIONS"
  (`src/components/tracker/CellContextMenu.tsx:398-505`) and keyboard commands
  (`src/engine/keyboard/commands/advanced.ts`, `misc.ts:176`).
- Closest sibling for live writing: `src/lib/voice/liveWrite.ts` (Hum to Pattern). It writes
  cells while a take runs and finishes with one undo step. Closest sibling for a strip that
  belongs to the pattern under the cursor: the `dub-deck` and `instrument-knobs`
  `ResponsivePanel`s in `TrackerView.tsx` (panel list pinned by
  `src/components/tracker/__tests__/onePanelTree.test.tsx:31-41`).
- `AdvancedEditPanel.tsx` is not mounted anywhere (only its own file references it); do not
  extend it.
- Single-value steps already exist: `valueUp` / `valueDown` change the value under the
  cursor by 1 (`advanced.ts:37-40`). Row audition exists: `playRow` and
  `previewNoteAtCursor` (`src/engine/keyboard/commands/playRow.ts:56`, `misc.ts:228`).

### Generator entry points
- `generateChopPattern(slices, sourceBars, options)` returns `ChopEvent[]`
  (`src/lib/audio/BreakPatternGenerator.ts:89`). Pure, deterministic per seed. Per bar it
  creates `chopBarStream(seed, bar)` = `new Lfsr(seed * 449 + bar)`
  (`BreakPatternGenerator.ts:140`, `src/engine/uprough/chopRules.ts:109-111`).
- `chopEventsToCells(events, cellOptions)` turns events into one cell per row, 16 rows per
  bar (`BreakPatternGenerator.ts:309`).
- `writeChopPattern(source, audioBuffer, slices, options)` analyses the break, creates the
  slice instruments, appends new 64-row patterns and writes everything in one
  `multiPatternEdit('Generate chopped break', ...)` (`src/lib/audio/breakPatternToTracker.ts:78-187`).
  The only caller is `BeatSlicerPanel.handleGeneratePattern` (`BeatSlicerPanel.tsx:212-228`).
- Options live in panel component state (`chopOptions`, `BeatSlicerPanel.tsx`); the seed is
  shown and rerolled there (`:511-514`).

### How a hit is represented in a cell
- Separate instruments (default): the cell's instrument is a slice instrument. A slice
  instrument carries `sample.sourceInstrumentId`, `sliceStart`, `sliceEnd`
  (`src/types/instrument/defaults.ts:234-236`) and a `reverse` provenance flag
  (`src/stores/instrument/sampleOperations.ts:163`). So instrument number -> source break
  and slice can be decoded from the cell without any extra record.
- Sample offset (9xx) mode (exists, ledger row SLICER-9XX, commit 8b1ba37355): the cell plays
  the source instrument with 9xx = slice start / 256 frames (`sliceOffsets`,
  `BreakPatternGenerator.ts:295`), ECx cut on free rows, retrigger and delay in effect
  column 2, and slice instruments for reverse hits, pitch-drop hits and slices past
  0xFF * 256 frames (`breakPatternToTracker.ts:96-104`).
- Pitch is the typed note: base note plus the roll rise or the pitched-down snare
  (`BreakPatternGenerator.ts:319`). This already follows `docs/FORMAT_TYPED_NOTE_GRID.md`;
  every per-hit pitch action in this plan types a note, nothing is baked at play time.
- The slice map itself (`sample.slices`, `sample.sliceConfig`) is stored on the source
  instrument (`defaults.ts:230-231`) and saved with the song.

### What a generated pattern remembers: nothing
`Pattern` has `id, name, length, channels, bpm?, importMetadata?, dubLane?`
(`src/types/tracker.ts:218-232`, read from the interface). `writeChopPattern` writes cells
and returns counts; it stores no seed, no options, no slice-to-instrument map, no bar
range. After Generate the link to the generator is gone.

### Missing metadata, and where it should live
To regenerate a range later the editor needs, per generated pattern:

| Field | Why |
|-------|-----|
| generation id, first bar held by this pattern, channel(s) and lane split | find the rows; a generation spans several patterns |
| `ChopOptions` at generate time (style, seed, density, variation, fill controls, slice method) | the pure function's input |
| per-bar overrides (Variation, Fill Frequency, seed) | "only this range" must be remembered, or the next tweak of another range has no base |
| slice snapshot: per slice `bar, step, hitClass, amp`, plus `sourceBars` | regenerate without decoding audio again; survives later marker edits |
| source instrument id; slice index -> instrument id; reverse map; 9xx offsets and slice row lengths; base note; speed | the `ChopCellOptions` used to build cells |
| explicit locked rows | Phase B lock, shared |

Recommended home: an optional `chopRegion` field on `Pattern`, next to `dubLane`. Reasons:
undo snapshots carry it for free, pattern clone carries it, it is saved with the song
through the existing path, and a pattern without it behaves exactly as today. `dubLane` is
the precedent (schema 20, "purely additive", `src/hooks/useProjectPersistence.ts:114-116`).
Per the localStorage versioning rule this is a schema bump with a note in the version list;
additive, so the migration is a no-op entry, never a discard.

Not recommended: panel component state (what slicer Phase B item 1 says today). It dies
with the panel, is invisible to the pattern editor and is not restored by undo. Phase B
should write this record instead; see section 6.

## 3. Interaction design

### Where the controls appear
A new strip, working name "Chop" strip, mounted as one more `ResponsivePanel` in
`TrackerView.tsx` under the pattern editor, the same way the dub deck strip belongs to the
pattern. It is shown automatically when the cursor is in a pattern that has `chopRegion`
and hidden otherwise (owner rule: automatic over button-triggered). No modal: a modal
covers the grid and stops the keyboard, which defeats live tweaking; that is why the
`HumanizeDialog` pattern is not extended here.

Strip contents, all from the design system:
- Range label, plain text: "Bars 3 to 4" (or "Whole pattern" with no selection).
- `Knob` "Variation" 0-100 and `Knob` "Fill Frequency" 0-100 (`@components/controls/Knob`,
  `configRef` pattern from `docs/CONTROL_PATTERNS.md`; no `paramKey`, these are edit tools,
  not sound parameters).
- `CustomSelect` "Character": Faithful / Loose / Wild / Mangled, sets both knobs.
- `Button` "Reroll" (new seed for the range), `Button` "Original" (Variation 0 and Fill
  Frequency 0 for the range), `Button` "Lock Range" / "Unlock Range".
- A text line when hits were kept: "5 hand-edited hits kept" with `Button variant="ghost"`
  "Overwrite".
- Same commands in the cell context menu as a "Chop" group beside "BLOCK OPERATIONS"
  (`CellContextMenu.tsx:398`) and as keyboard commands (new file beside
  `src/engine/keyboard/commands/transpose.ts`).
- Classes from the allowlist only (`bg-dark-bgSecondary`, `border-dark-border`,
  `text-[10px] font-mono text-text-muted` labels).

The Beat Slicer panel keeps its Generate section. Both surfaces call the same hook and the
same pure functions; the strip is not a second generator UI.

### What the range is
The selection's rows, snapped outward to whole bars (16 rows), on the region's channels.
With no selection the range is the whole pattern, so a first-time user who just turns the
knob hears something (decision 2 can change the snap). Bars are the right
unit because fills, the 2xx slide and the ECx cut rows all end at the bar line
(`BreakPatternGenerator.ts:323-327`), so nothing spills over the range edge.

The knobs show the stored value of the range's first bar. Each bar remembers its own
Variation, Fill Frequency and seed in `chopRegion.barSettings`.

### What happens while a knob moves during playback
Recommended: write the cells, do not build a preview layer. The playing song is the
preview. There is no ghost or overlay layer in the pattern grid today, and building one
means work in the WebGL worker renderer for something the ear already gives.

Per knob change:
1. The hook stores the new bar settings and calls the pure
   `regenerateChopBars(region, fromBar, toBar)`: run `generateChopPattern` with the bar
   settings, `chopEventsToCells`, keep only the rows of the range.
2. Drop rows that are locked or hand-edited (next heading).
3. If the resulting cells equal the current cells, stop. The knob has 101 positions but the
   output changes at far fewer thresholds, so most moves write nothing.
4. Otherwise one `multiPatternEdit` writes cells and the updated `chopRegion` together.
   `Knob` already delivers at most one change per animation frame; the hook adds its own
   rAF gate so MIDI or wheel bursts also collapse to one write per frame.

Undo, one step per gesture: `multiPatternEdit` gets an optional coalesce key. While the top
history step has the same key, the new edit replaces that step's "after" instead of pushing
a new step; the "before" stays the state at gesture start. The key is range + control, and
it is retired after 600 ms without a change, on selection change, and whenever another edit
lands on the stack. This covers pointer drag, wheel and typed values alike, and needs no
new `Knob` callback. Undo in the middle of a drag is still correct.

Determinism: cells are a pure function of (slice snapshot, options, bar settings, bar). A
knob moved back to its old value produces the same cells, so step 3 or the write restores
the earlier beat exactly. "Reroll" changes only the range bars' seed.

### Cells that must stay
- Outside the range: never in the write set.
- Other channels: the region names its channel or its three lanes; nothing else is written.
- Hand edits, automatic lock: before writing, compute what the generator produced for the
  range under the stored (old) settings and compare with the grid. A row that differs was
  changed by the user (retyped, deleted, slice stepped, effect added) and is kept. This
  needs no bookkeeping and no "dirty" flags, and it is the same check slicer Phase B item 1
  needs for "if the owner edited those patterns since, append instead".
- Explicit locks: `chopRegion.lockedRows`. Lock Range adds the range rows; Phase B's lock
  grid writes the same list. Locked hits are passed to the generator as Phase B's
  `locked: ChopEvent[]` so the backbone rule still sees them.
- Rows inserted or deleted by hand shift everything, so every row reads as hand-edited and
  nothing is overwritten. The strip then says so and offers "Overwrite". Safe by default.

## 4. Chop-editing ideas, ranked by payoff against cost

| # | Idea | One line | Cost | First version |
|---|------|----------|------|---------------|
| 1 | Range Variation / Fill Frequency / Character | Section 3: turn a knob, the selected bars change | medium (needs the record + coalesced undo) | yes |
| 2 | Reroll key and button | New seed for the range only; undo gives the old one back | tiny after 1 | yes |
| 3 | Next / Previous Slice on a hit | A key steps the hit under the cursor to the neighbouring slice and plays it; works in both slice modes (instrument number, or 9xx value through the offsets map) | small | yes |
| 4 | Audition on step | After any per-hit action the row is played through the existing `playRow` path | tiny (exists) | yes |
| 5 | Automatic lock of hand edits | Anything you touched survives every regenerate | small (pure compare) | yes |
| 6 | "Original" button | Range back to the break's own hit order (Variation 0, Fill Frequency 0) | tiny after 1 | yes |
| 7 | Hold to compare (A/B) | Hold a key: the range plays the cells from before the gesture; release: the new ones return | small after 1 | second |
| 8 | Reverse toggle on a hit | Swap the hit to the slice's reverse instrument, created on demand inside the undo step | medium (instrument creation) | second |
| 9 | Retrigger / stutter toggle on a hit | Writes the retrigger effect the generator already uses | medium (effect per format; not heard in XM today per ledger SLICER-9XX) | second |
| 10 | Slice lane in the strip | The 16-step by N-bar grid from Phase B item 4, mounted in the strip for the selected bars; colour = hit type (decorative palette exception), click = lock | medium, built once in Phase B and reused | second, after Phase B |
| 11 | Rotate / shuffle range | Shift the range's hits by one step, or shuffle hits inside each beat | small pure cell operations | second |
| 12 | Colour hits by slice in the pattern grid | Each slice its own colour in the note column | high: `TrackerGLRenderer` + worker snapshot + both workers | leave out |
| 13 | Mini waveform per row | Draw the slice next to its row | high, same renderer cost, crowds the grid | leave out |
| 14 | Mouse drag of hits | Drag a hit to another row | high: no drag-edit of cells in the GL grid today (not verified, see section 7) | leave out |

Already there, nothing to build: mute a hit (delete the cell), pitch a hit (transpose keys
type a new note), value up / down (`advanced.ts:37-40`), play the row (`playRow`).

Recommended first version: ideas 1 to 6. They need no renderer change, no new control
type, and they answer all three owner questions. Ideas 7 to 11 are a second round. Ideas
12 to 14 fight the tracker grid and the worker renderer; the slice lane (10) gives the
visual overview at a fraction of the cost.

## 5. Decisions for the owner

1. While a knob moves, what happens to the pattern?
   - Write cells live, one undo step per gesture (Recommended): you hear it at once; needs the coalesced undo.
   - Preview only, then a Commit button: nothing changes until confirmed; needs a second playback path and an extra click.
2. What is the smallest range that can be adjusted?
   - Whole bars (Recommended): fills, slides and cuts end at the bar line, nothing spills.
   - Beats (4 rows): finer, but a cut or slide row at the edge can belong to a hit outside the range.
   - Any rows: maximum freedom, most edge cases.
3. Hits you changed by hand inside the range, when the range is regenerated?
   - Keep them automatically (Recommended): safe, and the strip says how many were kept.
   - Overwrite unless locked: simpler mental model, but one knob move can erase hand work.
   - Ask each time: safe, breaks the live flow.
4. Where do the controls live?
   - Automatic strip under the pattern editor when the cursor is in a generated pattern, plus context menu and keys (Recommended): visible, live, no modal.
   - Context menu and a dialog only: less screen use, not live.
   - Beat Slicer panel only: no new surface, but the instrument editor covers the pattern.
5. Is the generator memory saved with the song?
   - Yes, on the pattern (Recommended): tweak again next week; costs a schema bump.
   - Session only: no schema change, lost on reload.
6. Patterns the generator did not make (breaks typed by hand with slice instruments)?
   - Not in the first version (Recommended): per-hit keys (Next / Previous Slice) still work there because they read the cell.
   - "Adopt as chop" action that builds the record from the cells: wider reach, more work and guesswork.
7. With split channels (kick / snare / hats lanes), what does a range tweak change?
   - All lanes of the region for those bars (Recommended): the beat stays one beat.
   - Only the selected channels: lets you keep the kicks and vary the hats; the backbone rule can break.
8. First version scope?
   - Ideas 1 to 6 (Recommended): range knobs, Character, Reroll, Original, Next / Previous Slice with audition, automatic lock.
   - Add the slice lane with locks (idea 10): waits for slicer Phase B item 4.
   - Add reverse and retrigger toggles too (ideas 8, 9): more per-format effect work.

### Owner answers (2026-12-03)

1. Knob move: **write live**. Cells rewritten while the knob moves, one undo step per gesture.
2. Smallest range: **beats (4 rows)**, not whole bars. Consequence: the generator must regenerate part of a bar without changing the rest of that bar. The per-bar stream (`chopBarStream`) must be split into per-beat streams, or the bar is generated in full and only the selected beats are written. Phase L1 decides which and proves that the same knob value gives the same beat back.
3. Hand-edited hits in range: **keep automatically** (cells that differ from generator output stay).
4. Controls: **automatic strip + context menu + keys**.
5. Generator memory: **saved on the pattern** (`Pattern.chopRegion`, schema version bump plus migration).
6. Hand-typed breaks: **"Adopt as chop" action is in scope** (context menu entry that turns a hand-typed break into a chop region).
7. Split channels: **all lanes of the region** change together.
8. Scope: **all of them**: ideas 1-6, plus the slice lane with per-hit locks (needs Slicer Phase B item 4 first), plus per-hit reverse and retrigger toggles.

Order that follows: Slicer Phase C, Variation controls, Slicer Phase B (item 1 writes `chopRegion`, item 4 feeds the slice lane), then L1 to L4, then Adopt, slice lane, reverse and retrigger.

## 6. Phased work order

Dependencies first. Nothing here starts before slicer Phase C (agent a64d65f9) and the
SLICER-VARIATION-CONTROLS row land: they own `BreakPatternGenerator.ts`, `chopRules.ts`,
`breakPatternToTracker.ts` and the Generate section, and the range knobs are those two
options. Slicer Phase B and this plan share one record: Phase B item 1 ("remembers the
patterns of its last Generate, ids held in component state") should be changed to "writes
`Pattern.chopRegion`", and Phase B item 4's lock list is `chopRegion.lockedRows`. Then
Phase B and this plan do not duplicate each other: Phase B = panel workflow (regenerate in
place, typed seed, preview, lock grid); this plan = pattern editor.

| Phase | Work | Files | Test | Needs |
|-------|------|-------|------|-------|
| L1 record + pure core | `ChopRegion` type; `Pattern.chopRegion`; `writeChopPattern` builds and stores it; pure `regenerateChopBars`, `expectedChopCells`, `handEditedRows`; split the "build cell options" part of `writeChopPattern` out so Generate and regenerate share it; schema bump | `src/types/tracker.ts`, new `src/lib/audio/chopRegion.ts`, `src/lib/audio/breakPatternToTracker.ts`, `src/hooks/useProjectPersistence.ts` (+ the schema constant it imports, + `src/lib/persistence/migrations/`) | vitest on the repo Amen: regenerating bars 2-3 with unchanged settings equals the full Generate cells; changed settings change only rows 32-63; knob there-and-back is cell-identical; a hand-edited row is reported and kept; a project without `chopRegion` loads unchanged | Phase C, Variation controls |
| L2 coalesced undo | optional coalesce key on `multiPatternEdit`; amend-top action in the history store | `src/stores/useTrackerStore.ts`, `src/stores/useHistoryStore.ts` | vitest: 20 edits with one key = one undo step whose undo restores the first "before"; a foreign edit in between splits the step; redo works | nothing; parallel with L1 |
| L3 hook + strip | `useChopRange` hook (range from selection, bar settings, rAF gate, coalesce key lifetime, Reroll / Original / Lock Range); `ChopStrip` component; mount as `ResponsivePanel` | new `src/hooks/tracker/useChopRange.ts`, new `src/components/tracker/ChopStrip.tsx`, `src/components/tracker/TrackerView.tsx`, `__tests__/onePanelTree.test.tsx` | component test: strip hidden without a region, shown with one; a knob change writes only range rows; one undo restores | L1, L2 |
| L4 per-hit commands | Next / Previous Slice (decode cell -> slice, both slice modes), audition through `playRow`; context menu "Chop" group; key bindings | new `src/engine/keyboard/commands/chop.ts`, the key-binding registry, `src/components/tracker/CellContextMenu.tsx`, pure decode helper in `chopRegion.ts` (added in L1 so L4 does not touch it) | vitest: stepping a hit changes instrument (instruments mode) or 9xx (offset mode) to the neighbour slice and wraps; a non-slice cell is left alone | L1; parallel with L3 (no shared files) |
| L5 second round | slice lane in the strip, hold to compare, reverse and retrigger toggles, rotate / shuffle | `ChopStrip.tsx`, `chop.ts`, Phase B's lane component | per item | Phase B item 4, owner decision 8 |
| Adopt as Chop (built 2026-12-03, agent b3d107e0) | context menu entry builds a `chopRegion` from typed cells; `adopted` flag keeps typed rows as kept, knob changes fill only free rows; one undo step | `src/types/tracker.ts`, `chopRegion.ts` (`adoptChopRegion`), `chopRegionLive.ts` (`adoptChopSource`), `breakPatternToTracker.ts` (`adoptChopPattern`), `useChopRange.ts` (`adoptChop`, `adoptChopCheck`), `CellContextMenu.tsx` | `chopAdopt.test.ts`, `adoptChopPattern.test.ts`: cells byte-equal, knob change keeps typed hits, undo restores no region | L1-L5 |

Parallel: L1 and L2 (disjoint files). Then L3 and L4 (disjoint files). L1 must not run
beside slicer Phase B or the Variation controls agent: all three edit
`breakPatternToTracker.ts`. Simplest order: Phase C -> Variation controls -> L1 (with L2
beside it) -> Phase B (now reading the record) beside L3 + L4.

Gate for every phase: `npm run type-check`, the phase's vitest files only
(`nice -n 19 npx vitest run <files> --maxWorkers=2`). No compile step.

Owner test after L3 + L4: LOCAL `http://localhost:5174/?quiet`. Load a break, Sample Editor
> Slicer > Detect > Generate Pattern, close the instrument editor, play. Select rows of
bars 3 and 4, turn Variation. PASS: only those bars change while playing, bars 1-2 stay,
turning the knob back restores the bars, Ctrl-Z once restores the pre-gesture beat. Retype
one hit, turn the knob again: PASS when that hit stays and the strip reports one kept hit.

## 7. Risks and open unknowns

- Variation and Fill Frequency do not exist yet. Today the mutation rule only fires on odd
  bars (`BreakPatternGenerator.ts:150`) and fills sit at fixed phrase bars. If the new knobs
  keep that shape, a selected even bar will not react to Variation and the live tweak feels
  broken. The Variation controls brief should require: every bar responds, per bar, drawing
  only from that bar's stream. This is the main dependency.
- Cross-bar state in the generator. Lines 160-255 of `BreakPatternGenerator.ts` were not
  read in full (other agents are editing them). Phrase-level rules (half-time on phrase
  bars 4-5, "chance per phrase" pitch drop) may read state from other bars. The L1 design
  (generate all bars with the stored per-bar settings, keep only range rows) stays correct
  either way, but per-bar settings must then be an input to the generator, not a
  post-filter. Check when Phase C lands.
- Which `AnnotatedBeatSlice` fields the generator reads. Seen: `hitClass`, `amp`, `bar`,
  `step`. The snapshot must hold every field it reads; confirm against the landed file.
- Cost of a live write. `syncBulkEdit` does a full-pattern OpenMPT sync and a Furnace
  per-cell loop per changed pattern (`useTrackerStore.ts:350-371`). Not measured at knob
  rate. Step 3 of the knob flow (skip equal output) should keep real writes rare; if it is
  still heavy, throttle writes to about 10 per second. Measure in L3 before tuning.
- Speed or tempo changed after Generate. Cells assume 16ths at the stored speed (ECx cut
  positions use it, `breakPatternToTracker.ts:116-122`). The record stores the speed; if
  the song speed differs the strip should say so rather than write wrong cuts.
- Deleted slice instruments. The record's instrument ids can go stale. Validate on use;
  missing ids disable the strip with a plain message.
- Native formats. `writeChopPattern` already drops 2xx and 9xx tricks for chip formats
  (`breakPatternToTracker.ts:86-91`); regenerate must apply the same rule (shared builder
  from L1 gives this).
- Formats with linked cells (hippel, Art of Noise, Buzzic, Composer 669) route edits
  through `pushEditAction` linking (`useTrackerStore.ts:296-320`); `multiPatternEdit` does
  not. Generated patterns are appended new patterns, so this is the same exposure Generate
  has today. Not examined further.
- Selection is single-pattern (section 2). A generation spans several 64-row patterns; a
  range tweak therefore works on one pattern's bars at a time. Acceptable for a first
  version; "whole generation" could be a later strip button.
- No preview or ghost layer in the grid: concluded from the field names in
  `src/engine/renderer/worker-types.ts` (theme and highlight fields only) and a grep; the
  renderer itself was not read. Same for "no mouse drag of cells" (idea 14): not verified.
- `DubDeckStrip` was named as the mounting precedent from the panel list in
  `onePanelTree.test.tsx`; its code was not read.
- Where the schema constant (`CURRENT_SCHEMA`, used at `useProjectPersistence.ts:130`) is
  defined was not looked up.
- Furnace user samples keep slices in local state (ledger SLICER-GAP); Generate fails there
  today, so live chop editing does not apply there until that gap closes.
