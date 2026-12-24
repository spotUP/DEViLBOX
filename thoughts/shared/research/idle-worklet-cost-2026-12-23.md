---
date: 2026-12-23
topic: Idle cost of the per-instance synth worklets
tags: [audio, worklet, wasm, performance, idle]
status: measured; OpenWurli, Helm, AMSynth, TB303 and Atek303 rest; the other free-running synths are not gated
---

# Idle cost of the per-instance synth worklets

## Method

The real worklet and its WASM, one node process per type (Apple M1 Pro, node 26.13.1). Processor time per 128-frame
quantum (`process.threadCpuUsage`), so other jobs on the machine disturb it little; the ratio within one run is the
reliable figure. One quantum at 48 kHz lasts 2667 us, so 27 us is 1 % of one core.

- Fresh: never played. Playing: a four-note chord, struck again every 400 quanta. After: 15 s after the last release.
- Pause: the same notes twice, once with 1237 silent quanta skipped before the second note. The value is the largest
  sample difference in the second note. 0 means that a rest cannot be heard; a large value means that something runs
  free between notes (oscillator, LFO, noise source) and comes back at another phase.

84 types measured, default patch.

## Types above 2 us per quantum after a note (before the change)

| Type | Fresh | Playing | After | After / playing | Peak | Pause |
|---|---|---|---|---|---|---|
| OpenWurli | 440.8 | 484.51 | 462.88 | 0.96 | 0.1656 | 0.04 |
| TB303 | 28.72 | 224.18 | 180.49 | 0.81 | 0.3053 | 0.17 |
| Atek303 | 2.46 | 79.58 | 79.45 | 1 | 0.699 | 0.56 |
| OPL3 | 51.42 | 55.9 | 54.44 | 0.97 | 0.2624 | 0.024 |
| Monique | 165.28 | 163.47 | 43.76 | 0.27 | 0.3027 | 5.5e-05 |
| DfdAcid | 36.32 | 40.71 | 35.58 | 0.87 | 0.4404 | 0.4 |
| Helm | 35.17 | 49.47 | 35.2 | 0.71 | 0.3045 | 0 |
| Elements | 21.34 | 17.04 | 20.94 | 1.23 | 0.6621 | 0.86 |
| Odin2 | 19.44 | 165.57 | 19.54 | 0.12 | 0.4372 | 0 |
| Rings | 20.24 | 16.74 | 16.4 | 0.98 | 0.3381 | 0.43 |
| Fm1Amb | 7.17 | 16.52 | 15.13 | 0.92 | 0.106 | 0.13 |
| MAME MSM5232 | 5.01 | 14.5 | 13.93 | 0.96 | 0.131 | 0.23 |
| Aeolus | 13.13 | 14.31 | 12.6 | 0.88 | 0.3389 | 0.011 |
| SetBfree | 11.23 | 15.66 | 11.06 | 0.71 | 0.2548 | 0.063 |
| Vital | 11.12 | 106.73 | 10.87 | 0.1 | 0.3588 | 0 |
| KWasub | 10.31 | 13.64 | 10.13 | 0.74 | 0.7846 | 1.5 |
| Fm1Dub | 12.18 | 12.29 | 9.51 | 0.77 | 0.2733 | 0.51 |
| MAME C352 | 8.8 | 8.34 | 8.04 | 0.96 | silent | 0 |
| Surge | 13.58 | 29.29 | 8.03 | 0.27 | 0.2678 | 0.35 |
| MAME YMOPQ | 7.71 | 14.78 | 7.22 | 0.49 | 0.098 | 0.002 |
| CZ101 | 6.92 | 7.08 | 7.04 | 0.99 | silent | 0 |
| Amsynth | 6.1 | 23.88 | 5.93 | 0.25 | 0.5482 | 0 |
| FluidSynth | 5.52 | 5.99 | 5.77 | 0.96 | silent | 0 |
| Chordism | 7.64 | 9.39 | 5.23 | 0.56 | 0.2488 | 0.47 |
| LoafBreaker | 6.15 | 6.74 | 4.82 | 0.72 | 0.6981 | 0.72 |
| V2 | 5.33 | 10.77 | 4.71 | 0.44 | 0.5391 | 0.65 |
| MAME RF5C400 | 4.15 | 3.8 | 3.99 | 1.05 | silent | 0 |
| TonewheelOrgan | 3.82 | 8.91 | 3.76 | 0.42 | 0.2167 | 0.022 |
| MAME ICS2115 | 4.41 | 6.29 | 3.52 | 0.56 | silent | 0 |
| TalNoizeMaker | 3.56 | 81.71 | 3.38 | 0.04 | 0.5136 | 2.8e-07 |
| Monk | 3.12 | 8.27 | 2.77 | 0.33 | 0.5296 | 0.00012 |
| RaffoSynth | 3.41 | 3.04 | 2.74 | 0.9 | 0.9667 | 0.97 |
| OBXf | 2.79 | 33.53 | 2.56 | 0.08 | 0.1206 | 0 |
| OidosSynth | 2.7 | 1381.24 | 2.46 | 0 | 174.1933 | 0 |
| MAME Astrocade | 12.15 | 2.44 | 2.2 | 0.9 | 0.1511 | 0.15 |

