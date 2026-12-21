---
date: 2026-12-21
topic: Synth-editor visualizers as display windows in the 303 (silver) themes
ledger: SILVER-SYNTH-LCD (thoughts/spot/todos.md)
status: code done, type-check and unit test pass, NOT seen in the page (browser extension was not connected)
---

# Synth-editor visualizers in the 303 themes

Owner: "the synth editors needs to lcd style that we use in the pattern editor for the visualizers in the 303 themes".

## How it works

- `src/components/visualization/plotDisplay.ts` is the one colour source. `plotDisplay()` returns the display of the
  current theme (window, grid tone, four print tones) or null for every theme that is not a 303 look. It reads the theme
  object and caches by theme id, so a per-frame draw costs one comparison; no `getComputedStyle`.
- Drawers call `clearPlot(ctx, w, h, background)`, `plotGrid(color)`, `plotInk(color, trace)`, `plotInkAlpha`, `plotWindow`.
  Outside the 303 looks each returns the colour passed in (through `resolveColor`, as before), so other themes draw as before.
- Under a 303 look `clearPlot` clears the canvas to transparent and sets `data-lcd` on it. The window, glass gradient and
  sunk edge are CSS: `src/components/mobile-mock/silverVisualizerLook.ts`, `silverVisualizerCss(night)`, with the same
  numbers as `lcdCss` of the pattern editor. A canvas inside a `.viz-frame` stays clear and the frame is the window.
- Trace slots: 0 print (main trace, labels), 1 instrument tone (hover, selection, loop marker, modulated or compared
  curve), 2 volume tone (reference lines, warning), 3 effect tone (error, release).
- Colour lights: the theme object of `silver-mock-colour-*` carries the same display fields, so they follow.

## Not wired in yet

`silverAppLook.tsx` was closed to this task. It needs:

```ts
import { silverVisualizerCss } from './silverVisualizerLook';
// in lookCss(), one line after `${lcdCss(rig !== null)}`:
${silverVisualizerCss(rig !== null)}
```

Until then a 303 look shows the new print colours on a transparent canvas over whatever is behind it.

## Inventory

Shared drawers (converted; importer counts from the import graph of `src/components/instruments`):

| Visualizer | File | Colours came from | State |
|---|---|---|---|
| Waveform line (5 importers) | instruments/shared/WaveformLineCanvas.tsx | props + CSS vars | converted |
| Envelope (13) | instruments/shared/EnvelopeVisualization.tsx | CSS vars | converted |
| Filter response (5) | instruments/shared/FilterFrequencyResponse.tsx | props + CSS vars | converted |
| Harmonic bars (3) | instruments/shared/HarmonicBarsCanvas.tsx | props | converted |
| Bar chart (5) | instruments/shared/BarChart.tsx | props | converted |
| Waveform thumbnail (6) | instruments/shared/WaveformThumbnail.tsx | props | converted |
| Sequence editor (4) | instruments/shared/SequenceEditor.tsx | props + CSS vars | converted |
| Curve canvas (19) | instruments/curves/CurveCanvas.tsx | CSS vars | converted; `darkScreen` mode left (fixed hardware screen) |
| Oscilloscope | visualization/InstrumentOscilloscope.tsx | props | converted |
| Channel oscilloscope | visualization/ChannelOscilloscope.tsx | props | converted |
| MAME oscilloscope | visualization/MAMEOscilloscope.tsx | props | converted |
| LFO | visualization/LFOVisualizer.tsx | props | converted (`alpha:false` dropped) |
| Live filter curve | visualization/LiveFilterCurve.tsx | props | converted (`alpha:false` dropped) |

One-off canvases (converted):

| Visualizer | File | State |
|---|---|---|
| DB303 scope + filter curve (TB-303 editor) | instruments/controls/JC303StyledKnobPanel.tsx (DB303Scope only) | converted; no glow under a 303 look |
| Macro editor | instruments/editors/MacroEditor.tsx | converted |
| MAME macro editor | instruments/editors/MAMEMacroEditor.tsx | converted |
| Wavetable draw canvas, live panels | instruments/editors/wavetable/DrawCanvas.tsx, LivePanels.tsx | converted |
| Geonkick envelope | instruments/controls/GeonkickEnvelopeCanvas.tsx | converted |
| Modular scope | instruments/synths/modular/widgets/ModuleScopeCanvas.tsx | converted |
| Sample spectrum filter | instruments/SampleSpectrumFilter.tsx | converted |
| Furnace waveform canvas | instruments/editors/FurnaceEditor.tsx (about line 1455) | converted |
| Cinter4, DeltaMusic1, DeltaMusic2, DigMug, JamCracker, Jxs, MaxTrax, RonKlaren, Sawteeth, SidMon, Sonix, SoundMon, SunTronicSynth waveform and table canvases | instruments/controls/<name>Controls.tsx | converted by script; they repaint on their next draw, not at the moment of a theme switch (no `useThemeRevision` added) |

Left, with reason:

| Visualizer | File | Reason |
|---|---|---|
| CMI waveform, harmonics, envelope pages | instruments/controls/CMIControls.tsx | drawn as the Fairlight's own green monitor: a real device's screen. Owner may overrule. |
| VFX filter response | instruments/editors/MAMEVFXFilterVisualizer.tsx | SVG, not canvas; colours in SVG props. Not done: needs `plotInk` in the props and a marked wrapper. |
| Sample editor waveform, AmigaPal, AmiResampler, MpcResampler | instruments/SampleEditor.tsx and modals | sample tools, not synth editors; not looked at. |
| ReBirth panel | instruments/controls/ReBirth303Controls.tsx, rebirth/* | drawn original panel |
| Hardware faceplates and firmware screens | instruments/hardware/* (Amsynth, Dexed, Fm1Dub, FT2Hardware, Helm, KWasub, Monique, OBXf, Odin2, PT2Hardware, Surge, VibeHost, useFirmwareScreen), SunVoxFramebufferView | the device's own screen |
| TB-303 panel controls | JC303StyledKnobPanel.tsx outside DB303Scope | brief: leave alone |

## Checks

- `npm run type-check:fast`: clean after the last edit.
- `src/components/visualization/__tests__/plotDisplay.test.ts`: 6 of 6 pass (non-silver returns the passed colours and fills; day and night inks and window; CSS day and night, no size property).
- The CSS parses in Chrome to 5 rules for day and 5 for night (read-only probe through the DEViLBOX MCP).
- NOT done: any look at the page, the crop comparison against the pattern editor, the non-silver before/after picture,
  and the owner's pictures. The claude-in-chrome extension reported "Browser extension is not connected" and no browser
  was listed; the only reachable page was another session's tab, which was left untouched.
