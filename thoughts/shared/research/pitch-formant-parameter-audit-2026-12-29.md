# Pitch and Formant parameter audit - 2026-12-29

Replaces: the Csound Pitch Shifter plugin (`WAMPitchShifter`), folder `csoundPitchShifter` of https://github.com/webaudiomodules/wam-examples @ 2179e50cf7bb.
Runs on: Signalsmith Stretch (MIT, `public/signalsmith-stretch/`), the stretcher Key Lock already uses. Nothing of the plugin's code is used.
Sources read: the plugin's orchestra (`pvsanal`, `pvswarp`, `pvscale`, `pvsynth`, 2048 points) and descriptor, `SignalsmithStretch.mjs`, `src/engine/dj/DeckKeyLock.ts`.

**Result: 2 of 2 controls of the original exposed, and 3 of the stretcher's added.** Table: `src/engine/effects/pitchFormant.ts`.

| # | Control | Kind | Original | Range (default) | Key | Editor control | MIDI route and lane | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | Pitch | continuous | `pitch_shift` | -12 to 12 st (0) | `pitch` | Knob | yes | done, 1:1 |
| 2 | Formant | continuous | `formant_shift` | -12 to 12 st (0) | `formant` | Knob | yes | done, 1:1 |
| 3 | Voice Pitch | continuous | - | 50 to 500 Hz (100) | `formantBase` | Knob | yes | ours: the pitch the stretcher takes for the voice |
| 4 | Keep Formants | switch | - | off, on (off) | `keepFormants` | Toggle | yes | ours: pitch without the formants |
| 5 | Mix | continuous | - | 0 to 100 % | `wet` | Mix knob of every effect | yes | as on every effect |

## Not applicable
- Drawn panel: an effect in the pedal editor, no hardware behind it.

## Measured
A pulse tone with one resonance, the original's orchestra in native Csound 6.18 (the plugin carried 6.15 as wasm; the two versions were not compared).
- Direction: plus is up in both, for both knobs. Pitch moves the formants along in both, Formant comes on top.
- Size: Csound's formant move is uneven. Knob at +12: 5.3 to 12.4 semitones, mean about 9; +6: about 5.6; -6: about -6.3; -12: -11 to -24. Ours follows the knob within 0.4 semitones with a base of 100 Hz (block of 80 ms). So the values are taken over 1:1 and old songs are told that it sounds different.
- The stretcher's automatic search for the voice pitch (base 0) moved the formants of a 100 Hz tone by 0.1 to 0.5 of 12 semitones: hence the fixed base and its knob.
- Delay: Csound 58.7 ms, ours 75 ms (block 60 ms, step 15 ms). Blocks of 47 ms match the old delay but miss a formant move by up to 2.1 semitones (3.5 in one case) on a voice shifted down 7; 60 ms: 1.2; 80 ms: 0.6.
- Level on pink noise: Csound -2.5 dB (hence the old correction of +2.3), ours 0.0 to 0.1 dB: no correction.

## Notes
- Until the stretcher is loaded the signal passes unchanged.
- The stretcher node ends through `endStretchNode` (`DeckKeyLock.ts`), which calls `endWorklet`.
