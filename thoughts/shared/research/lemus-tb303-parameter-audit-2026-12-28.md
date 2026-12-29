# Lemus TB-303 parameter audit - 2026-12-28

Upstream: https://github.com/lemus-dev/lemus @ cbbfb921ad9ddb9883ae058cafe2933d0f905153. Licence: AGPL-3.0; credit the lemus project.
Sources read: machines/tb303/plugin/PluginProcessor.cpp and .h, PowerSwitch.h, core/machine.*, midi.h, voice.h, units.h, trims.h, tempoclock.h, docs/panel.json, tb303.cpp (ROM).

**Result: 47 of 47 controls exposed: 44 parameters in the editor, on the machine's own panel and by MIDI; the LEDs and the gate as lamps; the pattern memory saved with the instrument.**
The panel is upstream's own GUI (plugin/HardwareView.cpp and HardwareService.cpp) compiled to `public/lemus-ui/tb303` (2026-12-29); section "The front".
44 are parameters: editor control in `src/components/instruments/controls/LemusMachineControls.tsx`, generated from `src/engine/lemus/tb303.ts`; MIDI and automation route `lemus.<key>`. Stored in `config.lemus.params[]` in this order.
"ROM" means: only the CPU reads it. Without the ROM it is marked "(needs ROM)" and does nothing.

