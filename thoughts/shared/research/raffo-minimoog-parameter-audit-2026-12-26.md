# Raffo Synth (Minimoog Model D clone): control inventory, 2026-12-26

Engine: Raffo Synth (WASM, `src/engine/raffo/RaffoSynth.ts`, parameter table `RaffoParam`, 32 entries, config `RaffoSynthConfig`).
The "Upstream line" column names the config key's entry in `RaffoParam` / `CONFIG_KEYS` of that file; the C++ source was not re-read for this audit.
Drawn panel: `src/components/instruments/hardware/MinimoogHardware.tsx` (default view). Other view: the layout page `src/constants/synthLayouts/raffo.ts` with its curves.
Ranges, choices and value print of the panel come from the layout page (one source).
Test: `src/components/instruments/hardware/__tests__/minimoogPanelReachesConfig.test.tsx`.

| # | Control | Kind | Upstream line | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|---------|------|---------------|------------|----------------|-------------------|------------|--------|
| 1 | Master volume | knob | RaffoParam 0 (src/engine/raffo/RaffoSynth.ts) | raffo.volume | layout page (RAFFO_LAYOUT), key volume | knob "Volume" (Output) | raffo.volume (NKS list + layout control) | exposed |
| 2 | Oscillator 1 waveform | 5-way selector | RaffoParam 1 (src/engine/raffo/RaffoSynth.ts) | raffo.wave0 | layout page (RAFFO_LAYOUT), key wave0 | stepped knob "Oscillator 1 Waveform" | raffo.wave0 (NKS list + layout control) | exposed |
| 3 | Oscillator 2 waveform | 5-way selector | RaffoParam 2 (src/engine/raffo/RaffoSynth.ts) | raffo.wave1 | layout page (RAFFO_LAYOUT), key wave1 | stepped knob "Oscillator 2 Waveform" | raffo.wave1 (NKS list + layout control) | exposed |
| 4 | Oscillator 3 waveform | 5-way selector | RaffoParam 3 (src/engine/raffo/RaffoSynth.ts) | raffo.wave2 | layout page (RAFFO_LAYOUT), key wave2 | stepped knob "Oscillator 3 Waveform" | raffo.wave2 (NKS list + layout control) | exposed |
| 5 | Oscillator 4 waveform | 5-way selector | RaffoParam 4 (src/engine/raffo/RaffoSynth.ts) | raffo.wave3 | layout page (RAFFO_LAYOUT), key wave3 | stepped knob "Oscillator 4 Waveform" | raffo.wave3 (NKS list + layout control) | exposed |
| 6 | Oscillator 1 range (footage) | 6-way selector | RaffoParam range0 (src/engine/raffo/RaffoSynth.ts) | raffo.range0 | layout page (RAFFO_LAYOUT), key range0 | stepped knob "Oscillator 1 Range" | raffo.range0 (NKS list + layout control) | exposed |
| 7 | Oscillator 2 range (footage) | 6-way selector | RaffoParam range1 (src/engine/raffo/RaffoSynth.ts) | raffo.range1 | layout page (RAFFO_LAYOUT), key range1 | stepped knob "Oscillator 2 Range" | raffo.range1 (NKS list + layout control) | exposed |
| 8 | Oscillator 3 range (footage) | 6-way selector | RaffoParam range2 (src/engine/raffo/RaffoSynth.ts) | raffo.range2 | layout page (RAFFO_LAYOUT), key range2 | stepped knob "Oscillator 3 Range" | raffo.range2 (NKS list + layout control) | exposed |
| 9 | Oscillator 4 range (footage) | 6-way selector | RaffoParam range3 (src/engine/raffo/RaffoSynth.ts) | raffo.range3 | layout page (RAFFO_LAYOUT), key range3 | stepped knob "Oscillator 4 Range" | raffo.range3 (NKS list + layout control) | exposed |
| 10 | Oscillator 1 volume | knob | RaffoParam vol0 (src/engine/raffo/RaffoSynth.ts) | raffo.vol0 | layout page (RAFFO_LAYOUT), key vol0 | knob "Oscillator 1 Volume" (Mixer) | raffo.vol0 (NKS list + layout control) | exposed |
| 11 | Oscillator 2 volume | knob | RaffoParam vol1 (src/engine/raffo/RaffoSynth.ts) | raffo.vol1 | layout page (RAFFO_LAYOUT), key vol1 | knob "Oscillator 2 Volume" (Mixer) | raffo.vol1 (NKS list + layout control) | exposed |
| 12 | Oscillator 3 volume | knob | RaffoParam vol2 (src/engine/raffo/RaffoSynth.ts) | raffo.vol2 | layout page (RAFFO_LAYOUT), key vol2 | knob "Oscillator 3 Volume" (Mixer) | raffo.vol2 (NKS list + layout control) | exposed |
| 13 | Oscillator 4 volume | knob | RaffoParam vol3 (src/engine/raffo/RaffoSynth.ts) | raffo.vol3 | layout page (RAFFO_LAYOUT), key vol3 | knob "Oscillator 4 Volume" (Mixer) | raffo.vol3 (NKS list + layout control) | exposed |
| 14 | Loudness attack | knob | RaffoParam attack (src/engine/raffo/RaffoSynth.ts) | raffo.attack | layout page (RAFFO_LAYOUT), key attack | knob "Loudness Contour Attack Time" | raffo.attack (NKS list + layout control) | exposed |
| 15 | Loudness decay | knob | RaffoParam decay (src/engine/raffo/RaffoSynth.ts) | raffo.decay | layout page (RAFFO_LAYOUT), key decay | knob "Loudness Contour Decay Time" | raffo.decay (NKS list + layout control) | exposed |
| 16 | Loudness sustain | knob | RaffoParam sustain (src/engine/raffo/RaffoSynth.ts) | raffo.sustain | layout page (RAFFO_LAYOUT), key sustain | knob "Loudness Contour Sustain Level" | raffo.sustain (NKS list + layout control) | exposed |
| 17 | Loudness release | knob | RaffoParam release (src/engine/raffo/RaffoSynth.ts) | raffo.release | layout page (RAFFO_LAYOUT), key release | knob "Loudness Contour Release" | raffo.release (NKS list + layout control) | exposed |
| 18 | Filter cutoff | knob | RaffoParam filterCutoff (src/engine/raffo/RaffoSynth.ts) | raffo.filterCutoff | layout page (RAFFO_LAYOUT), key filterCutoff | knob "Cutoff Frequency" | raffo.filterCutoff (NKS list + layout control) | exposed |
| 19 | Filter attack | knob | RaffoParam filterAttack (src/engine/raffo/RaffoSynth.ts) | raffo.filterAttack | layout page (RAFFO_LAYOUT), key filterAttack | knob "Filter Contour Attack Time" | raffo.filterAttack (NKS list + layout control) | exposed |
| 20 | Filter decay | knob | RaffoParam filterDecay (src/engine/raffo/RaffoSynth.ts) | raffo.filterDecay | layout page (RAFFO_LAYOUT), key filterDecay | knob "Filter Contour Decay Time" | raffo.filterDecay (NKS list + layout control) | exposed |
| 21 | Filter sustain | knob | RaffoParam filterSustain (src/engine/raffo/RaffoSynth.ts) | raffo.filterSustain | layout page (RAFFO_LAYOUT), key filterSustain | knob "Filter Contour Sustain Level" | raffo.filterSustain (NKS list + layout control) | exposed |
| 22 | Glide | knob | RaffoParam glide (src/engine/raffo/RaffoSynth.ts) | raffo.glide | layout page (RAFFO_LAYOUT), key glide | knob "Glide" | raffo.glide (NKS list + layout control) | exposed |
| 23 | Filter resonance | knob | RaffoParam filterResonance (src/engine/raffo/RaffoSynth.ts) | raffo.filterResonance | layout page (RAFFO_LAYOUT), key filterResonance | knob "Emphasis" | raffo.filterResonance (NKS list + layout control) | exposed |
| 24 | Filter release | knob | RaffoParam filterRelease (src/engine/raffo/RaffoSynth.ts) | raffo.filterRelease | layout page (RAFFO_LAYOUT), key filterRelease | knob "Filter Contour Release" | raffo.filterRelease (NKS list + layout control) | exposed |
| 25 | Oscillator 1 on / off | switch | RaffoParam oscButton0 (src/engine/raffo/RaffoSynth.ts) | raffo.oscButton0 | layout page (RAFFO_LAYOUT), key oscButton0 | rocker switch "Oscillator 1 On" (Mixer) | raffo.oscButton0 (NKS list + layout control) | exposed |
| 26 | Oscillator 2 on / off | switch | RaffoParam oscButton1 (src/engine/raffo/RaffoSynth.ts) | raffo.oscButton1 | layout page (RAFFO_LAYOUT), key oscButton1 | rocker switch "Oscillator 2 On" (Mixer) | raffo.oscButton1 (NKS list + layout control) | exposed |
| 27 | Oscillator 3 on / off | switch | RaffoParam oscButton2 (src/engine/raffo/RaffoSynth.ts) | raffo.oscButton2 | layout page (RAFFO_LAYOUT), key oscButton2 | rocker switch "Oscillator 3 On" (Mixer) | raffo.oscButton2 (NKS list + layout control) | exposed |
| 28 | Oscillator 4 on / off | switch | RaffoParam oscButton3 (src/engine/raffo/RaffoSynth.ts) | raffo.oscButton3 | layout page (RAFFO_LAYOUT), key oscButton3 | rocker switch "Oscillator 4 On" (Mixer) | raffo.oscButton3 (NKS list + layout control) | exposed |
| 29 | Oscillator 1 tuning | knob (-12 to +12 semitones) | RaffoParam tuning0 (src/engine/raffo/RaffoSynth.ts) | raffo.tuning0 | layout page (RAFFO_LAYOUT), key tuning0 | knob "Oscillator 1 Frequency" | raffo.tuning0 (NKS list + layout control) | exposed |
| 30 | Oscillator 2 tuning | knob (-12 to +12 semitones) | RaffoParam tuning1 (src/engine/raffo/RaffoSynth.ts) | raffo.tuning1 | layout page (RAFFO_LAYOUT), key tuning1 | knob "Oscillator 2 Frequency" | raffo.tuning1 (NKS list + layout control) | exposed |
| 31 | Oscillator 3 tuning | knob (-12 to +12 semitones) | RaffoParam tuning2 (src/engine/raffo/RaffoSynth.ts) | raffo.tuning2 | layout page (RAFFO_LAYOUT), key tuning2 | knob "Oscillator 3 Frequency" | raffo.tuning2 (NKS list + layout control) | exposed |
| 32 | Oscillator 4 tuning | knob (-12 to +12 semitones) | RaffoParam tuning3 (src/engine/raffo/RaffoSynth.ts) | raffo.tuning3 | layout page (RAFFO_LAYOUT), key tuning3 | knob "Oscillator 4 Frequency" | raffo.tuning3 (NKS list + layout control) | exposed |

Result: 32 of 32 controls exposed.

The engine has four oscillators; the real Model D has three. The fourth is drawn as a fourth row of the oscillator bank.
Change beside the panel: `raffo.tuning0..3` and `raffo.oscButton0..3` were missing from `RAFFOSYNTH_NKS_PARAMETERS` (28 of 32); added as page 3 so every key has a MIDI route.

## Not applicable

Controls of the real Minimoog Model D that the Raffo engine does not have. None is drawn (no dead control).

- Master Tune: the engine has no master tuning parameter (each oscillator has its own).
- Modulation Mix, Oscillator Modulation switch, Filter Modulation switch, Oscillator 3 Control switch: the engine has no modulation path.
- Noise volume, noise on / off, white / pink switch: the engine has no noise source.
- External Input volume and switch, overload lamp: no external input.
- Amount of Contour: the engine's filter contour has no depth parameter.
- Keyboard Control 1 and 2: no filter keyboard tracking parameter.
- Decay switch, Glide switch: release is its own parameter here; glide is off at 0.
- A-440 switch, Main Output switch, Phones volume and jack, power switch: no engine function.
- Pitch and modulation wheels, keyboard: played from the tracker keyboard and MIDI, not panel parameters.
