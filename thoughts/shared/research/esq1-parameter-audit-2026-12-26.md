# Ensoniq ESQ-1 (MAMEDOC, ES5503 "DOC" chip): control inventory, 2026-12-26

Engine that plays MAMEDOC: `ES5503Synth` (`src/engine/es5503/ES5503Synth.ts`, worklet with ES5503.wasm), created in
`src/engine/InstrumentFactory.ts` (case 'MAMEDOC') and `src/engine/registry/sdk/misc.ts` (id 'MAMEDOC').
Its whole parameter surface is `setParam`, 8 keys (`ES5503Param` 0 to 7). Values live in `instrument.parameters`.
Drawn panel: `src/components/instruments/hardware/ESQ1Hardware.tsx` (default view). Other view: the MAME page
(`controls/MAMEControls.tsx` with `MAMEDOCVoiceMatrix.tsx`), unchanged.
Ranges and choices come from `CHIP_SYNTH_DEFS.MAMEES5503` (`src/constants/chipParameters.ts`), the same table the MIDI routes are built from.
Test: `src/components/instruments/hardware/__tests__/esq1PanelReachesEngine.test.tsx`.

The real ESQ-1 has no knobs. The panel works like the machine: soft buttons around the display pick a value, the
data entry slider and the two step buttons change it. All values show in the display at all times.

| # | Control | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|---------|------|---------------|------------|----------------|-------------------|------------|--------|
| 1 | Waveform (8 built-in waves) | selector 0 to 7 | ES5503Synth.ts ES5503Param.WAVEFORM (0) | parameters.waveform | drawn panel only (see note) | soft button "Waveform" + Data Entry slider | mamedoc.waveform | exposed |
| 2 | Wave size | selector 0 to 7 | ES5503Param.WAVE_SIZE (1) | parameters.wave_size | drawn panel only | soft button "Wave Size" + Data Entry | mamedoc.wave_size | exposed |
| 3 | Resolution | selector 0 to 7 | ES5503Param.RESOLUTION (2) | parameters.resolution | drawn panel only | soft button "Resolution" + Data Entry | mamedoc.resolution | exposed |
| 4 | Oscillator mode | selector 0 to 3 | ES5503Param.OSC_MODE (3) | parameters.osc_mode | drawn panel only | soft button "Oscillator Mode" + Data Entry | mamedoc.osc_mode | exposed |
| 5 | Volume | slider 0 to 1 (chip 0 to 255) | ES5503Param.VOLUME (4) | parameters.volume | drawn panel only | slider "Volume" | mamedoc.volume | exposed |
| 6 | Number of oscillators | 1 to 32 | ES5503Param.NUM_OSCILLATORS (5) | parameters.num_oscillators | drawn panel only | soft button "Oscillators" + Data Entry | mamedoc.num_oscillators | exposed |
| 7 | Attack time | 0.001 to 5 s | ES5503Param.ATTACK_TIME (6) | parameters.attack_time | drawn panel only | soft button "Attack" + Data Entry | mamedoc.attack_time | exposed |
| 8 | Release time | 0.001 to 5 s | ES5503Param.RELEASE_TIME (7) | parameters.release_time | drawn panel only | soft button "Release" + Data Entry | mamedoc.release_time | exposed |

Result: 8 of 8 controls exposed.

Note on the editor column: before this panel no page of the MAMEDOC editor showed these 8 parameters at all. The MAME page
edits other things (see below). The drawn panel is now the place for them; the standalone MIDI page (`standalonePages.ts`,
prefix `mamedoc`) already listed them.
The data entry slider and the volume slider have no MIDI fast path (same shortcut as the D-50 sliders): a controller
moves the stored value, and the slider follows on the next render.

## Not applicable

- The 32 x 6 oscillator registers of `MAMEDOCVoiceMatrix` (frequency, volume, control, wavetable size and pointer) and the
  clock and ROM fields of `MAMEControls`: they write to the MAME core handle (`MAMEEngine.write`), not to the ES5503Synth
  that plays the instrument (`registry/sdk/misc.ts`: the MAME 'doc' core had no audio). They stay on the MAME page, not on the panel.
  Not checked: whether that page reaches any sound today.
- Real ESQ-1 pages the engine does not have, so their page buttons are not drawn: Oscillator 1 to 3 pages (octave, semitone,
  fine, wave, modulators), DCA 1 to 4, Filter (cutoff, resonance, keyboard, modulators), LFO 1 to 3, Envelope 1 to 4
  (four levels, four times, velocity and keyboard scaling), Modes (AM, sync, mono, glide, restart), Split / Layer.
- Master, MIDI, Control, Storage, Sequencer and Track buttons, Record / Stop / Play, Compare, Write, Bank and Program
  select, cartridge slot: no engine function (presets come from the preset browser).
- Pitch and modulation wheels, keyboard: played from the tracker keyboard and MIDI.
