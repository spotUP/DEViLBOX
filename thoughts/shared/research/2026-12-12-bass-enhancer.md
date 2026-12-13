---
date: 2026-12-12
topic: Bass Enhancer master effect does nothing audible
status: fix in C++, WASM rebuild queued
---

# Bass Enhancer: no audible effect

Owner: "I hear no difference when I pull its knobs".

## Wiring (fine)
- JS `BassEnhancerEffect.sendParam` names `frequency/amount/drive/mix` -> worklet `applyParameter` calls
  `_bass_enhancer_set_<name>` -> C++ setters, all exported. Units match: Hz clamped 30-300, the rest 0..1.
- Worklet copies input to WASM heap, calls `_bass_enhancer_process`, copies WASM output (stereo, mono input
  duplicated). `mix` = 1 gives the full enhanced signal; it does not cancel anything.

## Root cause (DSP)
`bass-enhancer-wasm/BassEnhancerWASM.cpp` octave divider: `subPhase` started at 0 and was flipped with
`subPhase = -subPhase` on every zero crossing. -0 >= 0 is true, so the "sub square" was `+envelope` forever:
a positive DC offset following the bass level, no sub-harmonic. (Even with phase +-1 it flipped twice per
cycle, i.e. the input frequency, not an octave below.)

## Measured, old WASM (real public/bass-enhancer/BassEnhancer.wasm, headless)
| Input | Setting | Result |
|---|---|---|
| 60 Hz sine 0.5 | amount 0 -> 1, freq 150 | 30 Hz sub -229.7 -> -226.4 dB (nothing); 20-250 Hz band (DC removed) 82.9 -> 83.0 dB |
| pink noise 0.3 | amount 0 -> 1 | 20-250 Hz: in 54.5, amount 0 54.5, amount 1 54.6 dB (+0.1 dB) |
| 120 Hz sine | drive 0 -> 1 / freq 150 -> 60 | 60 Hz sub stays at -235 / -153 dB; only ripple harmonics far below -30 dB move |

So knobs reach the DSP, but the DSP adds only DC: inaudible.

## Fix
Divider flips a +-1 sign once per cycle on the rising crossing (Schmitt-armed at -10% of the envelope),
sub = sign * envelope, low-passed with a second biquad at the crossover. Native probe of the fixed source,
60 Hz sine 0.5, crossover 150: amount 0 -> 30 Hz -229.7 dB; amount 1 -> 30 Hz -4.8 dB, 90 Hz -13.9 dB,
fundamental unchanged -6.0 dB, DC 0, peak 0.50 -> 0.90.

## Chain note (owner's chain unchanged)
Bass Enhancer is the last of 15 master effects, after Clipper and Maximizer (ceiling -1 dB). Fixed, at
amount 1 it can add up to about +5 dB peak (0.50 -> 0.90 on a pure bass) after the limiter, so a loud bass
can clip the output. Put it before the Maximizer, or lower amount, if that happens.

Regression test: `src/engine/effects/__tests__/bassEnhancerAddsSubOctave.test.ts` (fails on the old WASM:
sub +3.3 dB vs needed 12; pink band +0.08 vs needed 1).
