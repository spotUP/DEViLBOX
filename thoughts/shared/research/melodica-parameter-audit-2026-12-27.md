# Melodica (Melodica, drawn melodica) parameter audit — 2026-12-27

Upstream: our own reed model `juce-wasm/melodica/MelodicaSynth.cpp` (PARAM_COUNT 10, PARAM_MINS / PARAM_MAXS / PARAM_DEFAULTS, `setParameter` clamps to them). No hardware firmware: a real melodica has keys and a mouthpiece only.
Sources read: `juce-wasm/melodica/MelodicaSynth.cpp` (the three tables), `src/engine/vstbridge/reedAndOrganParams.ts` (MELODICA_PARAMETER_ORDER), `src/components/instruments/controls/MelodicaControls.tsx`, `src/midi/performance/standalonePages.ts` (MELODICA_ROWS).

Result: 10 of 10 controls exposed. Not applicable: none of the engine's parameters; see below.

Second count, from the structure: `PARAM_DEFAULTS[PARAM_COUNT]` has 10 values and `MELODICA_PARAMETER_ORDER` 10 names; the test `melodicaPanelReachesEngine.test.tsx` compares the panel list with that order and the start values.

| # | Control (panel name) | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|----------------------|------|---------------|------------|----------------|-------------------|------------|--------|
| 1 | Breath | knob, 0-1 | MelodicaSynth.cpp parameter 0 | `parameters.breath` | Knob (MelodicaControls) | EurorackKnob | `melodica.breath` | exposed |
| 2 | Brightness | knob, 0-1 | MelodicaSynth.cpp parameter 1 | `parameters.brightness` | Knob (MelodicaControls) | EurorackKnob | `melodica.brightness` | exposed |
| 3 | Vibrato Rate | knob, 0-10 Hz | MelodicaSynth.cpp parameter 2 | `parameters.vibratoRate` | Knob (MelodicaControls) | EurorackKnob | `melodica.vibratoRate` | exposed |
| 4 | Vibrato Depth | knob, 0-1 | MelodicaSynth.cpp parameter 3 | `parameters.vibratoDepth` | Knob (MelodicaControls) | EurorackKnob | `melodica.vibratoDepth` | exposed |
| 5 | Reed Detune | knob, -50 to 50 cents | MelodicaSynth.cpp parameter 4 | `parameters.detune` | Knob (MelodicaControls) | EurorackKnob | `melodica.detune` | exposed |
| 6 | Breath Noise | knob, 0-1 | MelodicaSynth.cpp parameter 5 | `parameters.noise` | Knob (MelodicaControls) | EurorackKnob | `melodica.noise` | exposed |
| 7 | Portamento | knob, 0-1 | MelodicaSynth.cpp parameter 6 | `parameters.portamento` | Knob (MelodicaControls) | EurorackKnob | `melodica.portamento` | exposed |
| 8 | Attack | knob, 0-1 | MelodicaSynth.cpp parameter 7 | `parameters.attack` | Knob (MelodicaControls) | EurorackKnob | `melodica.attack` | exposed |
| 9 | Release | knob, 0-1 | MelodicaSynth.cpp parameter 8 | `parameters.release` | Knob (MelodicaControls) | EurorackKnob | `melodica.release` | exposed |
| 10 | Volume | knob, 0-1 | MelodicaSynth.cpp parameter 9 | `parameters.volume` | Knob (MelodicaControls) | EurorackKnob | `melodica.volume` | exposed |

Faceplate: `src/components/instruments/hardware/MelodicaHardware.tsx` (mouthpiece, body, knob strip, 37 keys F3 to F6). The view switch is in the Melodica branch of `SynthTypeDispatcher.tsx`.

## Open

- Plots (skill synth-port step 7): the Melodica has no plot on either view (vibrato cycle, attack and release shape). The laws must be read from `MelodicaSynth.cpp`; not done here.

## Not applicable (one line each, with the reason)

- Knobs on a real melodica: there are none; the strip of ten is ours and the header text says so.
- Breath pressure from a controller: MIDI input to the engine (the Breath knob sets the level), not a stored parameter.
- Outputs: one stereo output, routed by the mixer.