Below 2 us per quantum, already at rest inside their WASM: MAME SN76477 1.7, VL1 1.64, ZynAddSubFX 1.47, Lace 1.4, Tulle 1.39, MAME UPD933 1.28, MdaEPiano 1.25, MAME SNKWave 1.19, WaveSabre falcon 1.14, MAME K054539 1.12, MAME ASC 1.11, WaveSabre slaughter 1.1, MAME UPD931 1.1, MAME VASynth 1.1, MAME SP0250 1.03, Melodica 0.98, MAME TIA 0.98, MAME TMS36XX 0.96, MAME HC55516 0.9, MAME S14001A 0.88, MAME Votrax 0.8, MAME VLM5030 0.79, MAME MEA8000 0.77, SynthV1 0.75, Geonkick 0.69, Tunefish 0.59, Sorcer 0.57, MAME TMS5220 0.51, MiniTone303 0.47, MAME YMF271 0.46, MAME ES5503 0.45, MAME CMI 0.43, MAME AICA 0.42, PinkTrombone 0.39, MAME SCSP 0.38, Bass303 0.37, MAME TR707 0.35, CalfMono 0.34, MAME ZSG2 0.32, Braids 0.31, Plaits 0.31, MdaDX10 0.29, MAME FZ 0.29, MAME RolandSA 0.29, MAME KS0164 0.28, MAME SWP00 0.28, MdaJX10 0.27, MAME CEM3394 0.27, MAMERSA 0.05.

Silent in this test, so "playing" is not a real figure for them (they need a ROM, a sample, a sound font, register
writes or another velocity scale): MAME C352, CZ101, FluidSynth, MAME RF5C400, MAME ICS2115, VL1, MAME K054539, Tunefish, MAME AICA, MAME TR707, MAME ZSG2, MAME FZ, MAME RolandSA, MAME KS0164, MAME SWP00, MAMERSA. A silent peak for OpenWurli came from the test's velocity and was corrected.

Sfizz, VibeHost, Buzzmachine, SunVox, MAMEChips.worklet.js and the shared engines were measured on 2026-12-24, see the last section.

## What now rests

| Type | After, before | After, now | Playing | How |
|---|---|---|---|---|
| OpenWurli | 463 | 0.4 | 467 to 485 | in its bridge, see below |
| Helm | 35 | 0.24 | 49 to 54 | `public/worklets/idle-gate.js` |
| AMSynth | 5.9 | 0.31 | 24 to 26 | `public/worklets/idle-gate.js` |
| TB303 (DB303) | 213 (180 without parameters) | 0.13 to 0.17 | 225 | the gate, plus `canRest()` in its worklet; next note at another phase |
| Atek303 | 74.5 | 0.20 | 75 | the gate, plus `canRest()` in its worklet; next note at another phase |

- The gate has a stricter rule for instruments than for effects: output below -120 dBFS for 4 s, no key down, no event
  scheduled ahead. The nine VSTBridge synths share one processor name, so they are listed by synth class.
- Helm and AMSynth were checked with the default patch and 23 random patches each. Largest pause difference: AMSynth
  8e-7, Helm 6e-5 in one patch and 1e-28 or less in the other patches that sounded.
- OpenWurli solves its tremolo oscillator (half of the cost) and two preamp circuits all the time. The tremolo runs
  free, so skipping it would change the next note. After 2 s below -120 dBFS the bridge stores one tremolo period, block
  by block, then only counts time. The next note loads the stored state for the phase the tremolo would have reached
  and computes at most one block to land on it. The bridge times the period on a copy
  of the oscillator at the same moment (a period taken at start drifted: 1.8e-3 after 80 s). Largest difference from an instance kept awake: 8e-6 on a note of 0.17
  peak (-87 dB), the same after a rest of 80 s as after 7 s; the first quantum of that note costs no more than usual.

## What does not rest, and why

These sound at another phase after a pause, so an early-out would not be output-identical. Largest first.

- OPL3 54, Monique 44, DfdAcid 36, Elements 21, Rings 16, Fm1Amb 15, MSM5232 14, Aeolus 13, SetBfree 11, KWasub 10.
- Odin2 19.5, Vital 11, OBXf 2.6: identical with the default patch, not with random patches (pause difference 0.07, 0.6
  and 0.2): their LFOs run free. Not gated.

The owner decided on 2026-12-24 that a free-running phase may stop for TB303 and Atek303 only.
Of the others, OPL3, MSM5232 and KWasub never fall below -120 dBFS, so the gate would not catch them.

### The two 303s (2026-12-25)

- Rule: the gate's usual one (below -120 dBFS for 4 s, any message wakes), with `canRest()` in place of the gate's own
  list of held keys. DB303 releases with `gateOff`, which has no note number, so that list would never empty.
- DB303 also waits for its delay. The binary feeds the delay at mix 0 too, so a rest would keep a hidden echo until the
  mix is raised (measured 1.2e-2 instead of 2e-7). The worklet keeps an upper bound of the delay's content. It
  also waits for knob glides to finish; the delay time takes about 12 s.
