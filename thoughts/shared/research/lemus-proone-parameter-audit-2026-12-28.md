# Lemus Pro-One parameter audit — 2026-12-28

Upstream: https://github.com/lemus-dev/lemus @ cbbfb921ad9ddb9883ae058cafe2933d0f905153. Licence: AGPL-3.0; credit the lemus project.
Sources read: machines/proone/plugin/PluginProcessor.cpp (parameters 46-109, MIDI, wheels, audio input, session state), machines/proone/core/machine.h, controls.h, board.h, firmware.h, and machines/proone/docs/panel.json (243 panel elements).

**Result: 60 of 60 controls exposed (2026-12-28, checks queued, live check open).** Rows 1-57: editor control in `src/components/instruments/controls/LemusControls.tsx` (generated from the table: Knob with `paramKey`, Toggle for Off/On, CustomSelect for other choices), drawn control in `src/components/instruments/hardware/lemus/ProOneHardware.tsx` (positions from upstream `docs/panel.json`), MIDI route `lemus.<key>`. Row 58: lamp in both views from `onLamps` bit 0. Row 59: 37 drawn keys; editor not applicable (tracker keyboard). Row 60: `useLemusLive` stores `onState` in `instrument.lemus.state`; no control on the unit. Proof: `hardware/__tests__/lemusProOnePanel.test.tsx` (one drawn control per table row, every row named in the editor), `lemusRecordedSequenceIsStored.test.tsx`, `modulePortGate.test.tsx`. Unverified: the up/down direction of each slide switch against the real panel (panel.json has no position legends; On and the first choice are drawn at the top). Not applicable: listed below.

Synth type `LemusProOne`, stored in `config.lemus.params[]`, table `src/engine/lemus/lemusMachines.ts`. Panel positions, sizes, colours and legends: panel.json upstream (`machines/proone/docs/panel.json`).

