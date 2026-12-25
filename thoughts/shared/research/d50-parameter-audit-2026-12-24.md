# Roland D-50 parameter audit, 2026-12-24

Upstream for the byte positions and ranges: https://github.com/Michi71/PicoVintageSynthCollection @ 37ba4b86e8f3c98a9b56d06ddf47914210ce1625, `instruments/PicoFaceD5/include/d5_engine/d5_patch_map.h`. Licence: GPL-3.0-or-later; credit Michi71.
Sources read: that file (it says its ranges are the ones in Roland's MIDI implementation); `src/dsynkant/set/patchparameter.hpp` in https://github.com/ngeiswei/dsynkant @ dc1bfa998f7c4532e87763a3a36068a6644e2397 (GPL-2.0-or-later); the edit-menu strings in the local program ROM `public/roms/d50/d50_firmware.bin` (v2.22); the button matrix in MAME `src/mame/roland/roland_d50.cpp` (BSD-3-Clause).
Checked 2026-12-25 against Roland's D-50 MIDI implementation (PDF, scanned): every byte position and range below. Corrected rows: 78, 82, 95, 111 to 115. Not read: the owner's manual.

Result, 2026-12-25: 329 of 329 values and controls exposed (128 of 128 rows). All of them reach the engine. One table, `src/engine/d50/d50Params.ts`, feeds the knob panel (`D50Controls.tsx`, `synthLayouts/d50.ts`), the controller routes and the .syx reader; `d50Params.test.ts` compares it with this file. Not applicable: see the end. The first drawn front panel (`D50Hardware.tsx`) was removed on 2026-12-25 at the owner's request. A new one, drawn after the owner's reference picture, took its file name the same day: see "Drawn panel" below, which replaces the "Faceplate control" column (that column describes the removed panel).

Config: a patch byte is stored as `parameters.b<position>` (`d50ByteKey`), position = block start + byte number. Block starts: Upper Partial 1 0, Upper Partial 2 64, Upper Common 128, Lower Partial 1 192, Lower Partial 2 256, Lower Common 320, Patch 384. The config keys in the tables are names for the editor, not stored keys.
Row count: 54 partial + 39 tone + 23 patch + 12 instrument = 128. With 4 partials and 2 tones that is 329 separate values and controls.

The nine knobs from before 2026-12-25 (`upper_level`, `upper_detune`, `lower_level`, `lower_detune`, `cutoff`, `resonance`, `chorus`, `reverb`, `volume`): a stored song's knobs become patch bytes, in the engine on creation and in the song on the first edit in the knob panel. `volume` stays, a level after the engine.

On the real machine the edit pages, not one knob per value, reach the values; the drawn panel works the same way.

`*` = not in Roland's document, which calls bytes 40 to 63 of the patch block an extension area. Bytes 37, 38 and 39 are the MIDI transmit channel (0..16), Separate receive channel (0..16) and transmit program change (0..100).

## Partial parameters: 54 per partial, 4 partials (Upper 1, Upper 2, Lower 1, Lower 2). `p[n]` = byte n of the partial block

| # | Control (panel name) | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | Pitch Coarse (0..72, C1..C7) | menu page | p[0] | `partial.wg.coarse` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.wg.coarse` | exposed |
| 2 | Pitch Fine (-50..+50, stored 0..100) | menu page | p[1] | `partial.wg.fine` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.wg.fine` | exposed |
| 3 | Pitch Key Follow (-1, -1/2, -1/4, 0, 1/8, 1/4, 3/8, 1/2, 5/8, 3/4, 7/8, 1, 5/4, 3/2, 2, s1, s2) | menu page | p[2] | `partial.wg.keyFollow` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.wg.keyFollow` | exposed |
| 4 | Pitch LFO Mode (Off, +, -, aftertouch and lever only) | menu page | p[3] | `partial.wg.lfoMode` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.wg.lfoMode` | exposed |
| 5 | Pitch Envelope Mode (Off, +, -) | menu page | p[4] | `partial.wg.envMode` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.wg.envMode` | exposed |
| 6 | Pitch Bender Mode (Off, Key Follow, Normal) | menu page | p[5] | `partial.wg.bendMode` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.wg.bendMode` | exposed |
| 7 | Waveform (Square, Sawtooth) | menu page | p[6] | `partial.wg.wave` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.wg.wave` | exposed |
| 8 | PCM Wave Number (1..100) | menu page | p[7] | `partial.wg.pcm` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.wg.pcm` | exposed |
| 9 | Pulse Width (0..100) | menu page | p[8] | `partial.wg.pw` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.wg.pw` | exposed |
| 10 | Pulse Width Velocity (-7..+7) | menu page | p[9] | `partial.wg.pwVelo` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.wg.pwVelo` | exposed |
| 11 | Pulse Width LFO Select (+1, -1, +2, -2, +3, -3) | menu page | p[10] | `partial.wg.pwLfo` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.wg.pwLfo` | exposed |
| 12 | Pulse Width LFO Depth (0..100) | menu page | p[11] | `partial.wg.pwLfoDepth` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.wg.pwLfoDepth` | exposed |
| 13 | Pulse Width Aftertouch (-7..+7) | menu page | p[12] | `partial.wg.pwAfter` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.wg.pwAfter` | exposed |
| 14 | Filter Cutoff (0..100) | menu page | p[13] | `partial.tvf.cutoff` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tvf.cutoff` | exposed |
| 15 | Filter Resonance (0..30) | menu page | p[14] | `partial.tvf.resonance` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tvf.resonance` | exposed |
| 16 | Filter Key Follow (-1, -1/2, -1/4, 0, 1/8, 1/4, 3/8, 1/2, 5/8, 3/4, 7/8, 1, 5/4, 3/2, 2) | menu page | p[15] | `partial.tvf.keyFollow` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tvf.keyFollow` | exposed |
| 17 | Filter Bias Point and Direction (below or above a key, bit 6 = above) | menu page | p[16] | `partial.tvf.biasPoint` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tvf.biasPoint` | exposed |
| 18 | Filter Bias Level (-7..+7) | menu page | p[17] | `partial.tvf.biasLevel` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tvf.biasLevel` | exposed |
| 19 | Filter Envelope Depth (0..100) | menu page | p[18] | `partial.tvf.envDepth` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tvf.envDepth` | exposed |
| 20 | Filter Envelope Velocity (0..100) | menu page | p[19] | `partial.tvf.envVelo` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tvf.envVelo` | exposed |
| 21 | Filter Envelope Depth Key Follow (0..4) | menu page | p[20] | `partial.tvf.envDepthKf` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tvf.envDepthKf` | exposed |
| 22 | Filter Envelope Time Key Follow (0..4) | menu page | p[21] | `partial.tvf.envTimeKf` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tvf.envTimeKf` | exposed |
| 23 | TVF envelope Time 1 (0..100) | menu page | p[22] | `partial.tvf.env.time1` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tvf.env.time1` | exposed |
| 24 | TVF envelope Time 2 (0..100) | menu page | p[23] | `partial.tvf.env.time2` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tvf.env.time2` | exposed |
| 25 | TVF envelope Time 3 (0..100) | menu page | p[24] | `partial.tvf.env.time3` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tvf.env.time3` | exposed |
| 26 | TVF envelope Time 4 (0..100) | menu page | p[25] | `partial.tvf.env.time4` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tvf.env.time4` | exposed |
| 27 | TVF envelope Time 5 (0..100) | menu page | p[26] | `partial.tvf.env.time5` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tvf.env.time5` | exposed |
| 28 | TVF envelope Level 1 (0..100) | menu page | p[27] | `partial.tvf.env.level1` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tvf.env.level1` | exposed |
| 29 | TVF envelope Level 2 (0..100) | menu page | p[28] | `partial.tvf.env.level2` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tvf.env.level2` | exposed |
| 30 | TVF envelope Level 3 (0..100) | menu page | p[29] | `partial.tvf.env.level3` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tvf.env.level3` | exposed |
| 31 | TVF envelope Sustain Level (0..100) | menu page | p[30] | `partial.tvf.env.sustainlevel` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tvf.env.sustainlevel` | exposed |
| 32 | TVF envelope End Level (0 or 100) | menu page | p[31] | `partial.tvf.env.endlevel` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tvf.env.endlevel` | exposed |
| 33 | Filter LFO Select (+1, -1, +2, -2, +3, -3) | menu page | p[32] | `partial.tvf.lfo` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tvf.lfo` | exposed |
| 34 | Filter LFO Depth (0..100) | menu page | p[33] | `partial.tvf.lfoDepth` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tvf.lfoDepth` | exposed |
| 35 | Filter Aftertouch (-7..+7) | menu page | p[34] | `partial.tvf.after` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tvf.after` | exposed |
| 36 | Amplifier Level (0..100) | menu page | p[35] | `partial.tva.level` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tva.level` | exposed |
| 37 | Amplifier Velocity (-50..+50) | menu page | p[36] | `partial.tva.velo` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tva.velo` | exposed |
| 38 | Amplifier Bias Point and Direction (below or above a key) | menu page | p[37] | `partial.tva.biasPoint` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tva.biasPoint` | exposed |
| 39 | Amplifier Bias Level (-12..0) | menu page | p[38] | `partial.tva.biasLevel` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tva.biasLevel` | exposed |
| 40 | TVA envelope Time 1 (0..100) | menu page | p[39] | `partial.tva.env.time1` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tva.env.time1` | exposed |
| 41 | TVA envelope Time 2 (0..100) | menu page | p[40] | `partial.tva.env.time2` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tva.env.time2` | exposed |
| 42 | TVA envelope Time 3 (0..100) | menu page | p[41] | `partial.tva.env.time3` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tva.env.time3` | exposed |
| 43 | TVA envelope Time 4 (0..100) | menu page | p[42] | `partial.tva.env.time4` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tva.env.time4` | exposed |
| 44 | TVA envelope Time 5 (0..100) | menu page | p[43] | `partial.tva.env.time5` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tva.env.time5` | exposed |
| 45 | TVA envelope Level 1 (0..100) | menu page | p[44] | `partial.tva.env.level1` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tva.env.level1` | exposed |
| 46 | TVA envelope Level 2 (0..100) | menu page | p[45] | `partial.tva.env.level2` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tva.env.level2` | exposed |
| 47 | TVA envelope Level 3 (0..100) | menu page | p[46] | `partial.tva.env.level3` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tva.env.level3` | exposed |
| 48 | TVA envelope Sustain Level (0..100) | menu page | p[47] | `partial.tva.env.sustainlevel` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tva.env.sustainlevel` | exposed |
| 49 | TVA envelope End Level (0 or 100) | menu page | p[48] | `partial.tva.env.endlevel` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tva.env.endlevel` | exposed |
| 50 | Amplifier Envelope Velocity Follow (Time 1) (0..4) | menu page | p[49] | `partial.tva.envVelo` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tva.envVelo` | exposed |
| 51 | Amplifier Envelope Time Key Follow (0..4) | menu page | p[50] | `partial.tva.envTimeKf` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tva.envTimeKf` | exposed |
| 52 | Amplifier LFO Select (+1, -1, +2, -2, +3, -3) | menu page | p[51] | `partial.tva.lfo` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tva.lfo` | exposed |
| 53 | Amplifier LFO Depth (0..100) | menu page | p[52] | `partial.tva.lfoDepth` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tva.lfoDepth` | exposed |
| 54 | Amplifier Aftertouch (-7..+7) | menu page | p[53] | `partial.tva.after` | Partial tabs | display pages and Value dial | `d50.{upper,lower}.partial{1,2}.tva.after` | exposed |

## Tone parameters: 2 tones (Upper, Lower). `c[n]` = byte n of the tone common block

| # | Control (panel name) | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|---|---|---|---|---|---|---|---|
| 55 | Tone Name (10 characters) | menu page | c[0..9] | `tone.name` | name field | display pages and Value dial | none: text | exposed |
| 56 | Structure (1..7) | menu page | c[10] | `tone.structure` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.structure` | exposed |
| 57 | Pitch Envelope Velocity (0..2) | menu page | c[11] | `tone.pitch.velo` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.pitch.velo` | exposed |
| 58 | Pitch Envelope Time Key Follow (0..4) | menu page | c[12] | `tone.pitch.timeKf` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.pitch.timeKf` | exposed |
| 59 | Pitch envelope Time 1 (0..50) | menu page | c[13] | `tone.pitch.env.time1` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.pitch.env.time1` | exposed |
| 60 | Pitch envelope Time 2 (0..50) | menu page | c[14] | `tone.pitch.env.time2` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.pitch.env.time2` | exposed |
| 61 | Pitch envelope Time 3 (0..50) | menu page | c[15] | `tone.pitch.env.time3` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.pitch.env.time3` | exposed |
| 62 | Pitch envelope Time 4 (0..50) | menu page | c[16] | `tone.pitch.env.time4` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.pitch.env.time4` | exposed |
| 63 | Pitch envelope Level 0 (-50..+50) | menu page | c[17] | `tone.pitch.env.level0` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.pitch.env.level0` | exposed |
| 64 | Pitch envelope Level 1 (-50..+50) | menu page | c[18] | `tone.pitch.env.level1` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.pitch.env.level1` | exposed |
| 65 | Pitch envelope Level 2 (-50..+50) | menu page | c[19] | `tone.pitch.env.level2` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.pitch.env.level2` | exposed |
| 66 | Pitch envelope Sustain Level (-50..+50) | menu page | c[20] | `tone.pitch.env.sustainlevel` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.pitch.env.sustainlevel` | exposed |
| 67 | Pitch envelope End Level (-50..+50) | menu page | c[21] | `tone.pitch.env.endlevel` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.pitch.env.endlevel` | exposed |
| 68 | Pitch LFO Depth (0..100) | menu page | c[22] | `tone.pitch.lfoDepth` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.pitch.lfoDepth` | exposed |
| 69 | Pitch Modulation Lever Depth (0..100) | menu page | c[23] | `tone.pitch.lever` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.pitch.lever` | exposed |
| 70 | Pitch Modulation Aftertouch Depth (0..100) | menu page | c[24] | `tone.pitch.after` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.pitch.after` | exposed |
| 71 | LFO 1 Waveform (Triangle, Sawtooth, Square, Random) | menu page | c[25] | `tone.lfo1.wave` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.lfo1.wave` | exposed |
| 72 | LFO 1 Rate (0..100) | menu page | c[26] | `tone.lfo1.rate` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.lfo1.rate` | exposed |
| 73 | LFO 1 Delay (0..100) | menu page | c[27] | `tone.lfo1.delay` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.lfo1.delay` | exposed |
| 74 | LFO 1 Sync (Off, On, Key) | menu page | c[28] | `tone.lfo1.sync` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.lfo1.sync` | exposed |
| 75 | LFO 2 Waveform (Triangle, Sawtooth, Square, Random) | menu page | c[29] | `tone.lfo2.wave` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.lfo2.wave` | exposed |
| 76 | LFO 2 Rate (0..100) | menu page | c[30] | `tone.lfo2.rate` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.lfo2.rate` | exposed |
| 77 | LFO 2 Delay (0..100) | menu page | c[31] | `tone.lfo2.delay` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.lfo2.delay` | exposed |
| 78 | LFO 2 Sync (Off, On) | menu page | c[32] | `tone.lfo2.sync` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.lfo2.sync` | exposed |
| 79 | LFO 3 Waveform (Triangle, Sawtooth, Square, Random) | menu page | c[33] | `tone.lfo3.wave` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.lfo3.wave` | exposed |
| 80 | LFO 3 Rate (0..100) | menu page | c[34] | `tone.lfo3.rate` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.lfo3.rate` | exposed |
| 81 | LFO 3 Delay (0..100) | menu page | c[35] | `tone.lfo3.delay` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.lfo3.delay` | exposed |
| 82 | LFO 3 Sync (Off, On) | menu page | c[36] | `tone.lfo3.sync` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.lfo3.sync` | exposed |
| 83 | Equalizer Low Frequency (16 steps, 63..840 Hz) | menu page | c[37] | `tone.eq.lowFreq` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.eq.lowFreq` | exposed |
| 84 | Equalizer Low Gain (-12..+12 dB) | menu page | c[38] | `tone.eq.lowGain` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.eq.lowGain` | exposed |
| 85 | Equalizer High Frequency (250 Hz..9.5 kHz) | menu page | c[39] | `tone.eq.highFreq` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.eq.highFreq` | exposed |
| 86 | Equalizer High Q (0.3..6.0) | menu page | c[40] | `tone.eq.highQ` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.eq.highQ` | exposed |
| 87 | Equalizer High Gain (-12..+12 dB) | menu page | c[41] | `tone.eq.highGain` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.eq.highGain` | exposed |
| 88 | Chorus Type (1..8) | menu page | c[42] | `tone.chorus.type` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.chorus.type` | exposed |
| 89 | Chorus Rate (0..100) | menu page | c[43] | `tone.chorus.rate` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.chorus.rate` | exposed |
| 90 | Chorus Depth (0..100) | menu page | c[44] | `tone.chorus.depth` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.chorus.depth` | exposed |
| 91 | Chorus Balance (0..100) | menu page | c[45] | `tone.chorus.balance` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.chorus.balance` | exposed |
| 92 | Partial On/Off (2 bits) | menu page | c[46] | `tone.partialsOn` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.partialsOn` | exposed |
| 93 | Partial Balance (0..100) | menu page | c[47] | `tone.partialBalance` | Tone tabs | display pages and Value dial | `d50.{upper,lower}.partialBalance` | exposed |

## Patch parameters. `pb[n]` = byte n of the patch block

| # | Control (panel name) | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|---|---|---|---|---|---|---|---|
| 94 | Patch Name (18 characters) | menu page | pb[0..17] | `patch.name` | name field | display pages and Value dial | none: text | exposed |
| 95 | Key Mode (Whole, Dual, Split, Separate, Whole-Solo, Dual-Solo, Split-Upper-Solo, Split-Lower-Solo, Separate-Solo; bytes 0..8 in this order) | menu page | pb[18] | `patch.keyMode` | Patch tab | display pages and Value dial | `d50.patch.keyMode` | exposed |
| 96 | Split Point (C2..C7) | menu page | pb[19] | `patch.splitPoint` | Patch tab | display pages and Value dial | `d50.patch.splitPoint` | exposed |
| 97 | Portamento Mode (Upper, Lower, both; 0..2) | menu page | pb[20] | `patch.portaMode` | Patch tab | display pages and Value dial | `d50.patch.portaMode` | exposed |
| 98 | Hold Mode (Upper, Lower, both; 0..2) | menu page | pb[21] | `patch.holdMode` | Patch tab | display pages and Value dial | `d50.patch.holdMode` | exposed |
| 99 | Upper Key Shift (-24..+24) | menu page | pb[22] | `patch.upperShift` | Patch tab | display pages and Value dial | `d50.patch.upperShift` | exposed |
| 100 | Lower Key Shift (-24..+24) | menu page | pb[23] | `patch.lowerShift` | Patch tab | display pages and Value dial | `d50.patch.lowerShift` | exposed |
| 101 | Upper Fine Tune (-50..+50) | menu page | pb[24] | `patch.upperFine` | Patch tab | display pages and Value dial | `d50.patch.upperFine` | exposed |
| 102 | Lower Fine Tune (-50..+50) | menu page | pb[25] | `patch.lowerFine` | Patch tab | display pages and Value dial | `d50.patch.lowerFine` | exposed |
| 103 | Bender Range (0..12) | menu page | pb[26] | `patch.bendRange` | Patch tab | display pages and Value dial | `d50.patch.bendRange` | exposed |
| 104 | Aftertouch Pitch Bend (-12..+12) | menu page | pb[27] | `patch.afterBend` | Patch tab | display pages and Value dial | `d50.patch.afterBend` | exposed |
| 105 | Portamento Time (0..100) | menu page | pb[28] | `patch.portaTime` | Patch tab | display pages and Value dial | `d50.patch.portaTime` | exposed |
| 106 | Output Mode (4 modes) | menu page | pb[29] | `patch.outputMode` | Patch tab | display pages and Value dial | `d50.patch.outputMode` | exposed |
| 107 | Reverb Type (1..32) | menu page | pb[30] | `patch.reverbType` | Patch tab | display pages and Value dial | `d50.patch.reverbType` | exposed |
| 108 | Reverb Balance (0..100) | menu page | pb[31] | `patch.reverbBalance` | Patch tab | display pages and Value dial | `d50.patch.reverbBalance` | exposed |
| 109 | Total Volume (0..100) | menu page | pb[32] | `patch.volume` | Patch tab | display pages and Value dial | `d50.patch.volume` | exposed |
| 110 | Tone Balance (0..100) | menu page | pb[33] | `patch.toneBalance` | Patch tab | display pages and Value dial | `d50.patch.toneBalance` | exposed |
| 111 | Chase Mode (Upper-Lower, Upper-Lower-Lower, Upper-Lower-Upper) | menu page | pb[34] | `patch.chaseMode` | Patch tab | display pages and Value dial | `d50.patch.chaseMode` | exposed |
| 112 | Chase Level (0..100) | menu page | pb[35] | `patch.chaseLevel` | Patch tab | display pages and Value dial | `d50.patch.chaseLevel` | exposed |
| 113 | Chase Time (0..100) | menu page | pb[36] | `patch.chaseTime` | Patch tab | display pages and Value dial | `d50.patch.chaseTime` | exposed |
| 114 | Chase Switch (Off, On) | menu page | pb[40 *] | `patch.chaseSwitch` | Patch tab | display pages and Value dial | `d50.patch.chaseSwitch` | exposed |
| 115 | Portamento Switch (Off, On) | menu page | pb[41 *] | `patch.portaSwitch` | Patch tab | display pages and Value dial | `d50.patch.portaSwitch` | exposed |
| 128 | Separate Channel (Off, 1..16): the channel that plays the Upper in the Separate modes | menu page | pb[38] | `patch.separateChannel` | Patch tab | Drawn panel: slider on its page | `d50.patch.separateChannel` | exposed |

## Instrument settings and playing controls (not in a patch)

| # | Control (panel name) | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|---|---|---|---|---|---|---|---|
| 116 | Master Tune | menu page | firmware string; vhla-synth docs/firmware.md | `system.tune` | Knob `tune` | Drawn panel: slider on its page | `d50.system.tune` | exposed |
| 117 | Key Transpose | button and menu | firmware string | `system.transpose` | Knob `transpose` | Patch Edit, Key Transpose page | `d50.system.transpose` | exposed |
| 118 | Pitch Bender | lever | PicoFaceD5 README, MIDI | `performance.bend` | Knob `bend` | Bender knob | `d50.performance.bend` | exposed |
| 119 | Modulation Lever | lever | CC 1 | `performance.modulation` | Knob `modulation` | Modulation knob | `d50.performance.modulation` | exposed |
| 120 | Channel Aftertouch | keyboard pressure | PicoFaceD5 README, MIDI | `performance.aftertouch` | Knob `aftertouch` | Aftertouch knob | `d50.performance.aftertouch` | exposed |
| 121 | Hold Pedal | jack/CV input | CC 64 | `performance.hold` | Toggle `hold` | Hold button with lamp | `d50.performance.hold` | exposed |
| 122 | Patch select: Bank 1-8 and Number 1-8 (64 patches) | button | roland_d50.cpp button matrix | `preset.index` | patch list of the loaded file | Bank 1-8 and Number 1-8 | none: picks a patch, not a value | exposed |
| 123 | Edit buttons: Patch Edit, Upper Tone Edit, Lower Tone Edit, Exit, Increment, Decrement | button | roland_d50.cpp button matrix | `view state` | tabs | Patch Edit, tone and partial buttons, Exit, Increment, Decrement, Previous and Next Page | none: panel navigation | exposed |
| 124 | Copy, Compare, Undo, Write | button | roland_d50.cpp button matrix | `editor actions` | none: the app has its own undo and preset saving | Copy, Compare, Undo, Write (Write saves a user preset) | none: actions | exposed |
| 125 | Key Mode, Split Point, Tone Balance, Tune/Detune, Portamento, Chase shortcuts | button | roland_d50.cpp for the first four; the last two not confirmed | `same keys as the patch rows` | the patch rows | six shortcut buttons | the patch rows | exposed |
| 126 | Display and lamps | LED | roland_d50.cpp | `view state` | value texts | drawn display and lamps | none: output only | exposed |
| 127 | SysEx bank load (.syx, 64 patches) | menu page | PicoFaceD5 README | `preset bank` | Load Patch File | Load Patch File | none: a file | exposed |

## Open points in the list

- Key Mode byte order, settled: 0 Whole, 1 Dual, 2 Split, 3 Separate, 4 Whole-Solo, 5 Dual-Solo, 6 Split-Upper-Solo, 7 Split-Lower-Solo, 8 Separate-Solo. Roland's MIDI implementation (patch byte 18) and the mode names in the D-50's own v2.22 program ROM agree, and so does DSynkant. PicoFaceD5 has 3 Whole-Solo, 4 Dual-Solo, 5 Split-Upper-Solo, 6 Split-Lower-Solo, 7 Separate; its comment says this was found by probing Roland's software D-50 and names factory split basses that store byte 5. d50-wasm translates Roland's order to the engine's (`kKeyMode` in `d50_shim.cpp`). Not proven by a real D-50 or a factory bank: if a factory split bass plays both tones on every key, look here first.
- Built 2026-12-25 in d50-wasm (`d50_shim.cpp`, and the places marked `DEViLBOX` in `upstream/d5_engine`). Sources: mwedmark/fm1-d50 @ ad78244a (`docs/D50-FIRMWARE.md`, D-50 v1.06) and sittner/vhla-synth @ efdb5515 (`docs/firmware.md`, `docs/firmware-findings.md`, D-550 v1.02). Facts only, no code taken.
  - Master Tune: 0 to 100 is a pitch word of 0 to 339, 4096 to the octave, 50 = 440 Hz. It moves sounding notes and does not go through the Bender Mode (vhla-synth).
  - Hold Mode: Upper, Lower or both tones. Whole and Whole-Solo ignore it (vhla-synth). The two sources disagree on Dual: vhla-synth holds per tone, fm1-d50's own code holds both. The first is built, as it describes the firmware.
  - Chase: Whole and Dual only (Roland's document). A repeat comes after 1024 / (104 - time) ticks of 9.984 ms (tick: vhla-synth; fm1-d50 assumes 16 ms). Velocity of each repeat = previous * (2 * level + (143 * level >> 8)) >> 8. Upper-Lower is one repeat, the others go on until the velocity is 0. The level is a velocity, so the repeats get quieter only where Amplifier Velocity is above 0. The key itself is on the Upper alone; in Whole the repeats are on the Upper too. Different from the machine on purpose: All Notes Off (Stop) ends the repeats, where the firmware ignores it.
  - Separate and Separate-Solo: the Separate Channel plays the Upper (one voice in Separate-Solo), every other channel the Lower with 8 voices; no split point. The tracker channel number stands for the MIDI channel. Key Transpose does not move the Separate Channel (fm1-d50). With Separate Channel Off only the Lower sounds (fm1-d50; vhla-synth: the machine then uses a system setting, which we do not have).
  - Limit: the firmware keeps bender, lever, aftertouch and pedal per channel in Separate. An instrument here has one set, which moves both tones. The on-screen keyboard has no channel, so in Separate it plays the Lower.
- Bytes 40 (Chase Switch, from DSynkant's field order; vhla-synth reads the same byte) and 41 (Portamento Switch, from PicoFaceD5) are not in Roland's document.
- The panel volume slider and joystick are drawn after the owner's reference picture (2026-12-25), which is the software edition's panel. Card slot lamps and rear sockets are not on that picture and not drawn; they were not checked against the service notes.

- Sections without a plot: Pitch, Amplifier, Tone, Pitch Modulation, Keyboard, Bend and Portamento, Output and Performance hold levels, depths and choices with no shape; Chorus types are fixed programs of the engine; Chase is a series of notes.
- The letter codes of the names (`D50_CHARACTERS`) are from memory, not checked against Roland's document or a factory bank. If names from a real bank look wrong, look there first.
- The filter plots leave out key follow, bias and the note played: they show middle C at velocity 64.

## Drawn panel, 2026-12-25 (`src/components/instruments/hardware/D50Hardware.tsx`)

Drawn after the owner's reference picture (the software edition's panel: joystick, volume, display, select buttons, signal diagram, two slider rows, structure chooser, two printed diagrams, keyboard). One vector drawing that scales with its panel. Same state as the knob panel: `useD50Editing` in `controls/useD50Patches.ts`; same table: `d50Params.ts`. Test: `hardware/__tests__/d50PanelLikeThePhoto.test.tsx`.

Where each row of the tables above is on the drawn panel:

| Rows | Drawn panel control |
|---|---|
| Tone values (38 per tone) | Common Select Upper or Lower: one slider per value in the picture's places and lettering (37), Structure also as the seven structure boxes, Chorus Type also as the type window. Partials On: the four Partial On-Off buttons with lamps |
| Tone name, patch name | Tone Name field; Name button and the Patch Name label of the diagram (typed over the display) |
| Partial values (54 per partial) | Partial Select 1 or 2 of Lower or Upper (or the diagram's Partial labels): one slider per value, grouped by the table's sections |
| Patch values (22) | Common Select Patch (or the diagram's Patch Common label): one slider per value. Chase and Portamento switches also as the two lamp buttons. Tone Balance also as the joystick, up and down |
| Partial Balance | joystick, left and right (the chosen tone; both tones when the patch or the playing controls are shown) |
| Master Tune, Key Transpose, Pitch Bender, Modulation Lever, Aftertouch, Hold Pedal (rows 116 to 121) | Option button: one slider each |
| Volume (level after the engine) | Volume slider |
| Patch select (row 122) | the two arrows beside the display step through the patches of a loaded file; the picture has no Bank and Number buttons |
| Edit buttons (row 123) | Common Select, Partial Select and the diagram labels choose the page; the picture has no Exit, Increment or Decrement |
| Copy, Compare, Undo, Write (row 124) | not on the picture, not drawn; the app has its own undo and preset saving |
| Shortcut buttons (row 125) | not on the picture; Chase and Portamento are the two lamp buttons |
| Display and lamps (row 126) | display: patch number of the loaded file, patch name, both tone names; while a control moves, its page, name and value. Lamps on the select, on-off, Chase and Portamento buttons |
| SysEx bank load (row 127) | Patch button |
| Keys | 61 drawn keys, C2 to C7, through the engine's note path |

Count on the picture's view (Upper or Lower tone chosen), the 61 keys as one control: 80 controls drawn (37 value sliders, volume, joystick, 38 buttons and fields, display, level meter, keyboard). 76 work before a patch file is loaded, 78 after.

Inactive, drawn dim and marked (`data-inactive`, `aria-disabled`, reason in the title):
- Help: the app has no D-50 help page to open.
- Level meter: the engine does not report its level to the panel.
- Previous Patch and Next Patch: inactive until a file with two or more patches is loaded with the Patch button; then they work. The engine has no built-in patch memory to step through.

Changed on purpose against the picture: the chorus window shows the type number (the table has no type names); the Keyboard button shows and hides the keys; About shows the engine's credit on the display; Option shows the playing controls. Not in the picture: the slider pages of the patch, the partials and the playing controls.

Limit: the drawn sliders have no direct MIDI fast path; a controller moves them through the stored value.

## Not applicable (one line each, with the reason)

- MIDI transmit channel and transmit program change (patch bytes 37 and 39): the tracker owns the channels.
- MIDI pages 1 to 4 (channel, control, omni, local, per-message switches, exclusive): the app has its own MIDI settings.
- Internal and Card selection, Data Transfer, memory protect: there is no memory card; banks are files.
- Pedal switch and external control assignment: the app's MIDI learn does this.
- Test and service pages: no hardware to test.