- With default delay settings DB303 rests within 10 s of the last note. With no parameter ever sent it takes slightly
  longer. A long delay with high feedback rests later: feedback 0.9 can take over 30 s.
- Sound against the old source: a pattern with rests, slides, accents and cutoff moves is bit-identical up to the first
  4 s of silence. After a real rest the phase differs, so samples cannot match. For comparison, the old source is
  measured against itself with the note 1 ms later:

| Phrase after a 20 s rest | Largest sample difference | RMS difference | Old source, note 1 ms later |
|---|---|---|---|
| DB303 (peak 0.36) | 0.39 | -0.12 dB | 0.40, -0.05 dB |
| Atek303 (peak 0.79) | 0.52 | +0.01 dB | 1.27, -0.01 dB |

- Atek303 resets its phase only at the very first note after creation (`idle` is set only at init). The rest does not
  touch `idle`, so no further reset happens. Its slow drift pauses during a rest.
- Not measured: the cost of a never-played 303 after the gate closes, and the saving in a live browser.

## Tests

Passed (commit 5d71454cb1).
`src/__tests__/ci/idleInstrumentsRest.test.ts` (real worklets and WASM: identity with a twin kept awake, tail and
scheduled note included; forty resting instances cost less than one playing) and `src/engine/__tests__/idleGate.test.ts`. The 303 cases were added on 2026-12-25: 37 tests in 6 files pass; on the old
gate list, or without the `canRest()` rules, 6 of the 8 new cases fail (the other 2 are the pattern identity).

## Remaining engines, measured 2026-12-24

Same method. "Tail" is the peak just before "After"; above 0 the sound had not ended 15 s after the last release.
"Silent" means that the test made no sound, so only the Fresh column is a real figure. Nothing was gated here.

**Sfizz**, one worklet per instrument, by SFZ content (short test texts; `default` is the shipped SFZ):

| Type | Fresh | Playing | After | After / playing | Peak | Tail | Pause |
|---|---|---|---|---|---|---|---|
| default | 17.4 | 436 | 16.1 | 0.037 | 0.381 | 0 | 0 |
| sine | 18.1 | 219 | 16.1 | 0.0737 | 0.396 | 0 | 0 |
| noise | 17.7 | 71 | 16.1 | 0.227 | 0.396 | 0 | 0 |
| saw_filter_lfo | 17.6 | 291 | 16.1 | 0.0554 | 0.384 | 0 | 0 |
| oldlfo | 17.9 | 233 | 16.2 | 0.0697 | 0.747 | 0 | 0 |
| beats | 17.6 | 202 | 15.9 | 0.0788 | 0.372 | 0 | 0 |
| unison | 17.6 | 558 | 16 | 0.0286 | 0.824 | 0 | 0 |
| random | 17.4 | 439 | 16.2 | 0.0369 | 0.671 | 0 | 0 |
| roundrobin | 17.5 | 416 | 16.2 | 0.0391 | 0.381 | 0 | 0 |
| fverb | 54 | 472 | 52.4 | 0.111 | 0.381 | 0 | 0 |
| apan | 20.4 | 450 | 20.2 | 0.0448 | 0.733 | 0 | 0.437 |
| comp | 66.9 | 504 | 68.4 | 0.136 | 0.0432 | 1.01e-43 | 0 |
| strings | 59.2 | 472 | 57.5 | 0.122 | 0.381 | 1.25e-23 | 0 |
| lofi | 55.5 | 478 | 54.3 | 0.114 | 0.407 | 4.2e-44 | 0.308 |
| release | 17.7 | 436 | 16 | 0.0368 | 0.381 | 0 | 0 |

Sfizz costs about 0.6 % of a core at rest, 2 to 2.6 % with a reverb, compressor, strings or lofi effect. It is NOT gated: 13 of 15 texts
come back bit-identical, but `apan` (free LFO) and `lofi` do not, and a user can import any SFZ. A region with a
delay longer than 4 s could also be cut by the gate (read, not run). A rest would need a check of the loaded SFZ.

**VibeHost**, one worklet per instrument, 135 firmwares of kind synth or drums, default patch. 4 cost 100 us or more
at rest (4 % of a core), 27 cost 27 us or more (1 %), 82 cost 10 us or more. Most run free, so a rest would change the next note.
The dearest with pause 0 is pulsar-vibe (38.6); one default patch is no proof for the others in that firmware. Not gated.

