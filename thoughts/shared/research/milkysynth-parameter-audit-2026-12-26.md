# MilkySynth parameter audit — 2026-12-26

Upstream: https://github.com/milkytracker/MilkyTracker @ e3ceb05105e8c5bdc907d6451245bf5a1926b1f9. Licence: GPL-3-or-later;
credit Leon van Kammen (coderofsalvation) for MilkySynth, Peter Barth and the MilkyTracker team for the sample editor
tools, Riku Salminen for JamToySynth (the FM synth), Dominic Szablewski for pl_synth (MIT) after Sonant by Jake Taylor,
Krzysztof Foltman for FSM Kick (GPL-2-or-later), which UNZ follows.
Sources read: `src/tracker/Synth.h` (slider struct, presets, limits), `Synth.cpp` (dialog, preset buttons, preset text
import and export), `Synths.cpp` (the four synths), `synth/SynthFM.{h,cpp}`, `synth/SynthPL.h`, `fx/Convolver.cpp`,
`fx/Filter.cpp`, `VRand.h`, `SampleEditor.cpp` (tool_synth, generators, fold, scale, float sample get and set),
`SampleEditorControlToolHandler.cpp` (the "Synth" button).

Port: `src/lib/audio/milkySynth.ts` (offline TypeScript, beside `renderAdditiveSample.ts`; playback stays in WASM, this
only fills the sample slot). Dialog: `src/components/instruments/SampleMilkySynthDialog.tsx`. Test:
`src/lib/audio/__tests__/milkySynth.test.ts`.

Result: 78 of 78 applicable controls exposed (80 rows, 2 not applicable). Not applicable: the "[additive]" title mode,
the `facade` flag; faceplate and MIDI columns for all rows (N1, N2 below).

