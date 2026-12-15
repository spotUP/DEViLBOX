---
date: 2026-12-15
author: spot (agent ae8b9a02)
status: phase 1 done, phase 2 next
topic: Braids macro-oscillator synth
tags: [synth, wasm, braids]
---

# Braids macro-oscillator synth

Standalone instrument type `Braids`: create, edit and play it without a loaded module.
Playback DSP is C compiled to WASM. TypeScript only drives the worklet.
Template: MdaDX10 (`mda-dx10-wasm/`, `public/mda-dx10/`, `src/engine/mda-dx10/`).

## Source and licence

- Source: LOOM-8 port of Mutable Instruments Braids, `braids.h` (MIT, Emilie Gillet; port (c) 2026 Charles Vestal).
  Copied verbatim to `braids-wasm/src/braids.h`, MIT header kept.
- LOOM `synth.c` is MPL-2.0 and was NOT copied. `braids_shim.h` has our own `frand`, `step1`, `blep`.
- LOOM `fastmath.h` is GPL-3.0-only and was NOT used. The `fm_*` names map to libm in `braids_shim.h`.

## Models: 10, counted from the enums in braids.h

Counted from `enum { CN_PLUCK, CN_BOW, CN_REED, CN_FLUTE, CN_BELL, CN_DRUM }` (NCANE = 6)
and `enum { VO_VOSIM, VO_VOWEL, VO_CHOIR, VO_WHISPER }` (NVOILE = 4). 6 + 4 = 10.

| Index | Family | Name |
|-------|--------|------|
| 0 | Cane (physical model) | Pluck |
| 1 | Cane | Bow |
| 2 | Cane | Reed |
| 3 | Cane | Flute |
| 4 | Cane | Bell |
| 5 | Cane | Drum |
| 6 | Voile (formant) | Vosim |
| 7 | Voile | Vowel |
| 8 | Voile | Choir |
| 9 | Voile | Whisper |

The other upstream Braids shapes (about 47: CSAW, MORPH, SAW_SQUARE, FM, FEEDBACK_FM, WAVETABLES, and so on)
are NOT in this source. They need upstream `pichenettes/eurorack` (MIT), which was not downloaded.
Adding them is a separate decision for the owner (phase 5 candidate).

## Parameters (index order, shared by C, worklet and TypeScript)

0 Model (0..9), 1 Timbre, 2 Color, 3 Damping (Cane) / Breath (Voile), 4 Attack, 5 Decay, 6 Sustain, 7 Release, 8 Volume.
All 0..1 except Model. Envelope time = 0.001 * 2^(13 * knob) seconds.

## Phase 1: WASM core, worklet, instrument type, plays a note — DONE

- `braids-wasm/src/braids_synth.c`: 5 voices (CN_SLOTS), ADSR per voice, allocation: same note, free voice, oldest.
  Family switch calls the other family's init. One WASM module per worklet (static `cn_mem` pool).
- `braids-wasm/CMakeLists.txt` -> `public/braids/Braids.js` + `Braids.wasm` (EXPORT_NAME createBraids).
- `public/braids/Braids.worklet.js` (copy of the MdaDX10 worklet, processor `braids-processor`).
- `src/engine/braids/BraidsSynth.ts`: `BRAIDS_MODEL_NAMES`, `BraidsConfig`, `DEFAULT_BRAIDS`, `BraidsSynth`.
  Sends every parameter on `ready` (MdaDX10 sends none there).
- Registration: SynthType, `InstrumentConfig.braids`, `createBraids` in CommunitySynthFactory, InstrumentFactory case,
  volumeNormalization (0 dB, unmeasured), ToneEngine shared/poly lists, perChannelNativeSynths,
  useInstrumentStore config maps, pluginSynths category entry (juce-synths), synthCategoriesDerived test.
- Proof: `braids-wasm/test/braids_host_test.c` (native, `cc -std=c99 -Wall ... -lm`):
  Pluck 440.02 / 440.06 Hz and Vosim 439.99 / 440.32 Hz at 44.1 / 48 kHz, gate 1%.
- Not proven: sound in the browser (no browser testing in this phase).

## Phase 2: editor panel with every model and parameter

- `src/components/instruments/controls/BraidsControls.tsx`: model picker (CustomSelect, 10 names above),
  Knobs for Timbre, Color, Damping/Breath (label follows family), Attack, Decay, Sustain, Release, Volume.
  Every Knob from `@components/controls/Knob` with `paramKey` (`braids.timbre`, ...). configRef pattern (docs/CONTROL_PATTERNS.md).
- Per-model labels for Timbre and Color (read each model's use of e[1], e[2] in braids.h; no invented names).
- Wire: SynthControlsRouter.tsx (~386), SynthTypeDispatcher.tsx (~237, ~760), synthLayouts/index.ts (~128),
  synthParameterMaps.ts (~1102). Mirror the MdaDX10 entries.
- Token classes only. Full English labels.

## Phase 3: presets, MIDI CC routing, polyphony

- Factory presets: at least one per model (10+), in the shape zynthianPresets.ts uses for MdaDX10.
- parameterRouter entries for every `braids.*` paramKey (MIDI CC fast path).
- Polyphony: 5 voices now. Decide if more are needed (one more module instance per 5 voices, or a bigger `CN_LEN` pool).
- Velocity to Timbre/level mapping; pitch bend.

## Phase 4: tests and docs

- Extend the host test to gate all 10 models. Bell (~226.7 Hz) and Choir (~220.5 Hz) need a pitch measure
  that copes with inharmonic / sub-octave output (FFT peak or harmonic-sum), then gate them.
- Vitest: BraidsSynth param index order matches `braids_synth.c` (BP_*), names count = `braids_get_num_models()`.
- volumeNormalization: measure Braids level, replace the 0 estimate.
- Docs: short section in docs/SYNTH_*.md or a new docs/SYNTH_BRAIDS.md.
