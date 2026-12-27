# Aeolus (pipe organ) parameter audit — 2026-12-27

Upstream: Aeolus by Fons Adriaensen (GPL), the synthesis part only, in `aeolus-wasm/src` (addsynth, rankwave, division, asection, reverb, scales) behind our own bridge `aeolus-wasm/src/aeolus_bridge.cpp` and our own stop definitions `aeolus_stops.h` (14 stops built in code, no `.ae` stop files).
Sources read: `aeolus_bridge.cpp` (parameter enum 0-31, `aeolus_create`, `aeolus_note_on`, `aeolus_set_param`, `aeolus_process`), `aeolus_stops.h` (stop enum), `asection.cc` and `reverb.cc` (start values), `scales.cc` (11 temperaments), `src/engine/aeolus/AeolusSynth.ts`, `src/constants/synthLayouts/aeolus.ts`, `src/components/instruments/controls/AeolusControls.tsx`, `src/midi/performance/standalonePages.ts` (AEOLUS_ROWS).
Not read today: the window code of the original program (it is not in the wasm tree). What is said below about the original console (four keyboards, couplers as stop buttons, Retune button, stop editor, presets) is from knowledge of Aeolus 0.9, not from a file in this repo.

Result: 32 of 32 engine parameters exposed (editor control, drawn console control, MIDI route). Before this work 23 of 32 were exposed. Not applicable: 5 stored keys with no engine parameter, and 5 parts of the original program; see below.

Second count, from the structure: `NUM_PARAMS = 32` in the bridge enum; `AEOLUS_ENGINE_PARAM` in AeolusSynth.ts has the values 0 to 31 once each, and `aeolusPanelReachesEngine.test.tsx` compares the console's key list with it.

