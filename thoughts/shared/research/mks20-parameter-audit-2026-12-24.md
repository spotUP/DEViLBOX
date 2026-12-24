# Roland SA piano (MKS-20 panel, synth type MAMERSA) parameter audit — 2026-12-24

Upstream engine: librdpiano by Giulio Zausa, vendored in `juce-wasm/rdpiano/` (bridge `RdPianoSynth.cpp`); commit and licence not recorded in the tree (unknown).
Sources read:
- Engine: `juce-wasm/rdpiano/RdPianoSynth.cpp` (enum `ParamId` line 118, `setParameter` 336-370, effect chain 425-532, MCU handshake 240-250, embind list 629-649), `public/rdpiano/RdPiano.worklet.js` (message types), `src/engine/rdpiano/RdPianoSynth.ts`, `src/constants/chipParameters.ts` (`MAMERSA`), `src/constants/factoryPresets/mame.ts`.
- Device: Wikipedia, "Roland MKS-20" (https://en.wikipedia.org/wiki/Roland_MKS-20), read 2026-12-24. The owner's manual and service notes exist on manualslib.com but their page text could not be read (viewer pages hold no text; no file was downloaded). Every device fact below that Wikipedia does not state is marked unknown.

Result: 12 of 26 rows exposed (all 12 controls that the engine has: 11 chip parameters, the voice select counted as two rows). 14 not applicable, reasons below. No row is missing.

"Editor control" = the data-driven chip editor (`ChipSynthControls`, fed by `CHIP_SYNTH_DEFS.MAMERSA`). "Faceplate" = `src/components/instruments/hardware/MKS20Hardware.tsx`. Both write `instrument.parameters.<key>`, which reaches `RdPianoSynth.setParam` (`SynthTypeDispatcher.handleChipParamChange` -> `ToneEngine.updateMAMEChipParam`).

| # | Control (panel name) | Kind | Source line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|----------------------|------|-------------|------------|----------------|-------------------|------------|--------|
| 1 | Voice select, 8 MKS-20 voices (Piano 1-3, Harpsichord, Clavi, Vibraphone, E. Piano 1-2) | buttons | Wikipedia; cpp `selectPatch` 283, `PATCHES` 0-7 | `parameters.preset` 0-7 | Select "Preset" | 8 PushButton + Led, row "MKS-20" | `mamersa.preset` | exposed |
| 2 | Voice select, 8 MK-80 voices (not on the MKS-20; the engine carries the Rhodes MK-80 ROM set) | buttons | cpp `PATCHES` 8-15 | `parameters.preset` 8-15 | Select "Preset" | 8 PushButton + Led, row "MK-80" | `mamersa.preset` | exposed |
| 3 | Chorus on/off (device: "stereo chorus"; a separate on/off switch on the device is unknown) | button + LED | cpp 338, 451 | `parameters.chorusEnabled` | Toggle "Chorus" | PushButton + Led | `mamersa.chorusEnabled` | exposed |
| 4 | Chorus Rate (engine 0-14; device range unknown) | knob | Wikipedia "adjustable rate"; cpp 341, 431 | `parameters.chorusRate` | Knob "Chorus Rate" | EurorackKnob | `mamersa.chorusRate` | exposed |
| 5 | Chorus Depth (engine 0-14) | knob | Wikipedia; cpp 344, 432 | `parameters.chorusDepth` | Knob "Chorus Depth" | EurorackKnob | `mamersa.chorusDepth` | exposed |
| 6 | Tremolo on/off | button + LED | cpp 356, 518 | `parameters.tremoloEnabled` | Toggle "Tremolo" | PushButton + Led | `mamersa.tremoloEnabled` | exposed |
| 7 | Tremolo Rate (engine 0-14) | knob | Wikipedia "adjustable rate"; cpp 359, 519 | `parameters.tremoloRate` | Knob "Tremolo Rate" | EurorackKnob | `mamersa.tremoloRate` | exposed |
| 8 | Tremolo Depth (engine 0-14) | knob | Wikipedia; cpp 362, 520 | `parameters.tremoloDepth` | Knob "Tremolo Depth" | EurorackKnob | `mamersa.tremoloDepth` | exposed |
| 9 | Phaser on/off (engine "EFX"; Wikipedia names no phaser on the MKS-20, so this is an engine control, drawn as its own section) | button + LED | cpp 347, 464 | `parameters.efxEnabled` | Toggle "Phaser" | PushButton + Led | `mamersa.efxEnabled` | exposed |
| 10 | Phaser Rate (0-1, table index 0-127) | knob | cpp 350, 439 | `parameters.phaserRate` | Knob "Phaser Rate" | EurorackKnob | `mamersa.phaserRate` | exposed |
| 11 | Phaser Depth (0-1) | knob | cpp 353, 440 | `parameters.phaserDepth` | Knob "Phaser Depth" | EurorackKnob | `mamersa.phaserDepth` | exposed |
| 12 | Volume (a volume control on the device front is unknown; engine output gain 0-1) | knob | cpp 365, 474 | `parameters.volume` | Knob "Volume" | EurorackKnob | `mamersa.volume` | exposed |
| 13 | 56 variations, seven per voice | memory | Wikipedia | | | | | not applicable |
| 14 | Voice preserve on/off | switch | Wikipedia | | | | | not applicable |
| 15 | Equalizer bass (shelving, 100 Hz) | slider | Wikipedia | | | | | not applicable |
| 16 | Equalizer middle (parametric, sweepable: gain and frequency) | sliders | Wikipedia | | | | | not applicable |
| 17 | Equalizer treble (shelving, 10 kHz) | slider | Wikipedia | | | | | not applicable |
| 18 | Alpha dial | encoder | Wikipedia | | | | | not applicable |
| 19 | Tune | setting | cpp 245-246 (handshake bytes); front-panel control unknown | | | | | not applicable |
| 20 | MIDI message light | LED | Wikipedia | | | | | not applicable |
| 21 | Headphone jack | jack | Wikipedia | | | | | not applicable |
| 22 | M-16C memory cartridge port | slot | Wikipedia | | | | | not applicable |
| 23 | MIDI in and thru (rear) | jacks | Wikipedia | | | | n/a (notes, pitch bend and control changes arrive through the tracker and `controlChange` / `pitchBend`) | not applicable |
| 24 | Outputs: stereo 1/4 inch and XLR (rear) | jacks | Wikipedia | | | | | not applicable |
| 25 | Output level switch, three positions (rear) | switch | Wikipedia | | | | | not applicable |
| 26 | Display, MIDI channel setting, power switch, any other front button | unknown | not stated by the source read | | | | | not applicable |

## Not applicable (one line each, with the reason)

- 56 variations: the wasm `PATCHES` table holds 16 voices and no variation data; what a variation stores is unknown (no source read).
- Voice preserve: `selectPatch` reloads the sounds at once; the wasm has no such switch.
- Equalizer bass, middle, treble: the wasm has one fixed filter (`midEQ_`: 350 Hz, Q 0.2, +8 dB, cpp 155 and 532) with no parameter. A real equalizer needs new DSP and a wasm build; not drawn, so no dead control.
- Alpha dial: it edits the value of the chosen setting on the device; here each setting has its own knob.
- Tune: the wasm sends tune bytes 0, 0 once in the MCU handshake and has no setter; a tune control needs a wasm change.
- MIDI message light: no MIDI-activity signal reaches the panel; a lamp that never lights would be a dead control.
- Headphone jack, outputs, output level switch: audio leaves through the DEViLBOX mixer.
- Memory cartridge port: no cartridge data or emulation in the wasm.
- MIDI in and thru: DEViLBOX delivers notes and controllers itself.
- Display, MIDI channel, power switch, other buttons: not stated by the source that could be read, so not drawn. The panel is an original drawing in rack proportions, not a copy of the real layout.

## Notes

- The editor knobs of all chip synths (`ChipSynthControls`) carry no `paramKey`; the `mamersa.*` routes are reached from the panel knobs (`paramKey`) and the MIDI parameter list (`MAMERSA_NKS_PARAMETERS`, which replaces the wrong generic poly-synth list).
- Plots (synth-port step 7): no envelope, filter or oscillator parameter exists (ROM piano); chorus, tremolo and phaser have rate and depth only, with laws inside `spaced.cpp` / `phaser.cpp` tables. No plot added; the editor scope views remain.
- `D50Hardware.tsx` is no longer mapped to any synth type (the `D50` type has no entry in `DEDICATED_UI_MAP`). Kept: `src/constants/synthLayouts/d50.ts` names it as its reference.
- Test: `src/components/instruments/hardware/__tests__/mks20PanelReachesEngine.test.tsx`.
