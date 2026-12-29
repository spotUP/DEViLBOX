# Matrix-1000 parameter audit, 2026-12-29

Upstream: https://github.com/reales/retromulator @ 33dc671301be0eba6e564790c64da0fd032d9ed1, `source/matrixLib`. Licence GPL-3.0.
Sources read: patch.cpp (the parameter list of the plugin), device.cpp (host glue, LFO sync, analog spread, limiter), clean/core.cpp, clean/master.cpp, clean/patch.cpp, clean/lfo.cpp, clean/env.cpp, clean/cvFilterAmp.cpp, clean/analog.h, voiceBoard.h.

**Result: 151 of 151 controls exposed**, each with an editor control, a control on the drawn panel and a MIDI route. Not applicable: the list at the end, each with its reason.

Synth type `Matrix1000`, stored in `config.matrix1000.params[]`, table `src/packages/matrix1000/machine.ts`, engine table `matrix1000-wasm/src/params.inc` (a test holds the two together). Editor `Controls.tsx`, panel `Panel.tsx` with `panelLayout.ts`.

The real unit is a rack with a number pad and a few buttons: no part of a sound has a knob on it. The panel is therefore an own drawing of a programmer, not a copy of the unit.

No firmware is needed: upstream's controller (`clean/`) is its own code and starts from its own INIT patch. Measured 2026-12-29 with the module alone in Node: C2 to C6 sound at -20 dBFS RMS within 0.1 cent, and each of the 151 controls changes the output (`src/packages/matrix1000/__tests__/engine.test.ts`).

