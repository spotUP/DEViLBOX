# MDA JX10 (MdaJX10) parameter audit — 2026-12-27

Upstream: mda JX10 by Paul Kellett (mda-lv2), source `third-party/mda-lv2/src/mdaJX10.cpp` (`update()` reads `param[0..23]`; `getParameterDisplay` names the glide modes). It is a software synthesizer: there is no hardware original, no firmware user interface, no jacks, lamps or menu pages.
Sources read: `third-party/mda-lv2/src/mdaJX10.cpp` (mode law, line 176 and 394-402), `src/engine/mda-jx10/MdaJX10Synth.ts` (JX10Param, CONFIG_KEYS, DEFAULT_MDA_JX10), `src/constants/synthLayouts/mdaJX10.ts`, `src/midi/performance/synthParameterMaps.ts` (MDAJX10_NKS_PARAMETERS, 24 rows).

Result: 24 of 24 controls exposed. Not applicable: none of the engine's parameters; see below.

Second count, from the structure: `JX10Param` has indices 0-23, `CONFIG_KEYS` (the list the engine walks to post `setParam`) has 24 keys; the test `jx10PanelReachesEngine.test.tsx` compares the panel list with `CONFIG_KEYS`.

| # | Control (panel name) | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|----------------------|------|---------------|------------|----------------|-------------------|------------|--------|
| 1 | Oscillator Mix | knob | mdaJX10.cpp param[0] | `oscMix` | layout knob (MDA_JX10_LAYOUT) | EurorackKnob | `mdaJX10.oscMix` | exposed |
| 2 | Oscillator Tune | knob | mdaJX10.cpp param[1] | `oscTune` | layout knob (MDA_JX10_LAYOUT) | EurorackKnob | `mdaJX10.oscTune` | exposed |
| 3 | Oscillator Fine Tune | knob | mdaJX10.cpp param[2] | `oscFine` | layout knob (MDA_JX10_LAYOUT) | EurorackKnob | `mdaJX10.oscFine` | exposed |
| 4 | Glide Mode | six buttons with lamps | mdaJX10.cpp param[3] | `glide` | layout select (MDA_JX10_LAYOUT) | PushButton + RealLamp, one per mode | `mdaJX10.glide` | exposed |
| 5 | Glide Rate | knob | mdaJX10.cpp param[4] | `glideRate` | layout knob (MDA_JX10_LAYOUT) | EurorackKnob | `mdaJX10.glideRate` | exposed |
| 6 | Glide Bend | knob | mdaJX10.cpp param[5] | `glideBend` | layout knob (MDA_JX10_LAYOUT) | EurorackKnob | `mdaJX10.glideBend` | exposed |
| 7 | Filter Frequency | knob | mdaJX10.cpp param[6] | `vcfFreq` | layout knob (MDA_JX10_LAYOUT) | EurorackKnob | `mdaJX10.vcfFreq` | exposed |
| 8 | Filter Resonance | knob | mdaJX10.cpp param[7] | `vcfReso` | layout knob (MDA_JX10_LAYOUT) | EurorackKnob | `mdaJX10.vcfReso` | exposed |
| 9 | Filter Envelope Amount | knob | mdaJX10.cpp param[8] | `vcfEnv` | layout knob (MDA_JX10_LAYOUT) | EurorackKnob | `mdaJX10.vcfEnv` | exposed |
| 10 | Filter Low Frequency Oscillator Amount | knob | mdaJX10.cpp param[9] | `vcfLfo` | layout knob (MDA_JX10_LAYOUT) | EurorackKnob | `mdaJX10.vcfLfo` | exposed |
| 11 | Filter Velocity Amount | knob | mdaJX10.cpp param[10] | `vcfVel` | layout knob (MDA_JX10_LAYOUT) | EurorackKnob | `mdaJX10.vcfVel` | exposed |
| 12 | Filter Envelope Attack | knob | mdaJX10.cpp param[11] | `vcfAtt` | layout knob (MDA_JX10_LAYOUT) | EurorackKnob | `mdaJX10.vcfAtt` | exposed |
| 13 | Filter Envelope Decay | knob | mdaJX10.cpp param[12] | `vcfDec` | layout knob (MDA_JX10_LAYOUT) | EurorackKnob | `mdaJX10.vcfDec` | exposed |
| 14 | Filter Envelope Sustain | knob | mdaJX10.cpp param[13] | `vcfSus` | layout knob (MDA_JX10_LAYOUT) | EurorackKnob | `mdaJX10.vcfSus` | exposed |
| 15 | Filter Envelope Release | knob | mdaJX10.cpp param[14] | `vcfRel` | layout knob (MDA_JX10_LAYOUT) | EurorackKnob | `mdaJX10.vcfRel` | exposed |
| 16 | Amplifier Envelope Attack | knob | mdaJX10.cpp param[15] | `envAtt` | layout knob (MDA_JX10_LAYOUT) | EurorackKnob | `mdaJX10.envAtt` | exposed |
| 17 | Amplifier Envelope Decay | knob | mdaJX10.cpp param[16] | `envDec` | layout knob (MDA_JX10_LAYOUT) | EurorackKnob | `mdaJX10.envDec` | exposed |
| 18 | Amplifier Envelope Sustain | knob | mdaJX10.cpp param[17] | `envSus` | layout knob (MDA_JX10_LAYOUT) | EurorackKnob | `mdaJX10.envSus` | exposed |
| 19 | Amplifier Envelope Release | knob | mdaJX10.cpp param[18] | `envRel` | layout knob (MDA_JX10_LAYOUT) | EurorackKnob | `mdaJX10.envRel` | exposed |
| 20 | Low Frequency Oscillator Rate | knob | mdaJX10.cpp param[19] | `lfoRate` | layout knob (MDA_JX10_LAYOUT) | EurorackKnob | `mdaJX10.lfoRate` | exposed |
| 21 | Vibrato or Pulse Width Modulation | knob | mdaJX10.cpp param[20] | `vibrato` | layout knob (MDA_JX10_LAYOUT) | EurorackKnob | `mdaJX10.vibrato` | exposed |
| 22 | Noise | knob | mdaJX10.cpp param[21] | `noise` | layout knob (MDA_JX10_LAYOUT) | EurorackKnob | `mdaJX10.noise` | exposed |
| 23 | Octave | knob | mdaJX10.cpp param[22] | `octave` | layout knob (MDA_JX10_LAYOUT) | EurorackKnob | `mdaJX10.octave` | exposed |
| 24 | Tuning | knob | mdaJX10.cpp param[23] | `tuning` | layout knob (MDA_JX10_LAYOUT) | EurorackKnob | `mdaJX10.tuning` | exposed |

