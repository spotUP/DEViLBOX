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
| 4 | Loop | select, 3 | `PARAM_LOOP_MODE` | `loop_mode` | select | 3 push buttons, LEDs | `mamefzpcm.loop_mode` | exposed; loaded sample only |
| 5 | Volume | knob | `PARAM_VOLUME` | `volume` | knob | EurorackKnob | `mamefzpcm.volume` | exposed |

## Waves

Each is a sum of at most 48 harmonics, one table for each octave, none above half the output rate, and in tune.
0 is the loaded sample and the default, so a song saved without the key still plays the loaded sine (its pitch changed, see below).
Sawtooth, Square, Pulse, Double Sine, Saw Pulse and Random carry the names of the FZ-1 preset waves. Their shapes are
our own reading of the names; none was compared with a real FZ-1. Sine, Triangle, Organ, Soft Clip and Rich are harmonic settings.

## Plots

Wave (one cycle) and Envelope, on the panel and in the knob editor. No filter, LFO or modulation exists in this engine.

## Not applicable

- `filter_cutoff` (`PARAM_FILTER_CUTOFF`): the engine ignores it; a control would do nothing.
- A level for each of the 48 harmonics: the engine has no such parameter. The harmonic settings above are fixed.
- FZ-1 filter, envelopes with eight steps, LFO, sampling, disk and display menus: not in the MAME source used here.
- Crossfade loop, trace and skip loops, interrupt on loop: register bits that no caller can set (`writeRegister` is empty).

## The loaded sample: faults fixed 2026-12-25 (fzsample)

- Pitch rule: `rate` samples per second sound as MIDI note `baseNote`, at every output rate. It is the rule of the
  sibling chips: `ps1spu/PS1SPUSynth.cpp` `loadSample()` (rate and base note handed over) and `swp00/SWP00Synth.cpp`
  `noteOn()` (note 60 = 44100 Hz, divided by the output rate). A sample sent without a rate is 44100 Hz on C-4.
- The default sine is sent as 44000 Hz on A-4 (100 samples = 440 Hz). C-4 was 441 Hz at a 44100 Hz output and 480 Hz
  at 48000 Hz; it is 261.6 Hz now. Every note on it moves down 904 cents (44100 Hz) or 1051 cents (48000 Hz).
- A saved song cannot be told apart by its instrument config: an instrument nobody edited holds no `wave` key, before
  and after the Wave control. The move applies to every instrument on the loaded sample. The built-in waves do not move.
- Pitch bend and slides move the loaded sample.
- Keys from C-7 (note 96) up no longer overflow: the step is 32 bits wide.
- Loop holds for every note on the loaded sample. Off plays the sample once: the 100-sample default sine is then a
  click. Reverse repeats backwards; the chip itself plays backwards once, so that repeat is our addition.
- A built-in wave is one cycle and always loops forward; the Loop control does not touch it, also not under a held note.

## Level

The built-in waves get a gain of 8 inside the chip (`WAVE_GAIN` in FZSynth.cpp), so a C-4 leaves the chip at 0 dB RMS (Random -1.1, Rich -0.3). The loaded sample stays at -11.1 dB. The registry trim `MAMEFZPCM: 0` in `src/engine/registry/sdk/mame.ts` stays 0, because raising it would make saved songs louder. Turning Wave from Loaded Sample to a built-in wave is therefore about 11 dB louder.
