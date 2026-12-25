# Casio FZ PCM (MAMEFZPCM) parameter audit, 2026-12-25

Upstream: the voice loop of MAME `fz_pcm` (Devin Acker, BSD-3-Clause) in `wasm/chip-players/mame-wasm/fz/FZSynth.cpp`.
Sources read: that file, `src/engine/fz/FZSynth.ts`, `public/mame/FZ.worklet.js`. The FZ-1 firmware and manual were not
at hand; what is said here about the FZ-1 itself comes from the task brief.

Result: 5 of 5 controls exposed. Not applicable: list below.

What the chip loaded before this change: one sine cycle of 100 samples, made in `FZSynth.initialize()`, for all voices.
It took volume (0-255, cut to a whole number), attack and release. A preset volume of 0.6 to 0.8 became 0, silence.

| # | Control | Kind | Source | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|---------|------|--------|------------|----------------|-------------------|------------|--------|
| 1 | Wave | select, 12 | `PARAM_WAVE`, `harmonic()` | `wave` | select | 12 push buttons, LEDs | `mamefzpcm.wave` | exposed, new |
| 2 | Attack | knob | `PARAM_ATTACK` | `attack` | knob | EurorackKnob | `mamefzpcm.attack` | exposed |
| 3 | Release | knob | `PARAM_RELEASE` | `release` | knob | EurorackKnob | `mamefzpcm.release` | exposed |
| 4 | Loop | select, 3 | `PARAM_LOOP_MODE` | `loop_mode` | select | 3 push buttons, LEDs | `mamefzpcm.loop_mode` | exposed; see faults |
| 5 | Volume | knob | `PARAM_VOLUME` | `volume` | knob | EurorackKnob | `mamefzpcm.volume` | exposed |

## Waves

Each is a sum of at most 48 harmonics, one table for each octave, none above half the output rate, and in tune.
0 is the loaded sample and the default, so a song saved without the key plays what it played before.
Sawtooth, Square, Pulse, Double Sine, Saw Pulse and Random carry the names of the FZ-1 preset waves. Their shapes are
our own reading of the names; none was compared with a real FZ-1. Sine, Triangle, Organ, Soft Clip and Rich are harmonic settings.

## Plots

Wave (one cycle) and Envelope, on the panel and in the knob editor. No filter, LFO or modulation exists in this engine.

## Not applicable

- `filter_cutoff` (`PARAM_FILTER_CUTOFF`): the engine ignores it; a control would do nothing.
- A level for each of the 48 harmonics: the engine has no such parameter. The harmonic settings above are fixed.
- FZ-1 filter, envelopes with eight steps, LFO, sampling, disk and display menus: not in the MAME source used here.
- Crossfade loop, trace and skip loops, interrupt on loop: register bits that no caller can set (`writeRegister` is empty).

## Faults found and left alone, because a fix changes saved songs

- Loop: the next note always sets forward loop, so Off and Reverse only stop the note that sounds.
- Pitch bend and slides never moved the loaded sample. They move the built-in waves.
- Loaded sample: keys from C-7 (note 96) up overflow the 16-bit pitch and play wrong or stand still.
- Loaded sample: C-4 is one sample per output frame, so the default sine is 480 Hz at a 48000 Hz output.

## Level

The built-in waves get a gain of 8 inside the chip (`WAVE_GAIN` in FZSynth.cpp), so a C-4 leaves the chip at 0 dB RMS (Random -1.1, Rich -0.3). The loaded sample stays at -11.1 dB and is bit-identical to the old chip. The registry trim `MAMEFZPCM: 0` in `src/engine/registry/sdk/mame.ts` stays 0, because raising it would make saved songs louder. Turning Wave from Loaded Sample to a built-in wave is therefore about 11 dB louder.
