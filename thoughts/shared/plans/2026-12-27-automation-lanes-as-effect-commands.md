---
date: 2026-12-27
topic: Automation lanes stored as effect commands, shown as lanes or as commands
tags: [automation, lanes, effect-commands, amiga-hybrid, pattern-editor, design]
status: draft
ledger: AUTOMATION-LANES-ARE-EFFECT-COMMANDS (thoughts/spot/todos.md)
---

# Automation lanes as effect commands

Owner: "ideally automation lanes should be effect commands behind the scenes and the user could select if he
wants to see lanes or effect commands", and "the amiga raltime synth effect commands should work like in
protracker etc and we could add support for our automation lanes etc".

Design only. Nothing here is built or measured. Points marked UNVERIFIED were not read in the source.

## 1. How lanes work today

Two separate sets of data exist, and they only meet by one-way copies.

**The curve list (what a lane is today).**
- A lane is an `AutomationCurve`: pattern id, channel, parameter name, a list of points (row, value 0 to 1, optional
  handles), a mode (`steps`, `curve`, `keyframes`, `bezier`) and a blend (`replace`, `add`, `multiply`)
  (`src/types/automation.ts:9`, `:29`, `:44`, `:49`). Pattern id `song` is a lane counted in song rows across
  patterns (`:47`); channel -1 is a lane of the whole song (master effects, tempo, master volume).
- All curves live in one list in `useAutomationStore` (point edits `src/stores/useAutomationStore.ts:84-100`, lane copy
  and paste `:143-144`, recording `:166-168` and `:816`).
- The value at a row comes from `interpolateAutomationValue` (`src/types/automation.ts:147`).
- Playback: `AutomationPlayer.processPatternRow` reads every lane once per row and sends the value to its target
  (`src/engine/AutomationPlayer.ts:637`, `:669-672`, song lanes `:687-695`, blend `:729`). Panel knobs of non-Tone
  synths go through `holdKnobLane` (`src/engine/automation/knobLanePlayback.ts:42`); the X/Y pad through
  `playPadLanes` (`src/engine/automation/padLanePlayback.ts:69-96`).
- Recording: a moved knob writes one point per row (`src/hooks/useAutomationRecording.ts:62-69`); the pad writes three
  lanes, on, X and Y, on every row while the hand is down (`src/engine/automation/padLaneRecorder.ts:54-58`). One row
  is the finest step.
- Drawing: `buildLanesSnapshot` turns the curves into the `lanes` message the pattern grid renderers draw behind the
  notes (`src/lib/automation/laneSnapshot.ts:110`); editing is `LaneEditLayer.tsx`, `useLaneEditing.tsx` and
  `ChannelFocusLanes.tsx` in `src/components/tracker/`.
- Saving: the curve list is a field of the project, `automation` (`src/lib/song/snapshotSong.ts:96-99`,
  `src/lib/song/savedSong.ts:50-52`, `:159-170`), loaded by `loadCurves` (`src/lib/song/applySong.ts:229-230`).
- Undo: one step holds the whole curve list before and after (`src/stores/useHistoryStore.ts:109`, `:309`).

**The cells (effect commands).**
- Amiga Hybrid has two knob commands: 0x10 "Set a Knob" (code `S`, parameter number, value) and 0x11 "Slide a Knob"
  (code `Z`, parameter number, signed step added on every tick) (`src/engine/amigahybrid/amigaHybridCommands.ts:44-45`,
  `:282-283`, table `:287`; `docs/formats/amiga-hybrid-effects.md:24-25`). The engine plays them from the cells; it
  has no lane hook (grep of `AmigaHybridEngine.ts` and `hybridBuild.ts` for lane/automation: nothing).
- A .hyb cell holds one command (`docs/formats/amiga-hybrid-effects.md:3`). Accent and slide marks are saved as
  command 0x12, so marks beside another command are not saved (`amigaHybridCommands.ts:347-351`).

**The copies between them, each one-way.**
- `syncCurveToCells`: after a lane edit, volume, pan, cutoff and resonance lanes are written into cells of MOD, XM, IT
  and S3M songs; a hand edit in that slot is overwritten at the next lane edit
  (`src/lib/automation/syncCurveToCells.ts:12-21`, called from `useAutomationStore.ts:195-228`).