| # | Control (panel name) | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|----------------------|------|---------------|------------|----------------|-------------------|------------|--------|
| 1 | synth (slider 0 of every synth) | slider, list of 4 | Synths.cpp:91,180,515,864 | `patch.synth` | CustomSelect "Synth" (FM, Cycle, Sonant, UNZ) | n/a (N1) | n/a (N2) | exposed |
| 2 | Cycle: volume | slider 0..86 | Synths.cpp Synth::Cycle (from line 85), param 1 | `values[0]` of synth 1 | Knob "Volume" (Output) | n/a (N1) | n/a (N2) | exposed |
| 3 | Cycle: wave amp | slider 0..86 | Synths.cpp Synth::Cycle (from line 85), param 2 | `values[1]` of synth 1 | Knob "Wave Amplitude" (Wave) | n/a (N1) | n/a (N2) | exposed |
| 4 | Cycle: wave type | slider, list of 9 | Synths.cpp Synth::Cycle (from line 85), param 3 | `values[2]` of synth 1 | CustomSelect "Wave Type" (Wave) | n/a (N1) | n/a (N2) | exposed |
| 5 | Cycle: multiply | slider 0..86 | Synths.cpp Synth::Cycle (from line 85), param 4 | `values[3]` of synth 1 | Knob "Multiply" (Wave) | n/a (N1) | n/a (N2) | exposed |
| 6 | Cycle: feedback | slider 0..86 | Synths.cpp Synth::Cycle (from line 85), param 5 | `values[4]` of synth 1 | Knob "Feedback" (Wave) | n/a (N1) | n/a (N2) | exposed |
| 7 | Cycle: AM | slider 0..86 | Synths.cpp Synth::Cycle (from line 85), param 6 | `values[5]` of synth 1 | Knob "Amplitude Modulation" (Wave) | n/a (N1) | n/a (N2) | exposed |
| 8 | Cycle: loop type | slider, list of 2 | Synths.cpp Synth::Cycle (from line 85), param 7 | `values[6]` of synth 1 | CustomSelect "Loop Type" (Wave) | n/a (N1) | n/a (N2) | exposed |
| 9 | FM: volume | slider 0..86 | Synths.cpp Synth::FM (from line 174), param 1 | `values[0]` of synth 0 | Knob "Volume" (Output) | n/a (N1) | n/a (N2) | exposed |
| 10 | FM: size | slider 1..12 | Synths.cpp Synth::FM (from line 174), param 2 | `values[1]` of synth 0 | Knob "Size" (Output) | n/a (N1) | n/a (N2) | exposed |
| 11 | FM: attack | slider 0..86 | Synths.cpp Synth::FM (from line 174), param 3 | `values[2]` of synth 0 | Knob "Attack" (Envelope) | n/a (N1) | n/a (N2) | exposed |
| 12 | FM: decay | slider 1..86 | Synths.cpp Synth::FM (from line 174), param 4 | `values[3]` of synth 0 | Knob "Decay" (Envelope) | n/a (N1) | n/a (N2) | exposed |
| 13 | FM: release | slider 0..86 | Synths.cpp Synth::FM (from line 174), param 5 | `values[4]` of synth 0 | Knob "Release" (Envelope) | n/a (N1) | n/a (N2) | exposed |
| 14 | FM: algorithm | slider, list of 5 | Synths.cpp Synth::FM (from line 174), param 6 | `values[5]` of synth 0 | CustomSelect "Algorithm" (Oscillators) | n/a (N1) | n/a (N2) | exposed |
| 15 | FM: carrier freq | slider 0..86 | Synths.cpp Synth::FM (from line 174), param 7 | `values[6]` of synth 0 | Knob "Carrier Frequency" (Oscillators) | n/a (N1) | n/a (N2) | exposed |
| 16 | FM: SIN SQ SAW TRI NOIZ (carrier) | slider, list of 5 | Synths.cpp Synth::FM (from line 174), param 8 | `values[7]` of synth 0 | CustomSelect "Carrier Waveform" (Oscillators) | n/a (N1) | n/a (N2) | exposed |
| 17 | FM: AMP (carrier) | slider 0..86 | Synths.cpp Synth::FM (from line 174), param 9 | `values[8]` of synth 0 | Knob "Carrier Amplitude" (Oscillators) | n/a (N1) | n/a (N2) | exposed |
| 18 | FM: mod freq | slider 0..86 | Synths.cpp Synth::FM (from line 174), param 10 | `values[9]` of synth 0 | Knob "Modulator Frequency" (Oscillators) | n/a (N1) | n/a (N2) | exposed |
| 19 | FM: SIN SQ SAW TRI NOIZ (modulator) | slider, list of 5 | Synths.cpp Synth::FM (from line 174), param 11 | `values[10]` of synth 0 | CustomSelect "Modulator Waveform" (Oscillators) | n/a (N1) | n/a (N2) | exposed |
| 20 | FM: AMP (modulator) | slider 0..86 | Synths.cpp Synth::FM (from line 174), param 12 | `values[11]` of synth 0 | Knob "Modulator Amplitude" (Oscillators) | n/a (N1) | n/a (N2) | exposed |
| 21 | FM: NO AM FM RI TRE VIB KS | slider, list of 7 | Synths.cpp Synth::FM (from line 174), param 13 | `values[12]` of synth 0 | CustomSelect "Modulation" (Oscillators) | n/a (N1) | n/a (N2) | exposed |
| 22 | FM: transient | slider 0..86 | Synths.cpp Synth::FM (from line 174), param 14 | `values[13]` of synth 0 | Knob "Transient" (Transient) | n/a (N1) | n/a (N2) | exposed |
| 23 | FM: SIZE (transient) | slider 1..86 | Synths.cpp Synth::FM (from line 174), param 15 | `values[14]` of synth 0 | Knob "Transient Size" (Transient) | n/a (N1) | n/a (N2) | exposed |
| 24 | FM: feedback | slider 0..86 | Synths.cpp Synth::FM (from line 174), param 16 | `values[15]` of synth 0 | Knob "Feedback" (Transient) | n/a (N1) | n/a (N2) | exposed |
| 25 | FM: delay | slider 0..86 | Synths.cpp Synth::FM (from line 174), param 17 | `values[16]` of synth 0 | Knob "Delay" (Delay) | n/a (N1) | n/a (N2) | exposed |
| 26 | FM: SIZE (delay) | slider 0..86 | Synths.cpp Synth::FM (from line 174), param 18 | `values[17]` of synth 0 | Knob "Delay Size" (Delay) | n/a (N1) | n/a (N2) | exposed |
| 27 | FM: FEEDBACK (delay) | slider 0..86 | Synths.cpp Synth::FM (from line 174), param 19 | `values[18]` of synth 0 | Knob "Delay Feedback" (Delay) | n/a (N1) | n/a (N2) | exposed |
| 28 | FM: spacetime | slider 0..86 | Synths.cpp Synth::FM (from line 174), param 20 | `values[19]` of synth 0 | Knob "Spacetime" (Space) | n/a (N1) | n/a (N2) | exposed |
| 29 | FM: filter | slider 0..86 | Synths.cpp Synth::FM (from line 174), param 21 | `values[20]` of synth 0 | Knob "Filter" (Space) | n/a (N1) | n/a (N2) | exposed |
| 30 | FM: loop type | slider, list of 11 | Synths.cpp Synth::FM (from line 174), param 22 | `values[21]` of synth 0 | CustomSelect "Loop Type" (Space) | n/a (N1) | n/a (N2) | exposed |
| 31 | Sonant: osc mix | slider 0..86 | Synths.cpp Synth::PL (from line 506), param 1 | `values[0]` of synth 2 | Knob "Oscillator Mix" (Oscillators) | n/a (N1) | n/a (N2) | exposed |
| 32 | Sonant: attack | slider 0..86 | Synths.cpp Synth::PL (from line 506), param 2 | `values[1]` of synth 2 | Knob "Attack" (Envelope) | n/a (N1) | n/a (N2) | exposed |
| 33 | Sonant: decay | slider 1..86 | Synths.cpp Synth::PL (from line 506), param 3 | `values[2]` of synth 2 | Knob "Decay" (Envelope) | n/a (N1) | n/a (N2) | exposed |
| 34 | Sonant: noise | slider 0..86 | Synths.cpp Synth::PL (from line 506), param 4 | `values[3]` of synth 2 | Knob "Noise" (Oscillators) | n/a (N1) | n/a (N2) | exposed |
| 35 | Sonant: osc waveforms | slider, list of 16 | Synths.cpp Synth::PL (from line 506), param 5 | `values[4]` of synth 2 | CustomSelect "Oscillator Waveforms" (Oscillators) | n/a (N1) | n/a (N2) | exposed |
| 36 | Sonant: OCTAVES | slider, list of 16 | Synths.cpp Synth::PL (from line 506), param 6 | `values[5]` of synth 2 | CustomSelect "Octaves" (Oscillators) | n/a (N1) | n/a (N2) | exposed |
| 37 | Sonant: ENVELOPE MODE | slider, list of 4 | Synths.cpp Synth::PL (from line 506), param 7 | `values[6]` of synth 2 | CustomSelect "Envelope to Pitch" (Oscillators) | n/a (N1) | n/a (N2) | exposed |
| 38 | Sonant: osc0 | slider 0..43 | Synths.cpp Synth::PL (from line 506), param 8 | `values[7]` of synth 2 | Knob "Oscillator 1 Semitone" (Oscillators) | n/a (N1) | n/a (N2) | exposed |
| 39 | Sonant: DETUNE (osc0) | slider 0..86 | Synths.cpp Synth::PL (from line 506), param 9 | `values[8]` of synth 2 | Knob "Oscillator 1 Detune" (Oscillators) | n/a (N1) | n/a (N2) | exposed |
| 40 | Sonant: osc1 | slider 0..43 | Synths.cpp Synth::PL (from line 506), param 10 | `values[9]` of synth 2 | Knob "Oscillator 2 Semitone" (Oscillators) | n/a (N1) | n/a (N2) | exposed |
| 41 | Sonant: DETUNE (osc1) | slider 0..86 | Synths.cpp Synth::PL (from line 506), param 11 | `values[10]` of synth 2 | Knob "Oscillator 2 Detune" (Oscillators) | n/a (N1) | n/a (N2) | exposed |
| 42 | Sonant: filter type | slider, list of 4 | Synths.cpp Synth::PL (from line 506), param 12 | `values[11]` of synth 2 | CustomSelect "Filter Type" (Filter) | n/a (N1) | n/a (N2) | exposed |
| 43 | Sonant: FREQ (filter) | slider 1..86 | Synths.cpp Synth::PL (from line 506), param 13 | `values[12]` of synth 2 | Knob "Filter Frequency" (Filter) | n/a (N1) | n/a (N2) | exposed |
| 44 | Sonant: RESONANCE | slider 5..86 | Synths.cpp Synth::PL (from line 506), param 14 | `values[13]` of synth 2 | Knob "Filter Resonance" (Filter) | n/a (N1) | n/a (N2) | exposed |
| 45 | Sonant: LFO amp/filter | slider, list of 4 | Synths.cpp Synth::PL (from line 506), param 15 | `values[14]` of synth 2 | CustomSelect "LFO Target" (LFO) | n/a (N1) | n/a (N2) | exposed |
| 46 | Sonant: FREQ (LFO) | slider 0..86 | Synths.cpp Synth::PL (from line 506), param 16 | `values[15]` of synth 2 | Knob "LFO Frequency" (LFO) | n/a (N1) | n/a (N2) | exposed |
| 47 | Sonant: AMOUNT | slider 0..86 | Synths.cpp Synth::PL (from line 506), param 17 | `values[16]` of synth 2 | Knob "LFO Amount" (LFO) | n/a (N1) | n/a (N2) | exposed |
| 48 | Sonant: WAVEFORM | slider, list of 4 | Synths.cpp Synth::PL (from line 506), param 18 | `values[17]` of synth 2 | CustomSelect "LFO Waveform" (LFO) | n/a (N1) | n/a (N2) | exposed |
| 49 | Sonant: delay | slider 0..86 | Synths.cpp Synth::PL (from line 506), param 19 | `values[18]` of synth 2 | Knob "Delay" (Space) | n/a (N1) | n/a (N2) | exposed |
| 50 | Sonant: trigger algo | slider, list of 11 | Synths.cpp Synth::PL (from line 506), param 20 | `values[19]` of synth 2 | CustomSelect "Trigger Algorithm" (Space) | n/a (N1) | n/a (N2) | exposed |
| 51 | Sonant: spacetime | slider 0..86 | Synths.cpp Synth::PL (from line 506), param 21 | `values[20]` of synth 2 | Knob "Spacetime" (Space) | n/a (N1) | n/a (N2) | exposed |
| 52 | Sonant: loop type | slider, list of 11 | Synths.cpp Synth::PL (from line 506), param 22 | `values[21]` of synth 2 | CustomSelect "Loop Type" (Space) | n/a (N1) | n/a (N2) | exposed |
| 53 | UNZ: volume | slider 0..86 | Synths.cpp Synth::UNZ (from line 858), param 1 | `values[0]` of synth 3 | Knob "Volume" (Output) | n/a (N1) | n/a (N2) | exposed |
| 54 | UNZ: size | slider 0..86 | Synths.cpp Synth::UNZ (from line 858), param 2 | `values[1]` of synth 3 | Knob "Size" (Output) | n/a (N1) | n/a (N2) | exposed |
| 55 | UNZ: amp decay | slider 0..86 | Synths.cpp Synth::UNZ (from line 858), param 3 | `values[2]` of synth 3 | Knob "Amplitude Decay" (Output) | n/a (N1) | n/a (N2) | exposed |
| 56 | UNZ: frequency base | slider 0..86 | Synths.cpp Synth::UNZ (from line 858), param 4 | `values[3]` of synth 3 | Knob "Frequency Base" (Pitch) | n/a (N1) | n/a (N2) | exposed |
| 57 | UNZ: BEGIN | slider 1..86 | Synths.cpp Synth::UNZ (from line 858), param 5 | `values[4]` of synth 3 | Knob "Frequency Begin" (Pitch) | n/a (N1) | n/a (N2) | exposed |
| 58 | UNZ: MIDDLE | slider 0..86 | Synths.cpp Synth::UNZ (from line 858), param 6 | `values[5]` of synth 3 | Knob "Frequency Middle" (Pitch) | n/a (N1) | n/a (N2) | exposed |
| 59 | UNZ: END | slider 1..86 | Synths.cpp Synth::UNZ (from line 858), param 7 | `values[6]` of synth 3 | Knob "Frequency End" (Pitch) | n/a (N1) | n/a (N2) | exposed |
| 60 | UNZ: SHAPE | slider 0..86 | Synths.cpp Synth::UNZ (from line 858), param 8 | `values[7]` of synth 3 | Knob "Frequency Shape" (Pitch) | n/a (N1) | n/a (N2) | exposed |
| 61 | UNZ: noise | slider 0..86 | Synths.cpp Synth::UNZ (from line 858), param 9 | `values[8]` of synth 3 | Knob "Noise" (Noise) | n/a (N1) | n/a (N2) | exposed |
| 62 | UNZ: TRANSIENT VOL | slider 0..86 | Synths.cpp Synth::UNZ (from line 858), param 10 | `values[9]` of synth 3 | Knob "Noise Transient Volume" (Noise) | n/a (N1) | n/a (N2) | exposed |
| 63 | UNZ: TRANSIENT SIZE | slider 0..86 | Synths.cpp Synth::UNZ (from line 858), param 11 | `values[10]` of synth 3 | Knob "Noise Transient Size" (Noise) | n/a (N1) | n/a (N2) | exposed |
| 64 | UNZ: ATTACK | slider 0..86 | Synths.cpp Synth::UNZ (from line 858), param 12 | `values[11]` of synth 3 | Knob "Noise Attack" (Noise) | n/a (N1) | n/a (N2) | exposed |
| 65 | UNZ: SUSTAIN | slider 0..86 | Synths.cpp Synth::UNZ (from line 858), param 13 | `values[12]` of synth 3 | Knob "Noise Sustain" (Noise) | n/a (N1) | n/a (N2) | exposed |
| 66 | UNZ: RELEASE | slider 0..86 | Synths.cpp Synth::UNZ (from line 858), param 14 | `values[13]` of synth 3 | Knob "Noise Release" (Noise) | n/a (N1) | n/a (N2) | exposed |
| 67 | UNZ: reverb | slider 1..86 | Synths.cpp Synth::UNZ (from line 858), param 15 | `values[14]` of synth 3 | Knob "Reverb" (Reverb) | n/a (N1) | n/a (N2) | exposed |
| 68 | UNZ: HP FREQ | slider 0..86 | Synths.cpp Synth::UNZ (from line 858), param 16 | `values[15]` of synth 3 | Knob "Reverb High Pass Frequency" (Reverb) | n/a (N1) | n/a (N2) | exposed |
| 69 | UNZ: HP Q | slider 0..86 | Synths.cpp Synth::UNZ (from line 858), param 17 | `values[16]` of synth 3 | Knob "Reverb High Pass Resonance" (Reverb) | n/a (N1) | n/a (N2) | exposed |
| 70 | UNZ: SIZE (reverb) | slider 1..86 | Synths.cpp Synth::UNZ (from line 858), param 18 | `values[17]` of synth 3 | Knob "Reverb Size" (Reverb) | n/a (N1) | n/a (N2) | exposed |
| 71 | UNZ: feedback | slider 1..86 | Synths.cpp Synth::UNZ (from line 858), param 19 | `values[18]` of synth 3 | Knob "Feedback" (Output) | n/a (N1) | n/a (N2) | exposed |
| 72 | UNZ: attack | slider 0..86 | Synths.cpp Synth::UNZ (from line 858), param 20 | `values[19]` of synth 3 | Knob "Attack" (Output) | n/a (N1) | n/a (N2) | exposed |
| 73 | Preset previous (button "<") | button | Synth.cpp:133 | `preset` | Button "Previous Preset" | n/a (N1) | n/a (N2) | exposed |
| 74 | Preset next (button ">") | button | Synth.cpp:118 | `preset` | Button "Next Preset"; also CustomSelect "Preset" with all 47 | n/a (N1) | n/a (N2) | exposed |
| 75 | "Synth" button of the sample editor (opens the dialog) | button | SampleEditorControlToolHandler.cpp:349 |  | Button "MilkySynth" in the sample editor toolbar, beside "Additive Synth" | n/a (N1) | n/a (N2) | exposed |
| 76 | Generate (dialog OK: render into the sample) | button | Synth.cpp process, Synths.cpp:61 |  | Button "Render into Sample" (undo: Undo in the sample editor) | n/a (N1) | n/a (N2) | exposed |
| 77 | Preset text written to the sample name | hidden setting | Synth.cpp:48 ASCIISynthExport | instrument `name` | Toggle "Write Preset Text to Instrument Name"; text field "Preset Text" always shows it | n/a (N1) | n/a (N2) | exposed |
| 78 | Preset text read from the sample name | hidden setting | Synth.cpp:57, SampleEditorControlToolHandler.cpp:349 | instrument `name` | Read when the dialog opens; text field "Preset Text" also takes a pasted text | n/a (N1) | n/a (N2) | exposed |
| 79 | "[additive]" title mode | alternate mode | Synth.cpp:80-81 |  |  | n/a (N1) | n/a (N2) | not applicable (N3) |
| 80 | `facade` flag | hidden setting | Synth.h:68 |  |  | n/a (N1) | n/a (N2) | not applicable (N4) |

