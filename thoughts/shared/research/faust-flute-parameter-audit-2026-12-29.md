# Faust Flute parameter audit - 2026-12-29

Upstream: `examples/physicalModeling/fluteMIDI.dsp` of https://github.com/grame-cncm/faust, version 2.28.8. Licence: MIT; credit Romain Michon, CCRMA, GRAME. Libraries: see THIRD_PARTY_NOTICES.md.
Sources read: `fluteMIDI.dsp`, `flute_ui_MIDI`, `fluteModel`, `blower` in physmodels.lib at cde57d76, the JSON in the module, the plugin's own polyphonic processor.

**Result: 10 of 10 controls exposed**: 7 as controls, 3 played by the note (frequency, gain, gate). One control is ours (In Tune). Table: `src/packages/faust-flute/table.ts`.
Stored in `config.faustFlute.params[]` in this order. MIDI route and automation lane of every row: `faustFlute.<key>`.

| # | Control | Kind | Upstream | Range (default) | Key | Editor control | MIDI controller | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | Mouth Position | continuous | `mouthPosition` | 0 to 1 (0.5) | `mouth_position` | Knob | 1, as upstream | done |
| 2 | Attack | continuous | `envAttack` | 0 to 30 ms (1) | `attack` | Knob | 73 | done |
| 3 | Vibrato Frequency | continuous | `vibratoFreq` | 1 to 10 Hz (5) | `vibrato_frequency` | Knob | 76 | done |
| 4 | Vibrato Gain | continuous | `vibratoGain` | 0 to 1 (0.5) | `vibrato_gain` | Knob | 77 | done |
| 5 | Pitch Bend | wheel | `bend` | -2 to 2 st (0) | `bend` | Knob | route | done, by the worklet |
| 6 | In Tune | switch | - | off, on (on) | `in_tune` | Toggle | route | ours |
| 7 | Sustain Pedal | switch | `sustain` | off, on (off) | `sustain` | Toggle | 64, as upstream | done |
| 8 | Output Gain | continuous | `outGain` | 0 to 1 (0.5) | `output_gain` | Knob | 7 | done |
| 9 | Frequency | continuous | `freq` | 440 | - | the note | note | done |
| 10 | Gain | continuous | `gain` | 0.9 | - | the velocity | note | done; every key of the plugin overwrote its knob too |
| 11 | Gate | button | `gate` | 0 | - | key down and up | note | done |

## Not applicable
- Drawn panel: a program, no unit was ever built, so there is no front to draw (`noPanelReason`).

## Measured
- Own build (`faust-flute-wasm/build.sh`) against the plugin's module (`src/packages/faust-flute/__tests__/reference.wasm`): 24 notes of 1.07 s (3 mouth positions, C3 to C6, 44.1 and 48 kHz, key off included), largest difference 0. Same length of code; gain and gate have changed places in memory.
- Pitch. The library says of the model: "this model is out of tune and we're not really sure why". Measured at 48 kHz, mouth 0.5: C5 sounds at 495 Hz instead of 523, C7 at 960 instead of 2093, C3 at 168 instead of 131. Its period is a straight line over the wanted period, at 44.1 and at 48 kHz and for mouth positions from 0.45 to 0.85, to a cent. In Tune turns that line round: C3 to C6 within 8 cents (test). Outside 0.45 to 0.85 the tube jumps to another register, with or without it.
- Songs with the old plugin get In Tune on as well (owner, 2026-12-29), so their high notes sound higher than before.
- Level: C5 at velocity 100: -13.3 dBFS RMS; volume entry -3.3 dB. Velocity 80 and lower: the tube does not speak, only breath noise (-46 dB). As in the original.

## Notes
- 16 voices, the plugin's number and its order of taking them. The model's vibrato is not tied to the breath: after key off the plugin's voices went on for ever as a 5 Hz wobble at -42 dB and were never freed. Ours fade out 0.4 to 0.5 s after the key, long after the tone; with all at rest the worklet computes nothing.
- Ends through `endWorklet`; the disposed flag is checked after the load.
