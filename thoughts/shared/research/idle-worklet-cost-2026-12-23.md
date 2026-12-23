---
date: 2026-12-23
topic: Idle cost of the per-instance synth worklets
tags: [audio, worklet, wasm, performance, idle]
status: measured; OpenWurli, Helm and AMSynth rest; the free-running synths need a decision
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

Not measured: Sfizz (needs a loaded SFZ), VibeHost (needs firmware), Buzzmachine, SunVox, MAMEChips.worklet.js and the
shared-engine types (one engine for all their instruments, so instances do not add up).

## What now rests

| Type | After, before | After, now | Playing | How |
|---|---|---|---|---|
| OpenWurli | 463 | 0.4 | 467 to 485 | in its bridge, see below |
| Helm | 35 | 0.24 | 49 to 54 | `public/worklets/idle-gate.js` |
| AMSynth | 5.9 | 0.31 | 24 to 26 | `public/worklets/idle-gate.js` |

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

- TB303 (DB303): 29 fresh, 180 after its first note, about 7 % of a core for every 303 in a song that has played once.
  The WASM is a binary without source here. The oscillator runs free, and its output never reaches exact zero.
- Atek303: 80 after its first note, 2.5 fresh. Our build; `at_voice_t.idle` exists but is never set again.
- OPL3 54, Monique 44, DfdAcid 36, Elements 21, Rings 16, Fm1Amb 15, MSM5232 14, Aeolus 13, SetBfree 11, KWasub 10.
- Odin2 19.5, Vital 11, OBXf 2.6: identical with the default patch, not with random patches (pause difference 0.07, 0.6
  and 0.2): their LFOs run free. Not gated.

Decision needed: may the free-running phase stop while such a synth is silent? The next note would start the oscillator
or LFO at another phase than it does today. Today's phase already depends on when the instrument was created and
on the time since the last note, so no song fixes it. If yes, the gate's instrument list can take TB303, Atek303, DfdAcid, Odin2, Vital
and OBXf by name, with no WASM build; TB303 and Atek303 save the most. TB303 falls
below -120 dBFS 5.7 s after the last note and Atek303 after 0.6 s; OPL3, MSM5232 and KWasub never did, so the gate would not catch them.

## Tests

Written, waiting in the test queue at the time of writing; result in the ledger row IDLE-WORKLET-COST-UNMEASURED.
`src/__tests__/ci/idleInstrumentsRest.test.ts` (real worklets and WASM: identity with a twin kept awake, tail and
scheduled note included; forty resting instances cost less than one playing) and `src/engine/__tests__/idleGate.test.ts`.