| Type | Fresh | Playing | After | After / playing | Peak | Tail | Pause |
|---|---|---|---|---|---|---|---|
| fm1multiverse | 193 | 198 | 191 | 0.966 | 0.624 | 0.701 | 0.983 |
| davidschoirs | 169 | 207 | 171 | 0.827 | 0.399 | 0 | 1.01 |
| nimb-vibe | 129 | 128 | 128 | 1 | 0.372 | 0.325 | 0.548 |
| ombak | 111 | 119 | 108 | 0.901 | 0.153 | 0.118 | 0.28 |
| penumbra | 77.1 | 86.8 | 81.6 | 0.94 | 0.122 | 0.188 | 0.228 |
| afterimages | 62.8 | 73.4 | 67.3 | 0.917 | 0.707 | 0.41 | 0.926 |
| flat20 | 66.3 | 66.9 | 66.7 | 0.997 | 0.192 | 0 | 0.247 |
| h1 | 64.2 | 82.5 | 62.2 | 0.754 | 0.134 | 0.0134 | 0.191 |
| zen-1 | 60.8 | 73 | 61.2 | 0.838 | 0.0964 | 0.00818 | 0.191 |
| ba55 | 52.3 | 53.5 | 51.8 | 0.969 | 0.706 | 0 | 1.12 |
| ison-vibe | 51.2 | 53.4 | 50.9 | 0.953 | 0.0549 | 0.167 | 0.392 |
| gargoyle | 47.1 | 49 | 49.9 | 1.02 | 0.23 | 0 | 0.537 |
| moss1 | 37.6 | 48 | 48.6 | 1.01 | 0.359 | 0.34 | 0.723 |
| mope1 | 47.9 | 62.9 | 48.1 | 0.764 | 0.103 | 0.013 | 0.517 |
| little-piano-vibe | 41.9 | 90.8 | 41.8 | 0.461 | 0.207 | 0 | 0.00466 |
| tono | 41.6 | 47.4 | 39.9 | 0.841 | 0.233 | 0 | 0.463 |
| pulsar-vibe | 38.7 | 40.5 | 38.6 | 0.953 | 0.108 | 0 | 0 |
| dfd-acid-engine-vibe | 34.6 | 39 | 34.8 | 0.892 | 0.565 | 9.87e-20 | 0.426 |
| kurzhaar | 34.8 | 35.2 | 34.3 | 0.972 | silent | 0 | 0.632 |
| abyss | 24.1 | 34.6 | 33.5 | 0.967 | silent | 0.0225 | 0.547 |
| collapse | 33 | 31.9 | 32 | 1 | 0.113 | 0.102 | 0.0924 |
| fmm-o-vibe | 29.2 | 34.7 | 30.8 | 0.887 | 0.674 | 0.128 | 0.463 |
| guru600 | 42.7 | 49.4 | 30.5 | 0.617 | 0.26 | 0 | 0.345 |
| paperlagoon | 26.2 | 26.4 | 30.5 | 1.15 | 0.421 | 0.579 | 0.15 |
| aisling-vibe | 29.7 | 32.4 | 29.6 | 0.913 | 0.307 | 0.186 | 0.553 |
| nachtfahrt | 28 | 29.9 | 28.1 | 0.942 | 0.581 | 0.509 | 0.788 |
| open-b3-vibe | 28.3 | 34.7 | 28 | 0.806 | 0.185 | 4.79e-13 | 0.0732 |
| strangersynth | 23.6 | 30.2 | 26.4 | 0.876 | 0.2 | 0 | 0.351 |
| offworld | 29.9 | 34 | 26.2 | 0.771 | 0.202 | 0.0219 | 0.505 |
| amb | 28.4 | 26 | 25.4 | 0.976 | 0.207 | 0.446 | 0.497 |
| estela | 22.6 | 28.4 | 25.3 | 0.891 | 0.218 | 0.334 | 0.705 |
| boom | 15.3 | 26.5 | 23.8 | 0.898 | 0.156 | 0 | 0 |
| bar-fly-vibe | 22.1 | 77.7 | 23.6 | 0.303 | 0.281 | 1.66e-25 | 0.206 |
| ambpond | 22.7 | 21.9 | 23.5 | 1.07 | 0.122 | 0.329 | 0.706 |
| frasil | 26.8 | 67.2 | 23.3 | 0.347 | 0.015 | 0.000061 | 0.0344 |
| elixir | 24.4 | 24 | 23.3 | 0.972 | 0.223 | 0 | 0.416 |
| monodrone | 23.2 | 22.5 | 23.1 | 1.03 | silent | 0 | 0 |
| hawkchua | 23.1 | 35.1 | 23.1 | 0.657 | 0.0362 | 0 | 0.0695 |
| rand | 23.1 | 26 | 22.7 | 0.872 | 0.664 | 0 | 1.26 |
| clairpiano | 22.2 | 57.7 | 21.9 | 0.38 | 0.165 | 0 | 0.221 |
| duell | 26.8 | 34.9 | 21.8 | 0.626 | 0.151 | 0 | 0.251 |
| prophet67 | 21 | 45.2 | 21 | 0.464 | 0.318 | 0 | 0.323 |
| vector37 | 20.5 | 37.2 | 20.8 | 0.558 | silent | 0.0000305 | 0.131 |
| sid1 | 16.1 | 19.6 | 19.1 | 0.977 | 0.46 | 0.00177 | 0.255 |
| modular1 | 19 | 19.3 | 18.9 | 0.979 | 0.499 | 0 | 0.639 |
| clipper | 20.5 | 41.2 | 18.8 | 0.455 | 0.26 | 0 | 0.392 |
| cutador | 18.6 | 18.7 | 18.5 | 0.987 | silent | 0 | 0 |
| obi-wan-vibe | 18.3 | 68.6 | 18.3 | 0.267 | 0.0716 | 1.43e-16 | 0.0409 |
| mightyarp | 11.1 | 24.8 | 18.2 | 0.735 | silent | 0 | 0.275 |
| fm1amy | 19.1 | 18.3 | 18.2 | 0.994 | silent | 0 | 0 |
| dg5 | 18.2 | 20.4 | 17.2 | 0.842 | 0.168 | 0.00879 | 0.593 |
| adrift | 3.14 | 27.3 | 17.1 | 0.626 | 0.372 | 0 | 0.0702 |
| monohull | 18.2 | 19.7 | 16.5 | 0.839 | 0.248 | 0 | 0.35 |
| samsara | 16.7 | 18.3 | 16 | 0.872 | 0.049 | 0.217 | 0.283 |
| fm1800 | 17.9 | 21.5 | 15.8 | 0.736 | 0.248 | 0 | 0.35 |
| miniju08 | 17.9 | 19.7 | 15.7 | 0.8 | 0.138 | 0 | 0.197 |
| minigrain | 15.4 | 23.9 | 15.3 | 0.643 | 0.0703 | 0.0000305 | 0.105 |
| golana | 16.7 | 19.4 | 14.9 | 0.77 | 0.248 | 0 | 0.35 |
| nccnovationcircuitcompan | 18.2 | 20.2 | 14.9 | 0.738 | 0.248 | 0 | 0.35 |
| pigeon | 16.8 | 20 | 14.9 | 0.742 | 0.248 | 0 | 0.35 |
| modularlandscape | 17 | 19.9 | 14.8 | 0.746 | 0.248 | 0 | 0.35 |
| caravel | 13 | 15.9 | 14.2 | 0.893 | 0.248 | 0 | 0.35 |
| fadedsignal | 11.9 | 22.2 | 13.6 | 0.613 | 0.066 | 0.0919 | 0.144 |
| echofield-vibe | 13.3 | 18.8 | 13.4 | 0.711 | 0.301 | 3.12e-7 | 0.812 |
| artihive | 12 | 21.6 | 12.8 | 0.59 | silent | 0 | 0 |
| carnac | 14.4 | 25.9 | 12.7 | 0.489 | silent | 0.00058 | 0.0788 |
| modelar | 13.3 | 12.9 | 12.5 | 0.967 | silent | 0 | 0 |
| arcturus | 13.2 | 12.6 | 12.3 | 0.978 | 0.258 | 0.267 | 0.385 |
| atek303 | 12.5 | 12.7 | 12.2 | 0.955 | silent | 0 | 0 |
| affine | 12.9 | 14.2 | 12.1 | 0.851 | 0.497 | 0 | 0 |
| gator | 11.8 | 12.1 | 11.9 | 0.977 | 0.269 | 0 | 0.408 |
| smileyface | 13 | 12.8 | 11.8 | 0.924 | 0.617 | 0 | 1.03 |
| little-drummer-vibe | 11.7 | 12.9 | 11.7 | 0.908 | 0.565 | 0.538 | 0.561 |
| niagara | 12.1 | 10.9 | 11.6 | 1.07 | silent | 0 | 0 |
| bunker | 14.2 | 17.4 | 11 | 0.631 | 0.117 | 0 | 0.193 |
| s1vave | 11 | 20.2 | 11 | 0.543 | 0.0769 | 0.0000305 | 0.112 |
| rickwright | 10.8 | 18.2 | 10.7 | 0.588 | 0.408 | 0 | 0.884 |
| fmel | 10.6 | 19.1 | 10.6 | 0.553 | 0.219 | 0 | 0.335 |
| drift | 13 | 16.8 | 10.5 | 0.624 | 0.254 | 0 | 0.268 |
| sixmachines | 10.7 | 10.9 | 10.5 | 0.966 | 0.00187 | 0 | 0 |
| monk | 10.6 | 5.76 | 10.3 | 1.79 | 0.393 | 0 | 0.586 |
| organvave | 10.8 | 18.9 | 10.3 | 0.548 | 0.107 | 0 | 0.153 |
| cs-1 | 10 | 21.1 | 9.92 | 0.471 | 0.138 | 0.000061 | 0.227 |
| choppah | 8.95 | 15.9 | 8.93 | 0.563 | 0.708 | 0 | 0 |
| fimba | 9.1 | 34.8 | 8.89 | 0.256 | 0.451 | 0 | 0.63 |
| b3organ | 8.52 | 12.5 | 8.61 | 0.687 | 0.26 | 0.000153 | 0.214 |
| ghostchop-vibe | 8.26 | 8.41 | 8.28 | 0.985 | 0.328 | 0.144 | 0.217 |
| shineon | 8.85 | 15.9 | 8.23 | 0.516 | 0.215 | 0 | 0.213 |
| frodhes | 13.1 | 16.2 | 8.09 | 0.498 | 0.0792 | 0 | 0.133 |
| fingerpaint-vibe | 7.93 | 35.1 | 8.08 | 0.23 | 0.374 | 0 | 0 |
| loafbreaker | 8.49 | 9.48 | 8.05 | 0.849 | 0.497 | 0 | 0 |
| tonitor | 7.92 | 19.8 | 8.04 | 0.406 | 0.0874 | 0 | 0.157 |
| sebastian | 8.47 | 65.8 | 8 | 0.122 | 0.141 | 0 | 0.271 |
| fmini | 11.9 | 22.9 | 7.91 | 0.345 | 0.264 | 0 | 0.403 |
| grainpiano | 8.03 | 26.4 | 7.74 | 0.293 | 0.29 | 0 | 0.41 |
| u0u | 8.46 | 8.17 | 7.53 | 0.922 | silent | 0 | 0 |
| unholy | 9.54 | 14.7 | 7.43 | 0.506 | 0.0879 | 0 | 0.163 |
| drne | 6.8 | 71.3 | 6.9 | 0.0967 | 0.326 | 0.0213 | 0.757 |
| livenperf-vibe | 7.08 | 17.1 | 6.88 | 0.403 | 0.262 | 0 | 0.124 |
| textura | 7.92 | 13.7 | 6.75 | 0.493 | 0.0871 | 0 | 0.159 |
| sf2-player-vibe | 6.52 | 15.2 | 6.68 | 0.44 | 0.222 | 1.4e-45 | 0.0773 |
| kracht-vibe | 6.28 | 8.45 | 6.64 | 0.785 | 0.438 | 0 | 0 |
| opn1 | 7.16 | 20 | 6.56 | 0.327 | 0.0115 | 0.0115 | 0 |
| fomajam | 6.65 | 10.4 | 6.54 | 0.631 | 0.219 | 0 | 0.413 |
| etch | 8.32 | 14.9 | 6.41 | 0.429 | silent | 0 | 0.109 |
| orbita | 6.71 | 7.83 | 6.24 | 0.797 | 0.248 | 0 | 0.341 |
| rupture | 8.2 | 11.1 | 6.09 | 0.55 | silent | 0 | 0.0529 |
| hortator-bt | 10.2 | 6.39 | 5.88 | 0.919 | silent | 0 | 0 |
| hortator | 10.2 | 6.33 | 5.84 | 0.922 | silent | 0 | 0 |
| kittenrack | 9.36 | 10.6 | 5.75 | 0.541 | 0.133 | 0 | 0.0461 |
| drumtonic | 5.84 | 5.93 | 5.67 | 0.956 | silent | 0 | 0 |
| floyd | 5.71 | 8.41 | 5.58 | 0.664 | 0.213 | 0 | 0.402 |
| clavioline | 1.99 | 5.46 | 5.36 | 0.982 | 0.126 | 0.000301 | 0.206 |
| arpwav09 | 5.53 | 5.34 | 5.27 | 0.987 | 0.271 | 0 | 0 |
| pikovibe-vibe | 5.25 | 6.32 | 5.24 | 0.829 | 0.709 | 0 | 0 |
| bar-rock-vibe | 5.1 | 7.85 | 4.94 | 0.629 | 0.292 | 7.01e-44 | 0 |
| matryoshka | 7.82 | 29.5 | 4.9 | 0.166 | 0.114 | 0 | 0.089 |
| pvox | 4.87 | 5.03 | 4.84 | 0.964 | 0.269 | 0 | 0.339 |
| fmlab | 5.17 | 22.8 | 4.45 | 0.195 | 1 | 0 | 2 |
| obssynthfm1 | 4.55 | 15.6 | 4.32 | 0.276 | 0.428 | 0 | 0.458 |
| zp12n | 4.39 | 7.16 | 4.2 | 0.587 | 0.163 | 0.000244 | 0.1 |
| j6 | 4.12 | 17.3 | 4.11 | 0.238 | 0.172 | 0 | 0.311 |
| arctic-scream-vibe | 5.9 | 21.6 | 3.92 | 0.182 | 0.0171 | 0 | 0.144 |
| mvance | 5 | 18.2 | 3.86 | 0.212 | 0.199 | 0 | 0.391 |
| fizzy-orange-vibe | 3.67 | 8.6 | 3.52 | 0.409 | 0.0608 | 0 | 0 |
| tastywaves | 4.09 | 11.7 | 3.38 | 0.289 | 0.114 | 0 | 0.148 |
| sy1 | 3.46 | 6.87 | 3.09 | 0.45 | 0.164 | 0 | 0.232 |
| splitmilk | 3.14 | 6.64 | 3.07 | 0.463 | 0.102 | 0 | 0.21 |
| delrio | 3.32 | 3.27 | 3 | 0.916 | silent | 0 | 0 |
| gabberkix | 3.17 | 13.7 | 2.84 | 0.207 | 0.164 | 0 | 1.1 |
| fmlarynx | 3.38 | 4.27 | 2.71 | 0.635 | 0.146 | 0 | 0.212 |
| spellbox | 2.94 | 2.74 | 2.61 | 0.951 | 0.293 | 0.000488 | 0 |
| scintilla | 2.83 | 17.9 | 2.54 | 0.142 | 0.23 | 0 | 0.371 |
| drumlab | 3.67 | 5.84 | 2.4 | 0.411 | 0.189 | 0 | 0.325 |
| bytemania | 2.38 | 6.57 | 1.85 | 0.281 | 0.606 | 0 | 1.2 |

