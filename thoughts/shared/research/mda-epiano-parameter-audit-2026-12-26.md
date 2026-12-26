# MDA ePiano (MdaEPiano, Rhodes panel) parameter audit — 2026-12-26

Upstream: mda ePiano by Paul Kellett (mda-vst), vendored in `mda-epiano-wasm/src/mdaEPiano_standalone.{h,cpp}`. Licence and credit: as in that folder.
Sources read: `mda-epiano-wasm/src/mdaEPiano_standalone.h` (NPARAMS 12, `param[NPARAMS]`), `src/engine/mda-epiano/MdaEPianoSynth.ts` (EPIANO_PARAM_NAMES, DEFAULT_MDA_EPIANO, value laws), `src/constants/synthLayouts/mdaEPiano.ts`.

Result: 12 of 12 controls exposed. Not applicable: none of the engine's parameters; see below for parts of the real instrument.

Second count, from the structure: `NPARAMS 12` in the C header and 12 keys in `DEFAULT_MDA_EPIANO`; the test `keyboardPanelsReachConfig.test.tsx` compares the panel list with those keys.

| # | Control (panel name) | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|----------------------|------|---------------|------------|----------------|-------------------|------------|--------|
| 1 | Envelope Decay | knob | mdaEPiano_standalone.h param[0] | `envelopeDecay` | layout knob (MDA_EPIANO_LAYOUT) | EurorackKnob | `mdaEPiano.envelopeDecay` | exposed |
| 2 | Envelope Release | knob | mdaEPiano_standalone.h param[1] | `envelopeRelease` | layout knob (MDA_EPIANO_LAYOUT) | EurorackKnob | `mdaEPiano.envelopeRelease` | exposed |
| 3 | Hammer Hardness | knob | mdaEPiano_standalone.h param[2] | `hardness` | layout knob (MDA_EPIANO_LAYOUT) | EurorackKnob | `mdaEPiano.hardness` | exposed |
| 4 | Treble Boost | knob | mdaEPiano_standalone.h param[3] | `trebleBoost` | layout knob (MDA_EPIANO_LAYOUT) | EurorackKnob | `mdaEPiano.trebleBoost` | exposed |
| 5 | Tremolo or Pan Modulation | knob | mdaEPiano_standalone.h param[4] | `modulation` | layout knob (MDA_EPIANO_LAYOUT) | EurorackKnob | `mdaEPiano.modulation` | exposed |
| 6 | Modulation Speed | knob | mdaEPiano_standalone.h param[5] | `lfoRate` | layout knob (MDA_EPIANO_LAYOUT) | EurorackKnob | `mdaEPiano.lfoRate` | exposed |
| 7 | Velocity Sensitivity | knob | mdaEPiano_standalone.h param[6] | `velocitySense` | layout knob (MDA_EPIANO_LAYOUT) | EurorackKnob | `mdaEPiano.velocitySense` | exposed |
| 8 | Stereo Width | knob | mdaEPiano_standalone.h param[7] | `stereoWidth` | layout knob (MDA_EPIANO_LAYOUT) | EurorackKnob | `mdaEPiano.stereoWidth` | exposed |
| 9 | Polyphony | knob | mdaEPiano_standalone.h param[8] | `polyphony` | layout knob (MDA_EPIANO_LAYOUT) | EurorackKnob | `mdaEPiano.polyphony` | exposed |
| 10 | Fine Tuning | knob | mdaEPiano_standalone.h param[9] | `fineTuning` | layout knob (MDA_EPIANO_LAYOUT) | EurorackKnob | `mdaEPiano.fineTuning` | exposed |
| 11 | Random Tuning | knob | mdaEPiano_standalone.h param[10] | `randomTuning` | layout knob (MDA_EPIANO_LAYOUT) | EurorackKnob | `mdaEPiano.randomTuning` | exposed |
| 12 | Overdrive | knob | mdaEPiano_standalone.h param[11] | `overdrive` | layout knob (MDA_EPIANO_LAYOUT) | EurorackKnob | `mdaEPiano.overdrive` | exposed |

Faceplate: `src/components/instruments/hardware/RhodesHardware.tsx` (drawn name rail and keys). All values are 0-1 in the engine; value texts come from the layout page.
MIDI route: no named route; `routeOf` resolves `mdaEPiano.<key>` to the layout control of that key, stored at `mdaEPiano.<key>` (proved per key by the test with `storedPathOfLane`).

## Not applicable (one line each, with the reason)

- Bass Boost knob of the real Rhodes name rail: the engine has no bass parameter (Treble Boost only).
- Sustain pedal: MIDI controller 64 to the engine, not a panel parameter.
- Outputs and accessory jacks of the real piano: the engine has one stereo output, routed by the mixer.