## Not applicable (one line each, with the reason)

- N1, faceplate column, all rows: MilkySynth is a software dialog of sliders, not hardware; there is no front panel to draw. The dialog is the panel.
- N2, MIDI route column, all rows: the dialog renders offline into the sample and has no live voice a controller could move, the same as Additive Synth and Waveform Studio.
- N3, "[additive]" title mode (`Synth.cpp:80-81`): the title text is shown when a selection exists, but `tool_synth` clears the sample before every render, so nothing is ever added. Dead code upstream.
- N4, `facade` flag (`Synth.h:68`): set for no synth and read only by the title text above.

## Visualizers

One plot, "Rendered Waveform": the exact render that goes into the sample (same noise seed), with frames, seconds and
loop in the corner. It redraws 120 ms after any control moves. No per-section plots: the sections are stages of one
offline render, and the rendered waveform shows the effect of every one of them.

## Differences from the C++ (all in the port's file header too)

The source is followed as written, its integer casts included. These are kept, not fixed:

- Sonant: `(uint8_t)256` and `(uint8_t)768` make the row length 0. All notes of a trigger pattern start together, so the two arpeggio patterns sound as chords, the LFO holds one value (LFO Frequency changes nothing) and the delay time is 0 (Delay only switches the cross-channel echo on).
- Sonant: `(uint8_t)512` makes the master level 0 for Trigger Algorithm 1 (single note): silence. The list entry says so.
- Sonant "LFO amp/filter": values 1 and 2 do the same (filter only); the list says so.
- FM without reverb (Spacetime under 4): the excess past the sample end is not added back to the start (the source indexes `i % frames`).
- FM defaults for Carrier Amplitude and Transient are 92, above the slider maximum 86. The render uses 92 until the knob is moved; the knob shows 86.
- Reverb normalisation takes the signed input sample at the largest magnitude (`Convolver.cpp`), so the wet signal can come out inverted.

These differ, because the C++ result is not defined or not repeatable:

- Stack variables the source never sets (FM envelope and filter state) start at 0.
- C `rand()` and the clock-seeded `VRand` are a seeded generator; the dialog takes the seed from the clock when it opens, so the preview and the render match.
- Sonant noise seed: a C static that carries over between renders; here it starts at 0xd8f554a5 each render.
- Sonant Octaves value 16 matches no case upstream (variables left unset); the list stops at 15.
- A float table index outside the int range reads entry 0 (what x86 gives); the reverb returns silence when its output is all zero (the source divides by zero).
- FM Delay Feedback: upstream default and minimum 0.1 on an integer slider; here 0.
- Sonant LFO Frequency default 86/3 upstream, here 28: both give LFO rate 4 after the cast.
- Preset text import keeps each value inside its slider range (upstream does not clamp).
- The buffer is labelled 44100 Hz, the rate the synths compute their pitches for. MilkyTracker plays it at the slot's C-4 rate.
- Write Preset Text to Instrument Name is a switch, off by default (MilkyTracker always overwrites the sample name).

Not proven: a sample-exact match against a MilkyTracker render. No MilkyTracker build was run (the brief forbids running
the clone). The test measures lengths, loops, pitch, the presets and that each parameter changes the output.