- `AutomationBaker`: at export the curves become effect commands of the target format, with warnings for what does
  not fit (`src/lib/export/AutomationBaker.ts:762`, `:788`).
- Captured lanes: lanes read out of a format's own effects carry a `sourceRef`, and a point edit is written back to
  the cell (`src/engine/automation/writeback/index.ts:7`).

So the same knob movement can today exist as a curve, as cells, or as both, and the two can disagree.

## 2. The one stored form

**Every automation value is a knob command in a pattern cell.** There are two commands, the two Hybrid already has:

- **Set**: the knob has this value from this row on.
- **Slide**: on every tick of this row the knob moves by this signed step.

Where the commands sit:

| Song | Where a knob command sits |
|------|---------------------------|
| Amiga Hybrid, a knob of the track's patch | The track's own command column, as `S` and `Z`. It is in the .hyb file. |
| Native project (.dbx), any lane target | A **knob column** of the channel: one column per parameter. The column header holds the parameter name, the blend mode and on/off; the cell holds only `S` or `Z` and the value. |
| Whole-song targets (channel -1 today) | Knob columns of the pattern itself, not of a channel. |
| MOD, XM, IT, S3M and other formats | Knob columns as in the native project (project-only), until step 7 makes the format's own commands the store for the parameters that have one. |

A knob column is new data on the pattern: `channel.knobColumns` (header) and a sparse per-row entry. It is not one of the
format's effect columns, so there is no limit on how many a channel has.

**How both views read and write it.**
- One function, `laneFromCells(pattern, channel, parameter)`, runs the Set and Slide commands of that parameter down
  the pattern, with the song's speed, and returns the points of the lane. It is the only reader. The lane drawing
  (`buildLanesSnapshot`), the player, the exporters and the MIDI export take its result where they take a stored
  curve today, so the `AutomationCurve` shape stays as the in-memory result and none of those files learn a new shape.
- One function, `cellsFromLane(points)`, is the only writer from the lane view: a drawn or moved point rewrites the
  Set and Slide commands of that parameter between the neighbouring points, as one pattern edit.
- The command view is the pattern grid as it is: the commands are typed, cut and pasted like any effect.
- `useAutomationStore.curves` stops being stored data. Its edit actions (`addPoint`, `movePoint`, presets, flip,
  smooth, thin) keep their names and become "read lane, change points, write cells".
- `syncCurveToCells` is removed in step 7: it is the second copy this design removes.

## 3. Curves, resolution, range, rounding

**Between two points.** Point at row A with value a, point at row B with value b:
- Row A holds `Set a`. Rows A+1 to B-1 hold `Slide` with the step that reaches b. Row B holds `Set b`, which also
  removes the rounding error of the slide.
- Because a cell holds one command per knob, the value is flat during row A and moves from row A+1. A point costs one
  flat row. Points on every row are plain Sets.
- A slide that would need less than one step per tick is written as Sets on the rows where the value changes.
- Shapes that are not straight (bezier, ease in, ease out, the presets sine and so on) become one Set per row. The
  drawn handles are not stored (open decision 2).
- Step lanes (the pad's on/X/Y, switches, option lists) are Sets only.

**Resolution.** Slide works per tick, Set per row. This is finer than today, where every lane is applied once per
row (`AutomationPlayer.ts:637`).

**Speed.** A slide moves per tick, so a speed command changes the slope of the rows it covers. The Set at the end
point keeps the end value right; the lane view shows the true shape because it runs the commands with the song's speed.

**Range and rounding.**
- Hybrid: the value byte is the knob's own value inside its own range, so nothing is lost for a Hybrid knob. The step
  of `Z` is -128 to 127 per tick.
- Native knob columns: value 0 to 65535 over the lane's 0 to 1 (four hex digits, the same width as Hybrid's
  parameter-plus-value). A lane value moves by at most 1/131070, not audible. With two digits (0 to 255) the worst
  error is 0.2 percent of the range, heard as steps on slow filter sweeps (open decision 3).