**Buzzmachine generators**, one worklet per instrument, one note. All cheap.

| Type | Fresh | Playing | After | After / playing | Peak | Tail | Pause |
|---|---|---|---|---|---|---|---|
| FSMKick | 0.584 | 3.45 | 0.406 | 0.118 | 1.45 | 0 | 0 |
| FSMKickXP | 0.604 | 2.62 | 0.331 | 0.126 | 1.35 | 0 | 0 |
| JeskolaTrilok | 0.55 | 1.51 | 0.317 | 0.21 | 0.962 | 0 | 0 |
| JeskolaNoise | 0.627 | 2.31 | 0.453 | 0.196 | 0.781 | 0 | 0 |
| OomekAggressor | 0.899 | 3.74 | 2.8 | 0.748 | 0.626 | 0.307 | 0.985 |
| OomekAggressorDF | 1.28 | 3.96 | 2.83 | 0.715 | 0.591 | 0.000154 | 0.972 |
| MadBrain4FM2F | 0.563 | 4.33 | 0.348 | 0.0804 | 0.964 | 0 | 0 |
| MadBrainDynamite6 | 0.648 | 4.37 | 0.356 | 0.0815 | 1.01 | 0 | 0 |
| MakkM3 | 0.508 | 3.91 | 0.285 | 0.0728 | 1.11 | 0 | 0 |
| MakkM4 | 0.511 | 1.57 | 0.339 | 0.216 | 1.26 | 0 | 0 |
| CyanPhaseDTMF | 0.917 | 3.71 | 0.345 | 0.0933 | 0.975 | 0 | 0 |
| ElenzilFrequencyBomb | 0.889 | 3.42 | 0.472 | 0.138 | 1 | 0 | 0.19 |