| # | Control | Kind | Range (default) | Config key | Editor control | On the front | Needs |
|---|---|---|---|---|---|---|---|
| 1 | Tuning | continuous | -5 to 5 (0) | `tuning` | Knob | knob | - |
| 2 | Cut Off Frequency | continuous | 0 to 10 (5) | `cutoff` | Knob | knob | - |
| 3 | Resonance | continuous | 0 to 10 (5) | `resonance` | Knob | knob | - |
| 4 | Envelope Modulation | continuous | 0 to 10 (5) | `env_mod` | Knob | knob | - |
| 5 | Decay | continuous | 0 to 10 (5) | `decay` | Knob | knob | - |
| 6 | Accent | continuous | 0 to 10 (5) | `accent` | Knob | knob | - |
| 7 | Volume | continuous | 0 to 10 (7) | `volume` | Knob | knob | - |
| 8 | Waveform | switch | 0 to 1 (0) | `waveform` | CustomSelect | slide switch, rear (upstream draws it at the rear edge) | - |
| 9 | Unit | switch | 0 to 7 (0) | `unit` | CustomSelect | SERVICE view: arrows and list | - |
| 10 | Full Cut Off | continuous | 1200 to 3000 (2300) | `full_cutoff` | Knob | SERVICE view: VR3 slider | - |
| 11 | TM3 Filter Frequency | continuous | 0 to 10 (5) | `tm3` | Knob | SERVICE view: trimmer and slider | - |
| 12 | TM4 Tune | continuous | 0 to 10 (2.2175068) | `tm4` | Knob | SERVICE view: trimmer and slider | - |
| 13 | TM5 Octave Width | continuous | 0 to 10 (2.092805) | `tm5` | Knob | SERVICE view: trimmer and slider | - |
| 14 | TM6 Control Voltage | continuous | 0 to 10 (5) | `tm6` | Knob | SERVICE view: trimmer and slider | - |
| 15 | TM1 Tempo | continuous | 0 to 10 (5) | `tm1` | Knob | SERVICE view: trimmer and slider | ROM |
| 16 | TM2 Scan Clock | continuous | 0 to 10 (5) | `tm2` | Knob | SERVICE view: trimmer and slider | ROM |
| 17 | Tempo | continuous | 0 to 10 (4.2) | `tempo` | Knob | knob | ROM |
| 18 | Mode | switch | 0 to 3 (2) | `mode` | CustomSelect | rotary switch | ROM |
| 19 | Track / Pattern Group | switch | 0 to 6 (0) | `track` | CustomSelect | rotary switch | ROM |
| 20 | Run | switch | 0 to 1 (0) | `run` | Toggle | RUN/STOP key with LED | ROM |
| 21 | Sync to Song | switch | 0 to 1 (0) | `sync` | Toggle | SYNC on the panel's bar | ROM |
| 22 | Key C | button | 0 to 1 (0) | `key_c` | button, held; right-click keeps it down | key with LED | - (a note without the ROM) |
| 23 | Key C# | button | 0 to 1 (0) | `key_cs` | button, held; right-click keeps it down | key with LED | - (a note without the ROM) |
| 24 | Key D | button | 0 to 1 (0) | `key_d` | button, held; right-click keeps it down | key with LED | - (a note without the ROM) |
| 25 | Key D# | button | 0 to 1 (0) | `key_ds` | button, held; right-click keeps it down | key with LED | - (a note without the ROM) |
| 26 | Key E | button | 0 to 1 (0) | `key_e` | button, held; right-click keeps it down | key with LED | - (a note without the ROM) |
| 27 | Key F | button | 0 to 1 (0) | `key_f` | button, held; right-click keeps it down | key with LED | - (a note without the ROM) |
| 28 | Key F# | button | 0 to 1 (0) | `key_fs` | button, held; right-click keeps it down | key with LED | - (a note without the ROM) |
| 29 | Key G | button | 0 to 1 (0) | `key_g` | button, held; right-click keeps it down | key with LED | - (a note without the ROM) |
| 30 | Key G# | button | 0 to 1 (0) | `key_gs` | button, held; right-click keeps it down | key with LED | - (a note without the ROM) |
| 31 | Key A | button | 0 to 1 (0) | `key_a` | button, held; right-click keeps it down | key with LED | - (a note without the ROM) |
| 32 | Key A# | button | 0 to 1 (0) | `key_as` | button, held; right-click keeps it down | key with LED | - (a note without the ROM) |
| 33 | Key B | button | 0 to 1 (0) | `key_b` | button, held; right-click keeps it down | key with LED | - (a note without the ROM) |
| 34 | Key C High | button | 0 to 1 (0) | `key_c2` | button, held; right-click keeps it down | key with LED | - (a note without the ROM) |
| 35 | Transpose Down | button | 0 to 1 (0) | `key_down` | button, held; right-click keeps it down | key with LED | ROM |
| 36 | Transpose Up | button | 0 to 1 (0) | `key_up` | button, held; right-click keeps it down | key with LED | ROM |
| 37 | Accent Key | button | 0 to 1 (0) | `key_accent` | button, held; right-click keeps it down | key with LED | ROM |
| 38 | Slide Key | button | 0 to 1 (0) | `key_slide` | button, held; right-click keeps it down | key with LED | ROM |
| 39 | Pattern Clear | button | 0 to 1 (0) | `key_clear` | button, held; right-click keeps it down | key | ROM |
| 40 | Function | button | 0 to 1 (0) | `key_function` | button, held; right-click keeps it down | key with LED | ROM |
| 41 | Pitch Mode | button | 0 to 1 (0) | `key_pitch_mode` | button, held; right-click keeps it down | key with LED | ROM |
| 42 | Time Mode | button | 0 to 1 (0) | `key_time_mode` | button, held; right-click keeps it down | key with LED | ROM |
| 43 | Back | button | 0 to 1 (0) | `key_back` | button, held; right-click keeps it down | key | ROM |
| 44 | Tap | button | 0 to 1 (0) | `key_tap` | button, held; right-click keeps it down | key | ROM |
| 45 | LEDs: 13 notes, Down, Up, Accent, Slide, Pitch Mode, Time Mode, Function, Run | LED x 21 | on / off | `onLamps` bits 1-21 | lamps in the header row | LEDs | ROM |
| 46 | Gate | read-out | on / off | `onLamps` bit 0 | lamp | GATE in the panel's status line | - |
| 47 | Pattern memory, 64 patterns and 7 tracks | battery memory | 1536 bytes | `lemus.state` | saved with the instrument by useLemusLive | none | ROM |

## Not applicable (with the reason)

- MIX IN: not modelled upstream.
- CV and GATE out, HEADPHONE, OUTPUT, DC 9V: no function here; OUTPUT is the instrument's own output.
- SYNC IN: Sync to Song stands for the plug.
- Unit "AV": upstream keeps it for sessions saved with an older version and does not list it. Factory v1 to v3, which it lists, came in with the panel (2026-12-29).
- Sustain pedal (CC 64): upstream's way for a DAW to slide into the same note; the slide flag does it.
- Brand marks: not drawn.