| # | Control | Kind | Upstream | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|---------|------|----------|------------|----------------|-------------------|------------|--------|
| 1 | Oscillator 1 Frequency | knob 0 to 63 | patch.cpp:73 | `matrix1000.params[0]` (osc1_freq) | Knob in Oscillator 1 | knob | `matrix1000.osc1_freq` | exposed |
| 2 | Oscillator 1 Wave Select | switch, 4 positions | patch.cpp:79 | `matrix1000.params[1]` (osc1_wave) | CustomSelect in Oscillator 1 | stepped knob with display window | `matrix1000.osc1_wave` | exposed |
| 3 | Oscillator 1 Wave Shape | knob 0 to 63 | patch.cpp:78 | `matrix1000.params[2]` (osc1_shape) | Knob in Oscillator 1 | knob | `matrix1000.osc1_shape` | exposed |
| 4 | Oscillator 1 Pulse Width | knob 0 to 63 | patch.cpp:76 | `matrix1000.params[3]` (osc1_width) | Knob in Oscillator 1 | knob | `matrix1000.osc1_width` | exposed |
| 5 | Oscillator 1 Frequency by LFO 1 | knob -63 to 63 | patch.cpp:74 | `matrix1000.params[4]` (osc1_freq_lfo1) | Knob in Oscillator 1 | knob | `matrix1000.osc1_freq_lfo1` | exposed |
| 6 | Oscillator 1 Pulse Width by LFO 2 | knob -63 to 63 | patch.cpp:77 | `matrix1000.params[5]` (osc1_width_lfo2) | Knob in Oscillator 1 | knob | `matrix1000.osc1_width_lfo2` | exposed |
| 7 | Oscillator 1 Levers | switch, 4 positions | patch.cpp:80 | `matrix1000.params[6]` (osc1_levers) | CustomSelect in Oscillator 1 | button with named lamps | `matrix1000.osc1_levers` | exposed |
| 8 | Oscillator 1 Portamento | switch, 2 positions | patch.cpp:81 | `matrix1000.params[7]` (osc1_porta) | Toggle in Oscillator 1 | rocker | `matrix1000.osc1_porta` | exposed |
| 9 | Oscillator 1 Click | switch, 2 positions | patch.cpp:82 | `matrix1000.params[8]` (osc1_click) | Toggle in Oscillator 1 | rocker | `matrix1000.osc1_click` | exposed |
| 10 | Oscillator 2 Frequency | knob 0 to 63 | patch.cpp:83 | `matrix1000.params[9]` (osc2_freq) | Knob in Oscillator 2 | knob | `matrix1000.osc2_freq` | exposed |
| 11 | Oscillator 2 Detune | knob -31 to 31 | patch.cpp:85 | `matrix1000.params[10]` (osc2_detune) | Knob in Oscillator 2 | knob | `matrix1000.osc2_detune` | exposed |
| 12 | Oscillator 2 Wave Select | switch, 8 positions | patch.cpp:89 | `matrix1000.params[11]` (osc2_wave) | CustomSelect in Oscillator 2 | stepped knob with display window | `matrix1000.osc2_wave` | exposed |
| 13 | Oscillator 2 Wave Shape | knob 0 to 63 | patch.cpp:88 | `matrix1000.params[12]` (osc2_shape) | Knob in Oscillator 2 | knob | `matrix1000.osc2_shape` | exposed |
| 14 | Oscillator 2 Pulse Width | knob 0 to 63 | patch.cpp:86 | `matrix1000.params[13]` (osc2_width) | Knob in Oscillator 2 | knob | `matrix1000.osc2_width` | exposed |
| 15 | Oscillator 2 Frequency by LFO 1 | knob -63 to 63 | patch.cpp:84 | `matrix1000.params[14]` (osc2_freq_lfo1) | Knob in Oscillator 2 | knob | `matrix1000.osc2_freq_lfo1` | exposed |
| 16 | Oscillator 2 Pulse Width by LFO 2 | knob -63 to 63 | patch.cpp:87 | `matrix1000.params[15]` (osc2_width_lfo2) | Knob in Oscillator 2 | knob | `matrix1000.osc2_width_lfo2` | exposed |
| 17 | Oscillator 2 Levers | switch, 4 positions | patch.cpp:90 | `matrix1000.params[16]` (osc2_levers) | CustomSelect in Oscillator 2 | button with named lamps | `matrix1000.osc2_levers` | exposed |
| 18 | Oscillator 2 Keyboard | switch, 4 positions | patch.cpp:91 | `matrix1000.params[17]` (osc2_keys) | CustomSelect in Oscillator 2 | button with named lamps | `matrix1000.osc2_keys` | exposed |
| 19 | Oscillator 2 Click | switch, 2 positions | patch.cpp:92 | `matrix1000.params[18]` (osc2_click) | Toggle in Oscillator 2 | rocker | `matrix1000.osc2_click` | exposed |
| 20 | Oscillator Sync | switch, 4 positions | patch.cpp:75 | `matrix1000.params[19]` (sync) | CustomSelect in Mixer | button with named lamps | `matrix1000.sync` | exposed |
| 21 | Oscillator Mix | knob 0 to 63 | patch.cpp:93 | `matrix1000.params[20]` (mix) | Knob in Mixer | knob | `matrix1000.mix` | exposed |
| 22 | Filter Frequency | knob 0 to 127 | patch.cpp:94 | `matrix1000.params[21]` (cutoff) | Knob in Filter | knob | `matrix1000.cutoff`, CC 74 | exposed |
| 23 | Filter Resonance | knob 0 to 63 | patch.cpp:97 | `matrix1000.params[22]` (resonance) | Knob in Filter | knob | `matrix1000.resonance`, CC 71 | exposed |
| 24 | Filter by Envelope 1 | knob -63 to 63 | patch.cpp:95 | `matrix1000.params[23]` (filter_env1) | Knob in Filter | knob | `matrix1000.filter_env1` | exposed |
| 25 | Filter by Pressure | knob -63 to 63 | patch.cpp:96 | `matrix1000.params[24]` (filter_pressure) | Knob in Filter | knob | `matrix1000.filter_pressure` | exposed |
| 26 | Filter Levers | switch, 4 positions | patch.cpp:98 | `matrix1000.params[25]` (filter_levers) | CustomSelect in Filter | button with named lamps | `matrix1000.filter_levers` | exposed |
| 27 | Filter Keyboard | switch, 4 positions | patch.cpp:99 | `matrix1000.params[26]` (filter_keys) | CustomSelect in Filter | button with named lamps | `matrix1000.filter_keys` | exposed |
| 28 | Filter Frequency Modulation | knob 0 to 63 | patch.cpp:103 | `matrix1000.params[27]` (fm) | Knob in Filter | knob | `matrix1000.fm` | exposed |
| 29 | Frequency Modulation by Envelope 3 | knob -63 to 63 | patch.cpp:104 | `matrix1000.params[28]` (fm_env3) | Knob in Filter | knob | `matrix1000.fm_env3` | exposed |
| 30 | Frequency Modulation by Pressure | knob -63 to 63 | patch.cpp:105 | `matrix1000.params[29]` (fm_pressure) | Knob in Filter | knob | `matrix1000.fm_pressure` | exposed |
| 31 | Amplifier 1 Level | knob 0 to 63 | patch.cpp:100 | `matrix1000.params[30]` (vca1) | Knob in Amplifier | knob | `matrix1000.vca1` | exposed |
| 32 | Amplifier 1 by Velocity | knob -63 to 63 | patch.cpp:101 | `matrix1000.params[31]` (vca1_velocity) | Knob in Amplifier | knob | `matrix1000.vca1_velocity` | exposed |
| 33 | Amplifier 2 by Envelope 2 | knob -63 to 63 | patch.cpp:102 | `matrix1000.params[32]` (vca2_env2) | Knob in Amplifier | knob | `matrix1000.vca2_env2` | exposed |
| 34 | Envelope 1 Delay | knob 0 to 63 | patch.cpp:121 | `matrix1000.params[33]` (env1_delay) | Knob in Envelope 1 | knob | `matrix1000.env1_delay` | exposed |
| 35 | Envelope 1 Attack | knob 0 to 63 | patch.cpp:122 | `matrix1000.params[34]` (env1_attack) | Knob in Envelope 1 | knob | `matrix1000.env1_attack` | exposed |
| 36 | Envelope 1 Decay | knob 0 to 63 | patch.cpp:123 | `matrix1000.params[35]` (env1_decay) | Knob in Envelope 1 | knob | `matrix1000.env1_decay` | exposed |
| 37 | Envelope 1 Sustain | knob 0 to 63 | patch.cpp:124 | `matrix1000.params[36]` (env1_sustain) | Knob in Envelope 1 | knob | `matrix1000.env1_sustain` | exposed |
| 38 | Envelope 1 Release | knob 0 to 63 | patch.cpp:125 | `matrix1000.params[37]` (env1_release) | Knob in Envelope 1 | knob | `matrix1000.env1_release` | exposed |
| 39 | Envelope 1 Amplitude | knob 0 to 63 | patch.cpp:126 | `matrix1000.params[38]` (env1_amount) | Knob in Envelope 1 | knob | `matrix1000.env1_amount` | exposed |
| 40 | Envelope 1 Amplitude by Velocity | knob -63 to 63 | patch.cpp:127 | `matrix1000.params[39]` (env1_velocity) | Knob in Envelope 1 | knob | `matrix1000.env1_velocity` | exposed |
| 41 | Envelope 1 Trigger | switch, 8 positions | patch.cpp:128 | `matrix1000.params[40]` (env1_trigger) | CustomSelect in Envelope 1 | stepped knob with display window | `matrix1000.env1_trigger` | exposed |
| 42 | Envelope 1 Mode | switch, 4 positions | patch.cpp:129 | `matrix1000.params[41]` (env1_mode) | CustomSelect in Envelope 1 | stepped knob with display window | `matrix1000.env1_mode` | exposed |
| 43 | Envelope 1 LFO 1 Trigger | switch, 4 positions | patch.cpp:130 | `matrix1000.params[42]` (env1_lfo) | CustomSelect in Envelope 1 | stepped knob with display window | `matrix1000.env1_lfo` | exposed |
| 44 | Envelope 2 Delay | knob 0 to 63 | patch.cpp:131 | `matrix1000.params[43]` (env2_delay) | Knob in Envelope 2 | knob | `matrix1000.env2_delay` | exposed |
| 45 | Envelope 2 Attack | knob 0 to 63 | patch.cpp:132 | `matrix1000.params[44]` (env2_attack) | Knob in Envelope 2 | knob | `matrix1000.env2_attack`, CC 73 | exposed |
| 46 | Envelope 2 Decay | knob 0 to 63 | patch.cpp:133 | `matrix1000.params[45]` (env2_decay) | Knob in Envelope 2 | knob | `matrix1000.env2_decay` | exposed |
| 47 | Envelope 2 Sustain | knob 0 to 63 | patch.cpp:134 | `matrix1000.params[46]` (env2_sustain) | Knob in Envelope 2 | knob | `matrix1000.env2_sustain` | exposed |
| 48 | Envelope 2 Release | knob 0 to 63 | patch.cpp:135 | `matrix1000.params[47]` (env2_release) | Knob in Envelope 2 | knob | `matrix1000.env2_release`, CC 72 | exposed |
| 49 | Envelope 2 Amplitude | knob 0 to 63 | patch.cpp:136 | `matrix1000.params[48]` (env2_amount) | Knob in Envelope 2 | knob | `matrix1000.env2_amount` | exposed |
| 50 | Envelope 2 Amplitude by Velocity | knob -63 to 63 | patch.cpp:137 | `matrix1000.params[49]` (env2_velocity) | Knob in Envelope 2 | knob | `matrix1000.env2_velocity` | exposed |
| 51 | Envelope 2 Trigger | switch, 8 positions | patch.cpp:138 | `matrix1000.params[50]` (env2_trigger) | CustomSelect in Envelope 2 | stepped knob with display window | `matrix1000.env2_trigger` | exposed |
| 52 | Envelope 2 Mode | switch, 4 positions | patch.cpp:139 | `matrix1000.params[51]` (env2_mode) | CustomSelect in Envelope 2 | stepped knob with display window | `matrix1000.env2_mode` | exposed |
| 53 | Envelope 2 LFO 1 Trigger | switch, 4 positions | patch.cpp:140 | `matrix1000.params[52]` (env2_lfo) | CustomSelect in Envelope 2 | stepped knob with display window | `matrix1000.env2_lfo` | exposed |
| 54 | Envelope 3 Delay | knob 0 to 63 | patch.cpp:141 | `matrix1000.params[53]` (env3_delay) | Knob in Envelope 3 | knob | `matrix1000.env3_delay` | exposed |
| 55 | Envelope 3 Attack | knob 0 to 63 | patch.cpp:142 | `matrix1000.params[54]` (env3_attack) | Knob in Envelope 3 | knob | `matrix1000.env3_attack` | exposed |
| 56 | Envelope 3 Decay | knob 0 to 63 | patch.cpp:143 | `matrix1000.params[55]` (env3_decay) | Knob in Envelope 3 | knob | `matrix1000.env3_decay` | exposed |
| 57 | Envelope 3 Sustain | knob 0 to 63 | patch.cpp:144 | `matrix1000.params[56]` (env3_sustain) | Knob in Envelope 3 | knob | `matrix1000.env3_sustain` | exposed |
| 58 | Envelope 3 Release | knob 0 to 63 | patch.cpp:145 | `matrix1000.params[57]` (env3_release) | Knob in Envelope 3 | knob | `matrix1000.env3_release` | exposed |
| 59 | Envelope 3 Amplitude | knob 0 to 63 | patch.cpp:146 | `matrix1000.params[58]` (env3_amount) | Knob in Envelope 3 | knob | `matrix1000.env3_amount` | exposed |
| 60 | Envelope 3 Amplitude by Velocity | knob -63 to 63 | patch.cpp:147 | `matrix1000.params[59]` (env3_velocity) | Knob in Envelope 3 | knob | `matrix1000.env3_velocity` | exposed |
| 61 | Envelope 3 Trigger | switch, 8 positions | patch.cpp:148 | `matrix1000.params[60]` (env3_trigger) | CustomSelect in Envelope 3 | stepped knob with display window | `matrix1000.env3_trigger` | exposed |
| 62 | Envelope 3 Mode | switch, 4 positions | patch.cpp:149 | `matrix1000.params[61]` (env3_mode) | CustomSelect in Envelope 3 | stepped knob with display window | `matrix1000.env3_mode` | exposed |
| 63 | Envelope 3 LFO 1 Trigger | switch, 4 positions | patch.cpp:150 | `matrix1000.params[62]` (env3_lfo) | CustomSelect in Envelope 3 | stepped knob with display window | `matrix1000.env3_lfo` | exposed |
| 64 | LFO 1 Speed | knob 0 to 63 | patch.cpp:151 | `matrix1000.params[63]` (lfo1_speed) | Knob in LFO 1 | knob | `matrix1000.lfo1_speed` | exposed |
| 65 | LFO 1 Speed by Pressure | knob -63 to 63 | patch.cpp:152 | `matrix1000.params[64]` (lfo1_speed_mod) | Knob in LFO 1 | knob | `matrix1000.lfo1_speed_mod` | exposed |
| 66 | LFO 1 Amplitude | knob 0 to 63 | patch.cpp:155 | `matrix1000.params[65]` (lfo1_amount) | Knob in LFO 1 | knob | `matrix1000.lfo1_amount` | exposed |
| 67 | LFO 1 Amplitude by Ramp 1 | knob -63 to 63 | patch.cpp:156 | `matrix1000.params[66]` (lfo1_ramp) | Knob in LFO 1 | knob | `matrix1000.lfo1_ramp` | exposed |
| 68 | LFO 1 Wave | switch, 7 positions | patch.cpp:153 | `matrix1000.params[67]` (lfo1_wave) | CustomSelect in LFO 1 | stepped knob with display window | `matrix1000.lfo1_wave` | exposed |
| 69 | LFO 1 Sample Source | switch, 21 positions | patch.cpp:159 | `matrix1000.params[68]` (lfo1_sample) | CustomSelect in LFO 1 | stepped knob with display window | `matrix1000.lfo1_sample` | exposed |
| 70 | LFO 1 Trigger | switch, 4 positions | patch.cpp:157 | `matrix1000.params[69]` (lfo1_trigger) | CustomSelect in LFO 1 | button with named lamps | `matrix1000.lfo1_trigger` | exposed |
| 71 | LFO 1 Retrigger Point | knob 0 to 31 | patch.cpp:154 | `matrix1000.params[70]` (lfo1_retrigger) | Knob in LFO 1 | knob | `matrix1000.lfo1_retrigger` | exposed |
| 72 | LFO 1 Lag | switch, 2 positions | patch.cpp:158 | `matrix1000.params[71]` (lfo1_lag) | Toggle in LFO 1 | rocker | `matrix1000.lfo1_lag` | exposed |
| 73 | LFO 1 Tempo Sync | switch, 17 positions | device.cpp setLfoSync | `matrix1000.params[72]` (lfo1_sync) | CustomSelect in LFO 1 | stepped knob with display window | `matrix1000.lfo1_sync` | exposed |
| 74 | LFO 2 Speed | knob 0 to 63 | patch.cpp:160 | `matrix1000.params[73]` (lfo2_speed) | Knob in LFO 2 | knob | `matrix1000.lfo2_speed` | exposed |
| 75 | LFO 2 Speed by Keyboard | knob -63 to 63 | patch.cpp:161 | `matrix1000.params[74]` (lfo2_speed_mod) | Knob in LFO 2 | knob | `matrix1000.lfo2_speed_mod` | exposed |
| 76 | LFO 2 Amplitude | knob 0 to 63 | patch.cpp:164 | `matrix1000.params[75]` (lfo2_amount) | Knob in LFO 2 | knob | `matrix1000.lfo2_amount` | exposed |
| 77 | LFO 2 Amplitude by Ramp 2 | knob -63 to 63 | patch.cpp:165 | `matrix1000.params[76]` (lfo2_ramp) | Knob in LFO 2 | knob | `matrix1000.lfo2_ramp` | exposed |
| 78 | LFO 2 Wave | switch, 7 positions | patch.cpp:162 | `matrix1000.params[77]` (lfo2_wave) | CustomSelect in LFO 2 | stepped knob with display window | `matrix1000.lfo2_wave` | exposed |
| 79 | LFO 2 Sample Source | switch, 21 positions | patch.cpp:168 | `matrix1000.params[78]` (lfo2_sample) | CustomSelect in LFO 2 | stepped knob with display window | `matrix1000.lfo2_sample` | exposed |
| 80 | LFO 2 Trigger | switch, 4 positions | patch.cpp:166 | `matrix1000.params[79]` (lfo2_trigger) | CustomSelect in LFO 2 | button with named lamps | `matrix1000.lfo2_trigger` | exposed |
| 81 | LFO 2 Retrigger Point | knob 0 to 31 | patch.cpp:163 | `matrix1000.params[80]` (lfo2_retrigger) | Knob in LFO 2 | knob | `matrix1000.lfo2_retrigger` | exposed |
| 82 | LFO 2 Lag | switch, 2 positions | patch.cpp:167 | `matrix1000.params[81]` (lfo2_lag) | Toggle in LFO 2 | rocker | `matrix1000.lfo2_lag` | exposed |
| 83 | LFO 2 Tempo Sync | switch, 17 positions | device.cpp setLfoSync | `matrix1000.params[82]` (lfo2_sync) | CustomSelect in LFO 2 | stepped knob with display window | `matrix1000.lfo2_sync` | exposed |
| 84 | Ramp 1 Rate | knob 0 to 63 | patch.cpp:112 | `matrix1000.params[83]` (ramp1_rate) | Knob in Ramps | knob | `matrix1000.ramp1_rate` | exposed |
| 85 | Ramp 1 Trigger | switch, 4 positions | patch.cpp:113 | `matrix1000.params[84]` (ramp1_trigger) | CustomSelect in Ramps | stepped knob with display window | `matrix1000.ramp1_trigger` | exposed |
| 86 | Ramp 2 Rate | knob 0 to 63 | patch.cpp:114 | `matrix1000.params[85]` (ramp2_rate) | Knob in Ramps | knob | `matrix1000.ramp2_rate` | exposed |
| 87 | Ramp 2 Trigger | switch, 4 positions | patch.cpp:115 | `matrix1000.params[86]` (ramp2_trigger) | CustomSelect in Ramps | stepped knob with display window | `matrix1000.ramp2_trigger` | exposed |
| 88 | Tracking Input | switch, 21 positions | patch.cpp:106 | `matrix1000.params[87]` (track_input) | CustomSelect in Tracking Generator | stepped knob with display window | `matrix1000.track_input` | exposed |
| 89 | Tracking Point 1 | knob 0 to 63 | patch.cpp:107 | `matrix1000.params[88]` (track_1) | Knob in Tracking Generator | knob | `matrix1000.track_1` | exposed |
| 90 | Tracking Point 2 | knob 0 to 63 | patch.cpp:108 | `matrix1000.params[89]` (track_2) | Knob in Tracking Generator | knob | `matrix1000.track_2` | exposed |
| 91 | Tracking Point 3 | knob 0 to 63 | patch.cpp:109 | `matrix1000.params[90]` (track_3) | Knob in Tracking Generator | knob | `matrix1000.track_3` | exposed |
| 92 | Tracking Point 4 | knob 0 to 63 | patch.cpp:110 | `matrix1000.params[91]` (track_4) | Knob in Tracking Generator | knob | `matrix1000.track_4` | exposed |
| 93 | Tracking Point 5 | knob 0 to 63 | patch.cpp:111 | `matrix1000.params[92]` (track_5) | Knob in Tracking Generator | knob | `matrix1000.track_5` | exposed |
| 94 | Keyboard Mode | switch, 4 positions | patch.cpp:120 | `matrix1000.params[93]` (key_mode) | CustomSelect in Keyboard | stepped knob with display window | `matrix1000.key_mode` | exposed |
| 95 | Portamento Rate | knob 0 to 63 | patch.cpp:116 | `matrix1000.params[94]` (porta_rate) | Knob in Keyboard | knob | `matrix1000.porta_rate` | exposed |
| 96 | Portamento by Velocity | knob -63 to 63 | patch.cpp:117 | `matrix1000.params[95]` (porta_velocity) | Knob in Keyboard | knob | `matrix1000.porta_velocity` | exposed |
| 97 | Portamento Mode | switch, 4 positions | patch.cpp:118 | `matrix1000.params[96]` (porta_mode) | CustomSelect in Keyboard | stepped knob with display window | `matrix1000.porta_mode` | exposed |
| 98 | Legato Portamento | switch, 2 positions | patch.cpp:119 | `matrix1000.params[97]` (legato) | Toggle in Keyboard | rocker | `matrix1000.legato` | exposed |
| 99 | Modulation 1 Source | switch, 21 positions | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[98]` (mod1_source) | CustomSelect in Matrix Modulation | stepped knob with display window | `matrix1000.mod1_source` | exposed |
| 100 | Modulation 1 Amount | knob -63 to 63 | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[99]` (mod1_amount) | Knob in Matrix Modulation | knob | `matrix1000.mod1_amount` | exposed |
| 101 | Modulation 1 Destination | switch, 33 positions | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[100]` (mod1_dest) | CustomSelect in Matrix Modulation | stepped knob with display window | `matrix1000.mod1_dest` | exposed |
| 102 | Modulation 2 Source | switch, 21 positions | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[101]` (mod2_source) | CustomSelect in Matrix Modulation | stepped knob with display window | `matrix1000.mod2_source` | exposed |
| 103 | Modulation 2 Amount | knob -63 to 63 | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[102]` (mod2_amount) | Knob in Matrix Modulation | knob | `matrix1000.mod2_amount` | exposed |
| 104 | Modulation 2 Destination | switch, 33 positions | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[103]` (mod2_dest) | CustomSelect in Matrix Modulation | stepped knob with display window | `matrix1000.mod2_dest` | exposed |
| 105 | Modulation 3 Source | switch, 21 positions | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[104]` (mod3_source) | CustomSelect in Matrix Modulation | stepped knob with display window | `matrix1000.mod3_source` | exposed |
| 106 | Modulation 3 Amount | knob -63 to 63 | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[105]` (mod3_amount) | Knob in Matrix Modulation | knob | `matrix1000.mod3_amount` | exposed |
| 107 | Modulation 3 Destination | switch, 33 positions | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[106]` (mod3_dest) | CustomSelect in Matrix Modulation | stepped knob with display window | `matrix1000.mod3_dest` | exposed |
| 108 | Modulation 4 Source | switch, 21 positions | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[107]` (mod4_source) | CustomSelect in Matrix Modulation | stepped knob with display window | `matrix1000.mod4_source` | exposed |
| 109 | Modulation 4 Amount | knob -63 to 63 | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[108]` (mod4_amount) | Knob in Matrix Modulation | knob | `matrix1000.mod4_amount` | exposed |
| 110 | Modulation 4 Destination | switch, 33 positions | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[109]` (mod4_dest) | CustomSelect in Matrix Modulation | stepped knob with display window | `matrix1000.mod4_dest` | exposed |
| 111 | Modulation 5 Source | switch, 21 positions | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[110]` (mod5_source) | CustomSelect in Matrix Modulation | stepped knob with display window | `matrix1000.mod5_source` | exposed |
| 112 | Modulation 5 Amount | knob -63 to 63 | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[111]` (mod5_amount) | Knob in Matrix Modulation | knob | `matrix1000.mod5_amount` | exposed |
| 113 | Modulation 5 Destination | switch, 33 positions | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[112]` (mod5_dest) | CustomSelect in Matrix Modulation | stepped knob with display window | `matrix1000.mod5_dest` | exposed |
| 114 | Modulation 6 Source | switch, 21 positions | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[113]` (mod6_source) | CustomSelect in Matrix Modulation | stepped knob with display window | `matrix1000.mod6_source` | exposed |
| 115 | Modulation 6 Amount | knob -63 to 63 | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[114]` (mod6_amount) | Knob in Matrix Modulation | knob | `matrix1000.mod6_amount` | exposed |
| 116 | Modulation 6 Destination | switch, 33 positions | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[115]` (mod6_dest) | CustomSelect in Matrix Modulation | stepped knob with display window | `matrix1000.mod6_dest` | exposed |
| 117 | Modulation 7 Source | switch, 21 positions | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[116]` (mod7_source) | CustomSelect in Matrix Modulation | stepped knob with display window | `matrix1000.mod7_source` | exposed |
| 118 | Modulation 7 Amount | knob -63 to 63 | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[117]` (mod7_amount) | Knob in Matrix Modulation | knob | `matrix1000.mod7_amount` | exposed |
| 119 | Modulation 7 Destination | switch, 33 positions | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[118]` (mod7_dest) | CustomSelect in Matrix Modulation | stepped knob with display window | `matrix1000.mod7_dest` | exposed |
| 120 | Modulation 8 Source | switch, 21 positions | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[119]` (mod8_source) | CustomSelect in Matrix Modulation | stepped knob with display window | `matrix1000.mod8_source` | exposed |
| 121 | Modulation 8 Amount | knob -63 to 63 | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[120]` (mod8_amount) | Knob in Matrix Modulation | knob | `matrix1000.mod8_amount` | exposed |
| 122 | Modulation 8 Destination | switch, 33 positions | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[121]` (mod8_dest) | CustomSelect in Matrix Modulation | stepped knob with display window | `matrix1000.mod8_dest` | exposed |
| 123 | Modulation 9 Source | switch, 21 positions | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[122]` (mod9_source) | CustomSelect in Matrix Modulation | stepped knob with display window | `matrix1000.mod9_source` | exposed |
| 124 | Modulation 9 Amount | knob -63 to 63 | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[123]` (mod9_amount) | Knob in Matrix Modulation | knob | `matrix1000.mod9_amount` | exposed |
| 125 | Modulation 9 Destination | switch, 33 positions | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[124]` (mod9_dest) | CustomSelect in Matrix Modulation | stepped knob with display window | `matrix1000.mod9_dest` | exposed |
| 126 | Modulation 10 Source | switch, 21 positions | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[125]` (mod10_source) | CustomSelect in Matrix Modulation | stepped knob with display window | `matrix1000.mod10_source` | exposed |
| 127 | Modulation 10 Amount | knob -63 to 63 | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[126]` (mod10_amount) | Knob in Matrix Modulation | knob | `matrix1000.mod10_amount` | exposed |
| 128 | Modulation 10 Destination | switch, 33 positions | clean/patch.cpp setBus, SysEx 0B | `matrix1000.params[127]` (mod10_dest) | CustomSelect in Matrix Modulation | stepped knob with display window | `matrix1000.mod10_dest` | exposed |
| 129 | Vibrato Speed | knob 0 to 63 | clean/master.h:23 | `matrix1000.params[128]` (vib_speed) | Knob in Vibrato | knob | `matrix1000.vib_speed` | exposed |
| 130 | Vibrato Speed Modulation Source | switch, 3 positions | clean/master.h:24 | `matrix1000.params[129]` (vib_speed_source) | CustomSelect in Vibrato | button with named lamps | `matrix1000.vib_speed_source` | exposed |
| 131 | Vibrato Speed Modulation | knob 0 to 63 | clean/master.h:25 | `matrix1000.params[130]` (vib_speed_mod) | Knob in Vibrato | knob | `matrix1000.vib_speed_mod` | exposed |
| 132 | Vibrato Wave | switch, 7 positions | clean/master.h:26 | `matrix1000.params[131]` (vib_wave) | CustomSelect in Vibrato | stepped knob with display window | `matrix1000.vib_wave` | exposed |
| 133 | Vibrato Amplitude | knob 0 to 63 | clean/master.h:27 | `matrix1000.params[132]` (vib_amount) | Knob in Vibrato | knob | `matrix1000.vib_amount` | exposed |
| 134 | Vibrato Amplitude Modulation Source | switch, 3 positions | clean/master.h:28 | `matrix1000.params[133]` (vib_amount_source) | CustomSelect in Vibrato | button with named lamps | `matrix1000.vib_amount_source` | exposed |
| 135 | Vibrato Amplitude Modulation | knob 0 to 63 | clean/master.h:29 | `matrix1000.params[134]` (vib_amount_mod) | Knob in Vibrato | knob | `matrix1000.vib_amount_mod` | exposed |
| 136 | Master Tune | knob -31 to 31 | clean/master.h:30 | `matrix1000.params[135]` (tune) | Knob in Unit | knob | `matrix1000.tune` | exposed |
| 137 | Master Transpose | knob -24 to 24 | clean/master.h:40 | `matrix1000.params[136]` (transpose) | Knob in Unit | knob | `matrix1000.transpose` | exposed |
| 138 | Bend Range | knob 0 to 24 | clean/master.h:42 | `matrix1000.params[137]` (bend_range) | Knob in Unit | knob | `matrix1000.bend_range` | exposed |
| 139 | Unison | switch, 2 positions | clean/master.h:45 | `matrix1000.params[138]` (unison) | Toggle in Unit | rocker | `matrix1000.unison` | exposed |
| 140 | Controller Timing | switch, 2 positions | clean/core.h setOutputMode | `matrix1000.params[139]` (timing) | CustomSelect in Unit | rocker | `matrix1000.timing` | exposed |
| 141 | Analog Spread | switch, 2 positions | device.cpp setAnalog* (clean/analog.h) | `matrix1000.params[140]` (spread) | Toggle in Unit | rocker | `matrix1000.spread` | exposed |
| 142 | Analog Spread Amount | knob 0 to 2 | device.cpp setAnalog* (clean/analog.h) | `matrix1000.params[141]` (spread_amount) | Knob in Unit | knob | `matrix1000.spread_amount` | exposed |
| 143 | Analog Spread Unit | knob 1 to 999 | device.cpp setAnalog* (clean/analog.h) | `matrix1000.params[142]` (spread_unit) | Knob in Unit | knob | `matrix1000.spread_unit` | exposed |
| 144 | Analog Spread Filter Table | switch, 2 positions | device.cpp setAnalog* (clean/analog.h) | `matrix1000.params[143]` (spread_filter) | CustomSelect in Unit | rocker | `matrix1000.spread_filter` | exposed |
| 145 | Pitch Bend (Lever 1) | knob -1 to 1 | clean/core.cpp handleMessage (E0) | `matrix1000.params[144]` (bend) | Knob in Performance | knob | `matrix1000.bend` | exposed |
| 146 | Modulation (Lever 2) | knob 0 to 127 | clean/core.cpp handleController (CC 1) | `matrix1000.params[145]` (lever2) | Knob in Performance | knob | `matrix1000.lever2`, CC 1 | exposed |
| 147 | Lever 3 | knob 0 to 127 | clean/core.cpp handleController (CC 2) | `matrix1000.params[146]` (lever3) | Knob in Performance | knob | `matrix1000.lever3`, CC 2 | exposed |
| 148 | Pedal 1 | knob 0 to 127 | clean/core.cpp handleController (CC 4) | `matrix1000.params[147]` (pedal1) | Knob in Performance | knob | `matrix1000.pedal1`, CC 4 | exposed |
| 149 | Pedal 2 | knob 0 to 127 | clean/core.cpp handleController (CC 64) | `matrix1000.params[148]` (pedal2) | Knob in Performance | knob | `matrix1000.pedal2` | exposed |
| 150 | Pressure | knob 0 to 127 | clean/core.cpp handleMessage (D0) | `matrix1000.params[149]` (pressure) | Knob in Performance | knob | `matrix1000.pressure` | exposed |
| 151 | Volume | knob 0 to 127 | clean/core.cpp handleController (CC 7) | `matrix1000.params[150]` (volume) | Knob in Performance | knob | `matrix1000.volume`, CC 7 | exposed |

## Not applicable

| Upstream setting | Reason |
|---|---|
| Patch memory (1000 numbers, bank lock, memory protect, number pad and display) | An instrument of the song is the memory; a user's own patches load from a SysEx file. The factory banks are in the ROM and are not included. |
| Patch name | The instrument's name. |
| MIDI channel, omni, mono mode, echo, group mode, controllers on, program change on | DEViLBOX sends notes and controls to the instrument itself; no MIDI line exists. |
| Controller numbers of the levers and pedals, inverted volume | The levers, pedals and the volume have their own controls and routes. |
| Six stacked units (36 voices) | A plug-in extension: each tracker channel has a six-voice unit of its own here. The limiter behind the sum is not needed for one unit. |
| Vibrato and LFO wave code 7 | A second code of the Sampled wave (clean/lfo.cpp lfoWave). |
| Vibrato modulation source code 3 | The same as code 2, Pedal 1 (clean/lfo.h sourceIndex). |
| Thermal mode | Has one value, Settled. |
| SysEx dump requests | Nothing asks the instrument for a dump. |