**SunVox**, one shared engine ("none": no module; "empty": an empty slot). All cheap.

| Type | Fresh | Playing | After | After / playing | Peak | Tail | Pause |
|---|---|---|---|---|---|---|---|
| Analog generator | 3.38 | 3.13 | 0.872 | 0.278 | 0.0738 | 0 | 0 |
| FM | 1.76 | 4.31 | 0.855 | 0.198 | 0.121 | 0 | 0 |
| Kicker | 1.65 | 2.34 | 0.815 | 0.348 | 0.242 | 0 | 0 |
| SpectraVoice | 2.18 | 5.44 | 0.822 | 0.151 | 0.121 | 0 | 0 |
| DrumSynth | 1.73 | 3.04 | 0.882 | 0.29 | 0.176 | 0 | 0 |
| FMX | 2 | 6.34 | 0.827 | 0.13 | 0.12 | 0 | 0 |
| Generator | 1.67 | 2.36 | 0.826 | 0.35 | 0.121 | 0 | 0 |
| none | 0.355 | 0.306 | 0.156 | 0.51 | silent | 0 | 0 |
| empty | 1.56 | 1.38 | 1.02 | 0.739 | silent | 0 | 0 |

**Furnace**, one shared engine, one chip created. The cost is per chip in use, not per instrument. C64 (reSID) takes
6.5 % and YM2612 5.3 % of a core while silent. Not bit-identical after a pause, so not gated.