## 4. Collisions and formats with few columns

- **Several knobs on one row, native project and project-only columns**: no collision. Each parameter has its own column.
- **Amiga Hybrid**: one command per cell. A second knob, or a knob beside a normal command or beside an accent or
  slide mark, does not fit. This is the limit found today, and it is ours to change because the format is ours (open
  decision 1). Until decided, the lane edit is refused on that row: the lane shows a mark on the row and holds its
  previous value, and nothing is stored that the Amiga player would not play.
- **MOD (one effect column), XM (volume column plus one), S3M, IT**: steps 1 to 6 change nothing in what these files
  hold. Lanes are project-only knob columns, played by DEViLBOX, and `AutomationBaker` writes format commands at
  export with its existing warnings (`AutomationBaker.ts:788`). In step 7, volume, pan, cutoff and resonance lanes read
  and write the format's own commands (Cxx, the volume column, 8xx, Zxx), the same two-way path captured lanes use
  (`writeback/index.ts:7`). A row whose slot is taken by another command keeps the knob command in the project-only
  column, drawn with a "not in the file" mark, and the export names those rows.
- **A knob with no command in the format** (master effect, mixer, dub, pad, third-party synth knob): project-only
  column, in every format. It is never written into a format file as an invented command.
- **Lanes counted in song rows** (pattern id `song`): they stay stored curves for now. A pattern used twice in the
  order cannot hold two different values in its cells. This is the one exception to "one stored form".

## 5. Recording, undo, copy and paste, export

- **Recording from knobs and pads**: `recordPoint` (`useAutomationStore.ts:816`) and the pad recorder keep their
  callers and write a Set on the row, as today one per row. When the take ends, runs of rows with an even step are
  replaced by Slides (the existing run detector in `AutomationBaker.ts:839-850` is the model). A take over existing
  commands replaces those of the same knob only.
- **Undo**: a lane edit is a pattern edit, so it uses the pattern undo step. The `AUTOMATION_EDIT` step with the whole
  curve list (`useHistoryStore.ts:67`, `:109`) stays only for song lanes.
- **Copy and paste**: a block copied in the grid takes the knob columns inside the selection along. Lane copy and paste
  (`useAutomationStore.ts:143-144`) copies the commands of that one knob. UNVERIFIED: whether the grid clipboard
  carries lanes today; a grep of `useTrackerStore.ts` found no sign of it.
- **Export**: .hyb writes `S` and `Z` as it does now. MOD, XM, IT, S3M: `AutomationBaker` gets the lanes from
  `laneFromCells`. MIDI export the same. WAV and MP3 use the player. Every export names project-only commands it left out.
- **Collaboration**: knob columns travel with the pattern cells; the separate curve sync (`SongSyncLayer.ts`) stays
  for song lanes only.

## 6. Old songs

- At load, each stored curve becomes commands, as a numbered migration step beside the existing ones
  (`src/lib/song/savedSong.ts:163-169`), with a new project schema number and a helper in
  `src/lib/persistence/migrations/`.
- The conversion samples the old curve at the instants the old player applied it (once per row) and writes those
  values. Straight segments become Set, Slide, Set only where the slide gives the same per-row values; otherwise one
  Set per row. So the sound is the old sound to within the rounding of section 3.
- Blend mode, on/off and the lane's place in the channel go into the column header.
- Not converted, loaded and played as before: song lanes, and captured lanes (they already are cells).
- A Hybrid project whose lane targets a patch knob: converted into `S` and `Z` in the track's column where the cell is
  free; rows that do not fit follow decision 1. UNVERIFIED: whether such lanes exist in saved songs.
- The file is not rewritten until the user saves. An old DEViLBOX cannot read the new project; the schema number says so.

## 7. The view switch

- One setting: **Knob Changes Shown As: Lanes / Commands**. It replaces the on/off flag `showAutomationLanes`
  (`src/stores/useUIStore.ts:108`, default off `:378`, toggle `:562`) and sits where that flag is switched, with a
  keyboard command beside `focusChannelLanes` (`src/engine/keyboard/commands/view.ts:106`).