| # | Control (panel name) | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|----------------------|------|---------------|------------|----------------|-------------------|------------|--------|
| 1 | Great Principal 8' | stop, off/on | aeolus_bridge.cpp param 0 | `aeolus.greatStop0` | stop button (AeolusControls) | stop tab, lamp | `aeolus.greatStop0` | exposed |
| 2 | Great Octave 4' | stop, off/on | aeolus_bridge.cpp param 1 | `aeolus.greatStop1` | stop button (AeolusControls) | stop tab, lamp | `aeolus.greatStop1` | exposed |
| 3 | Great Fifteenth 2' | stop, off/on | aeolus_bridge.cpp param 2 | `aeolus.greatStop2` | stop button (AeolusControls) | stop tab, lamp | `aeolus.greatStop2` | exposed |
| 4 | Great Mixture III | stop, off/on | aeolus_bridge.cpp param 3 | `aeolus.greatStop3` | stop button (AeolusControls) | stop tab, lamp | `aeolus.greatStop3` | exposed |
| 5 | Great Flute 8' | stop, off/on | aeolus_bridge.cpp param 4 | `aeolus.greatStop4` | stop button (AeolusControls) | stop tab, lamp | `aeolus.greatStop4` | exposed |
| 6 | Great Bourdon 16' | stop, off/on | aeolus_bridge.cpp param 5 | `aeolus.greatStop5` | stop button (AeolusControls) | stop tab, lamp | `aeolus.greatStop5` | exposed |
| 7 | Great Trumpet 8' | stop, off/on | aeolus_bridge.cpp param 6 | `aeolus.greatStop6` | stop button (AeolusControls) | stop tab, lamp | `aeolus.greatStop6` | exposed |
| 8 | Swell Gedackt 8' | stop, off/on | aeolus_bridge.cpp param 7 | `aeolus.swellStop0` | stop button (AeolusControls) | stop tab, lamp | `aeolus.swellStop0` | exposed |
| 9 | Swell Salicional 8' | stop, off/on | aeolus_bridge.cpp param 8 | `aeolus.swellStop1` | stop button (AeolusControls) | stop tab, lamp | `aeolus.swellStop1` | exposed |
| 10 | Swell Voix Celeste 8' | stop, off/on | aeolus_bridge.cpp param 9 | `aeolus.swellStop2` | stop button (AeolusControls) | stop tab, lamp | `aeolus.swellStop2` | exposed |
| 11 | Swell Oboe 8' | stop, off/on | aeolus_bridge.cpp param 10 | `aeolus.swellStop3` | stop button (AeolusControls) | stop tab, lamp | `aeolus.swellStop3` | exposed |
| 12 | Pedal Subbass 16' | stop, off/on | aeolus_bridge.cpp param 11 | `aeolus.pedalStop0` | stop button (AeolusControls) | stop tab, lamp | `aeolus.pedalStop0` | exposed |
| 13 | Pedal Principalbass 8' | stop, off/on | aeolus_bridge.cpp param 12 | `aeolus.pedalStop1` | stop button (AeolusControls) | stop tab, lamp | `aeolus.pedalStop1` | exposed |
| 14 | Pedal Trompete 8' | stop, off/on | aeolus_bridge.cpp param 13 | `aeolus.pedalStop2` | stop button (AeolusControls) | stop tab, lamp | `aeolus.pedalStop2` | exposed |
| 15 | Great Expression | knob 0-1 (division swell) | aeolus_bridge.cpp param 14 | `aeolus.greatExpression` | Knob (AeolusControls) | EurorackKnob | `aeolus.greatExpression` | exposed |
| 16 | Swell Expression | knob 0-1 (division swell) | aeolus_bridge.cpp param 15 | `aeolus.swellExpression` | Knob (AeolusControls) | EurorackKnob | `aeolus.swellExpression` | exposed |
| 17 | Pedal Expression | knob 0-1 (division swell) | aeolus_bridge.cpp param 16 | `aeolus.pedalExpression` | Knob (AeolusControls) | EurorackKnob | `aeolus.pedalExpression` | exposed |
| 18 | Tremulant Speed | knob 0-1 = 2-8 Hz | aeolus_bridge.cpp param 17 | `aeolus.tremulantSpeed` | Knob (AeolusControls) | EurorackKnob | `aeolus.tremulantSpeed` | exposed |
| 19 | Tremulant Depth | knob 0-1 = 0-0.6 | aeolus_bridge.cpp param 18 | `aeolus.tremulantDepth` | Knob (AeolusControls) | EurorackKnob | `aeolus.tremulantDepth` | exposed |
| 20 | Tremulant On | switch | aeolus_bridge.cpp param 19 | `aeolus.tremulantOn` | stop button (AeolusControls) | stop tab, lamp | `aeolus.tremulantOn` | exposed |
| 21 | Reverb Amount | knob 0-1 | aeolus_bridge.cpp param 20 | `aeolus.reverbAmount` | Knob (AeolusControls) | EurorackKnob | `aeolus.reverbAmount` | exposed |
| 22 | Reverb Delay | knob 0-1 = 10-150 ms | aeolus_bridge.cpp param 21 | `aeolus.reverbDelay` | Knob (AeolusControls) | EurorackKnob | `aeolus.reverbDelay` | exposed |
| 23 | Reverb Time | knob 0-1 = 1-10 s | aeolus_bridge.cpp param 22 | `aeolus.reverbSize` | Knob (AeolusControls) | EurorackKnob | `aeolus.reverbSize` | exposed |
| 24 | Reverb Bass Time | knob 0-1 = 1-15 s below 250 Hz | aeolus_bridge.cpp param 23 | `aeolus.reverbBassTime` | Knob (AeolusControls) | EurorackKnob | `aeolus.reverbBassTime` | exposed |
| 25 | Reverb Treble Time | knob 0-1 = 0.5-5 s above 4 kHz | aeolus_bridge.cpp param 24 | `aeolus.reverbTrebleTime` | Knob (AeolusControls) | EurorackKnob | `aeolus.reverbTrebleTime` | exposed |
| 26 | Volume | knob 0-1 | aeolus_bridge.cpp param 25 | `aeolus.volume` | Knob (AeolusControls) | EurorackKnob | `aeolus.volume` | exposed |
| 27 | Tuning | knob 415-466 Hz stored; engine 0-1 = 392-494 Hz | aeolus_bridge.cpp param 26 | `aeolus.tuning` | Knob (AeolusControls) | EurorackKnob | `aeolus.tuning` | exposed |
| 28 | Temperament | choice of 11 (scales.cc) | aeolus_bridge.cpp param 27 | `aeolus.temperament` | CustomSelect (AeolusControls) | EurorackKnob, 11 steps | `aeolus.temperament` | exposed |
| 29 | Position (azimuth) | knob 0-1, 0.5 = centre | aeolus_bridge.cpp param 28 | `aeolus.azimuth` | Knob (AeolusControls) | EurorackKnob | `aeolus.azimuth` | exposed |
| 30 | Stereo Width | knob 0-1 | aeolus_bridge.cpp param 29 | `aeolus.stereoWidth` | Knob (AeolusControls) | EurorackKnob | `aeolus.stereoWidth` | exposed |
| 31 | Direct Sound | knob 0-1 | aeolus_bridge.cpp param 30 | `aeolus.directLevel` | Knob (AeolusControls) | EurorackKnob | `aeolus.directLevel` | exposed |
| 32 | Reflections | knob 0-1 | aeolus_bridge.cpp param 31 | `aeolus.reflectLevel` | Knob (AeolusControls) | EurorackKnob | `aeolus.reflectLevel` | exposed |