| Type | Fresh | Playing | After | After / playing | Peak | Tail | Pause |
|---|---|---|---|---|---|---|---|
| C64_6581 | 173 | 174 | 173 | 0.997 | 0.063 | 0 | 0.0912 |
| GENESIS | 138 | 160 | 142 | 0.886 | 0.251 | 0 | 0.272 |
| YM2612 | 138 | 159 | 141 | 0.885 | 0.251 | 0 | 0.272 |
| YM2608 | 44.4 | 62.9 | 49.2 | 0.782 | 0.0816 | 0 | 0.0878 |
| ES5506 | 47.3 | 46.4 | 47.1 | 1.02 | silent | 0 | 0 |
| POKEY | 44.9 | 44.6 | 45.1 | 1.01 | 0.294 | 0 | 0.294 |
| GB | 32.3 | 43.6 | 42.9 | 0.983 | 0.248 | 0 | 0.263 |
| YM2610 | 31.6 | 46.8 | 36.6 | 0.781 | 0.0815 | 0 | 0.0875 |
| OPL3 | 33.6 | 38.7 | 33.7 | 0.871 | 0.00104 | 0.000061 | 0.00122 |
| OPL | 27.9 | 35 | 28.5 | 0.814 | 0.00107 | 0.000061 | 0.00122 |
| QSOUND | 25.3 | 24.2 | 24.2 | 1 | silent | 0 | 0 |
| YM2151 | 18.6 | 32.8 | 23.4 | 0.713 | 0.208 | 0 | 0.294 |
| ARCADE | 20.9 | 33.7 | 23.2 | 0.689 | 0.208 | 0 | 0.294 |
| SNES | 16.1 | 16.7 | 16.8 | 1 | silent | 0 | 0 |
| NES | 3.01 | 15.5 | 13 | 0.835 | 0.288 | 0 | 0.331 |
| FDS | 4.27 | 5.28 | 4.26 | 0.806 | 0.286 | 0 | 0 |
| N163 | 4.17 | 5.1 | 3.53 | 0.693 | 0.179 | 0 | 0.211 |
| AMIGA | 4.66 | 3.87 | 3.09 | 0.799 | silent | 0 | 0 |
| TIA | 4.13 | 3.39 | 2.58 | 0.761 | 0.338 | 0 | 0.376 |
| PCE | 2.29 | 4.46 | 1.67 | 0.374 | silent | 0 | 0 |
| AY8910 | 2.36 | 2.35 | 1.65 | 0.699 | 0.248 | 0 | 0.407 |
| SCC | 1.94 | 2.66 | 1.38 | 0.518 | 0.176 | 0 | 0.215 |
| SMS | 1.91 | 3.42 | 1.36 | 0.398 | 0.377 | 0 | 0.489 |
| VRC6 | 1.94 | 3.82 | 1.31 | 0.342 | 0.235 | 0 | 0.266 |
| C64 | 0.189 | 0.2 | 0.131 | 0.652 | silent | 0 | 0 |
| none | 0.21 | 0.233 | 0.114 | 0.487 | silent | 0 | 0 |

