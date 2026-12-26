# Sample instrument editor: inventory and new layout (2026-12-26)

Owner, 2026-12-26: "redesign the layout for the sample instrument editor its cluttered and hard to navigate
with everything on the same page" and "the sample instrument ux needs to be world class not messy".

Source read: `src/components/instruments/SampleEditor.tsx` (render), `SampleLoopEditor.tsx`,
`BeatSlicerPanel.tsx`, `editors/EnvelopeMapEditor.tsx`, `editors/SynthTypeDispatcher.tsx` (mount point).
Second check of the count: the reachability test reads the rendered buttons per page
(`__tests__/sampleEditorLoopDrag.test.tsx`, "every group is reachable on its page").

## What the best sample editors do, and what is taken

From their public manuals as I know them; not fetched again today, no artwork copied.

| Editor | How it divides the work | Taken here | Why |
|---|---|---|---|
| Ableton Live Simpler | Waveform always on top. Two tabs only: Sample and Controls. Mode switch (Classic, One-Shot, Slice) at the left of the waveform. | Waveform and transport never leave the screen; a page change swaps only the area below. Slices is a mode of the same waveform, not a separate window. | The waveform is the object being worked on; every page acts on it. |
| Renoise sampler | Tab row over one instrument: Keyzones, Waveform, Modulation, Effects. Destructive edit tools sit in a single toolbar row on the Waveform tab. | One tab row, one job per tab, one toolbar row per tab. Envelopes and Map are tabs of the instrument, not a block under the editor. | A tracker user knows this split; it scales to many tools. |
| Bitwig Sampler | Playback parameters (root, tune, loop, direction) grouped beside the waveform; destructive edits kept out of the device, in the audio editor. | The Sample page holds only how the sample plays (base note, rate, direction, loop). Everything that rewrites audio is on Edit or Effects. | Mixing "how it plays" with "what rewrites the file" was the main clutter. |
| Logic Quick Sampler | Empty state is a drop zone with plain words; source modes (Classic, One Shot, Slice, Recorder) as a top row; rare actions in one action menu. | Empty state says what to do in words and names the three ways in (drop, Load Sample, Generate). Recording sits with the other sources on Generate. Rare actions live in named menus. | A first-time user must find each task without a hint. |

Not taken: Simpler's hidden right-click-only actions (crop, reverse, normalise only in a context menu):
every action here keeps a visible home.

## The layout

Always in view, top to bottom: waveform (drop zone, selection, loop and slice handles, playhead), minimap
when zoomed, one transport row (Load or Replace Sample, Play, Undo, Redo, scroll, zoom, Show All, Zoom to
Selection, spectrum view, file format, Save to Disk, Remove), one info line (name, length, size, rate,
selection; or loading; or the empty-state sentence), the error line when there is one, the page tabs.

Pages (shared `TabStrip` from `src/components/ui`):

| Page | Job | Holds |
|---|---|---|
| Sample (default) | How the instrument plays the sample | Base Note, Playback Rate, Play Backwards, Loop (on, type, start, end, Snap, Find, Fit, Crossfade + length knob), Loop Fold, Loop Fold Cross-fade, Granular knobs (granular instruments), UADE panels, waveform mouse help |
| Edit | Rewrite the audio | Cut, Copy, Paste; menu Paste Special (Paste Replace, Paste Mix); Crop, Delete, Silence, Fade In, Fade Out; Normalize, Amplify, Reverse; menu More Edits (Length and Speed: Insert Silence, Resize, Resample, Speed, Grain Stretch, Beat Sync; Level: Volume +3 dB, -3 dB; Repair: Remove DC Offset). |
| Effects | Colour the sound | Reverb, Delay, Echo, Convolution; Compressor, Saturation; Equaliser 3 Bands; menu More Effects (Tone: Equaliser 10, Swept Filter, Exciter, Spectrum Filter; Clipboard as Modulator: 8 effects; Restore and Convert: Enhance, AmigaPal 8-Bit, Amiga Resampler, MPC Resampler); Repeat Last Effect at the right. Enhance and Spectrum Filter panels open below the row. |
| Generate | Make a sample | Record (microphone, input device, level meter, record with effects). Synthesize: MilkySynth, Additive Synth, Waveform Studio, Text to Speech. From This Sample: Separate Stems (panel), Audio to MIDI |
| Envelopes (Sampler) | Shape a note over time | Volume Envelope, Panning Envelope (unchanged editors) |
| Map (Sampler) | Which key plays which sample | Sample Map (unchanged editor) |
| Slices | Cut into slices | Beat Slicer panel (unchanged); markers and slice keys on the waveform while this page is open |

