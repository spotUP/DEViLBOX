---
date: 2026-12-12
topic: Sample / synth editor control heights
status: fixed (unverified on screen)
---

# Editor control heights

Owner report: "some buttons/dropdowns have different height in the sample/synth editor".

## Shared components (why not one global fix)

| Component | Classes | Height |
|-----------|---------|--------|
| `CustomSelect` default trigger | `h-6` + border | 24px (fixed) |
| `Button size="sm"` (`.btn-sm`) | `padding: 4px 8px`, 10px text, line-height 1.5 (15px), no border | 23px text, 20-22px icon-only; grows with caller `py-*`/border |
| `Button variant="compact"` | 2px pad, 9px text, line-height 1, 1px border | 15px |

`.btn-sm` has no fixed height by design: 1092 `size="sm"` call sites, many pass `py-2 text-sm`
(MIDI dialogs, TD3 dialog, FactoryPanel `flex-col`) and at least 7 pass `h-3`..`h-5`.
A global `height` breaks the tall ones; a global `min-height: 1.5rem` breaks the small ones.
So the fix sets 24px (= `CustomSelect` `h-6`) per row, not in `.btn-sm`.

Heights below: padding-y + content (text line-height or icon) + border-y, border-box.

## Sample editor, main toolbar (`SampleEditor.tsx`, row div gets `[&_button]:h-6 [&_button]:py-0`)

| Control | Before | After |
|---------|--------|-------|
| Replace / Studio / Record / Effects / Export (Button sm, text + 12-13px icon) | 23 | 24 |
| Play, Remove (Button sm, 14px icon only) | 22 | 24 |
| Record input-device button (12px icon only) | 20 | 24 |
| IconBtn (undo/redo, clipboard, processing, zoom; `p-1.5` + 13-14px icon) | 25-26 | 24 (`p-1.5` -> `px-1.5`) |
| Paste Replace ... Additive Synth (ghost sm text) | 23 | 24 |
| Export format CustomSelect (`className="input"`: 8px pad, 14px text, border) | 39 | 24 (default trigger) |

## Sample editor, header row (Beat Slicer, Spectrum Filter, etc., same row variant)

| Control | Before | After |
|---------|--------|-------|
| Toggle buttons with `border` (`px-2 py-1`, 10px text) | 25 | 24 |
| Active toggle (no border) | 23 | 24 |

## Synth editor header (`shared/EditorHeader.tsx`, right group)

| Control | Before | After |
|---------|--------|-------|
| STD / BAKE / PRO / WAV (`p-1.5` + border, 15px text) | 29 | 24 (`h-6 py-0`) |
| LIVE / Mono / Poly / UNBAKE (`p-1.5`, ring, no border) | 27 | 24 |
| Help (`p-1.5` + 16px icon) | 28 | 24 (`h-6 w-6 p-0`) |
| Presets trigger (`presets/PresetDropdown.tsx`, `py-1.5 text-sm` + border) | 34 | 24 (`h-6 py-0 text-[10px]`) |
| "No Presets" placeholder | 34 | 24 |

Also removed `font-bold` from the header button labels (no bold button text).
PresetDropdown is also used by `drumpad/PadEditor.tsx` (embedded synth editor) and
`editors/InstrumentPresetManager.tsx`: same 24px trigger there.

## Synth editor controls (`shared/SelectControl.tsx`)

| Control | Before | After |
|---------|--------|-------|
| SelectControl CustomSelect (`py-0.5`, 10px text, border) | 21 | 24 (`h-6`) |
| SegmentButton (`py-1 text-xs`) | 24 | unchanged |

## Left as is

- Synth type CustomSelect in EditorHeader title column (`text-sm`, 30px): title-sized, own column.
- Sampler Base Note pair (`className="input"`, 39px): the two selects match each other; they sit
  above a Knob, not beside buttons.
- Viz header segment (`px-2 py-1 text-xs`): already 24px.
- Per-synth editors under `editors/**` beyond the shared header: not audited row by row.