**Shared replayer engines**, no song loaded, so this is only the cost of an engine that waits. All about 1 us or less.
The cost of a loaded but stopped song was not measured.

| Type | Fresh | Playing | After | After / playing | Peak | Tail | Pause |
|---|---|---|---|---|---|---|---|
| davidwhittaker/DavidWhittaker | 0.41 | 0.323 | 0.17 | 0.526 | silent | 0 | 0 |
| deltamusic1/DeltaMusic1 | 0.445 | 0.318 | 0.127 | 0.398 | silent | 0 | 0 |
| deltamusic2/DeltaMusic2 | 0.395 | 0.343 | 0.125 | 0.365 | silent | 0 | 0 |
| digmug/DigMug | 0.489 | 0.245 | 0.126 | 0.512 | silent | 0 | 0 |
| fc/FC | 0.767 | 0.772 | 0.549 | 0.711 | silent | 0 | 0 |
| futureplayer/FuturePlayer | 0.332 | 0.402 | 0.114 | 0.282 | silent | 0 | 0 |
| hippel-coso/HippelCoSo | 0.71 | 0.709 | 0.482 | 0.681 | silent | 0 | 0 |
| hippelst/HippelST | 0.31 | 0.184 | 0.0845 | 0.458 | silent | 0 | 0 |
| hively/Hively | 0.24 | 0.215 | 0.113 | 0.526 | silent | 0 | 0 |
| instereo1/InStereo1 | 0.414 | 0.333 | 0.13 | 0.391 | silent | 0 | 0 |
| instereo2/InStereo2 | 0.399 | 0.307 | 0.121 | 0.393 | silent | 0 | 0 |
| jamcracker/JamCracker | 0.351 | 0.264 | 0.102 | 0.384 | silent | 0 | 0 |
| jxs/Jxs | 0.322 | 0.271 | 0.14 | 0.517 | silent | 0 | 0 |
| klystrack/Klystrack | 0.325 | 0.286 | 0.127 | 0.445 | silent | 0 | 0 |
| maxtrax/Maxtrax | 1.09 | 1.04 | 0.823 | 0.792 | silent | 0 | 0 |
| musicline/MusicLine | 0.205 | 0.242 | 0.167 | 0.688 | silent | 0 | 0 |
| octamed/OctaMED | 0.385 | 0.376 | 0.291 | 0.773 | silent | 0 | 0 |
| protrekkr/ProTrekkr | 0.248 | 0.273 | 0.075 | 0.275 | silent | 0 | 0 |
| robhubbard/RobHubbard | 0.772 | 0.748 | 0.46 | 0.615 | silent | 0 | 0 |
| sawteeth/Sawteeth | 0.893 | 0.794 | 0.651 | 0.82 | silent | 0 | 0 |
| sidmon/SidMon | 1.12 | 1.02 | 0.491 | 0.482 | silent | 0 | 0 |
| sidmon1/SidMon1 | 0.764 | 0.936 | 0.499 | 0.534 | silent | 0 | 0 |
| sonic-arranger/SonicArranger | 0.44 | 0.334 | 0.13 | 0.387 | silent | 0 | 0 |
| sonix/Sonix | 0.307 | 0.415 | 0.301 | 0.725 | silent | 0 | 0 |
| soundmon/SoundMon | 0.28 | 0.211 | 0.078 | 0.37 | silent | 0 | 0 |
| startrekker-am/StartrekkerAM | 0.581 | 0.699 | 0.546 | 0.781 | silent | 0 | 0 |
| steveturner/SteveTurner | 0.401 | 0.372 | 0.213 | 0.573 | silent | 0 | 0 |
| tfmx/TFMX | 0.861 | 0.638 | 0.452 | 0.708 | silent | 0 | 0 |

**MAMEChips.worklet.js** costs nothing: no code loads it. `mame-wasm-loader.ts` holds the only `addModule` call for chip
worklets and no caller names this file; `MAMEEngine.ts` renders through `mame/MAMEChips.js` itself.
