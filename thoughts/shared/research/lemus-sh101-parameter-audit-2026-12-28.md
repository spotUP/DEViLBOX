# Lemus SH-101 parameter audit - 2026-12-28

Upstream: https://github.com/lemus-dev/lemus @ cbbfb921ad9ddb9883ae058cafe2933d0f905153. Licence: AGPL-3.0; credit the lemus project.
Sources read: machines/sh101/plugin/PluginProcessor.cpp and .h, core/machine.*, voice_keys.h, midi.h, lines.h, voice.h, jack_board.h, lfo.h, osc_circuit.* (portamento, bender), docs/sequencer.md, docs/panel.json, sh101.cpp (ROM).

**Result: 48 of 48 controls exposed in the editor and by MIDI; the front is open** (owner: the machine's own GUI, upstream plugin/HardwareView.cpp, compiled to wasm; section "For the front").
43 are parameters: editor control in `src/components/instruments/controls/LemusMachineControls.tsx`, generated from `src/engine/lemus/sh101.ts`; MIDI and automation route `lemus.<key>`. Stored in `config.lemus.params[]` in this order.
"ROM" means: only the CPU reads it. Without the ROM it is marked "(needs ROM)" and does nothing.

| # | Control | Kind | Range (default) | Config key | Editor control | On the front | Needs |
|---|---|---|---|---|---|---|---|
| 1 | LFO Rate | continuous | 0 to 10 (5) | `lfo_rate` | Knob | slider | - |
| 2 | LFO Waveform | switch | 0 to 3 (0) | `lfo_wave` | CustomSelect | rotary switch | - |
| 3 | VCO Modulation | continuous | 0 to 10 (0) | `vco_mod` | Knob | slider | - |
| 4 | VCO Range | switch | 0 to 3 (1) | `range` | CustomSelect | rotary switch | - |
| 5 | Pulse Width | continuous | 0 to 10 (0) | `pulse_width` | Knob | slider | - |
| 6 | Pulse Width Source | switch | 0 to 2 (1) | `pwm_source` | CustomSelect | slide switch | - |
| 7 | Pulse Level | continuous | 0 to 10 (0) | `pulse_level` | Knob | slider | - |
| 8 | Sawtooth Level | continuous | 0 to 10 (10) | `saw_level` | Knob | slider | - |
| 9 | Sub Oscillator Level | continuous | 0 to 10 (4) | `sub_level` | Knob | slider | - |
| 10 | Noise Level | continuous | 0 to 10 (0) | `noise_level` | Knob | slider | - |
| 11 | Sub Oscillator | switch | 0 to 2 (1) | `sub_mode` | CustomSelect | slide switch | - |
| 12 | Filter Frequency | continuous | 0 to 10 (3.5) | `cutoff` | Knob | slider | - |
| 13 | Filter Resonance | continuous | 0 to 10 (3) | `resonance` | Knob | slider | - |
| 14 | Filter Envelope | continuous | 0 to 10 (5) | `vcf_env` | Knob | slider | - |
| 15 | Filter Modulation | continuous | 0 to 10 (0) | `vcf_mod` | Knob | slider | - |
| 16 | Filter Keyboard | continuous | 0 to 10 (5) | `vcf_kybd` | Knob | slider | - |
| 17 | Amplifier | switch | 0 to 1 (0) | `vca_mode` | CustomSelect | slide switch | - |
| 18 | Attack | continuous | 0 to 10 (0) | `attack` | Knob | slider | - |
| 19 | Decay | continuous | 0 to 10 (4) | `decay` | Knob | slider | - |
| 20 | Sustain | continuous | 0 to 10 (3) | `sustain` | Knob | slider | - |
| 21 | Release | continuous | 0 to 10 (2) | `release` | Knob | slider | - |
| 22 | Envelope Trigger | switch | 0 to 2 (0) | `trigger` | CustomSelect | slide switch | - |
| 23 | Volume | continuous | 0 to 10 (7) | `volume` | Knob | knob | - |
| 24 | Tune | continuous | -5 to 5 (0) | `tune` | Knob | knob | - |
| 25 | Portamento | continuous | 0 to 10 (0) | `portamento` | Knob | knob | - |
| 26 | Portamento Mode | switch | 0 to 2 (2) | `porta_mode` | CustomSelect | slide switch | - |
| 27 | Bender to VCO | continuous | 0 to 10 (2) | `bend_vco` | Knob | slider | - |
| 28 | Bender to Filter | continuous | 0 to 10 (0) | `bend_vcf` | Knob | slider | - |
| 29 | Bender LFO Modulation | continuous | 0 to 10 (5) | `lfo_mod_depth` | Knob | slider | - |
| 30 | Transpose | switch | 0 to 2 (1) | `transpose` | CustomSelect | slide switch | - |
| 31 | Bender | continuous | -1 to 1 (0) | `bender` | Knob | lever, sideways, springs back | - |
| 32 | Bender Push | switch | 0 to 1 (0) | `mod_push` | Toggle | the same lever pushed forward | - |
| 33 | Hold Pedal | switch | 0 to 1 (0) | `hold_pedal` | Toggle | none: rear jack for a pedal | - |
| 34 | Power | switch | 0 to 1 (1) | `power` | Toggle | rocker, rear | - |
| 35 | Load | button | 0 to 1 (0) | `btn_load` | button, held; right-click keeps it down | push button with LED | ROM |
| 36 | Play | button | 0 to 1 (0) | `btn_play` | button, held; right-click keeps it down | push button with LED | ROM |
| 37 | Arpeggio Down | button | 0 to 1 (0) | `btn_arp_down` | button, held; right-click keeps it down | push button with LED | ROM |
| 38 | Arpeggio Up and Down | button | 0 to 1 (0) | `btn_arp_updown` | button, held; right-click keeps it down | push button with LED | ROM |
| 39 | Arpeggio Up | button | 0 to 1 (0) | `btn_arp_up` | button, held; right-click keeps it down | push button with LED | ROM |
| 40 | Hold | button | 0 to 1 (0) | `btn_hold` | button, held; right-click keeps it down | push button with LED | ROM |
| 41 | Key Transpose | button | 0 to 1 (0) | `btn_key_transpose` | button, held; right-click keeps it down | push button with LED | ROM |
| 42 | Sync to Song | switch | 0 to 1 (0) | `sync` | Toggle | none: a cable in EXT CLK IN | ROM |
| 43 | Sync Step | switch | 0 to 5 (3) | `sync_clock` | CustomSelect | none: ours | ROM |
| 44 | Keyboard, 32 keys F3-C6 | keys | notes | tracker, keyboard, MIDI | played as notes | 32 keys | - |
| 45 | LEDs: Load, Play, Down, U&D, Up, Hold, Key Transpose | LED x 7 | on / off | `onLamps` bits 1-7 | lamps in the header row | LEDs | ROM |
| 46 | Modulator lamp (LFO rate) | LED | on / off | `onLamps` bit 8 | lamp | LED beside LFO RATE | - |
| 47 | Gate | read-out | on / off | `onLamps` bit 0 | lamp | none on the unit | - |
| 48 | Sequence memory, 100 steps | battery memory | 100 bytes | `lemus.state` | saved with the instrument by useLemusLive | none | ROM |

## The front (2026-12-29): the machine's own panel

Upstream's `plugin/HardwareView.cpp`, unchanged, compiled to `public/lemus-ui/sh101` (`juce-wasm/lemus-ui/machines/sh101`), shown by `src/components/instruments/hardware/lemus/LemusRomPanel.tsx`. `lemusSh101Panel.test.tsx` moves each row from its place on the panel.

- 42 of the 43 parameters have their control on the panel; Hold Pedal has none (a jack for a pedal), it stays in the editor. Sync to Song and Sync Step are the SYNC button in the bar under the panel. Keys, the seven LEDs, the Modulator lamp: on the panel. Gate: the word GATE in the bar's status line.
- POWER: upstream's view took its click at an arrow head under the bender, not at the rocker it draws (a fall-through in its constructor). Mended here with one `break` (2026-12-29, named in `lemus-wasm/upstream/COMMIT`); upstream's newest commit (7620196b, 2026-12-29) still has the fault.
- Legends: upstream asks the computer for Helvetica Neue; the browser build gives it Nimbus Sans Bold (`juce-wasm/lemus-ui/fonts/README.md`).
- Status line with the ROM: "KCV 0.000 V" does not move, the engine reports no key voltage; VCO and VCF readings are left out. Without the ROM the line reads "VOICE MODE (no CPU ROM)".
- Without the ROM the keys play, the buttons are pressed without effect, and the sentence with "Load CPU ROM" stands above the panel.

## Not applicable (with the reason)

- CV IN, GATE IN, CV OUT, GATE OUT (rear): not connected upstream.
- MOD GRIP (two jacks): the grip is the Bender Push here.
- EXT CLK IN: Sync to Song stands for the cable.
- OUTPUT and PHONES: the instrument's own output.
- DC IN: no sound function.
- Power LED: the Power parameter.
- Service trimmers: not modelled as controls upstream; the voice plays its "Real unit" calibration.
- Brand logos: not drawn.

## Notes and steps

- Without the ROM notes go to the synth board (core/voice_keys.h): newest note with Gate and Trigger, else the lowest; a repeated note drops the gate for 3 ms.
- Notes 41 to 96 are the keys at TRANSPOSE L, M and H with RANGE at 8'. Beyond them the key voltage goes on, as if the keyboard were longer (ours): notes sound where they are written, and glide and filter follow. With the ROM the keyboard folds them by octaves, as upstream.
- Tracker slide flag: the note joins the one before without a gap. It glides if Portamento is On or Auto. Hammer does the same: the glide belongs to PORTAMENTO. The unit has no accent and no velocity.
- A note end and a note start at the same instant get a gap of 3 ms (with the ROM: until the firmware lets the gate go, 15 ms at most).
- RANDOM on the LFO stands still without the ROM: the firmware steps it.

## For the front (upstream's own GUI over a bridge)

- Positions, sizes and legends: upstream machines/sh101/docs/panel.json (570 x 310 mm, 345 elements).
- 19 sliders, 3 knobs, 2 rotary and 6 slide switches, 7 buttons with LEDs, 32 keys, the bender lever (sideways: `bender`, forward: `mod_push`), Power at the rear, 11 jacks.
- `mod_push` is on or off: the grip has a switch.
- Buttons: 1 while pressed, 0 after; the engine keeps a short press long enough for the firmware. Two at once are needed (Hold with a key, Key Transpose with a key), so a press must be able to stay.
- The 32 keys are notes 53 (F3) to 84 (C6) in both modes: send them as notes (`usePluginKeys`); with the ROM the engine presses the unit's own keys with them.
- Without the ROM: keys play, the seven buttons are marked, the sentence and the button "Load CPU ROM" stay in sight (`SH101.rom.missing`, `showRomDialogForInstrument`).

## Measured (shipped wasm, Emscripten 5.0.0)

- Bit equal to the native reference in all 9 workloads (`lemus-wasm/tools/compare.mjs`): upstream's bench without the ROM, and a program of our own in the CPU (`lemus-wasm/tools/test-programs.json`) for the ROM path.
- Size 111634 bytes. CPU on the cloud machine (Xeon 2.1 GHz, Node 22), share of real time: 3 to 17 %.
- Pitch within 0.5 cents on notes 24 to 108. Trim -1 dB: Default -16.4 dBFS RMS in the first 0.25 s of C3.
- 13 presets, on one line within 1 dB of Default, each different from every other by more than -20 dB.
- Not proven: the real CPU ROM (none here), so its sequencer, arpeggiator, buttons and sync are untested with the real program; sound in a browser; the live editor.