Page rules: a page change touches no state hook, so undo, selection, playhead, loop points and zoom stay,
and no sound stops. Sample, Edit, Effects and Generate stay mounted while hidden, so a pending Enhance,
Spectrum Filter or stem result survives. Envelopes, Map and Slices mount on their page: their data is in
the store (the slicer always mounted and unmounted with its button before, too).

## Inventory

Need: A always, O often, R rare. "Before" = place on the old single page.

| # | Control | Kind | Need | Before | Now |
|---|---|---|---|---|---|
| 1 | Waveform: click, drag select, double-click select all | canvas | A | top | top, unchanged |
| 2 | Waveform: start/end handles, loop handles | canvas | A | top | top, unchanged |
| 3 | Waveform: file drop | drop zone | O | top | top, unchanged |
| 4 | Waveform: Ctrl+Click granular position | canvas | R | top | top, unchanged |
| 5 | Waveform: slice markers, add/move, right-click and long-press slice menu, hit class labels | canvas + menu | O | top, slicer open | top, Slices page open |
| 6 | Minimap (zoomed) | canvas | O | under waveform | under waveform |
| 7 | Wheel zoom, Shift+Wheel scroll | mouse | A | waveform | unchanged |
| 8 | Loading spinner over waveform | status | A | waveform | unchanged, plus "Loading the sample..." in the info line |
| 9 | Replace (file picker) | button | A | toolbar | transport row: "Load Sample" when empty, "Replace Sample" otherwise |
| 10 | Play / Stop (Space) | button | A | toolbar, icon only | transport row, with the word |
| 11 | Remove sample | button | R | toolbar, red icon next to Play | transport row, far right, with the word |
| 12 | Undo (Ctrl+Z) + count | button | A | toolbar | transport row |
| 13 | Redo (Ctrl+Shift+Z) + count | button | A | toolbar | transport row |
| 14 | Scroll Left / Right | buttons | O | toolbar right | transport row |
| 15 | Zoom In (+) / Zoom Out (-) / zoom readout | buttons | A | toolbar right + info bar (twice) | transport row (readout once) |
| 16 | Show All (0) | button | O | toolbar, appeared only when zoomed | transport row, always there, disabled when not zoomed |
| 17 | Zoom to Selection | button | O | toolbar, appeared only with a selection | transport row, always there, disabled without a selection |
| 18 | Spectrum view toggle | button | R | toolbar | transport row |
| 19 | Export format select | select | O | toolbar | transport row |
| 20 | Export | button | O | toolbar | transport row, "Save to Disk" |
| 21 | Info: length, size, rate, channels, frames, selection | text | A | info bar | info line, plus the sample name |
| 22 | Sample name | text | A | header right | info line |
| 23 | Title "SAMPLE EDITOR" / "GRANULAR SAMPLE" | heading | - | header | removed: the editor shell already names the instrument (bold capitals broke the type rules) |
| 24 | Error message | alert | A | under header | under info line, role=alert |
| 25 | Empty-state sentence | text | A | info bar + bottom | info line (what to do) + Sample page (what the instrument type does) |
| 26 | Record: button, level meter, input device menu, Effects (record with master effects) | group | O | toolbar | Generate |
| 27 | Studio (Waveform Studio dialog) | button | O | toolbar | Generate, "Waveform Studio" |
| 28 | Cut (Ctrl+X), Copy (Ctrl+C), Paste (Ctrl+V) | buttons | A | toolbar Clipboard | Edit, Clipboard |
| 29 | Paste Replace, Paste Mix | buttons | O | toolbar Clipboard | Edit, menu Paste Special |
| 30 | Crop | button | A | toolbar Clipboard, icon only | Edit, Selection, with the word |
| 31 | Delete (Del) | button | A | toolbar Clipboard, icon only | Edit, Selection, with the word |
| 32 | Silence | button | O | toolbar Clipboard, icon only | Edit, Selection, with the word |
| 33 | Fade In, Fade Out | buttons | A | toolbar Processing, icon only | Edit, Selection, with the words |
| 34 | Volume +3 dB, -3 dB | buttons | O | toolbar Processing | Edit, menu More Edits, under Level |
| 35 | Reverse (audio) | button | O | toolbar Processing, icon only | Edit, with the word |
| 36 | Normalize | button | A | toolbar Processing, icon only | Edit, Level, with the word |
| 37 | Amplify (dialog) | button | O | toolbar Level | Edit, Level |
| 38 | DC Offset Removal | button | R | toolbar Processing, icon only | Edit, menu More Edits, under Repair, "Remove DC Offset" |
| 39 | Insert Silence, Resize, Resample (dialogs) | buttons | R | toolbar Length | Edit, menu More Edits, under Length and Speed |
| 40 | Speed (stretch dialog) | button | O | toolbar Length | Edit, menu More Edits, under Length and Speed |
| 41 | Grain Stretch | button | R | toolbar Length | Edit, menu More Edits, under Length and Speed |
| 42 | Beat Sync (dialog) | button | O | header | Edit, menu More Edits, under Length and Speed |
| 43 | Compressor, Saturation | buttons | O | toolbar Level | Effects, on the row |
| 44 | Swept Filter, Exciter, Equaliser 3, Equaliser 10 | buttons | O | toolbar Tone | Effects: Equaliser 3 on the row; Equaliser 10, Swept Filter, Exciter in menu More Effects, under Tone |
| 45 | Filter (spectrum filter panel) | toggle | O | header | Effects, menu More Effects, under Tone, "Spectrum Filter" (ticked while open) |
| 46 | Echo, Reverb, Convolution, Delay | buttons | A | toolbar Space | Effects, Space |
| 47 | Amplitude / Frequency / Phase Modulation, Flanger, Vocoder, Selective Equaliser, Paste Mix Stretched, Paste Mix Repeated | buttons | R | toolbar Clipboard as Modulator | Effects, menu More Effects, under Clipboard as Modulator |
| 48 | Enhance (panel) | toggle | O | header | Effects, menu More Effects, under Restore and Convert (ticked while open) |
| 49 | AmigaPal 8-bit (dialog) | button | O | toolbar Processing, icon only | Effects, menu More Effects, under Restore and Convert |
| 50 | Resample (Amiga resampler dialog) | button | R | header | Effects, menu More Effects, under Restore and Convert, "Amiga Resampler" |
| 51 | MPC (resampler dialog) | button | R | header | Effects, menu More Effects, under Restore and Convert, "MPC Resampler" |
| 52 | Repeat Last Effect | button | O | toolbar | Effects |
| 53 | Text to Speech | button | R | toolbar Create | Generate, Synthesize |
| 54 | Additive Synth | button | O | toolbar Create | Generate, Synthesize |
| 55 | MilkySynth | button | O | toolbar Create | Generate, Synthesize |
| 56 | Stems (panel) | toggle | R | header | Generate, From This Sample, "Separate Stems" |
| 57 | To MIDI (dialog) | button | R | header | Generate, From This Sample, "Audio to MIDI" |
| 58 | Base Note (note, octave) | selects | A | parameters panel | Sample |
| 59 | Playback rate | knob | O | parameters panel | Sample, "Playback Rate" |
| 60 | Reverse (play direction) | toggle | O | parameters panel | Sample, "Play Backwards" (no longer shares a name with the Reverse edit) |
| 61 | Loop: on, Forward, Ping-pong, start, end, Snap, Find, Fit, Crossfade, crossfade length | group | A | parameters panel | Sample |
| 62 | Loop Fold, Loop Fold Cross-fade | buttons | R | toolbar Loop | Sample, under the loop controls |
| 63 | Granular: Grain Size, Overlap, Density, Scan Position, Scan Speed, Random Pitch, Reverse Grains | knobs + toggle | A (granular) | parameters panel | Sample |
| 64 | UADE Live Params bar, UADE Paula Debugger | panels | R | panel grid | Sample |
| 65 | Mouse help line | text | R | bottom | Sample, bottom |
| 66 | Slicer toggle + Beat Slicer panel (detect, modes, slice edit, pattern maker, exports) | panel | O | header + under waveform | Slices page; the panel's own close button is gone, leaving the page closes it |
| 67 | Volume Envelope, Panning Envelope editors | editors | O | below the sample editor (Sampler) | Envelopes page |
| 68 | Sample Map editor | editor | R | below the envelopes (Sampler) | Map page |
| 69 | Keys: Space, Ctrl+Z, Ctrl+Shift+Z, Ctrl+X/C/V, Del, +, -, 0 | shortcuts | A | focus-gated on the editor | unchanged on every page |
| 70 | Hardware view switch (PT2 / FT2 sampler screens) | header toggle | R | editor shell header | unchanged |
| 71 | SoundFactory / Sonix controls | panels | R | below the editor | unchanged, below the pages |
| 72 | Dialogs: value, stretch, speech, echo, additive, effect, convolution, resamplers, To MIDI, AmigaPal, Beat Sync, Waveform Studio | dialogs | - | editor root | unchanged, editor root (open from any page) |

