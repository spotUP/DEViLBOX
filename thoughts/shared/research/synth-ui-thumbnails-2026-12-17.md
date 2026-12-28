---
date: 2026-12-17
topic: Synth browser thumbnails of synths' own graphical UIs
status: done
---

# Synth UI thumbnails

Source of the list: `DEDICATED_UI_MAP` in `src/components/instruments/hardware/HardwareUIWrapper.tsx`
(the registry behind `hasHardwareUI` / the editor's "Hardware UI" toggle) plus the TB303 / DB-303 panel and
`HivelyHardware` routed from `src/components/instruments/editors/SynthTypeDispatcher.tsx`.

How to open any of them: create an instrument of that synth type, open the instrument editor; if the header shows
"Simple UI", press it to switch to "Hardware UI" (FM-1 / module panels open on the knob panel by default, see
`hardwareUIIsDefault`).

| synthType | UI component | Kind |
|---|---|---|
| TB303 | TB303 / DB-303 panel (editor default) | DOM faceplate |
| MAMETR707 | TR707Hardware | DOM faceplate + step sequencer |
| DrumMachine, TR808 | TR808Hardware | DOM faceplate + step sequencer |
| CZ101 | CZ101Hardware | DOM faceplate |
| DX7 | DexedHardwareUI | JUCE WASM canvas |
| OBXf | OBXfHardwareUI | JUCE WASM canvas |
| Odin2 | Odin2HardwareUI | JUCE WASM canvas |
| Helm | HelmHardwareUI | JUCE WASM canvas |
| Surge | SurgeHardwareUI | JUCE WASM canvas |
| Monique | MoniqueHardwareUI | JUCE WASM canvas |
| Amsynth | AmsynthHardwareUI | JUCE WASM canvas (bitmap skin) |
| MAMERSA | D50Hardware | SDL WASM canvas |
| MAMEVFX | VFXHardware | SDL WASM canvas |
| MAMEFZPCM, MAMEPS1SPU, MAMEZSG2, MAMEKS0164, MAMESWP00, MAMESWP20, MAMERolandGP | FZ / PS1SPU / ZSG2 / KS0164 / SWP00 / SWP20 / RolandGP Hardware | SDL WASM canvas |
| Plaits, Elements, Rings, Braids, Lace | *HardwareUI (MODULE_VIEW_SYNTHS: drawn eurorack panel) | DOM/SVG faceplate |
| Tulle, Bass303, DfdAcid, MiniTone303, Atek303, Chordism, Fm1Dub, KWasub, Fm1Amb, Monk | *HardwareUI (VIBE FM Mk1 panel, useFirmwareScreen) | DOM + firmware screen canvas |
| VL1 | VL1Hardware | DOM faceplate |
| V2, TunefishSynth, WaveSabreSynth, OidosSynth | V2 / Tunefish / WaveSabre router / Oidos Hardware | custom panels |
| HivelySynth | HivelyHardware (SynthTypeDispatcher) | DOM tracker-style editor |

Left out on purpose: MAME generic chips (`MAMEGenericHardware`), Buzz generic (`BuzzGenericHardware`), VSTBridge
generic panels — one shared parameter panel each, not a synth-specific look. Furnace chip editors
(`Furnace*Hardware`) and PT2/FT2 sample editors — shared per family across dozens of types, not a synth's own UI.

Capture method: the DEViLBOX tab was a hidden background tab, so macOS `screencapture` could not see it. Captured in
the page instead: the hardware UI element rasterised by Chrome itself (DOM cloned with computed styles into an SVG
foreignObject, canvases copied with `toDataURL`), with `requestAnimationFrame` shimmed on a worker timer so WASM UIs
paint while hidden. Thumbnails: `public/synth-thumbs/<synthType>.webp`, ~320 px wide, `manifest.json` maps type ->
file. Shown by `src/components/instruments/shared/CategorizedSynthSelector.tsx` via `src/hooks/useSynthThumbs.ts`.

## Result (2026-12-17)

20 of 42 captured and shipped in `public/synth-thumbs/` (320x240 or 320x180 webp, 1-17 KB each):
Atek303, Bass303, Chordism, DfdAcid, DX7, Fm1Amb, Fm1Dub, KWasub, MAMERSA, MAMETR707, MiniTone303, Monk,
Odin2, TB303, Tulle, Braids, Elements, Plaits, Rings, Lace (Eurorack panels cropped to the bright faceplate).

Not captured, and why:
- OBXf, Helm, Monique, Amsynth, TunefishSynth, OidosSynth, HivelySynth, WaveSabreSynth, V2: no hardware view
  mounted in `.synth-editor-content` within 9 s in the hidden tab (JUCE/WASM UIs need a visible tab or longer init).
- Surge: JUCE canvas painted only its tab bar while hidden.
- MAMEFZPCM, MAMEKS0164, MAMEPS1SPU, MAMEZSG2, MAMESWP00, MAMESWP20, MAMEVFX, MAMERolandGP, VL1: the view is a
  plain knob panel (no ROM loaded / generic layout), not worth a thumbnail.
- CZ101: hardware panel area rendered empty; DrumMachine and TR808: capture caught another instrument's editor
  (another agent changed the current instrument mid-shot). Retry these in a visible tab.

## Second pass (visible window)
Captured via a second 1280x800 Chrome window (claude-in-chrome screenshot + magick crop; instruments made through the
instrument store, editor opened with the Edit button): OBXf, Helm, Monique, CZ101 (renders fine in a visible tab), Plaits recropped (whole faceplate, no side panel).
Still missing:
- Amsynth: editor never offers the Hardware UI; UnifiedInstrumentEditor.tsx:221 has the Amsynth hardware route commented out ("knobs don't respond"), so only AMSynthControls shows.
- Surge: editor shows only the Scene/OSC tab bar, panel stays empty after 5 s, both Controls and Live toggles.
- TR808: editor shows simple knob controls, no Hardware UI toggle offered (DrumMachine not tried).
- TunefishSynth, OidosSynth, HivelySynth, WaveSabreSynth, V2: not attempted (tool-call budget).
- Rings, Elements, Braids, Lace, VibeHost: not recaptured (budget); Plaits shows the method (crop faceplate x46..277 at full scale, pad to 320x180).

## Not captured (agent 2026-12-17, commit 3749eb138a)
- DrumMachine: generic "Drum Machine (Legacy)" knob panel, no hardware view (same class as TR808).
- TunefishSynth: generic knob panel, no hardware view.
- V2: editor oscillator panels overlap (layout bug); no thumbnail until fixed.
- Caveats: VibeHost shot shows a black screen (no firmware loaded); WaveSabre header reads "Unknown".

## Hardware-UI pass (2026-12-17), not captured
- DrumMachine, TR808: no "Switch to Hardware UI" button; only the generic knob panel exists. No hardware UI.
- TunefishSynth: no hardware toggle; generic knob panel only.
- VL1: no hardware toggle; generic panel only.
- V2: no hardware toggle; the only UI (Oscillators tab) has overlapping panels: three oscillator cards overlap and Saw/Ring controls collide. BUG in V2 editor layout; thumbnail not shipped.
- MAMEVFX: no hardware toggle; shows ROMS MISSING register editor (needs vfx.zip), not a drawn panel.
- Captured (7): MAMEFZPCM, MAMEPS1SPU, MAMEZSG2, MAMEKS0164, MAMESWP00, MAMESWP20, MAMERolandGP. These open with HARDWARE UI already active (generic MAME chip panel, not a drawn faceplate).