- **Lanes**: knob columns are hidden; each is drawn as a lane behind the notes and in the channel focus view, as today.
- **Commands**: knob columns are shown as grid columns, header with the knob's name, cells such as `S8000` and `Z0040`.
- Hybrid `S` and `Z` always stay visible in the track's command column, because they share it with the other
  commands. In lanes view their lane is drawn as well.
- One switch for the whole editor, not per channel. Default: open decision 4.

## 8. Build steps, in order

Each step ends with its tests green and the strict type-check. Tests are described here, not run.

1. **`laneFromCells` and `cellsFromLane`** as pure functions (new file in `src/lib/automation/`), with the Hybrid `S`
   and `Z` cell shape as the first input. Tests: Set then Slides then Set gives the expected value on every tick at
   speeds 3 and 6; write then read returns the same points; a ramp slower than one step per tick becomes Sets; a speed
   command in the middle changes the slope and not the end value.
2. **Hybrid lanes, read**: the lane of a Hybrid knob is drawn from the track's cells. Test: a .hyb fixture with `S` and
   `Z`; the `lanes` snapshot holds the same values the engine's parameter holds per tick (per-tick trace of the engine).
3. **Hybrid lanes, write**: drawing and recording a Hybrid knob writes `S` and `Z`; a taken cell follows decision 1.
   Tests: edit in the lane, read the cells; type a command, read the lane; a taken row is refused and marked; export
   to .hyb, load again, same cells.
4. **Knob columns in the native project**: the pattern data, the grid columns, typing, block copy and paste, pattern
   undo, save and load with the new schema number. Tests: save and load round trip; undo of a lane edit restores the
   cells; paste carries the columns.
5. **The store on top of cells**: `useAutomationStore` edit actions, `recordPoint` and the pad recorder write cells;
   `AutomationPlayer`, `buildLanesSnapshot`, `AutomationBaker` and the MIDI export read `laneFromCells`. Tests: the
   existing lane tests (`src/engine/automation/__tests__/padLanes.test.ts` and the lane tests of the store) pass
   unchanged in meaning; a recorded pad take plays back the same touches.
6. **Old songs**: the migration. Test, the gate for this step: for each saved song fixture with lanes, the value the old
   player sent per row and the value the new player sends on the first tick of that row differ by at most one step of
   the stored value; lanes with blend, a disabled lane and a pad take are among the fixtures.
7. **MOD, XM, IT, S3M two-way and removal of `syncCurveToCells`**. Tests: a volume lane on a MOD channel is Cxx in the
   cells and back; a taken slot goes to the project-only column and the export names it.
8. **The view switch** and its setting migration. Test: both views show the same data after an edit in the other.
   Owner check on `http://localhost:5174` (LOCAL): draw a lane on a Hybrid track, switch to Commands, change one
   value, switch back, the lane moved.

Steps 1 to 3 give the owner the Hybrid part alone and can be judged before the rest is started.

## 9. Open decisions for the owner

**1. Two commands wanted on one Hybrid row.**
- A. Give the .hyb track more command columns (a file version flag; old files play unchanged). Fixes the accent and
  slide marks beside a command too. Cost: work in the Amiga player and the exporter, some Amiga CPU per row, larger files.
  **Recommended**: every other answer leaves the browser and the Amiga playing different songs, or refuses edits.
- B. Keep one command per cell; refuse the second one and mark the row. Nothing new in the player; lanes of two knobs
  cannot move on the same row.
- C. Keep one command per cell; the extra ones live in project-only columns. Everything can be drawn, but it plays in
  DEViLBOX only and is left out of the .hyb.

**2. Shapes between points.**
- A. Straight ramps are Slides; every other shape becomes one Set per row; handles are not stored.
  **Recommended**: one set of data, nothing that can go stale. A curved shape is redrawn, not re-bent.
- B. Also keep the drawn points and handles as a hint beside the cells, dropped when the cells are changed by hand.
  Bezier stays editable; it is a second copy again, with the rule for when it is stale.
- C. Add a curved slide command. Compact; a new command in the Amiga player and in every exporter.

