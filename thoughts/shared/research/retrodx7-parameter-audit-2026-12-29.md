# DX7 without ROM, parameter audit, 2026-12-29

Upstream: https://github.com/reales/retromulator @ 33dc671301be0eba6e564790c64da0fd032d9ed1, `source/dx7Lib`. Licence GPL-3.0. The sound chip models (EGS.h, OPS.h) come from VDX7 by chiaccona, GPL-3.0.
Sources read: device.cpp and device.h (host glue, function defaults, expression, volume circuit), clean/Core.cpp and Core.h (MIDI, parameter changes, functions, voice load), clean/Patch.h and Patch.cpp (the 155 byte voice), clean/Global.h (function parameters), clean/Controllers.h, clean/Lfo.h, clean/PitchEg.h, clean/Pitch.h, clean/Level.h, clean/Eg.h, clean/Alloc.h, EGS.h. Also `Assets/Params/parameterDescriptions_dx7.json` (the plugin's host parameters: controller slots only).

**Result: 183 of 183 controls exposed**, each with an editor control, a control on the drawn panel and a MIDI route, plus the voice name (a text field in the editor, shown in the panel's display). Not applicable: the list at the end, each with its reason.

Synth type `RetroDX7`, beside the first DX7 (`DX7`, runs the firmware, asks for its ROM) and `Dexed`, which are unchanged. Stored in `config.retroDx7.params[]`, the voice name in `config.retroDx7.state[]` (ten letters). Table `src/packages/retrodx7/machine.ts`, engine table `retrodx7-wasm/src/params.inc` (a test holds the two together). Editor `Controls.tsx`, panel `Panel.tsx` with `panelLayout.ts`.

The real unit has one data slider, two buttons and 32 membrane switches that call up one parameter at a time. The panel is therefore an own drawing of a programmer with every parameter at once, not a copy of the unit.

No firmware is needed: upstream's controller (`clean/`) is its own code and starts from its own INIT VOICE. Measured 2026-12-29 with the module alone in Node (`src/packages/retrodx7/__tests__/engine.test.ts`):

- C2 to C6 sound within 0.2 cent at 44.1 and 48 kHz, at -28.7 dBFS RMS (the sum is 8 dB under the chip's, see below).
- Each of the 183 controls changes the output.
- Master tune +255 and -256, transpose +12 and coarse ratio 2 land within 0.6 cent; the bend wheel within 1.4 cent at range 12 and 2.
- The first note sounds 4.2 ms after the key.
- Sixteen voices take 4 to 5 % of one core.
- Eight keys at full velocity stay under full scale on all 26 presets and the 8 library voices tested (highest -2.3 dBFS). Sixteen keys at full velocity pass it on one of them (+0.7 dBFS, "HARP 2"); the sum is not clipped.

Choices made here, not upstream's:

- **Controller defaults.** Upstream's function defaults are those of the unit it measured: all four controllers at range 99 with pitch, amplitude and EG bias on. With EG bias on and the controller at rest, every operator with amplitude modulation sensitivity is silent once a function has been changed. Here the modulation wheel goes to pitch and the other targets start off. Pitch bend range 2, as upstream's device.
- **Level.** The output is 0.4 of upstream's, because sixteen keys at full velocity reach 2.1 times full scale there. `volumeOffsetDb` 12.1 puts one note of the INIT VOICE at the level of the other synths.
- **Rate.** The chips run at 49,096 Hz. A windowed sinc filter (24 taps, Kaiser) in the bridge brings that to the rate of the browser; upstream uses its plugin's resampler.
- **Voice load.** A whole voice goes into the unit's voice memory 1 and is called up by a program change, the unit's own voice load. Before the first key the bridge lets the controller finish unheard, so the first note has the voice; later a load takes the time it takes on the unit.
- **Operator switches.** Loading a voice switches all six on, as on the unit.

Voices: the 26 presets of `src/engine/dx7/dx7presets.ts` (made for DEViLBOX, no factory data) in the common preset menu; in the editor the library of 246 free banks in `public/data/sysex/dx7/` (credits and terms in `public/data/sysex/ATTRIBUTION.md`) and a user's own voices and banks from a SysEx file. The factory voices of the unit are not included.

Not checked: the two views in a real browser (the tests render them without layout), and the sound against a real unit or against upstream's plugin (upstream states that its controller is fitted to measurements of a unit; that was not repeated here).

| # | Control | Kind | Upstream | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|---------|------|----------|------------|----------------|-------------------|------------|--------|
| 1 | Operator 1 EG Rate 1 | knob 0 to 99 | clean/Patch.h vced::R1, byte 105 | `retroDx7.params[0]` (op1_rate1) | Knob in Operator 1 | knob | `retroDx7.op1_rate1` | exposed |
| 2 | Operator 1 EG Rate 2 | knob 0 to 99 | clean/Patch.h vced::R2, byte 106 | `retroDx7.params[1]` (op1_rate2) | Knob in Operator 1 | knob | `retroDx7.op1_rate2` | exposed |
| 3 | Operator 1 EG Rate 3 | knob 0 to 99 | clean/Patch.h vced::R3, byte 107 | `retroDx7.params[2]` (op1_rate3) | Knob in Operator 1 | knob | `retroDx7.op1_rate3` | exposed |
| 4 | Operator 1 EG Rate 4 | knob 0 to 99 | clean/Patch.h vced::R4, byte 108 | `retroDx7.params[3]` (op1_rate4) | Knob in Operator 1 | knob | `retroDx7.op1_rate4` | exposed |
| 5 | Operator 1 EG Level 1 | knob 0 to 99 | clean/Patch.h vced::L1, byte 109 | `retroDx7.params[4]` (op1_level1) | Knob in Operator 1 | knob | `retroDx7.op1_level1` | exposed |
| 6 | Operator 1 EG Level 2 | knob 0 to 99 | clean/Patch.h vced::L2, byte 110 | `retroDx7.params[5]` (op1_level2) | Knob in Operator 1 | knob | `retroDx7.op1_level2` | exposed |
| 7 | Operator 1 EG Level 3 | knob 0 to 99 | clean/Patch.h vced::L3, byte 111 | `retroDx7.params[6]` (op1_level3) | Knob in Operator 1 | knob | `retroDx7.op1_level3` | exposed |
| 8 | Operator 1 EG Level 4 | knob 0 to 99 | clean/Patch.h vced::L4, byte 112 | `retroDx7.params[7]` (op1_level4) | Knob in Operator 1 | knob | `retroDx7.op1_level4` | exposed |
| 9 | Operator 1 Break Point | knob 0 to 99 | clean/Patch.h vced::BP, byte 113 | `retroDx7.params[8]` (op1_break) | Knob in Operator 1 | stepped knob with display window | `retroDx7.op1_break` | exposed |
| 10 | Operator 1 Left Depth | knob 0 to 99 | clean/Patch.h vced::LD, byte 114 | `retroDx7.params[9]` (op1_left_depth) | Knob in Operator 1 | knob | `retroDx7.op1_left_depth` | exposed |
| 11 | Operator 1 Right Depth | knob 0 to 99 | clean/Patch.h vced::RD, byte 115 | `retroDx7.params[10]` (op1_right_depth) | Knob in Operator 1 | knob | `retroDx7.op1_right_depth` | exposed |
| 12 | Operator 1 Left Curve | switch, 4 positions | clean/Patch.h vced::LC, byte 116 | `retroDx7.params[11]` (op1_left_curve) | CustomSelect in Operator 1 | button with named lamps | `retroDx7.op1_left_curve` | exposed |
| 13 | Operator 1 Right Curve | switch, 4 positions | clean/Patch.h vced::RC, byte 117 | `retroDx7.params[12]` (op1_right_curve) | CustomSelect in Operator 1 | button with named lamps | `retroDx7.op1_right_curve` | exposed |
| 14 | Operator 1 Rate Scaling | knob 0 to 7 | clean/Patch.h vced::RS, byte 118 | `retroDx7.params[13]` (op1_rate_scaling) | Knob in Operator 1 | knob | `retroDx7.op1_rate_scaling` | exposed |
| 15 | Operator 1 Amplitude Modulation Sensitivity | knob 0 to 3 | clean/Patch.h vced::AMS, byte 119 | `retroDx7.params[14]` (op1_ams) | Knob in Operator 1 | knob | `retroDx7.op1_ams` | exposed |
| 16 | Operator 1 Key Velocity Sensitivity | knob 0 to 7 | clean/Patch.h vced::KVS, byte 120 | `retroDx7.params[15]` (op1_velocity) | Knob in Operator 1 | knob | `retroDx7.op1_velocity` | exposed |
| 17 | Operator 1 Output Level | knob 0 to 99 | clean/Patch.h vced::OL, byte 121 | `retroDx7.params[16]` (op1_output) | Knob in Operator 1 | knob | `retroDx7.op1_output` | exposed |
| 18 | Operator 1 Oscillator Mode | switch, 2 positions | clean/Patch.h vced::MODE, byte 122 | `retroDx7.params[17]` (op1_mode) | CustomSelect in Operator 1 | rocker | `retroDx7.op1_mode` | exposed |
| 19 | Operator 1 Frequency Coarse | knob 0 to 31 | clean/Patch.h vced::FC, byte 123 | `retroDx7.params[18]` (op1_coarse) | Knob in Operator 1 | knob | `retroDx7.op1_coarse` | exposed |
| 20 | Operator 1 Frequency Fine | knob 0 to 99 | clean/Patch.h vced::FF, byte 124 | `retroDx7.params[19]` (op1_fine) | Knob in Operator 1 | knob | `retroDx7.op1_fine` | exposed |
| 21 | Operator 1 Detune | knob -7 to 7 | clean/Patch.h vced::DT, byte 125 | `retroDx7.params[20]` (op1_detune) | Knob in Operator 1 | knob | `retroDx7.op1_detune` | exposed |
| 22 | Operator 1 On | switch, 2 positions | clean/Core.cpp paramChange (operator switches, parameter 155) | `retroDx7.params[21]` (op1_on) | Toggle in Operator 1 | rocker | `retroDx7.op1_on` | exposed |
| 23 | Operator 2 EG Rate 1 | knob 0 to 99 | clean/Patch.h vced::R1, byte 84 | `retroDx7.params[22]` (op2_rate1) | Knob in Operator 2 | knob | `retroDx7.op2_rate1` | exposed |
| 24 | Operator 2 EG Rate 2 | knob 0 to 99 | clean/Patch.h vced::R2, byte 85 | `retroDx7.params[23]` (op2_rate2) | Knob in Operator 2 | knob | `retroDx7.op2_rate2` | exposed |
| 25 | Operator 2 EG Rate 3 | knob 0 to 99 | clean/Patch.h vced::R3, byte 86 | `retroDx7.params[24]` (op2_rate3) | Knob in Operator 2 | knob | `retroDx7.op2_rate3` | exposed |
| 26 | Operator 2 EG Rate 4 | knob 0 to 99 | clean/Patch.h vced::R4, byte 87 | `retroDx7.params[25]` (op2_rate4) | Knob in Operator 2 | knob | `retroDx7.op2_rate4` | exposed |
| 27 | Operator 2 EG Level 1 | knob 0 to 99 | clean/Patch.h vced::L1, byte 88 | `retroDx7.params[26]` (op2_level1) | Knob in Operator 2 | knob | `retroDx7.op2_level1` | exposed |
| 28 | Operator 2 EG Level 2 | knob 0 to 99 | clean/Patch.h vced::L2, byte 89 | `retroDx7.params[27]` (op2_level2) | Knob in Operator 2 | knob | `retroDx7.op2_level2` | exposed |
| 29 | Operator 2 EG Level 3 | knob 0 to 99 | clean/Patch.h vced::L3, byte 90 | `retroDx7.params[28]` (op2_level3) | Knob in Operator 2 | knob | `retroDx7.op2_level3` | exposed |
| 30 | Operator 2 EG Level 4 | knob 0 to 99 | clean/Patch.h vced::L4, byte 91 | `retroDx7.params[29]` (op2_level4) | Knob in Operator 2 | knob | `retroDx7.op2_level4` | exposed |
| 31 | Operator 2 Break Point | knob 0 to 99 | clean/Patch.h vced::BP, byte 92 | `retroDx7.params[30]` (op2_break) | Knob in Operator 2 | stepped knob with display window | `retroDx7.op2_break` | exposed |
| 32 | Operator 2 Left Depth | knob 0 to 99 | clean/Patch.h vced::LD, byte 93 | `retroDx7.params[31]` (op2_left_depth) | Knob in Operator 2 | knob | `retroDx7.op2_left_depth` | exposed |
| 33 | Operator 2 Right Depth | knob 0 to 99 | clean/Patch.h vced::RD, byte 94 | `retroDx7.params[32]` (op2_right_depth) | Knob in Operator 2 | knob | `retroDx7.op2_right_depth` | exposed |
| 34 | Operator 2 Left Curve | switch, 4 positions | clean/Patch.h vced::LC, byte 95 | `retroDx7.params[33]` (op2_left_curve) | CustomSelect in Operator 2 | button with named lamps | `retroDx7.op2_left_curve` | exposed |
| 35 | Operator 2 Right Curve | switch, 4 positions | clean/Patch.h vced::RC, byte 96 | `retroDx7.params[34]` (op2_right_curve) | CustomSelect in Operator 2 | button with named lamps | `retroDx7.op2_right_curve` | exposed |
| 36 | Operator 2 Rate Scaling | knob 0 to 7 | clean/Patch.h vced::RS, byte 97 | `retroDx7.params[35]` (op2_rate_scaling) | Knob in Operator 2 | knob | `retroDx7.op2_rate_scaling` | exposed |
| 37 | Operator 2 Amplitude Modulation Sensitivity | knob 0 to 3 | clean/Patch.h vced::AMS, byte 98 | `retroDx7.params[36]` (op2_ams) | Knob in Operator 2 | knob | `retroDx7.op2_ams` | exposed |
| 38 | Operator 2 Key Velocity Sensitivity | knob 0 to 7 | clean/Patch.h vced::KVS, byte 99 | `retroDx7.params[37]` (op2_velocity) | Knob in Operator 2 | knob | `retroDx7.op2_velocity` | exposed |
| 39 | Operator 2 Output Level | knob 0 to 99 | clean/Patch.h vced::OL, byte 100 | `retroDx7.params[38]` (op2_output) | Knob in Operator 2 | knob | `retroDx7.op2_output` | exposed |
| 40 | Operator 2 Oscillator Mode | switch, 2 positions | clean/Patch.h vced::MODE, byte 101 | `retroDx7.params[39]` (op2_mode) | CustomSelect in Operator 2 | rocker | `retroDx7.op2_mode` | exposed |
| 41 | Operator 2 Frequency Coarse | knob 0 to 31 | clean/Patch.h vced::FC, byte 102 | `retroDx7.params[40]` (op2_coarse) | Knob in Operator 2 | knob | `retroDx7.op2_coarse` | exposed |
| 42 | Operator 2 Frequency Fine | knob 0 to 99 | clean/Patch.h vced::FF, byte 103 | `retroDx7.params[41]` (op2_fine) | Knob in Operator 2 | knob | `retroDx7.op2_fine` | exposed |
| 43 | Operator 2 Detune | knob -7 to 7 | clean/Patch.h vced::DT, byte 104 | `retroDx7.params[42]` (op2_detune) | Knob in Operator 2 | knob | `retroDx7.op2_detune` | exposed |
| 44 | Operator 2 On | switch, 2 positions | clean/Core.cpp paramChange (operator switches, parameter 155) | `retroDx7.params[43]` (op2_on) | Toggle in Operator 2 | rocker | `retroDx7.op2_on` | exposed |
| 45 | Operator 3 EG Rate 1 | knob 0 to 99 | clean/Patch.h vced::R1, byte 63 | `retroDx7.params[44]` (op3_rate1) | Knob in Operator 3 | knob | `retroDx7.op3_rate1` | exposed |
| 46 | Operator 3 EG Rate 2 | knob 0 to 99 | clean/Patch.h vced::R2, byte 64 | `retroDx7.params[45]` (op3_rate2) | Knob in Operator 3 | knob | `retroDx7.op3_rate2` | exposed |
| 47 | Operator 3 EG Rate 3 | knob 0 to 99 | clean/Patch.h vced::R3, byte 65 | `retroDx7.params[46]` (op3_rate3) | Knob in Operator 3 | knob | `retroDx7.op3_rate3` | exposed |
| 48 | Operator 3 EG Rate 4 | knob 0 to 99 | clean/Patch.h vced::R4, byte 66 | `retroDx7.params[47]` (op3_rate4) | Knob in Operator 3 | knob | `retroDx7.op3_rate4` | exposed |
| 49 | Operator 3 EG Level 1 | knob 0 to 99 | clean/Patch.h vced::L1, byte 67 | `retroDx7.params[48]` (op3_level1) | Knob in Operator 3 | knob | `retroDx7.op3_level1` | exposed |
| 50 | Operator 3 EG Level 2 | knob 0 to 99 | clean/Patch.h vced::L2, byte 68 | `retroDx7.params[49]` (op3_level2) | Knob in Operator 3 | knob | `retroDx7.op3_level2` | exposed |
| 51 | Operator 3 EG Level 3 | knob 0 to 99 | clean/Patch.h vced::L3, byte 69 | `retroDx7.params[50]` (op3_level3) | Knob in Operator 3 | knob | `retroDx7.op3_level3` | exposed |
| 52 | Operator 3 EG Level 4 | knob 0 to 99 | clean/Patch.h vced::L4, byte 70 | `retroDx7.params[51]` (op3_level4) | Knob in Operator 3 | knob | `retroDx7.op3_level4` | exposed |
| 53 | Operator 3 Break Point | knob 0 to 99 | clean/Patch.h vced::BP, byte 71 | `retroDx7.params[52]` (op3_break) | Knob in Operator 3 | stepped knob with display window | `retroDx7.op3_break` | exposed |
| 54 | Operator 3 Left Depth | knob 0 to 99 | clean/Patch.h vced::LD, byte 72 | `retroDx7.params[53]` (op3_left_depth) | Knob in Operator 3 | knob | `retroDx7.op3_left_depth` | exposed |
| 55 | Operator 3 Right Depth | knob 0 to 99 | clean/Patch.h vced::RD, byte 73 | `retroDx7.params[54]` (op3_right_depth) | Knob in Operator 3 | knob | `retroDx7.op3_right_depth` | exposed |
| 56 | Operator 3 Left Curve | switch, 4 positions | clean/Patch.h vced::LC, byte 74 | `retroDx7.params[55]` (op3_left_curve) | CustomSelect in Operator 3 | button with named lamps | `retroDx7.op3_left_curve` | exposed |
| 57 | Operator 3 Right Curve | switch, 4 positions | clean/Patch.h vced::RC, byte 75 | `retroDx7.params[56]` (op3_right_curve) | CustomSelect in Operator 3 | button with named lamps | `retroDx7.op3_right_curve` | exposed |
| 58 | Operator 3 Rate Scaling | knob 0 to 7 | clean/Patch.h vced::RS, byte 76 | `retroDx7.params[57]` (op3_rate_scaling) | Knob in Operator 3 | knob | `retroDx7.op3_rate_scaling` | exposed |
| 59 | Operator 3 Amplitude Modulation Sensitivity | knob 0 to 3 | clean/Patch.h vced::AMS, byte 77 | `retroDx7.params[58]` (op3_ams) | Knob in Operator 3 | knob | `retroDx7.op3_ams` | exposed |
| 60 | Operator 3 Key Velocity Sensitivity | knob 0 to 7 | clean/Patch.h vced::KVS, byte 78 | `retroDx7.params[59]` (op3_velocity) | Knob in Operator 3 | knob | `retroDx7.op3_velocity` | exposed |
| 61 | Operator 3 Output Level | knob 0 to 99 | clean/Patch.h vced::OL, byte 79 | `retroDx7.params[60]` (op3_output) | Knob in Operator 3 | knob | `retroDx7.op3_output` | exposed |
| 62 | Operator 3 Oscillator Mode | switch, 2 positions | clean/Patch.h vced::MODE, byte 80 | `retroDx7.params[61]` (op3_mode) | CustomSelect in Operator 3 | rocker | `retroDx7.op3_mode` | exposed |
| 63 | Operator 3 Frequency Coarse | knob 0 to 31 | clean/Patch.h vced::FC, byte 81 | `retroDx7.params[62]` (op3_coarse) | Knob in Operator 3 | knob | `retroDx7.op3_coarse` | exposed |
| 64 | Operator 3 Frequency Fine | knob 0 to 99 | clean/Patch.h vced::FF, byte 82 | `retroDx7.params[63]` (op3_fine) | Knob in Operator 3 | knob | `retroDx7.op3_fine` | exposed |
| 65 | Operator 3 Detune | knob -7 to 7 | clean/Patch.h vced::DT, byte 83 | `retroDx7.params[64]` (op3_detune) | Knob in Operator 3 | knob | `retroDx7.op3_detune` | exposed |
| 66 | Operator 3 On | switch, 2 positions | clean/Core.cpp paramChange (operator switches, parameter 155) | `retroDx7.params[65]` (op3_on) | Toggle in Operator 3 | rocker | `retroDx7.op3_on` | exposed |
| 67 | Operator 4 EG Rate 1 | knob 0 to 99 | clean/Patch.h vced::R1, byte 42 | `retroDx7.params[66]` (op4_rate1) | Knob in Operator 4 | knob | `retroDx7.op4_rate1` | exposed |
| 68 | Operator 4 EG Rate 2 | knob 0 to 99 | clean/Patch.h vced::R2, byte 43 | `retroDx7.params[67]` (op4_rate2) | Knob in Operator 4 | knob | `retroDx7.op4_rate2` | exposed |
| 69 | Operator 4 EG Rate 3 | knob 0 to 99 | clean/Patch.h vced::R3, byte 44 | `retroDx7.params[68]` (op4_rate3) | Knob in Operator 4 | knob | `retroDx7.op4_rate3` | exposed |
| 70 | Operator 4 EG Rate 4 | knob 0 to 99 | clean/Patch.h vced::R4, byte 45 | `retroDx7.params[69]` (op4_rate4) | Knob in Operator 4 | knob | `retroDx7.op4_rate4` | exposed |
| 71 | Operator 4 EG Level 1 | knob 0 to 99 | clean/Patch.h vced::L1, byte 46 | `retroDx7.params[70]` (op4_level1) | Knob in Operator 4 | knob | `retroDx7.op4_level1` | exposed |
| 72 | Operator 4 EG Level 2 | knob 0 to 99 | clean/Patch.h vced::L2, byte 47 | `retroDx7.params[71]` (op4_level2) | Knob in Operator 4 | knob | `retroDx7.op4_level2` | exposed |
| 73 | Operator 4 EG Level 3 | knob 0 to 99 | clean/Patch.h vced::L3, byte 48 | `retroDx7.params[72]` (op4_level3) | Knob in Operator 4 | knob | `retroDx7.op4_level3` | exposed |
| 74 | Operator 4 EG Level 4 | knob 0 to 99 | clean/Patch.h vced::L4, byte 49 | `retroDx7.params[73]` (op4_level4) | Knob in Operator 4 | knob | `retroDx7.op4_level4` | exposed |
| 75 | Operator 4 Break Point | knob 0 to 99 | clean/Patch.h vced::BP, byte 50 | `retroDx7.params[74]` (op4_break) | Knob in Operator 4 | stepped knob with display window | `retroDx7.op4_break` | exposed |
| 76 | Operator 4 Left Depth | knob 0 to 99 | clean/Patch.h vced::LD, byte 51 | `retroDx7.params[75]` (op4_left_depth) | Knob in Operator 4 | knob | `retroDx7.op4_left_depth` | exposed |
| 77 | Operator 4 Right Depth | knob 0 to 99 | clean/Patch.h vced::RD, byte 52 | `retroDx7.params[76]` (op4_right_depth) | Knob in Operator 4 | knob | `retroDx7.op4_right_depth` | exposed |
| 78 | Operator 4 Left Curve | switch, 4 positions | clean/Patch.h vced::LC, byte 53 | `retroDx7.params[77]` (op4_left_curve) | CustomSelect in Operator 4 | button with named lamps | `retroDx7.op4_left_curve` | exposed |
| 79 | Operator 4 Right Curve | switch, 4 positions | clean/Patch.h vced::RC, byte 54 | `retroDx7.params[78]` (op4_right_curve) | CustomSelect in Operator 4 | button with named lamps | `retroDx7.op4_right_curve` | exposed |
| 80 | Operator 4 Rate Scaling | knob 0 to 7 | clean/Patch.h vced::RS, byte 55 | `retroDx7.params[79]` (op4_rate_scaling) | Knob in Operator 4 | knob | `retroDx7.op4_rate_scaling` | exposed |
| 81 | Operator 4 Amplitude Modulation Sensitivity | knob 0 to 3 | clean/Patch.h vced::AMS, byte 56 | `retroDx7.params[80]` (op4_ams) | Knob in Operator 4 | knob | `retroDx7.op4_ams` | exposed |
| 82 | Operator 4 Key Velocity Sensitivity | knob 0 to 7 | clean/Patch.h vced::KVS, byte 57 | `retroDx7.params[81]` (op4_velocity) | Knob in Operator 4 | knob | `retroDx7.op4_velocity` | exposed |
| 83 | Operator 4 Output Level | knob 0 to 99 | clean/Patch.h vced::OL, byte 58 | `retroDx7.params[82]` (op4_output) | Knob in Operator 4 | knob | `retroDx7.op4_output` | exposed |
| 84 | Operator 4 Oscillator Mode | switch, 2 positions | clean/Patch.h vced::MODE, byte 59 | `retroDx7.params[83]` (op4_mode) | CustomSelect in Operator 4 | rocker | `retroDx7.op4_mode` | exposed |
| 85 | Operator 4 Frequency Coarse | knob 0 to 31 | clean/Patch.h vced::FC, byte 60 | `retroDx7.params[84]` (op4_coarse) | Knob in Operator 4 | knob | `retroDx7.op4_coarse` | exposed |
| 86 | Operator 4 Frequency Fine | knob 0 to 99 | clean/Patch.h vced::FF, byte 61 | `retroDx7.params[85]` (op4_fine) | Knob in Operator 4 | knob | `retroDx7.op4_fine` | exposed |
| 87 | Operator 4 Detune | knob -7 to 7 | clean/Patch.h vced::DT, byte 62 | `retroDx7.params[86]` (op4_detune) | Knob in Operator 4 | knob | `retroDx7.op4_detune` | exposed |
| 88 | Operator 4 On | switch, 2 positions | clean/Core.cpp paramChange (operator switches, parameter 155) | `retroDx7.params[87]` (op4_on) | Toggle in Operator 4 | rocker | `retroDx7.op4_on` | exposed |
| 89 | Operator 5 EG Rate 1 | knob 0 to 99 | clean/Patch.h vced::R1, byte 21 | `retroDx7.params[88]` (op5_rate1) | Knob in Operator 5 | knob | `retroDx7.op5_rate1` | exposed |
| 90 | Operator 5 EG Rate 2 | knob 0 to 99 | clean/Patch.h vced::R2, byte 22 | `retroDx7.params[89]` (op5_rate2) | Knob in Operator 5 | knob | `retroDx7.op5_rate2` | exposed |
| 91 | Operator 5 EG Rate 3 | knob 0 to 99 | clean/Patch.h vced::R3, byte 23 | `retroDx7.params[90]` (op5_rate3) | Knob in Operator 5 | knob | `retroDx7.op5_rate3` | exposed |
| 92 | Operator 5 EG Rate 4 | knob 0 to 99 | clean/Patch.h vced::R4, byte 24 | `retroDx7.params[91]` (op5_rate4) | Knob in Operator 5 | knob | `retroDx7.op5_rate4` | exposed |
| 93 | Operator 5 EG Level 1 | knob 0 to 99 | clean/Patch.h vced::L1, byte 25 | `retroDx7.params[92]` (op5_level1) | Knob in Operator 5 | knob | `retroDx7.op5_level1` | exposed |
| 94 | Operator 5 EG Level 2 | knob 0 to 99 | clean/Patch.h vced::L2, byte 26 | `retroDx7.params[93]` (op5_level2) | Knob in Operator 5 | knob | `retroDx7.op5_level2` | exposed |
| 95 | Operator 5 EG Level 3 | knob 0 to 99 | clean/Patch.h vced::L3, byte 27 | `retroDx7.params[94]` (op5_level3) | Knob in Operator 5 | knob | `retroDx7.op5_level3` | exposed |
| 96 | Operator 5 EG Level 4 | knob 0 to 99 | clean/Patch.h vced::L4, byte 28 | `retroDx7.params[95]` (op5_level4) | Knob in Operator 5 | knob | `retroDx7.op5_level4` | exposed |
| 97 | Operator 5 Break Point | knob 0 to 99 | clean/Patch.h vced::BP, byte 29 | `retroDx7.params[96]` (op5_break) | Knob in Operator 5 | stepped knob with display window | `retroDx7.op5_break` | exposed |
| 98 | Operator 5 Left Depth | knob 0 to 99 | clean/Patch.h vced::LD, byte 30 | `retroDx7.params[97]` (op5_left_depth) | Knob in Operator 5 | knob | `retroDx7.op5_left_depth` | exposed |
| 99 | Operator 5 Right Depth | knob 0 to 99 | clean/Patch.h vced::RD, byte 31 | `retroDx7.params[98]` (op5_right_depth) | Knob in Operator 5 | knob | `retroDx7.op5_right_depth` | exposed |
| 100 | Operator 5 Left Curve | switch, 4 positions | clean/Patch.h vced::LC, byte 32 | `retroDx7.params[99]` (op5_left_curve) | CustomSelect in Operator 5 | button with named lamps | `retroDx7.op5_left_curve` | exposed |
| 101 | Operator 5 Right Curve | switch, 4 positions | clean/Patch.h vced::RC, byte 33 | `retroDx7.params[100]` (op5_right_curve) | CustomSelect in Operator 5 | button with named lamps | `retroDx7.op5_right_curve` | exposed |
| 102 | Operator 5 Rate Scaling | knob 0 to 7 | clean/Patch.h vced::RS, byte 34 | `retroDx7.params[101]` (op5_rate_scaling) | Knob in Operator 5 | knob | `retroDx7.op5_rate_scaling` | exposed |
| 103 | Operator 5 Amplitude Modulation Sensitivity | knob 0 to 3 | clean/Patch.h vced::AMS, byte 35 | `retroDx7.params[102]` (op5_ams) | Knob in Operator 5 | knob | `retroDx7.op5_ams` | exposed |
| 104 | Operator 5 Key Velocity Sensitivity | knob 0 to 7 | clean/Patch.h vced::KVS, byte 36 | `retroDx7.params[103]` (op5_velocity) | Knob in Operator 5 | knob | `retroDx7.op5_velocity` | exposed |
| 105 | Operator 5 Output Level | knob 0 to 99 | clean/Patch.h vced::OL, byte 37 | `retroDx7.params[104]` (op5_output) | Knob in Operator 5 | knob | `retroDx7.op5_output` | exposed |
| 106 | Operator 5 Oscillator Mode | switch, 2 positions | clean/Patch.h vced::MODE, byte 38 | `retroDx7.params[105]` (op5_mode) | CustomSelect in Operator 5 | rocker | `retroDx7.op5_mode` | exposed |
| 107 | Operator 5 Frequency Coarse | knob 0 to 31 | clean/Patch.h vced::FC, byte 39 | `retroDx7.params[106]` (op5_coarse) | Knob in Operator 5 | knob | `retroDx7.op5_coarse` | exposed |
| 108 | Operator 5 Frequency Fine | knob 0 to 99 | clean/Patch.h vced::FF, byte 40 | `retroDx7.params[107]` (op5_fine) | Knob in Operator 5 | knob | `retroDx7.op5_fine` | exposed |
| 109 | Operator 5 Detune | knob -7 to 7 | clean/Patch.h vced::DT, byte 41 | `retroDx7.params[108]` (op5_detune) | Knob in Operator 5 | knob | `retroDx7.op5_detune` | exposed |
| 110 | Operator 5 On | switch, 2 positions | clean/Core.cpp paramChange (operator switches, parameter 155) | `retroDx7.params[109]` (op5_on) | Toggle in Operator 5 | rocker | `retroDx7.op5_on` | exposed |
| 111 | Operator 6 EG Rate 1 | knob 0 to 99 | clean/Patch.h vced::R1, byte 0 | `retroDx7.params[110]` (op6_rate1) | Knob in Operator 6 | knob | `retroDx7.op6_rate1` | exposed |
| 112 | Operator 6 EG Rate 2 | knob 0 to 99 | clean/Patch.h vced::R2, byte 1 | `retroDx7.params[111]` (op6_rate2) | Knob in Operator 6 | knob | `retroDx7.op6_rate2` | exposed |
| 113 | Operator 6 EG Rate 3 | knob 0 to 99 | clean/Patch.h vced::R3, byte 2 | `retroDx7.params[112]` (op6_rate3) | Knob in Operator 6 | knob | `retroDx7.op6_rate3` | exposed |
| 114 | Operator 6 EG Rate 4 | knob 0 to 99 | clean/Patch.h vced::R4, byte 3 | `retroDx7.params[113]` (op6_rate4) | Knob in Operator 6 | knob | `retroDx7.op6_rate4` | exposed |
| 115 | Operator 6 EG Level 1 | knob 0 to 99 | clean/Patch.h vced::L1, byte 4 | `retroDx7.params[114]` (op6_level1) | Knob in Operator 6 | knob | `retroDx7.op6_level1` | exposed |
| 116 | Operator 6 EG Level 2 | knob 0 to 99 | clean/Patch.h vced::L2, byte 5 | `retroDx7.params[115]` (op6_level2) | Knob in Operator 6 | knob | `retroDx7.op6_level2` | exposed |
| 117 | Operator 6 EG Level 3 | knob 0 to 99 | clean/Patch.h vced::L3, byte 6 | `retroDx7.params[116]` (op6_level3) | Knob in Operator 6 | knob | `retroDx7.op6_level3` | exposed |
| 118 | Operator 6 EG Level 4 | knob 0 to 99 | clean/Patch.h vced::L4, byte 7 | `retroDx7.params[117]` (op6_level4) | Knob in Operator 6 | knob | `retroDx7.op6_level4` | exposed |
| 119 | Operator 6 Break Point | knob 0 to 99 | clean/Patch.h vced::BP, byte 8 | `retroDx7.params[118]` (op6_break) | Knob in Operator 6 | stepped knob with display window | `retroDx7.op6_break` | exposed |
| 120 | Operator 6 Left Depth | knob 0 to 99 | clean/Patch.h vced::LD, byte 9 | `retroDx7.params[119]` (op6_left_depth) | Knob in Operator 6 | knob | `retroDx7.op6_left_depth` | exposed |
| 121 | Operator 6 Right Depth | knob 0 to 99 | clean/Patch.h vced::RD, byte 10 | `retroDx7.params[120]` (op6_right_depth) | Knob in Operator 6 | knob | `retroDx7.op6_right_depth` | exposed |
| 122 | Operator 6 Left Curve | switch, 4 positions | clean/Patch.h vced::LC, byte 11 | `retroDx7.params[121]` (op6_left_curve) | CustomSelect in Operator 6 | button with named lamps | `retroDx7.op6_left_curve` | exposed |
| 123 | Operator 6 Right Curve | switch, 4 positions | clean/Patch.h vced::RC, byte 12 | `retroDx7.params[122]` (op6_right_curve) | CustomSelect in Operator 6 | button with named lamps | `retroDx7.op6_right_curve` | exposed |
| 124 | Operator 6 Rate Scaling | knob 0 to 7 | clean/Patch.h vced::RS, byte 13 | `retroDx7.params[123]` (op6_rate_scaling) | Knob in Operator 6 | knob | `retroDx7.op6_rate_scaling` | exposed |
| 125 | Operator 6 Amplitude Modulation Sensitivity | knob 0 to 3 | clean/Patch.h vced::AMS, byte 14 | `retroDx7.params[124]` (op6_ams) | Knob in Operator 6 | knob | `retroDx7.op6_ams` | exposed |
| 126 | Operator 6 Key Velocity Sensitivity | knob 0 to 7 | clean/Patch.h vced::KVS, byte 15 | `retroDx7.params[125]` (op6_velocity) | Knob in Operator 6 | knob | `retroDx7.op6_velocity` | exposed |
| 127 | Operator 6 Output Level | knob 0 to 99 | clean/Patch.h vced::OL, byte 16 | `retroDx7.params[126]` (op6_output) | Knob in Operator 6 | knob | `retroDx7.op6_output` | exposed |
| 128 | Operator 6 Oscillator Mode | switch, 2 positions | clean/Patch.h vced::MODE, byte 17 | `retroDx7.params[127]` (op6_mode) | CustomSelect in Operator 6 | rocker | `retroDx7.op6_mode` | exposed |
| 129 | Operator 6 Frequency Coarse | knob 0 to 31 | clean/Patch.h vced::FC, byte 18 | `retroDx7.params[128]` (op6_coarse) | Knob in Operator 6 | knob | `retroDx7.op6_coarse` | exposed |
| 130 | Operator 6 Frequency Fine | knob 0 to 99 | clean/Patch.h vced::FF, byte 19 | `retroDx7.params[129]` (op6_fine) | Knob in Operator 6 | knob | `retroDx7.op6_fine` | exposed |
| 131 | Operator 6 Detune | knob -7 to 7 | clean/Patch.h vced::DT, byte 20 | `retroDx7.params[130]` (op6_detune) | Knob in Operator 6 | knob | `retroDx7.op6_detune` | exposed |
| 132 | Operator 6 On | switch, 2 positions | clean/Core.cpp paramChange (operator switches, parameter 155) | `retroDx7.params[131]` (op6_on) | Toggle in Operator 6 | rocker | `retroDx7.op6_on` | exposed |
| 133 | Pitch EG Rate 1 | knob 0 to 99 | clean/Patch.h vced::PR1, byte 126 | `retroDx7.params[132]` (peg_rate1) | Knob in Pitch EG | knob | `retroDx7.peg_rate1` | exposed |
| 134 | Pitch EG Rate 2 | knob 0 to 99 | clean/Patch.h vced::PR2, byte 127 | `retroDx7.params[133]` (peg_rate2) | Knob in Pitch EG | knob | `retroDx7.peg_rate2` | exposed |
| 135 | Pitch EG Rate 3 | knob 0 to 99 | clean/Patch.h vced::PR3, byte 128 | `retroDx7.params[134]` (peg_rate3) | Knob in Pitch EG | knob | `retroDx7.peg_rate3` | exposed |
| 136 | Pitch EG Rate 4 | knob 0 to 99 | clean/Patch.h vced::PR4, byte 129 | `retroDx7.params[135]` (peg_rate4) | Knob in Pitch EG | knob | `retroDx7.peg_rate4` | exposed |
| 137 | Pitch EG Level 1 | knob 0 to 99 | clean/Patch.h vced::PL1, byte 130 | `retroDx7.params[136]` (peg_level1) | Knob in Pitch EG | knob | `retroDx7.peg_level1` | exposed |
| 138 | Pitch EG Level 2 | knob 0 to 99 | clean/Patch.h vced::PL2, byte 131 | `retroDx7.params[137]` (peg_level2) | Knob in Pitch EG | knob | `retroDx7.peg_level2` | exposed |
| 139 | Pitch EG Level 3 | knob 0 to 99 | clean/Patch.h vced::PL3, byte 132 | `retroDx7.params[138]` (peg_level3) | Knob in Pitch EG | knob | `retroDx7.peg_level3` | exposed |
| 140 | Pitch EG Level 4 | knob 0 to 99 | clean/Patch.h vced::PL4, byte 133 | `retroDx7.params[139]` (peg_level4) | Knob in Pitch EG | knob | `retroDx7.peg_level4` | exposed |
| 141 | Algorithm | knob 1 to 32 | clean/Patch.h vced::ALG, byte 134 | `retroDx7.params[140]` (algorithm) | Knob in Voice | stepped knob with display window | `retroDx7.algorithm` | exposed |
| 142 | Feedback | knob 0 to 7 | clean/Patch.h vced::FB, byte 135 | `retroDx7.params[141]` (feedback) | Knob in Voice | knob | `retroDx7.feedback` | exposed |
| 143 | Oscillator Key Sync | switch, 2 positions | clean/Patch.h vced::OKS, byte 136 | `retroDx7.params[142]` (osc_sync) | Toggle in Voice | rocker | `retroDx7.osc_sync` | exposed |
| 144 | LFO Speed | knob 0 to 99 | clean/Patch.h vced::LFS, byte 137 | `retroDx7.params[143]` (lfo_speed) | Knob in LFO | knob | `retroDx7.lfo_speed` | exposed |
| 145 | LFO Delay | knob 0 to 99 | clean/Patch.h vced::LFD, byte 138 | `retroDx7.params[144]` (lfo_delay) | Knob in LFO | knob | `retroDx7.lfo_delay` | exposed |
| 146 | LFO Pitch Modulation Depth | knob 0 to 99 | clean/Patch.h vced::LPMD, byte 139 | `retroDx7.params[145]` (lfo_pmd) | Knob in LFO | knob | `retroDx7.lfo_pmd` | exposed |
| 147 | LFO Amplitude Modulation Depth | knob 0 to 99 | clean/Patch.h vced::LAMD, byte 140 | `retroDx7.params[146]` (lfo_amd) | Knob in LFO | knob | `retroDx7.lfo_amd` | exposed |
| 148 | LFO Key Sync | switch, 2 positions | clean/Patch.h vced::LFKS, byte 141 | `retroDx7.params[147]` (lfo_sync) | Toggle in LFO | rocker | `retroDx7.lfo_sync` | exposed |
| 149 | LFO Wave | switch, 6 positions | clean/Patch.h vced::LFW, byte 142 | `retroDx7.params[148]` (lfo_wave) | CustomSelect in LFO | stepped knob with display window | `retroDx7.lfo_wave` | exposed |
| 150 | Pitch Modulation Sensitivity | knob 0 to 7 | clean/Patch.h vced::PMS, byte 143 | `retroDx7.params[149]` (pms) | Knob in LFO | knob | `retroDx7.pms` | exposed |
| 151 | Key Transpose | knob -24 to 24 | clean/Patch.h vced::TRNP, byte 144 | `retroDx7.params[150]` (transpose) | Knob in Voice | stepped knob with display window | `retroDx7.transpose` | exposed |
| 152 | Poly / Mono | switch, 2 positions | clean/Global.h fn::PolyMono | `retroDx7.params[151]` (mono) | CustomSelect in Function | rocker | `retroDx7.mono` | exposed |
| 153 | Pitch Bend Range | knob 0 to 12 | clean/Global.h fn::BendRange | `retroDx7.params[152]` (bend_range) | Knob in Function | knob | `retroDx7.bend_range` | exposed |
| 154 | Pitch Bend Step | knob 0 to 12 | clean/Global.h fn::BendStep | `retroDx7.params[153]` (bend_step) | Knob in Function | knob | `retroDx7.bend_step` | exposed |
| 155 | Portamento Mode | switch, 2 positions | clean/Global.h fn::PortaMode | `retroDx7.params[154]` (porta_mode) | CustomSelect in Function | rocker | `retroDx7.porta_mode` | exposed |
| 156 | Glissando | switch, 2 positions | clean/Global.h fn::Glissando | `retroDx7.params[155]` (glissando) | Toggle in Function | rocker | `retroDx7.glissando` | exposed |
| 157 | Portamento Time | knob 0 to 99 | clean/Global.h fn::PortaTime | `retroDx7.params[156]` (porta_time) | Knob in Function | knob | `retroDx7.porta_time` | exposed |
| 158 | Modulation Wheel Range | knob 0 to 99 | clean/Global.h fn::WheelRange | `retroDx7.params[157]` (wheel_range) | Knob in Modulation Wheel | knob | `retroDx7.wheel_range` | exposed |
| 159 | Modulation Wheel to Pitch | switch, 2 positions | clean/Global.h fn::WheelAssign (bit 0) | `retroDx7.params[158]` (wheel_pitch) | Toggle in Modulation Wheel | rocker | `retroDx7.wheel_pitch` | exposed |
| 160 | Modulation Wheel to Amplitude | switch, 2 positions | clean/Global.h fn::WheelAssign (bit 1) | `retroDx7.params[159]` (wheel_amp) | Toggle in Modulation Wheel | rocker | `retroDx7.wheel_amp` | exposed |
| 161 | Modulation Wheel to EG Bias | switch, 2 positions | clean/Global.h fn::WheelAssign (bit 2) | `retroDx7.params[160]` (wheel_bias) | Toggle in Modulation Wheel | rocker | `retroDx7.wheel_bias` | exposed |
| 162 | Foot Controller Range | knob 0 to 99 | clean/Global.h fn::FootRange | `retroDx7.params[161]` (foot_range) | Knob in Foot Controller | knob | `retroDx7.foot_range` | exposed |
| 163 | Foot Controller to Pitch | switch, 2 positions | clean/Global.h fn::FootAssign (bit 0) | `retroDx7.params[162]` (foot_pitch) | Toggle in Foot Controller | rocker | `retroDx7.foot_pitch` | exposed |
| 164 | Foot Controller to Amplitude | switch, 2 positions | clean/Global.h fn::FootAssign (bit 1) | `retroDx7.params[163]` (foot_amp) | Toggle in Foot Controller | rocker | `retroDx7.foot_amp` | exposed |
| 165 | Foot Controller to EG Bias | switch, 2 positions | clean/Global.h fn::FootAssign (bit 2) | `retroDx7.params[164]` (foot_bias) | Toggle in Foot Controller | rocker | `retroDx7.foot_bias` | exposed |
| 166 | Breath Controller Range | knob 0 to 99 | clean/Global.h fn::BreathRange | `retroDx7.params[165]` (breath_range) | Knob in Breath Controller | knob | `retroDx7.breath_range` | exposed |
| 167 | Breath Controller to Pitch | switch, 2 positions | clean/Global.h fn::BreathAssign (bit 0) | `retroDx7.params[166]` (breath_pitch) | Toggle in Breath Controller | rocker | `retroDx7.breath_pitch` | exposed |
| 168 | Breath Controller to Amplitude | switch, 2 positions | clean/Global.h fn::BreathAssign (bit 1) | `retroDx7.params[167]` (breath_amp) | Toggle in Breath Controller | rocker | `retroDx7.breath_amp` | exposed |
| 169 | Breath Controller to EG Bias | switch, 2 positions | clean/Global.h fn::BreathAssign (bit 2) | `retroDx7.params[168]` (breath_bias) | Toggle in Breath Controller | rocker | `retroDx7.breath_bias` | exposed |
| 170 | Aftertouch Range | knob 0 to 99 | clean/Global.h fn::AtRange | `retroDx7.params[169]` (aftertouch_range) | Knob in Aftertouch | knob | `retroDx7.aftertouch_range` | exposed |
| 171 | Aftertouch to Pitch | switch, 2 positions | clean/Global.h fn::AtAssign (bit 0) | `retroDx7.params[170]` (aftertouch_pitch) | Toggle in Aftertouch | rocker | `retroDx7.aftertouch_pitch` | exposed |
| 172 | Aftertouch to Amplitude | switch, 2 positions | clean/Global.h fn::AtAssign (bit 1) | `retroDx7.params[171]` (aftertouch_amp) | Toggle in Aftertouch | rocker | `retroDx7.aftertouch_amp` | exposed |
| 173 | Aftertouch to EG Bias | switch, 2 positions | clean/Global.h fn::AtAssign (bit 2) | `retroDx7.params[172]` (aftertouch_bias) | Toggle in Aftertouch | rocker | `retroDx7.aftertouch_bias` | exposed |
| 174 | Master Tune | knob -256 to 255 | clean/Core.h setMasterTune, clean/Pitch.h voiceWord | `retroDx7.params[173]` (tune) | Knob in Function | stepped knob with display window | `retroDx7.tune` | exposed |
| 175 | Pitch Bend Wheel | knob -1 to 1 | clean/Core.cpp runMsg (E0), clean/Controllers.h bend | `retroDx7.params[174]` (bend) | Knob in Performance | knob | `retroDx7.bend` | exposed |
| 176 | Modulation Wheel | knob 0 to 127 | clean/Core.cpp runMsg (CC 1) | `retroDx7.params[175]` (wheel) | Knob in Performance | knob | `retroDx7.wheel`, CC 1 | exposed |
| 177 | Breath Controller | knob 0 to 127 | clean/Core.cpp runMsg (CC 2) | `retroDx7.params[176]` (breath) | Knob in Performance | knob | `retroDx7.breath`, CC 2 | exposed |
| 178 | Foot Controller | knob 0 to 127 | clean/Core.cpp runMsg (CC 4) | `retroDx7.params[177]` (foot) | Knob in Performance | knob | `retroDx7.foot`, CC 4 | exposed |
| 179 | Aftertouch | knob 0 to 127 | clean/Core.cpp runMsg (D0) | `retroDx7.params[178]` (aftertouch) | Knob in Performance | knob | `retroDx7.aftertouch` | exposed |
| 180 | Sustain Pedal | switch, 2 positions | clean/Core.cpp runMsg (CC 64) | `retroDx7.params[179]` (sustain) | Toggle in Performance | rocker | `retroDx7.sustain`, CC 64 | exposed |
| 181 | Portamento Pedal | switch, 2 positions | clean/Core.cpp runMsg (CC 65) | `retroDx7.params[180]` (porta_pedal) | Toggle in Performance | rocker | `retroDx7.porta_pedal`, CC 65 | exposed |
| 182 | Volume | knob 0 to 127 | clean/Core.cpp runMsg (CC 7) | `retroDx7.params[181]` (volume) | Knob in Performance | knob | `retroDx7.volume`, CC 7 | exposed |
| 183 | Expression | knob 0 to 127 | device.cpp sendMidi (CC 11) | `retroDx7.params[182]` (expression) | Knob in Performance | knob | `retroDx7.expression`, CC 11 | exposed |
| 184 | Voice Name | ten letters | clean/Patch.h vced::NAME, bytes 145 to 154 | `retroDx7.state[0..9]` | text field at the top | shown in the display | none: text | exposed |

## Not applicable

| Upstream setting or part of the unit | Reason |
|---|---|
| Voice memory (32 internal voices, cartridge, store, memory protect, the 32 voice buttons) | An instrument of the song is the memory; the library and a user's SysEx files load in the editor. The factory voices are in the ROM cartridges and are not included. |
| Data entry slider, +1 and -1 buttons, operator select, edit and compare, function button | Ways to reach one parameter at a time on the unit; every parameter has its own control here. |
| Display and its messages | The panel's display shows the voice name, the algorithm, the feedback and the operators that are on. |
| MIDI channel, system information on or off, MIDI transmit | DEViLBOX sends notes and controls to the instrument itself; no MIDI line exists. |
| Voice and function dumps to and from MIDI or cartridge, cartridge format | Nothing asks the instrument for a dump; a voice is saved with the song. |
| Battery check | No battery. |
| Core::setAllocPolicy | Chosen by Poly / Mono; no other policy exists upstream. |
| Core::setAcceptSingleVoiceSysex, Core::timing(), Core::alignPass | A host switch and test hooks of upstream's own measurements, not controls of the unit. |
| Device clock percent | Fixed upstream (returns false). |
| CC 120 and 121 of upstream's device (all sound off, reset controllers) | The tracker's stop does both through the instrument: all keys and the pedal up. |
| Stereo, effects | The unit has neither. |