Added today (9): Pedal Expression, Reverb Delay, Reverb Bass Time, Reverb Treble Time, Temperament, Position, Stereo Width, Direct Sound, Reflections. Their start values are the engine's own, so older songs sound as before.

## Faults found while reading (measured from the source, not by ear)

- Tuning never worked. `AeolusSynth.ts` sent the stored Hz (415-466) raw; the bridge reads 0-1 and computes `392 + value * 102`, so it held about 45 kHz as the base pitch. And the bridge only stored the value: the pipes hold their pitch in wave tables that were rebuilt only on a temperament change. Fixed in both places: the synth sends `(Hz - 392) / 102`; the bridge rebuilds the pipes a quarter of a second after the knob rests (`retune_frames`, in `aeolus_process`). The bridge part needs the wasm rebuilt. With the old wasm the tuning takes effect at the next temperament change only.
- The tremulant, the reverb amount and the four audio values are set on all three divisions alike by the bridge. One control each is therefore the whole truth of this engine; the original has them per division.

## Not applicable (one line each, with the reason)

- Couplers (`couplerSwellGreat`, `couplerGreatPedal`, `couplerSwellPedal`, `couplerSwellOctave`): no engine parameter. `aeolus_note_on` gives every note to all three divisions (one keyboard, mask "all keyboards"), so there is nothing to couple. They need manuals first (which notes play Great, Swell, Pedal): an owner decision, the same one as the SetBfree manual split. Not drawn on the console. They are still dead toggles on the knob page: ledger row DEADCTL9-LEFT (3).
- Wind pressure (`windPressure`): no engine parameter, and Aeolus has no wind model. Not drawn. Still a dead knob on the knob page: ledger row DEADCTL9-LEFT (3).
- Keyboards I, II, III and P of the original: the engine has one keyboard, MIDI 36 to 96; the console draws that one manual of 61 keys.
- Stop editor of the original (harmonics, attack, detune per pipe): the stops are fixed in `aeolus_stops.h`; the bridge has no parameter for them.
- Presets and banks of the original: the instrument preset list of DEViLBOX (AEOLUS_PRESETS, editor header) does this.
- MIDI channel window of the original: the tracker channel routes the notes.
- Retune button of the original: the tuning knob and the temperament retune by themselves.

## Plots

None. The engine has no envelope, filter or LFO parameter with a shape to plot: stops are fixed additive pipe tables, the tremulant is a sine at 2-8 Hz (the only candidate; not drawn, said here plainly). The editor header keeps oscilloscope, spectrum and meter.