**3. Value width in native knob columns.**
- A. Four hex digits (0 to 65535). **Recommended**: old songs convert with no audible change, same cell width as Hybrid.
- B. Two hex digits (0 to 255), as a ProTracker parameter. Shorter cells; slow sweeps step audibly and old songs change slightly.

**4. Default of the view switch.**
- A. Lanes everywhere. **Recommended**: existing songs look as they do now; Hybrid `S` and `Z` are visible in the
  command column in any case.
- B. Commands everywhere. Closest to ProTracker; channels with many knob columns get wide.
- C. Commands in format songs (Hybrid, MOD and so on), lanes in native projects. Fits each kind of song; the look
  changes when a song is converted.

## File format: extra command columns in .hyb

Built 27 December 2026 after this design. Line numbers are those of the tree before the change. What differs from the text below:

- **At most 3 extra commands, not 7.** A grid cell has eight effect fields and a Hybrid command takes two of them, its
  parameters being two bytes. Extra 1 is effTyp3 with eff3 and eff4, extra 2 is effTyp5 with eff5 and eff6, extra 3 is
  effTyp7 with eff7 and eff8. The validator refuses more than 3.
- The accent and slide marks take one command of their own, in the first free column. A row with more than 4 commands is
  not saved in full, and the export warning says how many cells that concerns and why.
- A Set in an extra column beside a Note Delay in the first column is lost: it writes on tick 0, and the delayed note
  loads the patch over it.
- A file with room for extra commands that no cell uses any more is written as version 1 again once it is edited;
  an unedited file stays the same bytes.
- Not built yet: the grid does not show the extra columns (`effectCols` stays 1), and `cellsFromLane` still refuses a
  row that is taken. Both belong to the next steps.

**Bytes.** The format version (header 0x04) becomes 2, and header byte 0x0D, reserved until now, holds the number of extra
commands per cell, `x`, 1 to 3, the same for every
track and pattern. A cell is then `6 + 4x` bytes: the six bytes of
today, then `x` times

| Byte | Field |
|------|-------|
| 0 | command, 0 = none |
| 1 | zero |
| 2, 3 | first and second parameter |

Four bytes and not three, so that every parameter word stays on an even address and the core reads it with one
`move.w`, as it does now (`hy_core.s:987`). Pattern data is rows x tracks x (6 + 4x) bytes, still unpacked. All tables,
the pattern entry and every other header field stay as they are.

**Version.** The exporter writes version 2 only when a cell uses an extra command. Without one it writes version 1 with
0x0D = 0, so every song of today stays the same file, byte for byte. A new player takes both; version 1 with 0x0D not 0
stays an error.

**An old player with a new file.** It refuses the file and plays nothing wrong. `hy_validate.c:89` answers "unknown format
version", and `hy_validate.c:98` would refuse 0x0D by itself. The Workbench player calls it before it plays
(`workbench/player.c:449`), the wasm host before it loads. The core itself has no check: `hy_core.s:27-40` does not even name
the version field. So a program that calls the core without `hy_validate` would read the wider cells as noise. The disk
tool runs the validator when it builds a test disk (`tools/amiga-hybrid-disk.py:362`); a disk of an app export was not
checked.

**What the core reads.** One source for the Amiga and the browser: the wasm host runs the same 68k code.
- `hy_init`: `6 + 4x` into a free word of the work memory, `x` into a second one (`hy_core.s:356` and `:362` are free). No
  offset moves, so the constants of the wasm host (`amiga_hybrid_wasm.c:35-50`) stay right.
- `go_to` (`:907`): bytes per row from that word in place of `CELL_SIZE`.
- `tick` (`:973-996`): behind the command of the cell, the same table call for each extra command with the same d3 to d6 and
  a1/a2, then a3 is at the next cell. Order in a cell: note, first command, extra commands from left to right.
- `play_cell` reads the command to decide how a note starts (`:1060`, `:1070`, `:1072`, `:1080`, `:1112`). Slide to the Note (0x03),
  Note Delay (0x09) and the ProTracker commands 0x15 and 0x18 therefore stay first-column commands; the validator refuses them in an
  extra column. Only the acid note (0x12) is looked for in the extra commands too.

