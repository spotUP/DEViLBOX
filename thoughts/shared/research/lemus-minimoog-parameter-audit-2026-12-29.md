# Lemus Minimoog parameter audit - 2026-12-29

Upstream: https://github.com/lemus-dev/lemus @ cbbfb921ad9ddb9883ae058cafe2933d0f905153. Licence: AGPL-3.0; credit the lemus project. Not affiliated with Moog Music.
Sources read: machines/minimoog/plugin/PluginProcessor.cpp and .h (44 parameters, wheels, power, sleep), plugin/HardwareView.cpp (front and rear), core/board.*, controls, keyboard, vco, contour; docs/model.md, docs/service.md, docs/circuit/*.md, docs/panel.json; tools/bench/main.cpp. No ROM: the unit has no processor.

**Result: 49 of 49 controls exposed: 46 parameters in the editor, on the machine's own panel and by MIDI; the keyboard; the two lamps.**
Synth type `LemusMinimoog`, a package in `src/packages/lemus-minimoog/`. The panel is upstream's own GUI (plugin/HardwareView.cpp, unchanged) compiled to `public/lemus-ui/minimoog`; the engine is `public/lemus/minimoog`, adapter `lemus-wasm/src/machines/minimoog.cpp`. Values are stored in `config.lemus.params[]` in this order, in the units the dials print.

| # | Control | Kind | Range (default) | Config key | Editor control | On the panel | MIDI route |
|---|---|---|---|---|---|---|---|
| 1 | Tune | continuous | -5 to 5 (0) | `tune` | Controllers: Knob | knob | `lemus.tune` |
| 2 | Glide | continuous | 0 to 10 (0) | `glide` | Controllers: Knob | knob | `lemus.glide` |
| 3 | Modulation Mix | continuous | 0 to 10 (0) | `mod_mix` | Controllers: Knob | knob | `lemus.mod_mix` |
| 4 | Oscillator Modulation | switch | 0 to 1 (0) | `osc_mod` | Controllers: Toggle | rocker | `lemus.osc_mod` |
| 5 | Oscillator 3 Control | switch | 0 to 1 (1) | `osc3_control` | Controllers: Toggle | rocker | `lemus.osc3_control` |
| 6 | Oscillator 1 Range | rotary switch | 0 to 5 (3) | `range1` | Oscillator 1: CustomSelect | rotary knob | `lemus.range1` |
| 7 | Oscillator 2 Range | rotary switch | 0 to 5 (3) | `range2` | Oscillator 2: CustomSelect | rotary knob | `lemus.range2` |
| 8 | Oscillator 3 Range | rotary switch | 0 to 5 (3) | `range3` | Oscillator 3: CustomSelect | rotary knob | `lemus.range3` |
| 9 | Oscillator 2 Frequency | continuous | -7 to 7 (0) | `freq2` | Oscillator 2: Knob | knob | `lemus.freq2` |
| 10 | Oscillator 3 Frequency | continuous | -7 to 7 (0) | `freq3` | Oscillator 3: Knob | knob | `lemus.freq3` |
| 11 | Oscillator 1 Waveform | rotary switch | 0 to 5 (2) | `wave1` | Oscillator 1: CustomSelect | rotary knob | `lemus.wave1` |
| 12 | Oscillator 2 Waveform | rotary switch | 0 to 5 (2) | `wave2` | Oscillator 2: CustomSelect | rotary knob | `lemus.wave2` |
| 13 | Oscillator 3 Waveform | rotary switch | 0 to 5 (2) | `wave3` | Oscillator 3: CustomSelect | rotary knob | `lemus.wave3` |
| 14 | Oscillator 1 Volume | continuous | 0 to 10 (10) | `vol1` | Mixer: Knob | knob | `lemus.vol1` |
| 15 | Oscillator 1 On | switch | 0 to 1 (1) | `on1` | Mixer: Toggle | rocker | `lemus.on1` |
| 16 | External Input Volume | continuous | 0 to 10 (0) | `vol_ext` | Mixer: Knob | knob | `lemus.vol_ext` |
| 17 | External Input On | switch | 0 to 1 (0) | `on_ext` | Mixer: Toggle | rocker | `lemus.on_ext` |
| 18 | Oscillator 2 Volume | continuous | 0 to 10 (0) | `vol2` | Mixer: Knob | knob | `lemus.vol2` |
| 19 | Oscillator 2 On | switch | 0 to 1 (0) | `on2` | Mixer: Toggle | rocker | `lemus.on2` |
| 20 | Noise Volume | continuous | 0 to 10 (0) | `vol_noise` | Mixer: Knob | knob | `lemus.vol_noise` |
| 21 | Noise On | switch | 0 to 1 (0) | `on_noise` | Mixer: Toggle | rocker | `lemus.on_noise` |
| 22 | Noise Colour | switch | 0 to 1 (0) | `noise` | Mixer: CustomSelect | rocker | `lemus.noise` |
| 23 | Oscillator 3 Volume | continuous | 0 to 10 (0) | `vol3` | Mixer: Knob | knob | `lemus.vol3` |
| 24 | Oscillator 3 On | switch | 0 to 1 (0) | `on3` | Mixer: Toggle | rocker | `lemus.on3` |
| 25 | Filter Modulation | switch | 0 to 1 (0) | `filter_mod` | Filter: Toggle | rocker | `lemus.filter_mod` |
| 26 | Keyboard Control 1 | switch | 0 to 1 (0) | `kbd1` | Filter: Toggle | rocker | `lemus.kbd1` |
| 27 | Keyboard Control 2 | switch | 0 to 1 (0) | `kbd2` | Filter: Toggle | rocker | `lemus.kbd2` |
| 28 | Cutoff Frequency | continuous | -5 to 5 (0) | `cutoff` | Filter: Knob | knob | `lemus.cutoff`, CC 74 |
| 29 | Emphasis | continuous | 0 to 10 (0) | `emphasis` | Filter: Knob | knob | `lemus.emphasis`, CC 71 |
| 30 | Amount of Contour | continuous | 0 to 10 (0) | `amount` | Filter: Knob | knob | `lemus.amount` |
| 31 | Filter Attack Time | continuous | 0 to 10 (0) | `f_attack` | Filter Contour: Knob | knob | `lemus.f_attack` |
| 32 | Filter Decay Time | continuous | 0 to 10 (4) | `f_decay` | Filter Contour: Knob | knob | `lemus.f_decay` |
| 33 | Filter Sustain Level | continuous | 0 to 10 (5) | `f_sustain` | Filter Contour: Knob | knob | `lemus.f_sustain` |
| 34 | Loudness Attack Time | continuous | 0 to 10 (0) | `l_attack` | Loudness Contour: Knob | knob | `lemus.l_attack`, CC 73 |
| 35 | Loudness Decay Time | continuous | 0 to 10 (4) | `l_decay` | Loudness Contour: Knob | knob | `lemus.l_decay` |
| 36 | Loudness Sustain Level | continuous | 0 to 10 (10) | `l_sustain` | Loudness Contour: Knob | knob | `lemus.l_sustain` |
| 37 | Volume | continuous | 0 to 10 (7) | `volume` | Output: Knob | knob | `lemus.volume` |
| 38 | Main Output | switch | 0 to 1 (1) | `main_out` | Output: Toggle | rocker | `lemus.main_out` |
| 39 | A-440 | switch | 0 to 1 (0) | `a440` | Output: Toggle | rocker | `lemus.a440` |
| 40 | Phones Volume | continuous | 0 to 10 (5) | `phones` | Output: Knob | knob | `lemus.phones` |
| 41 | Power | switch | 0 to 1 (1) | `power` | Output: Toggle | rocker | `lemus.power` |
| 42 | Phones to External Input Cable | cable (upstream parameter) | 0 to 1 (0) | `phones_to_ext` | Output: Toggle | cable: click PHONES, "Ext" on the bar or EXT SIGNAL on the rear | `lemus.phones_to_ext` |
| 43 | Decay | switch | 0 to 1 (0) | `decay` | Left-Hand Controller: Toggle | rocker | `lemus.decay` |
| 44 | Glide On | switch | 0 to 1 (0) | `glide_on` | Left-Hand Controller: Toggle | rocker | `lemus.glide_on` |
| 45 | Pitch Wheel | wheel | -1 to 1 (0) | `pitch_wheel` | Left-Hand Controller: Knob | wheel | `lemus.pitch_wheel` |
| 46 | Modulation Wheel | wheel | 0 to 1 (0) | `mod_wheel` | Left-Hand Controller: Knob | wheel | `lemus.mod_wheel`, CC 1 |
| 47 | Keyboard, 44 keys F2 to C6 | keys | on / off | none | none: the tracker, MIDI and the app's keyboard play it | keys | notes |
| 48 | OVERLOAD lamp | lamp | on / off | `onLamps` bit 0 | lamp in the header row | lamp | - |
| 49 | POWER lamp | lamp | on / off | follows `power` | the Power switch | lamp | - |

## Not applicable (with the reason)

- EXT SIGNAL INPUT from outside: an instrument gets no audio in DEViLBOX. The jack takes the PHONES cable, which is parameter 42.
- EXT CONTROL INPUTS (oscillator, filter, loudness) and S-TRIG on the rear: drawn, not wired. Upstream's plugin does not wire them either (README, "The rear's other jacks"); DEViLBOX has no control voltages between instruments.
- MAIN OUTPUT LOW: drawn, not wired. The instrument's output is HIGH OUTPUT, as in upstream's plugin.
- Foot switch jacks for GLIDE and DECAY: the two rockers beside them do the same (`glide_on`, `decay`).
- Hinged panel: no function for the sound; upstream does not move it.
- Service trimmers: upstream sets them in the core to the service manual's targets and shows none.
- Brand marks: not part of lemus, not drawn.

## Measured (2026-12-29)

- Engine against the native build of the same sources: 16 of 16 workloads bit equal (`lemus-wasm/tools/compare.mjs`).
- Pitch, MIDI 36 to 96: within 5.6 cents of equal temperament (36: +5.6, 60: -0.1, 84: -3.2), the circuit's own scaling.
- Level, C3 held 2 s: Default -17.3 dBFS RMS, peak -12.5 dBFS; trim +0.7 dB. The presets lie from -25.0 (Bass) to -12.7 dBFS RMS (Feedback), without the trim.
- Processor time as a share of real time, in node on a shared 4-core Xeon server that other jobs were using, so the figures scatter: held note 89 %, bass 73 %, pulses 84 %, hard 127 %, emphasis 10 111 %, noise sweep 136 %, feedback 286 %; idle and asleep 2 %. Above 100 % the sound breaks up. **Not measured on the owner's Mac or in Chrome.** The estimate for it, and the rule for heavy machines, are in `lemus-batch2-speed-2026-12-28.md`.
- The first block of a new instance settles the circuits: 10 to 14 times the length of a block. It can be a gap in other sound when the synth is added during playback.

## Notes

- New strike: on the unit a key pressed right after the last key-up does not strike the contours again. Measured at the output: 7.3 ms is too short, 8.0 ms is enough, the same for short and long notes, all intervals, Glide and Decay. A tracker plays the next note at the instant of the note-off, so the adapter holds such a press back until all keys have been up for 9 ms. Notes that overlap stay tied, as on the unit.
- The lowest key held sounds, notes outside the 44 keys extend the keyboard, and velocity does nothing: all as upstream.
- Upstream ships one preset, Default. The other ten are the patches of its benchmark (tools/bench/main.cpp), named after them; none is invented.
- Plots in the editor: the three wave forms and the two contours, by the figures of `docs/circuit/contour.md` and `core/vco.*`. No plot for the filter: its response depends on level and Emphasis, and lemus gives no closed form.
