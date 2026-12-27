---
date: 2026-12-27
topic: Grid sequencer, drawn TB-303 view: inventory of the present grid (ledger SEQ303-HW-VIEW)
status: built, checks queued, looks not seen by anyone
---

# Grid sequencer: every control and action, and where it is in the drawn TB-303 view

Source read: `src/components/grid/GridSequencer.tsx`, `GridControls.tsx`, `GridCell.tsx` (cell, context menu),
`src/hooks/useGridPattern.ts`. Drawn view: `src/components/grid/GridHardwareView.tsx` (keys: `StepKeys` of
`hardware/AcidStepRow.tsx`, case: `TB303KeySection` of `hardware/TB303DevilFishPanel.tsx`).
Both views call the one `useGridPattern(channelIndex)` result held by `GridSequencer`.

Result: 36 rows. 31 reachable in the drawn view, 5 listed with a reason (rows 5, 20, 29, 31, 36). Rows 12 and 13 are reachable
but differ in a detail, named there.

| # | Present grid | Drawn view |
|---|---|---|
| 1 | Octave down / up (hold repeats), 1 to 6 | Same control bar, shown above both views. It sets the octave of the note keys. |
| 2 | Octave range readout | Same bar. |
| 3 | Steps select (4 to 64) | Same bar. The unit shows 16 steps a page; Page Back / Page Forward. |
| 4 | Apply All (step count to all patterns) | Same bar. |
| 5 | Zoom readout (cell size) | REASON: still shown in the bar, but it is the grid's cell size and means nothing for the drawn unit (the unit scales with PanelFill). |
| 6 | Scale select | Same bar. Note keys outside the scale are disabled (the grid hides those rows). |
| 7 | Root note select | Same bar; it shapes the scale. |
| 8 | MIDI learn button and panel | Same bar. |
| 9 | Random | Same bar. |
| 10 | Clear (all steps) | Same bar. |
| 11 | Click a cell: set the note | Step key, then a note key (Pitch Mode on). |
| 12 | Click the lit cell: clear the note | Rest key. DIFFERS: Rest uses the hook's `clearStep` and also clears the step's four flags; the grid click leaves them on the empty cell. |
| 13 | Note sounds when set | The note key plays while pressed (`usePanelKeys`). DIFFERS: plain note, without the step's accent and slide. |
| 14 | Shift+click: accent | Accent key. |
| 15 | Ctrl/Cmd+click: slide | Slide key. |
| 16 | Alt+click: octave 0, +1, -1 | Octave Down / Octave Up keys, one shift a press, within -1 to +1; the key's lamp is lit while the step is shifted. |
| 17 | Right-click menu: accent, slide, mute, hammer, octave +1 / 0 / -1, velocity slider, velocity 64 / 100 / 127 | Accent, Slide, Octave keys; Mute, Hammer buttons and Velocity knob in the strip under the unit. |
| 18 | Scroll wheel: velocity | Velocity knob (wheel and drag). |
| 19 | Arrow left / right: move over steps | Arrow left / right choose the step; Back / Next keys. |
| 20 | Arrow up / down: move over note rows | REASON: the unit has no note rows. The note keys are buttons in the tab order. |
| 21 | Enter: toggle the focused note | Enter on a focused note key writes it; Rest clears. |
| 22 | A: accent | Same key (shared `gridStepKey`). |
| 23 | S: slide | Same key. |
| 24 | T: tie | Same key, and the Tie button in the strip. Stored as the grid stores it: command 5 on the row before. |
| 25 | M: mute | Same key, and the Mute button. |
| 26 | H: hammer | Same key, and the Hammer button. |
| 27 | O: octave cycle | Same key. |
| 28 | V, + and -: velocity 100, plus 10, minus 10 | Same keys. |
| 29 | Step numbers with a brighter number every fourth step | REASON: the step keys carry their numbers; the unit has no beat print, none was invented. |
| 30 | Playhead: red line, lit step number, trail | The run lamp of the step key (`useStepPlayhead`). |
| 31 | View follows the playhead (smooth scroll) | REASON: the unit shows one page of 16; the page is not turned by itself. On another page no run lamp is lit. |
| 32 | Marks on a cell: accent colour, slide arrow, M, H, octave ring | Print on the step key: note with its octave, A, S, T, M, H. |
| 33 | Velocity ring on a cell | Velocity knob, for the chosen step only. |
| 34 | Cells sized to the window | The unit is zoomed to its room by PanelFill. |
| 35 | Legend (mouse and keyboard help) | One keyboard line in the strip; the keys carry their names. |
| 36 | Root note dot on the row label | REASON: the unit has no print for it. |
| - | MIDI controller mapped to the base octave | Lives in `GridSequencer`, runs in both views. |
| - | Acid generator button | Not wired in the present grid either (`onAcidGenerator` is never passed). |

## How the unit's keys meet the stored data (nothing invented)

- A step is a row of the channel. A note key writes `setNote(step, key, shift)` in the base octave and keeps the step's shift.
- The real unit's Down and Up transpose a step by an octave: that is the grid's per-step shift of -1, 0, +1 exactly.
- The 13th key (high C) is stored as C with the shift up; the data cannot tell it from C plus Up, so it then shows as C with Octave Up lit.
- Accent and slide are the step's flag columns (TD-3 commands 1 and 2); tie is command 5 on the row before; mute 3, hammer 4.
- Known limit taken over from the grid: `useGridPattern` clamps a note more than one octave from the base octave to the
  shift -1 or +1, so such a note is printed with the wrong octave in both views. Not changed here.
- Run / Stop is the transport. Time Mode, Function and the other keys of the unit that have no meaning here are drawn and dead, as in the instrument panel.