**Accent and slide marks beside another command.** They are command 0x12, and it does nothing on its own (`tab_commands` has
`cmd_none` for it); `play_cell` reads the bits at `:1080-1085`. In a version 2 cell the exporter puts 0x12 into an extra command
when the first one is taken, and `play_cell` takes the bits from whichever holds it. The parser turns it back into the marks
from any column. The refusal in `hybridAcidOfCell` (`amigaHybridCommands.ts:347`) then applies only when every column is full.

**Memory.** 4 bytes per track, row and extra command. One extra column on 5 tracks and 64 rows is 1,280 bytes a pattern on top
of 1,920. It is paid on empty rows too. Packing or a count per track would save it but would end the fixed cell address that
the grid's in-place writes use (`AmigaHybridParser.ts:74-94`).

**Time.** Not measured. Instructions counted by hand: an empty extra command about 5 per track and tick, a Slide a Knob about
50 (dispatch 11, `cmd_slide_param` 9, `find_param` 16, `store_param` 13, loop 2). As an estimate that is 60 to 100 cycles on a 68060, or 0.1 to
0.2 cycles per sample at 572 samples a tick, beside 6 to 21 for a voice (`cost-table.json`, control). A 68020 needs several times as many cycles.
A knob move also makes the core work out the pitch again (`store_param` writes `NO_PITCH`), as it does today.

**What changes, by file.**
- Core: `hy_core.s` `hy_init`, `go_to`, `tick`, `play_cell`; `hy_validate.c` `hy_validate` (version, 0x0D, `n * 6` at `:124`) and `bad_cell`
  (a second routine for one extra command); `hy_double.c:82-83` and `:130-140` (sample offsets in all columns).
- Wasm host: `hy_wasm_describe` (give `x`), `hy_wasm_decode_cells`, `hy_wasm_encode_cell`, `hy_wasm_reshape` (`:912`, version and 0x0D). `hy_wasm_replace`
  needs nothing: `same_layout` compares 0x0D, so another `x` is a full load. `mod_to_hyb.c` keeps writing version 1.
- App: `amigaHybridWasm.ts` (`HYBRID_CELL` becomes a size of the song), `AmigaHybridParser.ts` (`gridCell`, `effectCols`, cell offset, encode,
  decode), `AmigaHybridExporter.ts` (`FIELDS`, `changedShape`: `effTyp2` is refused today at `:51`), `hybridAcidOfCell`.
- Lanes: `cellsFromLane` tries the next free column where it now refuses the row (`src/lib/automation/hybridKnobLane.ts`).
- Sections 8.1, 8.4 and 10 of `2026-12-23-amiga-hybrid-synth-format.md`, and `docs/formats/amiga-hybrid-effects.md`.

**Two commands on one thing.** Vibrato (0x04) and arpeggio (0x05) both write the bend of the voice with a plain `move.w`, so the
one furthest to the right wins. The ProTracker commands were not read for this. Two Slides of the same knob in one cell add up.

### Found while writing step 1

- **An instrument number loads the whole patch again** (`play_cell`, `load_instrument`), so a knob falls back to the
  patch on that row. Sections 2 and 3 do not say this. Drawn lanes write a Set there; read lanes show the fall.
- **A Slide has whole steps per tick.** A slope that is not a whole number per tick is off by up to half a step times
  the ticks of the row (3 at speed 6) at a row's end. The next row corrects it, so it does not add up.
- The value is flat during the row of the first point, so the first Slide row covers two rows of the line.
- "Write then read returns the same points" holds for straight ramps with every row free. Curves, step lanes and
  ramps with taken rows come back as one point per command. The cells are the same in every case.

## Owner decisions, 27 December 2026 (asked by question dialog)

1. Two commands on one row: extra command columns in the .hyb file, with a version flag. The Amiga player gets them too.
2. Shapes: a straight ramp is a Slide; every other shape is one Set per row.
3. Value width: four hex digits.
4. Default view: COMMANDS EVERYWHERE (not the recommended lanes). Lanes are the view behind the switch.

These replace the options above wherever they differ.
