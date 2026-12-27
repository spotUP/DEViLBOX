# Ensoniq Mirage (MAMEES5503, bare ES5503 "DOC" chip): control inventory, 2026-12-27

Engine: `ES5503Synth` (`src/engine/es5503/ES5503Synth.ts`, worklet with ES5503.wasm). Its whole parameter surface is
`setParam`, 8 keys (`ES5503Param` 0 to 7). Values live in `instrument.parameters`. The same engine plays MAMEDOC, whose
panel is the ESQ-1 (`esq1-parameter-audit-2026-12-26.md`); the bare chip gets the other ES5503 machine, the Mirage.
Drawn panel: `src/components/instruments/hardware/MirageHardware.tsx` (default view). Other view: the plain chip editor
(`controls/ChipSynthControls.tsx`: knob groups, presets, ROM banks, macros, wavetables, scope), unchanged in content.
Ranges and choices: `CHIP_SYNTH_DEFS.MAMEES5503` (`src/constants/chipParameters.ts`), shared helper `hardware/es5503PanelValues.ts`.
Test: `src/components/instruments/hardware/__tests__/miragePanelReachesEngine.test.tsx`.

The real Mirage has no knobs: a two-digit display, Parameter and Value keys, number keys, On / Up and Off / Down.
The panel works that way. A printed parameter list beside the keys shows all eight values at all times; each row is also
dragged (or stepped with the arrow keys) to set its value.

| # | Control | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|---------|------|---------------|------------|----------------|-------------------|------------|--------|
| 1 | Waveform | selector 0 to 7 | ES5503Param.WAVEFORM (0) | parameters.waveform | chip editor select | number key 1 + step keys; list row "Waveform" | mamees5503.waveform | exposed |
| 2 | Wave size | selector 0 to 7 | ES5503Param.WAVE_SIZE (1) | parameters.wave_size | chip editor select | number key 2; row "Wave Size" | mamees5503.wave_size | exposed |
| 3 | Resolution | selector 0 to 7 | ES5503Param.RESOLUTION (2) | parameters.resolution | chip editor select | number key 3; row "Resolution" | mamees5503.resolution | exposed |
| 4 | Oscillator mode | selector 0 to 3 | ES5503Param.OSC_MODE (3) | parameters.osc_mode | chip editor select | number key 4; row "Oscillator Mode" | mamees5503.osc_mode | exposed |
| 5 | Volume | 0 to 1 (chip 0 to 255) | ES5503Param.VOLUME (4) | parameters.volume | chip editor knob | number key 5; row "Volume" | mamees5503.volume | exposed |
| 6 | Number of oscillators | 1 to 32 | ES5503Param.NUM_OSCILLATORS (5) | parameters.num_oscillators | chip editor knob | number key 6; row "Oscillators" | mamees5503.num_oscillators | exposed |
| 7 | Attack time | 0.001 to 5 s | ES5503Param.ATTACK_TIME (6) | parameters.attack_time | chip editor knob | number key 7; row "Attack" | mamees5503.attack_time | exposed |
| 8 | Release time | 0.001 to 5 s | ES5503Param.RELEASE_TIME (7) | parameters.release_time | chip editor knob | number key 8; row "Release" | mamees5503.release_time | exposed |

Result: 8 of 8 controls exposed. The 61 drawn keys (C2 to C7) play the instrument (`KeyBed`).

## Not applicable

- The Mirage's own parameter numbers (21 to 99), its sampling keys (Sample Upper / Lower), Load, Program, Sequencer
  Record / Play, Cancel, Enter, the disk drive: the engine has no sampler, sequencer or disk. Not drawn. The numbers 1 to 8
  are this panel's own, and number keys 9 and 0 are not drawn because no parameter answers them.
- Pitch and modulation wheels: not drawn; played from MIDI.
- Filter and its envelopes (the Mirage's analogue filters): the engine has none.

## Not checked

- The layout against a photo of the real panel: drawn from memory of the machine (black case, two-digit red display,
  key pad, 61 keys). Key positions and print are not measured from a picture.
- The look in a real browser.