72 of 72 rows reachable. One row removed on purpose (23, a heading). Duplicates removed: zoom readout
(was shown twice).

## Clicks per task

Counted from the open editor with a sample loaded (first row: from the empty editor); the file picker and
drags on the waveform are the same before and after and not counted.

| Task | Before | After | Note |
|---|---|---|---|
| Load a sample and hear it | 2 (Replace, Play icon) | 2 (Load Sample, Play) | both buttons now carry words |
| Trim it | 1 (unlabelled Crop icon among about 60 controls) | 2 (Edit, Crop) | one more click, but a named button on a named page |
| Set a loop | 1, below the toolbar wall | 1, on the default page | loop controls are on screen when the editor opens |
| Tune it to the song | 2 (Base Note select, note) | 2 | on the default page |
| Add Reverb and undo it | 3 (Reverb, Apply, Undo) | 4 (Effects, Reverb, Apply, Undo) | Undo stays in the transport row on every page |
| Draw a volume envelope | 1 after scrolling past the whole editor | 2 (Envelopes, click in the envelope) | no scrolling |
| Cut it into slices | 2 (Slicer, Detect) | 2 (Slices, Detect) | |
| Generate a tone with MilkySynth | 2 (MilkySynth, Render into Sample) | 3 (Generate, MilkySynth, Render into Sample) | |
| Save it | 1 (Export) | 1 (Save to Disk) | |

Sum 15 before, 19 after. The four extra clicks are page changes; in return every page shows one row of
named controls where the old page showed about ten rows at once.

## Not done / open

- No fine-tune control exists in this editor (the sample has a `detune` field; the old page had no control
  for it either). Tuning is Base Note + Playback Rate, as before.
- Phone layout: the tab row wraps (TabStrip wraps by design); not looked at on a phone.


## Row width, measured (2026-12-26)

Measured in the owner's Chrome, modern theme with the wide IbmVga font, window 1724 px wide (the window
would not resize to 1280). Width each row needs: Edit 1178 px, Effects about 1080 px after Equaliser 10
moved into the menu (1230 px before), Generate 1166 px. A 1280 px window gives 1232 px, so each page is
one row. Group headings inside the rows were dropped for thin dividers to make this fit; the menus keep
the headings. Not viewed: a real 1280x720 window, a phone.