## Notes and steps

- Notes always drive the voice, with or without the ROM; with it the unit's own pattern sounds while no note plays.
- Accent from velocity 100, as upstream and as DB303; the tracker's accent flag sets it, a plain note stays under it. Velocity does nothing else.
- Slide flag: GATE stays high and the CV glides (the CPU's SLIDE line, the 22 ms RC of the circuit). Hammer: GATE stays high, no glide. Neither: a new gate, also when the next note starts at the same instant. Tie: the replayer sends no new note.
- Plain notes are held for 80 % of the row, as the TB303 and Buzz3o3 instruments (TrackerReplayer.synthGateSeconds).
- Keys of the computer or MIDI keyboard pressed while another is held slide, as on the other 303s (td3Step.ts).
- Pitch effects of the tracker bend the oscillator through its calibration. The pitch is not limited to the six bits of the unit's DAC (notes 13 to 76).
- Choosing a Unit turns TM3, TM4, TM5 and Full Cut Off to where that unit has them (upstream chooseUnit); in the table as `alongWith`. A MIDI route or an automation lane on Unit changes its parts only.

## The front (upstream's own GUI over a bridge)

- Positions, sizes and legends: upstream machines/tb303/docs/panel.json (300 x 142 mm, 263 elements, rear panel included).
- 8 knobs (Tuning, Cut Off, Resonance, Env Mod, Decay, Accent, Tempo, Volume with the power switch at its left stop), 2 rotary switches (Mode, Track / Pattern Group), 24 keys (the 23 `key_*` and RUN/STOP), 21 LEDs, Waveform at the rear edge.
- RUN/STOP toggles `run`.
- Keys are parameters that are 1 while pressed; the engine keeps a short press long enough for the firmware. Two at once are needed (a pattern key with Pattern Clear, Tap with Accent or Slide), so a press must be able to stay.
- The six trimmers, Full Cut Off and Unit are in the panel's SERVICE view, on the circuit boards and as sliders.
- SERVICE's scope, counter and meter: the worklet does not send signals from inside the circuit, so the panel runs upstream's voice on the same settings and on the note the worklet reports (lamp word, bits 22 to 30), unheard, while SERVICE is open. Measured: A2 on Factory reads 110.00 Hz and 2.750 V. The scan clock (TP2) shows only with the ROM, as upstream.
- While SERVICE is open the panel takes about 25 ms of the main thread per frame on the cloud machine (Xeon 2.1 GHz); closed and at rest it draws nothing.
- Without the ROM the 13 note keys play C2 to C3 (owner, 2026-12-29), the other keys do nothing; with it the CPU reads all of them. One hook decides it for the editor and the front: `hardware/lemus/useLemusPanelKeys.ts` (`press(param, on)`; false: write the parameter).
- The sentence and the button "Load CPU ROM" stay in sight (`TB303.rom.missing`, `showRomDialogForInstrument`).

## Measured (shipped wasm, Emscripten 5.0.0)

- Again on 2026-12-29 after Factory v1 to v3 and the note in the lamp word: bit equal in all 12 workloads, the three units included.
- Bit equal to the native reference in all 12 workloads (`lemus-wasm/tools/compare.mjs`): upstream's bench without the ROM, and a program of our own in the CPU (`lemus-wasm/tools/test-programs.json`) for the ROM path.
- Size 103617 bytes. CPU on the cloud machine (Xeon 2.1 GHz, Node 22), share of real time: 3 to 21 %.
- The first block of a new voice takes about 95 ms on that machine: upstream settles the circuit over 0.6 s of sound. A voice made while something plays can interrupt the sound once.
- Pitch within 0.5 cents on notes 24 to 72. Trim +16.5 dB: Default -16.3 dBFS RMS in the first 0.25 s of A2.
- 13 presets, on one line within 1 dB of Default, each different from every other by more than -20 dB.
- Not proven: the real CPU ROM (none here), so its sequencer, keys and sync are untested with the real program; sound in a browser; the live editor.
