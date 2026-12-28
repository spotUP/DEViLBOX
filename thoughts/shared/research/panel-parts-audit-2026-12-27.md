# Missing parts on the drawn panels of TR-808, VL-1, D-50, VFX (2026-12-27)

Method: engine parameter table (the structure that takes the values) against the keys the drawn panel writes, then the
real front panel against the drawing. "Reaches engine" is read from the code that consumes the key, not from a test run,
unless a test is named. Sources per synth are in each heading.

Result: no engine parameter is missing on any of the four drawings. What was wrong was labels (VL-1), a fallback value
(VL-1) and sixteen dead buttons (VFX). Nothing new was drawn, so no new control exists to test for save and reload.

## TR-808: 27 of 27 engine controls on the panel
Engine: `src/engine/io808/createIO808Instrument.ts` (`knob('<column>_<knob>')`), columns in `io808Columns.ts`.
Panel: `TR808Hardware.tsx` `instrumentConfig`. Proof of reach: `src/stores/instrument/__tests__/tr808KnobsReachEngine.test.ts`.

| Control | On panel | Reaches engine | Note |
|---|---|---|---|
| Level x11 (Bass Drum, Snare, Low/Mid/Hi Tom, Rim Shot, Hand Clap, Cow Bell, Cymbal, Open Hihat, Closed Hihat) | yes | yes | `<column>_level` |
| Bass Drum Tone, Decay | yes | yes | |
| Snare Tone, Snappy | yes | yes | |
| Low / Mid / Hi Tom Tuning | yes | yes | |
| Cymbal Tone, Decay | yes | yes | |
| Open Hihat Decay | yes | yes | |
| Selector switches x5 (Conga/Tom x3, Claves/Rim Shot, Maracas/Hand Clap) | yes | yes | `<column>_selector` |
| Accent level | yes | yes | `accent_level` |
| Master Volume | yes | yes | `master_volume` |
| 16 step buttons, drum choice by label, page Back / Forward | yes | yes (pattern cells) | usePanelSteps |
| Tempo, Fine | no | not applicable | song tempo belongs to the tracker |
| Mode selector, Instrument Select / Rhythm Track, Basic Variation A/B, Intro / Fill In, Auto Fill In, 1st / 2nd Part, Pre-Scale, Clear, Tap, Start / Stop | no | not applicable | the 808's own pattern memory is not emulated; the tracker pattern is the sequencer. Instrument Select is served by pressing a drum's label |
| Trigger outs, DIN sync, single outs | no | not applicable | no jacks in the app |

## VL-1: 15 of 15 engine controls on the panel
Engine: `public/vl1/VL1.worklet.js` `setParam` cases 0..14, `src/engine/vl1/VL1Synth.ts` `VL1Param`. Panel: `VL1Hardware.tsx`.

| Control | On panel | Reaches engine | Note |
|---|---|---|---|
| Sound (10 waveforms) | yes | yes | FIXED: names now from `VL1_SOUND_NAMES` (were abbreviated: Eng.Horn, E.Piano) |
| Attack, Decay, Sustain Level, Sustain Time, Release | yes | yes | the real unit takes these as digits of the calculator memory; drawn as sliders 0..9 |
| Vibrato, Tremolo | yes | yes | |
| Octave Low / Middle / High | yes | yes | |
| Tune | yes | yes | FIXED: unset value showed the middle, engine plays 1.0. FIXED 2026-12-28 (VL1-TUNE-LAW): Tune was a raw pitch factor 0..1; it is a half tone down to a half tone up around normal pitch now (Casio VL-1 operation manual, specifications: pitch control +-1/2 tone, +-100 cents), older songs are converted (schema 41) |
| Volume, Balance | yes | yes | |
| Rhythm (10) | yes | yes | FIXED: panel list had Swing and 4 Beat swapped against the engine, so each button played the other. Knob editor layout (`synthLayouts/vl1.ts`) had "Off, March, ..." shifted by one and values in tenths where the engine reads ninths: FIXED, same table |
| Rhythm Start / Stop | yes | yes | FIXED: glyph marks removed from the label |
| Tempo | yes | yes | the real unit has Tempo up / down keys, 19 steps; engine has 10 |
| Note keys (29) | no | open owner question | not drawn on purpose |
| Mode switch (Off / Play / Rec / Cal), One Key Play x2, Auto Play, Reset, Del, Memory Clear, Music (demo tune) | no | not applicable | recorder and demo are not in the engine; the tracker records |
| Calculator keys and display digits | no | not applicable | no sound function |
| Power lamp, speaker | drawn | not applicable | decoration |

Open, not done (needs eyes, no screenshots allowed in this task): slider captions VIB, TREM, VOL, BAL, SL, ST are
abbreviations (rule: full English labels); the column is 28 px wide and full words need a layout change. The panel is DOM
with raw `<button>` and `<input type="range">`, not an SVG drawing. Sound row grew by about 9 letters (full names): check
it still fits the 640 x 396 frame.

## VFX (MAMEVFX): 17 of 17 engine controls on the panel
Engine: `src/engine/vfx/VFXSynth.ts` `VFX_PARAM_DEFAULTS` (17 keys). Panel: `VFXHardware.tsx`.

| Control | On panel | Reaches engine | Note |
|---|---|---|---|
| Wave, Start, End | yes | yes | |
| Pitch, Fine | yes | yes | |
| Cutoff, Filter 2 (key `resonance`, the ES5506 second cutoff) | yes | yes | |
| Envelope Amount, Velocity Amount | yes | yes | labels were Env Amt, Vel Amt: FIXED |
| Attack, Decay, Sustain, Release | yes | yes | |
| Volume | yes | yes | `vfxPanelVolume.test.ts` |
| Chorus, Reverb, Delay | yes | stored, NOT audible | the ES5510 effect chip is not emulated (comment in VFXSynth.ts); the knobs save with the song but change no sound. OPEN |
| Page buttons Program, Edit, Sequencer, Song, Effects, Cartridge, MIDI, Master | yes, dim | not applicable | were dead and unmarked; FIXED: `data-inactive` + reason in the title, as the D-50 panel does |
| Program 1..8 | yes, dim | not applicable | no factory programs stored for this engine (presetOps has no VFX bank); marked the same way |
| Display soft buttons x6, data slider, up / down, bank buttons, patch select x2, pitch / mod wheels, keyboard | no | not applicable | the engine is the ES5506 voice with 17 values, not the VFX operating system; there are no pages to step through |

Open: the panel is a styled knob grid, not a drawing of the real VFX front. A real drawing needs the reference picture
and eyes; not started.

## D-50: 329 of 329 values and controls (128 of 128 rows), unchanged
Already inventoried: `thoughts/shared/research/d50-parameter-audit-2026-12-24.md`. The drawing reaches every row of
`engine/d50/d50Params.ts` from its pages (`d50PanelLikeThePhoto.test.tsx`, "reaches every value of the table from its
pages"). Four controls are drawn dim with a reason: Level Meter, Previous Patch, Next Patch, Help. The engine is still
the current one, not the real D-50 (row D50-REAL-ENGINE): the panel draws only what this engine takes. Nothing added.