Faceplate: `src/components/instruments/hardware/JX10Hardware.tsx` (two rows of controls, display glass, 61 keys). All values are 0-1 in the engine; value texts come from the layout page.
MIDI route: `mdaJX10.<key>`, stored at `mdaJX10.<key>` (proved per key by the test with `storedPathOfLane`).

Plots (skill synth-port step 7): the six plots of the knob page (oscillator, filter, filter envelope, amplifier envelope, modulation, filter modulation; `curves/jx10Curves.ts`) are drawn behind the glass of the unit. Glide has no plot: it is a mode and a time between two notes, with no shape of its own in the source.

Found while auditing: the knob page stored Poly Legato as 0.2. The engine reads `mode = (int)(7.9 * value)`, so 0.2 is mode 1 = Poly. The option now stores 0.3 (mode 2); both views take the six values from `JX10_GLIDE_MODES`.

## Not applicable (one line each, with the reason)

- Factory programs (52): the preset picker stays in the normal view; a program is a set of the 24 values above, not a 25th parameter.
- Pitch bend, modulation wheel, channel pressure, sustain pedal and the other MIDI controllers the source reads in `processEvents`: performance input to the engine, not stored parameters.
- Outputs: the engine has one stereo output, routed by the mixer.
- A maker's name or a copy of a real front: the JX10 has no hardware original, so the front is drawn in the family look without a brand.