| # | Control (panel name) | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|----------------------|------|---------------|------------|----------------|-------------------|------------|--------|
| 1 | Oscillator A Frequency | knob 0-10 | PluginProcessor.cpp:46 | `lemus.params[0]` (osca_freq) | Knob "Frequency" in Oscillator A | rotary knob | `lemus.osca_freq` | exposed: editor, drawn panel, MIDI route |
| 2 | Oscillator A Octave | switch 1 / 2 / 3 / 4 | PluginProcessor.cpp:47 | `lemus.params[1]` (osca_octave) | CustomSelect "Octave" in Oscillator A | rotary switch | `lemus.osca_octave` | exposed: editor, drawn panel, MIDI route |
| 3 | Oscillator A Sawtooth | switch off/on | PluginProcessor.cpp:48 | `lemus.params[2]` (osca_saw) | Toggle "Sawtooth" in Oscillator A | slide switch | `lemus.osca_saw` | exposed: editor, drawn panel, MIDI route |
| 4 | Oscillator A Pulse | switch off/on | PluginProcessor.cpp:49 | `lemus.params[3]` (osca_pulse) | Toggle "Pulse" in Oscillator A | slide switch | `lemus.osca_pulse` | exposed: editor, drawn panel, MIDI route |
| 5 | Oscillator A Pulse Width | knob 0-10 | PluginProcessor.cpp:50 | `lemus.params[4]` (osca_pw) | Knob "Pulse Width" in Oscillator A | rotary knob | `lemus.osca_pw` | exposed: editor, drawn panel, MIDI route |
| 6 | Oscillator A Sync | switch off/on | PluginProcessor.cpp:51 | `lemus.params[5]` (osca_sync) | Toggle "Sync" in Oscillator A | slide switch | `lemus.osca_sync` | exposed: editor, drawn panel, MIDI route |
| 7 | Oscillator B Frequency | knob 0-10 | PluginProcessor.cpp:53 | `lemus.params[6]` (oscb_freq) | Knob "Frequency" in Oscillator B | rotary knob | `lemus.oscb_freq` | exposed: editor, drawn panel, MIDI route |
| 8 | Oscillator B Octave | switch 1 / 2 / 3 / 4 | PluginProcessor.cpp:54 | `lemus.params[7]` (oscb_octave) | CustomSelect "Octave" in Oscillator B | rotary switch | `lemus.oscb_octave` | exposed: editor, drawn panel, MIDI route |
| 9 | Oscillator B Sawtooth | switch off/on | PluginProcessor.cpp:55 | `lemus.params[8]` (oscb_saw) | Toggle "Sawtooth" in Oscillator B | slide switch | `lemus.oscb_saw` | exposed: editor, drawn panel, MIDI route |
| 10 | Oscillator B Triangle | switch off/on | PluginProcessor.cpp:56 | `lemus.params[9]` (oscb_tri) | Toggle "Triangle" in Oscillator B | slide switch | `lemus.oscb_tri` | exposed: editor, drawn panel, MIDI route |
| 11 | Oscillator B Pulse | switch off/on | PluginProcessor.cpp:57 | `lemus.params[10]` (oscb_pulse) | Toggle "Pulse" in Oscillator B | slide switch | `lemus.oscb_pulse` | exposed: editor, drawn panel, MIDI route |
| 12 | Oscillator B Pulse Width | knob 0-10 | PluginProcessor.cpp:58 | `lemus.params[11]` (oscb_pw) | Knob "Pulse Width" in Oscillator B | rotary knob | `lemus.oscb_pw` | exposed: editor, drawn panel, MIDI route |
| 13 | Oscillator B Low Frequency | switch off/on | PluginProcessor.cpp:59 | `lemus.params[12]` (oscb_lofreq) | Toggle "Low Frequency" in Oscillator B | slide switch | `lemus.oscb_lofreq` | exposed: editor, drawn panel, MIDI route |
| 14 | Oscillator B Keyboard | switch off/on | PluginProcessor.cpp:60 | `lemus.params[13]` (oscb_kybd) | Toggle "Keyboard" in Oscillator B | slide switch | `lemus.oscb_kybd` | exposed: editor, drawn panel, MIDI route |
| 15 | Glide Rate | knob 0-10 | PluginProcessor.cpp:62 | `lemus.params[14]` (glide) | Knob "Glide Rate" in Glide | rotary knob | `lemus.glide` | exposed: editor, drawn panel, MIDI route |
| 16 | Glide Auto | switch off/on | PluginProcessor.cpp:63 | `lemus.params[15]` (glide_auto) | Toggle "Glide Auto" in Glide | slide switch | `lemus.glide_auto` | exposed: editor, drawn panel, MIDI route |
| 17 | Mixer Oscillator A | knob 0-10 | PluginProcessor.cpp:65 | `lemus.params[16]` (mix_a) | Knob "Oscillator A" in Mixer | rotary knob | `lemus.mix_a` | exposed: editor, drawn panel, MIDI route |
| 18 | Mixer Oscillator B | knob 0-10 | PluginProcessor.cpp:66 | `lemus.params[17]` (mix_b) | Knob "Oscillator B" in Mixer | rotary knob | `lemus.mix_b` | exposed: editor, drawn panel, MIDI route |
| 19 | Mixer Noise / External | knob 0-10 | PluginProcessor.cpp:67 | `lemus.params[18]` (mix_noise) | Knob "Noise / External" in Mixer | rotary knob | `lemus.mix_noise` | exposed: editor, drawn panel, MIDI route |
| 20 | Filter Cutoff | knob 0-10 | PluginProcessor.cpp:69 | `lemus.params[19]` (cutoff) | Knob "Cutoff" in Filter | rotary knob | `lemus.cutoff` | exposed: editor, drawn panel, MIDI route |
| 21 | Filter Resonance | knob 0-10 | PluginProcessor.cpp:70 | `lemus.params[20]` (resonance) | Knob "Resonance" in Filter | rotary knob | `lemus.resonance` | exposed: editor, drawn panel, MIDI route |
| 22 | Filter Envelope Amount | knob 0-10 | PluginProcessor.cpp:71 | `lemus.params[21]` (filt_env) | Knob "Envelope Amount" in Filter | rotary knob | `lemus.filt_env` | exposed: editor, drawn panel, MIDI route |
| 23 | Filter Keyboard Amount | knob 0-10 | PluginProcessor.cpp:72 | `lemus.params[22]` (filt_kbd) | Knob "Keyboard Amount" in Filter | rotary knob | `lemus.filt_kbd` | exposed: editor, drawn panel, MIDI route |
| 24 | Filter Attack | knob 0-10 | PluginProcessor.cpp:73 | `lemus.params[23]` (filt_a) | Knob "Filter Attack" in Filter Envelope | rotary knob | `lemus.filt_a` | exposed: editor, drawn panel, MIDI route |
| 25 | Filter Decay | knob 0-10 | PluginProcessor.cpp:74 | `lemus.params[24]` (filt_d) | Knob "Filter Decay" in Filter Envelope | rotary knob | `lemus.filt_d` | exposed: editor, drawn panel, MIDI route |
| 26 | Filter Sustain | knob 0-10 | PluginProcessor.cpp:75 | `lemus.params[25]` (filt_s) | Knob "Filter Sustain" in Filter Envelope | rotary knob | `lemus.filt_s` | exposed: editor, drawn panel, MIDI route |
| 27 | Filter Release | knob 0-10 | PluginProcessor.cpp:76 | `lemus.params[26]` (filt_r) | Knob "Filter Release" in Filter Envelope | rotary knob | `lemus.filt_r` | exposed: editor, drawn panel, MIDI route |
| 28 | Amplifier Attack | knob 0-10 | PluginProcessor.cpp:78 | `lemus.params[27]` (amp_a) | Knob "Amplifier Attack" in Amplifier Envelope | rotary knob | `lemus.amp_a` | exposed: editor, drawn panel, MIDI route |
| 29 | Amplifier Decay | knob 0-10 | PluginProcessor.cpp:79 | `lemus.params[28]` (amp_d) | Knob "Amplifier Decay" in Amplifier Envelope | rotary knob | `lemus.amp_d` | exposed: editor, drawn panel, MIDI route |
| 30 | Amplifier Sustain | knob 0-10 | PluginProcessor.cpp:80 | `lemus.params[29]` (amp_s) | Knob "Amplifier Sustain" in Amplifier Envelope | rotary knob | `lemus.amp_s` | exposed: editor, drawn panel, MIDI route |
| 31 | Amplifier Release | knob 0-10 | PluginProcessor.cpp:81 | `lemus.params[30]` (amp_r) | Knob "Amplifier Release" in Amplifier Envelope | rotary knob | `lemus.amp_r` | exposed: editor, drawn panel, MIDI route |
| 32 | LFO Frequency | knob 0-10 | PluginProcessor.cpp:83 | `lemus.params[31]` (lfo_freq) | Knob "LFO Frequency" in LFO | rotary knob | `lemus.lfo_freq` | exposed: editor, drawn panel, MIDI route |
| 33 | LFO Sawtooth | switch off/on | PluginProcessor.cpp:84 | `lemus.params[32]` (lfo_saw) | Toggle "LFO Sawtooth" in LFO | slide switch | `lemus.lfo_saw` | exposed: editor, drawn panel, MIDI route |
| 34 | LFO Triangle | switch off/on | PluginProcessor.cpp:85 | `lemus.params[33]` (lfo_tri) | Toggle "LFO Triangle" in LFO | slide switch | `lemus.lfo_tri` | exposed: editor, drawn panel, MIDI route |
| 35 | LFO Square | switch off/on | PluginProcessor.cpp:86 | `lemus.params[34]` (lfo_square) | Toggle "LFO Square" in LFO | slide switch | `lemus.lfo_square` | exposed: editor, drawn panel, MIDI route |
| 36 | Filter Envelope Amount | knob 0-10 | PluginProcessor.cpp:88 | `lemus.params[35]` (mod_fenv) | Knob "Filter Envelope Amount" in Modulation | rotary knob | `lemus.mod_fenv` | exposed: editor, drawn panel, MIDI route |
| 37 | Filter Envelope Route | switch Wheel / Direct | PluginProcessor.cpp:89 | `lemus.params[36]` (route_fenv) | CustomSelect "Filter Envelope Route" in Modulation | slide switch | `lemus.route_fenv` | exposed: editor, drawn panel, MIDI route |
| 38 | Oscillator B Amount | knob 0-10 | PluginProcessor.cpp:90 | `lemus.params[37]` (mod_oscb) | Knob "Oscillator B Amount" in Modulation | rotary knob | `lemus.mod_oscb` | exposed: editor, drawn panel, MIDI route |
| 39 | Oscillator B Route | switch Wheel / Direct | PluginProcessor.cpp:91 | `lemus.params[38]` (route_oscb) | CustomSelect "Oscillator B Route" in Modulation | slide switch | `lemus.route_oscb` | exposed: editor, drawn panel, MIDI route |
| 40 | LFO Amount | knob 0-10 | PluginProcessor.cpp:92 | `lemus.params[39]` (mod_lfo) | Knob "LFO Amount" in Modulation | rotary knob | `lemus.mod_lfo` | exposed: editor, drawn panel, MIDI route |
| 41 | LFO Route | switch Wheel / Direct | PluginProcessor.cpp:93 | `lemus.params[40]` (route_lfo) | CustomSelect "LFO Route" in Modulation | slide switch | `lemus.route_lfo` | exposed: editor, drawn panel, MIDI route |
| 42 | To Oscillator A Frequency | switch Wheel / Off / Direct | PluginProcessor.cpp:94 | `lemus.params[41]` (dest_osca_freq) | CustomSelect "To Oscillator A Frequency" in Modulation | slide switch | `lemus.dest_osca_freq` | exposed: editor, drawn panel, MIDI route |
| 43 | To Oscillator A Pulse Width | switch Wheel / Off / Direct | PluginProcessor.cpp:95 | `lemus.params[42]` (dest_osca_pw) | CustomSelect "To Oscillator A Pulse Width" in Modulation | slide switch | `lemus.dest_osca_pw` | exposed: editor, drawn panel, MIDI route |
| 44 | To Oscillator B Frequency | switch Wheel / Off / Direct | PluginProcessor.cpp:96 | `lemus.params[43]` (dest_oscb_freq) | CustomSelect "To Oscillator B Frequency" in Modulation | slide switch | `lemus.dest_oscb_freq` | exposed: editor, drawn panel, MIDI route |
| 45 | To Oscillator B Pulse Width | switch Wheel / Off / Direct | PluginProcessor.cpp:97 | `lemus.params[44]` (dest_oscb_pw) | CustomSelect "To Oscillator B Pulse Width" in Modulation | slide switch | `lemus.dest_oscb_pw` | exposed: editor, drawn panel, MIDI route |
| 46 | To Filter | switch Wheel / Off / Direct | PluginProcessor.cpp:98 | `lemus.params[45]` (dest_filter) | CustomSelect "To Filter" in Modulation | slide switch | `lemus.dest_filter` | exposed: editor, drawn panel, MIDI route |
| 47 | Retrigger | switch off/on | PluginProcessor.cpp:100 | `lemus.params[46]` (retrig) | Toggle "Retrigger" in Mode | slide switch | `lemus.retrig` | exposed: editor, drawn panel, MIDI route |
| 48 | Repeat / External | switch off/on | PluginProcessor.cpp:101 | `lemus.params[47]` (repeat) | Toggle "Repeat / External" in Mode | slide switch | `lemus.repeat` | exposed: editor, drawn panel, MIDI route |
| 49 | Drone | switch off/on | PluginProcessor.cpp:102 | `lemus.params[48]` (drone) | Toggle "Drone" in Mode | slide switch | `lemus.drone` | exposed: editor, drawn panel, MIDI route |
| 50 | Sequence | switch Sequence 1 / Off / Sequence 2 | PluginProcessor.cpp:104 | `lemus.params[49]` (seq) | CustomSelect "Sequence" in Sequencer and Arpeggiator | slide switch | `lemus.seq` | exposed: editor, drawn panel, MIDI route |
| 51 | Record | switch off/on | PluginProcessor.cpp:105 | `lemus.params[50]` (record) | Toggle "Record" in Sequencer and Arpeggiator | slide switch | `lemus.record` | exposed: editor, drawn panel, MIDI route |
| 52 | Arpeggiator | switch Up / Off / Up-Down | PluginProcessor.cpp:106 | `lemus.params[51]` (arp) | CustomSelect "Arpeggiator" in Sequencer and Arpeggiator | slide switch | `lemus.arp` | exposed: editor, drawn panel, MIDI route |
| 53 | Volume | knob 0-10 | PluginProcessor.cpp:108 | `lemus.params[52]` (volume) | Knob "Volume" in Output | rotary knob | `lemus.volume` | exposed: editor, drawn panel, MIDI route |
| 54 | Master Tune | knob 0-10 | PluginProcessor.cpp:109 | `lemus.params[53]` (tune) | Knob "Master Tune" in Output | rotary knob | `lemus.tune` | exposed: editor, drawn panel, MIDI route |
| 55 | Pitch Wheel | wheel -1..1 | machine.h setWheels (pitch) | `lemus.params[54]` (pitch_wheel) | Knob "Pitch Wheel" in Performance | spring-loaded wheel | `lemus.pitch_wheel` | exposed: editor, drawn panel, MIDI route |
| 56 | Modulation Wheel | wheel 0..1 | machine.h setWheels (mod) | `lemus.params[55]` (mod_wheel) | Knob "Modulation Wheel" in Performance | wheel | `lemus.mod_wheel` | exposed: editor, drawn panel, MIDI route |
| 57 | Power | switch off/on | machine.h powerOn / powerOff | `lemus.params[56]` (power) | Toggle "Power" in Performance | rocker switch, rear view | `lemus.power` | exposed: editor, drawn panel, MIDI route |
| 58 | GATE | LED | core/board.h gate() | none (read-out) | lamp | Led | n/a (output) | exposed: Gate lamp in the editor header row and RealLamp on the drawn panel, both from `onLamps` bit 0 through `useLemusLive` |
| 59 | Keyboard, 37 keys C-C | keys | PluginProcessor.cpp handleMidi | note 36-72; other notes fold in by octaves and turn the OCTAVE switches, so 24-96 sound as written with the switches at 2 | n/a (tracker keyboard) | 37 keys calling triggerAttack / triggerRelease | notes | exposed: 37 drawn keys (KeyBed 36-72) on the panel; editor not applicable (tracker keyboard) |
| 60 | Sequence memory (2 sequences, 40 notes together) | recorded notes | core/firmware.h saveRam / loadRam | `lemus.state` | store `LemusSynth.onState` in the instrument | none on the unit | n/a (recorded with RECORD and the keys) | exposed: `useLemusLive` (called by editor and panel) stores `onState` in `instrument.lemus.state`, so a save keeps the sequence |

## Not applicable (one line each, with the reason)

- AUDIO IN (rear): the engine takes it and the worklet passes a connected input on, but DEViLBOX has no side-chain route into an instrument. Draw the jack without a function.
- AUDIO OUT (rear): the instrument's own output.
- GATE/CLK IN, CV IN, FILTER CV IN, CV OUT, GATE OUT (rear): drawn but not connected in the upstream model.
- Seven trimmers (oscillator offset, scale and high trim, -1 V trim): factory calibration, not modelled upstream; the model is calibrated.
- Fuse, voltage selector, mains cord: no sound function.
- Brand logos: not drawn. The page says "Not affiliated with Sequential".
- Velocity: the unit's keyboard has none, so note velocity has no effect.
