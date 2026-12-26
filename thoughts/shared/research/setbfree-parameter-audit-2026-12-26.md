# setBfree (SetBfree, Hammond B-3 console) parameter audit — 2026-12-26

Upstream: setBfree (Fredrik Kilander, Robin Gareus and others), vendored under `setbfree-wasm/`; bridge `setbfree-wasm/common/setbfree_bridge.c`. Licence and credit: as in that folder.
Sources read: `setbfree-wasm/common/setbfree_bridge.c` (NUM_PARAMS 56, start values, the parameter `switch`), `src/engine/setbfree/SetBfreeSynth.ts` (SetBfreeConfig, DEFAULT_SETBFREE, CONFIG_KEYS, WASM_PARAM_INDEX), `src/constants/synthLayouts/setbfree.ts`.

Result: 56 of 56 controls exposed (every one of the bridge's 56 parameters). Not applicable: 2 config keys that have no engine parameter (below).

Second count, from the structure: the bridge has NUM_PARAMS 56; `WASM_PARAM_INDEX` now maps 56 of the 58 CONFIG_KEYS (all but `tuning` and `reverbWet`); the test compares the panel list with CONFIG_KEYS less those two.

Found by this audit: bridge parameters 36, 37, 41 and 42 (overdrive input gain, output gain, feedback; key click level) had no config key, so no page could reach them. Added: config keys `overdriveInputGain`, `overdriveOutputGain`, `overdriveFeedback`, `keyClickLevel` (SetBfreeConfig, CONFIG_KEYS 54-57, WASM_PARAM_INDEX), four knobs on the layout page (section "OVERDRIVE / CLICK DETAIL") and four on the console. They are not in DEFAULT_SETBFREE, so an untouched instrument sends nothing new and sounds as before.

| # | Control (panel name) | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|----------------------|------|---------------|------------|----------------|-------------------|------------|--------|
| 1 | Upper Drawbar 16' | drawbar | setbfree_bridge.c param 0 | `upper16` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.upper16` | exposed |
| 2 | Upper Drawbar 5 1/3' | drawbar | setbfree_bridge.c param 1 | `upper513` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.upper513` | exposed |
| 3 | Upper Drawbar 8' | drawbar | setbfree_bridge.c param 2 | `upper8` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.upper8` | exposed |
| 4 | Upper Drawbar 4' | drawbar | setbfree_bridge.c param 3 | `upper4` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.upper4` | exposed |
| 5 | Upper Drawbar 2 2/3' | drawbar | setbfree_bridge.c param 4 | `upper223` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.upper223` | exposed |
| 6 | Upper Drawbar 2' | drawbar | setbfree_bridge.c param 5 | `upper2` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.upper2` | exposed |
| 7 | Upper Drawbar 1 3/5' | drawbar | setbfree_bridge.c param 6 | `upper135` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.upper135` | exposed |
| 8 | Upper Drawbar 1 1/3' | drawbar | setbfree_bridge.c param 7 | `upper113` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.upper113` | exposed |
| 9 | Upper Drawbar 1' | drawbar | setbfree_bridge.c param 8 | `upper1` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.upper1` | exposed |
| 10 | Lower Drawbar 16' | drawbar | setbfree_bridge.c param 9 | `lower16` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.lower16` | exposed |
| 11 | Lower Drawbar 5 1/3' | drawbar | setbfree_bridge.c param 10 | `lower513` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.lower513` | exposed |
| 12 | Lower Drawbar 8' | drawbar | setbfree_bridge.c param 11 | `lower8` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.lower8` | exposed |
| 13 | Lower Drawbar 4' | drawbar | setbfree_bridge.c param 12 | `lower4` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.lower4` | exposed |
| 14 | Lower Drawbar 2 2/3' | drawbar | setbfree_bridge.c param 13 | `lower223` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.lower223` | exposed |
| 15 | Lower Drawbar 2' | drawbar | setbfree_bridge.c param 14 | `lower2` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.lower2` | exposed |
| 16 | Lower Drawbar 1 3/5' | drawbar | setbfree_bridge.c param 15 | `lower135` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.lower135` | exposed |
| 17 | Lower Drawbar 1 1/3' | drawbar | setbfree_bridge.c param 16 | `lower113` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.lower113` | exposed |
| 18 | Lower Drawbar 1' | drawbar | setbfree_bridge.c param 17 | `lower1` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.lower1` | exposed |
| 19 | Pedal Drawbar 16' | drawbar | setbfree_bridge.c param 18 | `pedal16` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.pedal16` | exposed |
| 20 | Pedal Drawbar 5 1/3' | drawbar | setbfree_bridge.c param 19 | `pedal513` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.pedal513` | exposed |
| 21 | Pedal Drawbar 8' | drawbar | setbfree_bridge.c param 20 | `pedal8` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.pedal8` | exposed |
| 22 | Pedal Drawbar 4' | drawbar | setbfree_bridge.c param 21 | `pedal4` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.pedal4` | exposed |
| 23 | Pedal Drawbar 2 2/3' | drawbar | setbfree_bridge.c param 22 | `pedal223` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.pedal223` | exposed |
| 24 | Pedal Drawbar 2' | drawbar | setbfree_bridge.c param 23 | `pedal2` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.pedal2` | exposed |
| 25 | Pedal Drawbar 1 3/5' | drawbar | setbfree_bridge.c param 24 | `pedal135` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.pedal135` | exposed |
| 26 | Pedal Drawbar 1 1/3' | drawbar | setbfree_bridge.c param 25 | `pedal113` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.pedal113` | exposed |
| 27 | Pedal Drawbar 1' | drawbar | setbfree_bridge.c param 26 | `pedal1` | layout control (SETBFREE_LAYOUT) | DrawbarSlider | `setBfree.pedal1` | exposed |
| 28 | Percussion | switch | setbfree_bridge.c PARAM_PERC_ENABLED (27) | `percEnable` | layout control (SETBFREE_LAYOUT) | rocker tablet | `setBfree.percEnable` | exposed |
| 29 | Percussion Volume | switch | setbfree_bridge.c PARAM_PERC_VOLUME (28) | `percVolume` | layout control (SETBFREE_LAYOUT) | rocker tablet (Soft / Normal) | `setBfree.percVolume` | exposed |
| 30 | Percussion Decay | switch | setbfree_bridge.c PARAM_PERC_DECAY (29) | `percDecay` | layout control (SETBFREE_LAYOUT) | rocker tablet (Slow / Fast) | `setBfree.percDecay` | exposed |
| 31 | Percussion Harmonic | switch | setbfree_bridge.c PARAM_PERC_HARMONIC (30) | `percHarmonic` | layout control (SETBFREE_LAYOUT) | rocker tablet (Second / Third) | `setBfree.percHarmonic` | exposed |
| 32 | Percussion Gain | knob | setbfree_bridge.c PARAM_PERC_GAIN (44) | `percGain` | layout control (SETBFREE_LAYOUT) | EurorackKnob | `setBfree.percGain` | exposed |
| 33 | Vibrato and Chorus Type | switch, 7 positions | setbfree_bridge.c PARAM_VIBRATO_TYPE (31) | `vibratoType` | layout control (SETBFREE_LAYOUT) | EurorackKnob, 7 steps | `setBfree.vibratoType` | exposed |
| 34 | Vibrato on Upper Manual | switch | setbfree_bridge.c PARAM_VIBRATO_UPPER (32) | `vibratoUpper` | layout control (SETBFREE_LAYOUT) | rocker tablet | `setBfree.vibratoUpper` | exposed |
| 35 | Vibrato on Lower Manual | switch | setbfree_bridge.c PARAM_VIBRATO_LOWER (33) | `vibratoLower` | layout control (SETBFREE_LAYOUT) | rocker tablet | `setBfree.vibratoLower` | exposed |
| 36 | Vibrato Frequency | knob | setbfree_bridge.c PARAM_VIBRATO_FREQ (45) | `vibratoFreq` | layout control (SETBFREE_LAYOUT) | EurorackKnob | `setBfree.vibratoFreq` | exposed |
| 37 | Rotary Speaker Speed | switch, 3 positions | setbfree_bridge.c PARAM_LESLIE_SPEED (34) | `leslieSpeed` | layout control (SETBFREE_LAYOUT) | 3 buttons with lamps (Slow, Stop, Fast) | `setBfree.leslieSpeed` | exposed |
| 38 | Rotary Speaker Brake | switch | setbfree_bridge.c param 46 | `leslieBrake` | layout control (SETBFREE_LAYOUT) | rocker tablet | `setBfree.leslieBrake` | exposed |
| 39 | Horn Slow Speed | knob | setbfree_bridge.c PARAM_HORN_SLOW_RPM (47) | `hornSlowRpm` | layout control (SETBFREE_LAYOUT) | EurorackKnob | `setBfree.hornSlowRpm` | exposed |
| 40 | Horn Fast Speed | knob | setbfree_bridge.c PARAM_HORN_FAST_RPM (48) | `hornFastRpm` | layout control (SETBFREE_LAYOUT) | EurorackKnob | `setBfree.hornFastRpm` | exposed |
| 41 | Horn Acceleration | knob | setbfree_bridge.c PARAM_HORN_ACCEL (49) | `hornAccel` | layout control (SETBFREE_LAYOUT) | EurorackKnob | `setBfree.hornAccel` | exposed |
| 42 | Drum Slow Speed | knob | setbfree_bridge.c PARAM_DRUM_SLOW_RPM (50) | `drumSlowRpm` | layout control (SETBFREE_LAYOUT) | EurorackKnob | `setBfree.drumSlowRpm` | exposed |
| 43 | Drum Fast Speed | knob | setbfree_bridge.c PARAM_DRUM_FAST_RPM (51) | `drumFastRpm` | layout control (SETBFREE_LAYOUT) | EurorackKnob | `setBfree.drumFastRpm` | exposed |
| 44 | Drum Acceleration | knob | setbfree_bridge.c PARAM_DRUM_ACCEL (52) | `drumAccel` | layout control (SETBFREE_LAYOUT) | EurorackKnob | `setBfree.drumAccel` | exposed |
| 45 | Overdrive | switch | setbfree_bridge.c PARAM_OVERDRIVE_DRIVE (35) | `overdriveEnable` | layout control (SETBFREE_LAYOUT) | rocker tablet | `setBfree.overdriveEnable` | exposed |
| 46 | Overdrive Character | knob | setbfree_bridge.c PARAM_OVERDRIVE_FAT (43) | `overdriveCharacter` | layout control (SETBFREE_LAYOUT) | EurorackKnob | `setBfree.overdriveCharacter` | exposed |
| 47 | Overdrive Input Gain | knob | setbfree_bridge.c PARAM_OVERDRIVE_INPUT_GAIN (36) | `overdriveInputGain` | layout control (SETBFREE_LAYOUT) | EurorackKnob | `setBfree.overdriveInputGain` | exposed |
| 48 | Overdrive Output Gain | knob | setbfree_bridge.c PARAM_OVERDRIVE_OUTPUT_GAIN (37) | `overdriveOutputGain` | layout control (SETBFREE_LAYOUT) | EurorackKnob | `setBfree.overdriveOutputGain` | exposed |
| 49 | Overdrive Feedback | knob | setbfree_bridge.c PARAM_OVERDRIVE_FB (42) | `overdriveFeedback` | layout control (SETBFREE_LAYOUT) | EurorackKnob | `setBfree.overdriveFeedback` | exposed |
| 50 | Reverb Mix | knob | setbfree_bridge.c PARAM_REVERB_MIX (38) | `reverbMix` | layout control (SETBFREE_LAYOUT) | EurorackKnob | `setBfree.reverbMix` | exposed |
| 51 | Volume | knob | setbfree_bridge.c PARAM_VOLUME (39) | `volume` | layout control (SETBFREE_LAYOUT) | EurorackKnob | `setBfree.volume` | exposed |
| 52 | Key Click | switch | setbfree_bridge.c PARAM_KEY_CLICK (40) | `keyClick` | layout control (SETBFREE_LAYOUT) | rocker tablet | `setBfree.keyClick` | exposed |
| 53 | Key Click Level | knob | setbfree_bridge.c PARAM_KEY_CLICK_LEVEL (41) | `keyClickLevel` | layout control (SETBFREE_LAYOUT) | EurorackKnob | `setBfree.keyClickLevel` | exposed |
| 54 | Output Level | knob | setbfree_bridge.c PARAM_OUTPUT_LEVEL (53) | `outputLevel` | layout control (SETBFREE_LAYOUT) | EurorackKnob | `setBfree.outputLevel` | exposed |
| 55 | Swell Pedal | knob | setbfree_bridge.c PARAM_SWELL_PEDAL (54) | `swellPedal` | layout control (SETBFREE_LAYOUT) | EurorackKnob | `setBfree.swellPedal` | exposed |
| 56 | Played Manual | switch, 3 positions | setbfree_bridge.c PARAM_MANUAL (55) | `manual` | layout control (SETBFREE_LAYOUT) | 3 buttons with lamps (Upper, Lower, Pedal) | `setBfree.manual` | exposed |

Faceplate: `src/components/instruments/hardware/HammondConsole.tsx` (`SETBFREE_CONSOLE`): three drawbar banks, a tablet rail, a row of service knobs.
MIDI route: `setBfree.<key>` resolves to the layout control of that key, stored at `setbfree.<key>` (proved per key by the test). The router only gives a route to a key that has a place on the NKS knob page; `SETBFREE_NKS_PARAMETERS` named 20, so the other 36 were added (`SETBFREE_MORE_KNOBS`, pages 2 to 6).

## Not applicable (one line each, with the reason)

- `tuning` (config key, layout knob "TUNING"): the engine has no parameter for it; the tone wheels are built once at creation (comment at WASM_PARAM_INDEX). A panel knob would do nothing.
- `reverbWet` (config key): the engine has one reverb balance, `reverbMix`; no parameter reads this key.
- Preset keys (the reverse-colour octave of the real B-3): presets come from the preset dropdown of the editor header.
- Run / Start switches, expression pedal jack, Leslie connector: no engine counterpart (swell is the Swell Pedal knob).
