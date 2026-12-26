---
date: 2026-12-25
author: presetsofts agent
status: census complete by count; 4 synths measured and finished; rest open
topic: Do the presets of the non-chip synths show what each synth can do
ledger: thoughts/spot/todos.md row PRESETS-FULL-POTENTIAL
---

# Preset potential of the synths that are not sound chips (2026-12-25)

Scope: every synth type in the catalogue that offers synths to the user, minus sound chips (other agent), Surge and
TB-303. Counts come from the structure that builds the list the user sees: `FACTORY_PRESETS` in
`src/constants/factoryPresets/index.ts`, which the instrument header `PresetDropdown` reads. The catalogue
categories and type names come from the synth catalogue, not from file names.

## Root finding

Three preset lists existed. Only `FACTORY_PRESETS` reaches the preset dropdown of an instrument.
`getPresetsForSynthType` (`src/constants/synthPresets/allPresets.ts`) was read only by the drum pads. So complete
lists of 8 to 20 presets never reached the dropdown: SuperSaw, StringMachine, PWMSynth, PolySynth, FormantSynth,
Organ (20 each), DrumMachine 20, ChipSynth 20, SpaceLaser 20, Oidos 16, WaveSabre 16, Tunefish 12, Synare 10,
FMSynth 10, MonoSynth 9, HarmonicSynth 8, Wavetable 8, ToneAM 8. The dropdown showed 0 to 4 presets for them.

Fixed in the shared layer for six synths (`SOFT_SYNTH_PRESET_TYPES` in `factoryPresets/index.ts`): the factory
list now derives their entries from the per-synth list, after the hand-written ones (new-instrument default
unchanged). Dropdown counts before and after: SuperSaw 1 to 21, StringMachine 1 to 21, PWMSynth 3 to 22,
PolySynth 2 to 21, FormantSynth 2 to 22, Organ 4 to 23.

## Verdict rule and its limit

NONE = 0 or 1 preset in the dropdown. THIN = under 8 presets, or under 6 config fields that differ between
presets. GOOD = by count only; "GOOD" rows are NOT measured by ear or by render, except the finished synths below.
"Unreached list" = presets in `getPresetsForSynthType` that the dropdown does not show.
Limit: a synth with its own program list inside the engine (bank selector in its own editor) shows 0 here even
when that list is rich. Check the editor before building a set for an open-firmware or plug-in row.

Counts in the table below: 53 NONE, 31 THIN, 34 GOOD by count.

## Finished and measured in this pass

Test: `src/constants/__tests__/softSynthPresetsDiffer.test.ts` (table driven; each preset rendered offline through
its own synth: C-4 held 1 s, and a four-note chord; asserts audible, peak below full scale alone and in the chord,
no pair closer than 0.3 in both spectrum and envelope, same threshold as the Apple Sound Chip test).

Last run 2026-12-26: softSynthPresetsDiffer.test.ts 12 of 12 passed. Levels are the loudest 4096-sample window of
C-4 at the preset's own Volume, in dB below full scale; "chord" is the peak of C-4 E-4 G-4 C-3 together.

| Synth | Presets | Level range | Highest peak | Highest chord peak | Closest pair (spectrum, envelope) | State |
|---|---|---|---|---|---|---|
| SuperSaw | 21 | -26.3 to -15.9 | -4.8 | -1.8 | Dark Supersaw / Uplifting 0.34 0.28 | finished |
| PWM Synth | 22 | -25.5 to -17.4 | -4.4 | -1.8 | Fast Mod / Mono PWM 0.35 0.11 | finished |
| PolySynth | 21 | -20.8 to -15.0 | -8.4 | -1.8 | Poly Soft Strings / Swirl 0.31 0.10 | finished |
| String Machine | 21 | -21.5 to -14.9 | -8.0 | -1.8 | Solina Ensemble / Full Orchestra 0.18 0.16 | levels done, likeness OPEN |

What changed in the sounds (names kept):
- SuperSaw: 10 of 20 list presets rewritten (Uplifting, Dark Supersaw, Bright Saw, Euphoric, Hardstyle, Progressive,
  Mono Lead, Ultra Wide, Gritty Saw, Anthem Lead). Before, five leads measured as one sound (0.05 to 0.13) and no
  preset set a filter envelope. Now heard: filter envelope (slow sweep, fast snap), high pass, band pass, held notes,
  widest detune, three-voice stack. Not heard: pitch envelope (see below).
- PWM Synth: 6 rewritten (PWM Lead, Bright PWM, Resonant PWM, PWM Bass, Thick, Sync-ish). Now heard: filter envelope,
  high pass, notch, one oscillator against three, key tracking.
- PolySynth: 4 rewritten (Triangle Poly, FM E.Piano, FM Bell, Poly Strings). FM Bell and FM E.Piano had the same
  spectrum (0.00). The list has no way to set FM ratio or index, so the two FM presets differ only by carrier wave,
  octave and envelope: the FM voice is under-shown. Poly Dark and Warm Poly only had their text changed.
- String Machine: 16 rewritten so the four sections, brightness, attack and ensemble differ more. Still 13 pairs
  under 0.3: five effective parameters do not carry 21 different sounds in this measure. Decision for the owner or
  the next agent: fewer presets, or more engine range (the sections change the spectrum little).
- Volume: every preset of the four synths got a Volume so that C-4 sits near -15 dB and a four-note chord peaks 2 dB
  under full scale. Before, chords peaked up to +13.6 dB (String Machine Lush Ensemble) and +21 dB after the first
  rewrite of Resonant PWM. This also moved the hand-written presets SuperSaw Lead (-12 to -17.5), Solina Ensemble
  (-10 to -23.5), PWM Solo Lead (-10 to -25), PWM Strings (-12 to -24), PWM Soft Pad (-14 to -19.5), Poly Brass
  (-10 to -12). A new instrument of these types is therefore quieter than before.
- Slow attacks are under-measured by the 1 s note; those presets got 1 to 6 dB more room by hand, and the listening
  phrases (4 s each) confirm them below full scale.

Listening files: /Users/spot/Desktop/DEViLBOX synth presets/ (one .m4a and one .txt with times per synth).

Organ: reached the dropdown (23) but NOT finished. First run: Jazz Organ / Rock Organ / Booker T / Leslie Fast /
Leslie Slow measure as one sound (distance 0.00 to 0.03 with spectrum of the mono sum; rotary speed is not seen
by that measure), four-note chords peak 6 to 11 dB over full scale at the synth output, `vibrato.type` is "C3" in
all presets. Needs its own pass with a stereo/rotary measure.

FormantSynth: 22 in the dropdown, guarded by `src/engine/__tests__/formantPresetsShareOneLevel.test.ts`; not
added to the differ table in this pass.

### Second pass (agent presetsofts2, 2026-12-26)

Measured by `src/constants/__tests__/softSynthPresetsDiffer.test.ts` (C-4 alone and a four-note chord, rendered
offline; pair distance = larger of spectrum and envelope distance, limit 0.3). Run of 2026-12-26: 5 files, 87 tests pass.

| Synth | Presets before / after | Closest pair after | Level (dB) | Chord peak (dB) |
|---|---|---|---|---|
| Organ | 23 / 23 | Gospel Full / Full Stops 0.34 | -20.9 to -16.5 | -3.2 to -2.0 (before: 6 to 11 over full scale) |
| String Machine | 21 / 16 | Solina Ensemble / Cello Section 0.31 | -21.5 to -14.9 | highest -1.8 |
| FormantSynth | 22 / 22 | Vowel A / Wide Vowel 0.33 | -30.0 to -15.7 | -14.0 to -1.3 (before: up to 4.7 over) |

- Organ: Jazz Organ, Rock Organ, Booker T, Leslie Fast and Leslie Slow were one sound (0.00 to 0.03). Percussion and
  key click are too small to tell presets apart (percussion at 100: +4.7 dB in the first 10 ms, +1.3 dB over 30 to
  120 ms), so every preset now has its own drawbar mix. Each preset carries a measured volume. All names kept.
- String Machine: five sound parameters did not carry 21 sounds (13 pairs under 0.3). Removed: Full Orchestra, Warm
  Strings, Chamber Strings, Movie Score, Solina Strings. Dead parameter: `ensemble.voices`
  (`src/types/instrument/tonejs.ts:447`); `createStringMachine` in `src/engine/factories/ToneJSSynthFactory.ts`
  (the `holdNode('chorus', ...)` near line 2254) never reads it and Tone.Chorus has no voice count. Not repaired.
- FormantSynth: every volume 6 dB down (common level -29.5 in `formantPresetsShareOneLevel.test.ts`). Angelic was
  Choir again (0.26): now vowel I towards E. Robot was Narrow Vowel again (0.28): now sustained. Open: at C-4 alone
  the presets still lie 14 dB apart (Alien -15.7, Ethereal Choir -30), because the level test averages C3, C4, C5.
  `oscillator.pulseWidth` is not read by `createFormantSynth` (`src/engine/factories/CommunitySynthFactory.ts:239`).
- FMSynth, measured, not changed: the list (`synthPresets/fmSynth.ts`, 10) does not reach the dropdown. With the list
  wired in for the measurement: 19 presets, 9 pairs under 0.3 (FM Stab / Brass Stab 0.02, FM Bass / FM Organ 0.25);
  Laser Zap (`factoryPresets/fx.ts:45`) -82 dB and Pew Pew (`djOneShotPresets.ts:391`) -89 dB at C-4 (bandpass Q 10,
  cause not found); Dark Growl chord 2.6 dB over full scale; the hand-written presets set no modulationIndex,
  harmonicity or modulationEnvelope, so all run index 10, harmonicity 3.
- MonoSynth, not changed: the list (9) does not reach the dropdown either; with it wired in the render stops with
  "Invalid argument to cancelAndHoldAtTime: null" in Envelope.triggerRelease (preset not identified).
- Wavetable, HarmonicSynth: not begun.

## Parameters the engine does not read (by reading `ToneJSSynthFactory.ts`; not proven by a render)

- SuperSaw: `spreadCurve`, `phaseMode`, `analogDrift`, `sub`, `pwm`. `pitchEnvelope` is read from the top level of
  the instrument, not from `superSaw`, so a preset in the per-synth list cannot set it: no preset shows it.
- PWMSynth: `pwmWaveform` (the presets set it; it has no effect). `pwmRate`/`pwmDepth` drive a chorus.
- StringMachine: `ensemble.voices`.
- PolySynth: whether `filter` reaches the sound is not established; the 20 list presets set none.
These are noted, not worked round.

## CZ-101: owner decision needed

The CZ-101 bank is one Init patch on purpose: commit dcfd1790dc (2026-10-15) "drops the 59 built-in presets (the
owner did not like them)". No new set was built. A new CZ set needs the owner's word first.

## Census table (after the wiring change)


### Bass (bass)

| Synth (type) | In dropdown | Unreached list | Fields set | Fields moved | With effects | Verdict |
|---|---|---|---|---|---|---|
| Mono Synth (MonoSynth) | 10 | 9 | 13 | 12 | 6 | GOOD (by count) |
| Wobble Bass (WobbleBass) | 51 | 48 | 51 | 49 | 0 | GOOD (by count) |

### Lead (lead)

| Synth (type) | In dropdown | Unreached list | Fields set | Fields moved | With effects | Verdict |
|---|---|---|---|---|---|---|
| Basic Synth (Synth) | 7 |  | 11 | 10 | 1 | THIN |
| Duo Synth (DuoSynth) | 7 |  | 11 | 9 | 0 | THIN |
| FM Synth (FMSynth) | 9 | 10 | 11 | 9 | 3 | GOOD (by count) |
| Tone AM Synth (ToneAM) | 4 | 8 | 7 | 6 | 0 | THIN |
| Pluck Synth (PluckSynth) | 7 |  | 11 | 9 | 0 | THIN |
| SuperSaw (SuperSaw) | 21 | 20 | 16 | 12 | 0 | GOOD (by count) |
| Chip Synth (ChipSynth) | 12 | 20 | 16 | 14 | 0 | GOOD (by count) |
| PWM Synth (PWMSynth) | 22 | 20 | 19 | 18 | 0 | GOOD (by count) |
| Formant Synth (FormantSynth) | 22 | 20 | 15 | 15 | 0 | GOOD (by count) |
| Modular Synth (ModularSynth) | 1 |  | 0 | 0 | 0 | NONE |
| Farbrausch V2 Synth (V2) | 159 | 10 | 84 | 79 | 0 | GOOD (by count) |

### Drums (drums)

| Synth (type) | In dropdown | Unreached list | Fields set | Fields moved | With effects | Verdict |
|---|---|---|---|---|---|---|
| Up Rough Softsynth (UpRoughSoftsynth) | 30 | 30 | 83 | 8 | 0 | GOOD (by count) |
| Membrane Synth (MembraneSynth) | 9 |  | 11 | 5 | 3 | THIN |
| Metal Synth (MetalSynth) | 5 |  | 11 | 6 | 2 | THIN |
| Noise Synth (NoiseSynth) | 12 |  | 11 | 8 | 7 | GOOD (by count) |
| Roland TR-808 (TR808) | 16 |  | 3 | 2 | 0 | THIN |
| Roland TR-909 (TR909) | 11 |  | 3 | 2 | 0 | THIN |
| Drum Machine (Legacy) (DrumMachine) | 0 | 20 | 0 | 0 | 0 | NONE |
| Drum Kit (DrumKit) | 4 |  | 4 | 1 | 0 | THIN |
| Synare 3 (Synare) | 4 | 10 | 23 | 15 | 0 | THIN |
| Geonkick (Geonkick) | 0 |  | 0 | 0 | 0 | NONE |

### Speech & Voice (speech)

| Synth (type) | In dropdown | Unreached list | Fields set | Fields moved | With effects | Verdict |
|---|---|---|---|---|---|---|
| V2 Speech (V2Speech) | 1 |  | 1 | 0 | 0 | NONE |
| Commodore SAM (Sam) | 4 |  | 7 | 5 | 0 | THIN |
| Amiga Narrator (Narrator) | 0 |  | 0 | 0 | 0 | NONE |
| Pink Trombone (PinkTrombone) | 22 |  | 11 | 10 | 0 | GOOD (by count) |
| DECtalk (DECtalk) | 49 |  | 5 | 4 | 0 | THIN |

### Pads (pads)

| Synth (type) | In dropdown | Unreached list | Fields set | Fields moved | With effects | Verdict |
|---|---|---|---|---|---|---|
| Poly Synth (PolySynth) | 21 | 20 | 26 | 18 | 0 | GOOD (by count) |
| String Machine (StringMachine) | 21 | 20 | 10 | 10 | 0 | GOOD (by count) |
| Wavetable (Wavetable) | 6 | 8 | 20 | 19 | 0 | THIN |
| Harmonic Synth (HarmonicSynth) | 0 | 8 | 0 | 0 | 0 | NONE |
| Granular Synth (GranularSynth) | 3 |  | 16 | 11 | 0 | THIN |

### Dub & FX (dub)

| Synth (type) | In dropdown | Unreached list | Fields set | Fields moved | With effects | Verdict |
|---|---|---|---|---|---|---|
| Dub Siren (DubSiren) | 13 | 9 | 17 | 16 | 9 | GOOD (by count) |
| Space Laser (SpaceLaser) | 7 | 20 | 18 | 17 | 3 | THIN |
| Osc Bass (OscBass) | 0 |  | 0 | 0 | 0 | NONE |
| Crush Bass (CrushBass) | 0 |  | 0 | 0 | 0 | NONE |
| Sonar Ping (SonarPing) | 0 |  | 0 | 0 | 0 | NONE |
| Radio Riser (RadioRiser) | 0 |  | 0 | 0 | 0 | NONE |
| Sub Swell (SubSwell) | 0 |  | 0 | 0 | 0 | NONE |

### Keys (vintage)

| Synth (type) | In dropdown | Unreached list | Fields set | Fields moved | With effects | Verdict |
|---|---|---|---|---|---|---|
| Drawbar Organ (Organ) | 23 | 20 | 10 | 10 | 0 | GOOD (by count) |
| Wurlitzer 200A (OpenWurli) | 0 |  | 0 | 0 | 0 | NONE |
| DX7 (VDX7) (DX7) | 25 |  | 5 | 1 | 0 | THIN |

### Samples (samples)

| Synth (type) | In dropdown | Unreached list | Fields set | Fields moved | With effects | Verdict |
|---|---|---|---|---|---|---|
| Sampler (Sampler) | 111 |  | 13 | 2 | 0 | THIN |
| Sample Player (Player) | 4 |  | 1 | 1 | 0 | THIN |
| Chiptune Module (ChiptuneModule) | 1 |  | 0 | 0 | 0 | NONE |
| MusicLine (MusicLineSynth) | 0 |  | 0 | 0 | 0 | NONE |

### Plugins (plugins)

| Synth (type) | In dropdown | Unreached list | Fields set | Fields moved | With effects | Verdict |
|---|---|---|---|---|---|---|
| Web Audio Module (WAM) | 1 |  | 2 | 0 | 0 | NONE |
| OB-Xd (WAM) (WAMOBXd) | 1 |  | 0 | 0 | 0 | NONE |
| Synth-101 (WAM) (WAMSynth101) | 1 |  | 0 | 0 | 0 | NONE |
| TinySynth (WAM) (WAMTinySynth) | 1 |  | 0 | 0 | 0 | NONE |
| Faust Flute (WAM) (WAMFaustFlute) | 1 |  | 0 | 0 | 0 | NONE |

### Buzzmachines (buzzmachines)

| Synth (type) | In dropdown | Unreached list | Fields set | Fields moved | With effects | Verdict |
|---|---|---|---|---|---|---|
| Buzzmachine (Buzzmachine) | 32 |  | 42 | 40 | 0 | GOOD (by count) |
| CyanPhase DTMF (BuzzDTMF) | 1 |  | 1 | 0 | 0 | NONE |
| Frequency Bomb (BuzzFreqBomb) | 1 |  | 4 | 0 | 0 | NONE |
| FSM Kick (BuzzKick) | 3 |  | 6 | 5 | 0 | THIN |
| FSM KickXP (BuzzKickXP) | 2 |  | 13 | 0 | 0 | THIN |
| Jeskola Noise (BuzzNoise) | 3 |  | 6 | 4 | 0 | THIN |
| Jeskola Trilok (BuzzTrilok) | 2 |  | 3 | 2 | 0 | THIN |
| MadBrain 4FM2F (Buzz4FM2F) | 3 |  | 42 | 28 | 0 | THIN |
| MadBrain Dynamite6 (BuzzDynamite6) | 2 |  | 26 | 22 | 0 | THIN |
| Makk M3 (BuzzM3) | 2 |  | 35 | 7 | 0 | THIN |
| Oomek Aggressor 3o3 (Buzz3o3) | 3 |  | 65 | 8 | 0 | THIN |
| Aggressor Devil Fish (Buzz3o3DF) | 2 |  | 67 | 7 | 0 | THIN |
| Makk M4 (BuzzM4) | 10 |  | 36 | 26 | 0 | GOOD (by count) |

### MAME Hardware Synths (mame-synths)

| Synth (type) | In dropdown | Unreached list | Fields set | Fields moved | With effects | Verdict |
|---|---|---|---|---|---|---|
| Casio CZ-101 (CZ101) | 1 |  | 13 | 0 | 0 | NONE |
| CEM3394 (Curtis) (CEM3394) | 1 |  | 2 | 0 | 0 | NONE |
| Sega Saturn SCSP (SCSP) | 3 |  | 2 | 1 | 0 | THIN |
| Roland D-50 (D50) | 233 |  | 353 | 343 | 0 | GOOD (by count) |

### JUCE Synths (juce-synths)

| Synth (type) | In dropdown | Unreached list | Fields set | Fields moved | With effects | Verdict |
|---|---|---|---|---|---|---|
| MDA ePiano (Rhodes) (MdaEPiano) | 20 |  | 12 | 11 | 0 | GOOD (by count) |
| MDA JX-10 (Poly Synth) (MdaJX10) | 52 |  | 24 | 23 | 0 | GOOD (by count) |
| MDA DX10 (FM Synth) (MdaDX10) | 32 |  | 16 | 15 | 0 | GOOD (by count) |
| Raffo (Minimoog) (RaffoSynth) | 15 |  | 32 | 28 | 0 | GOOD (by count) |
| Calf Monosynth (CalfMono) | 36 |  | 53 | 24 | 0 | GOOD (by count) |
| setBfree (Hammond B3) (SetBfree) | 30 |  | 1 | 1 | 0 | GOOD (by count) |
| SynthV1 (4-Osc Poly) (SynthV1) | 24 |  | 102 | 67 | 0 | GOOD (by count) |
| TAL-NoiseMaker (TalNoizeMaker) | 30 |  | 1 | 1 | 0 | GOOD (by count) |
| Aeolus (Pipe Organ) (Aeolus) | 10 |  | 28 | 23 | 0 | GOOD (by count) |
| FluidSynth (SF2) (FluidSynth) | 10 |  | 15 | 8 | 0 | GOOD (by count) |
| Sfizz (SFZ) (Sfizz) | 8 |  | 13 | 2 | 0 | THIN |
| ZynAddSubFX (ZynAddSubFX) | 45 |  | 72 | 45 | 0 | GOOD (by count) |
| SunVox (SunVoxSynth) | 1 |  | 0 | 0 | 0 | NONE |

### Open Firmware (open-firmware)

| Synth (type) | In dropdown | Unreached list | Fields set | Fields moved | With effects | Verdict |
|---|---|---|---|---|---|---|
| Braids (Macro Oscillator) (Braids) | 0 |  | 0 | 0 | 0 | NONE |
| Plaits (Macro Oscillator) (Plaits) | 24 |  | 23 | 11 | 0 | GOOD (by count) |
| Elements (Modal Synthesis Voice) (Elements) | 3 |  | 44 | 7 | 0 | THIN |
| Rings (Resonator) (Rings) | 7 |  | 24 | 5 | 0 | THIN |
| Lace (Modal Resonator) (Lace) | 0 |  | 0 | 0 | 0 | NONE |
| VIBE FM (Firmware Host) (VibeHost) | 0 |  | 0 | 0 | 0 | NONE |
| Tulle (Grain Synth) (Tulle) | 0 |  | 0 | 0 | 0 | NONE |
| Bass303 (Acid Voice) (Bass303) | 0 |  | 0 | 0 | 0 | NONE |
| DFD Acid Engine (DfdAcid) | 0 |  | 0 | 0 | 0 | NONE |
| Mini-Tone TB-303 (MiniTone303) | 0 |  | 0 | 0 | 0 | NONE |
| ATEK303 Acid Voice (Atek303) | 0 |  | 0 | 0 | 0 | NONE |
| AMB-1 Ambient Machine (Fm1Amb) | 0 |  | 0 | 0 | 0 | NONE |
| DUB-1 Dub Techno Machine (Fm1Dub) | 0 |  | 0 | 0 | 0 | NONE |
| K-WASUB Bass (KWasub) | 0 |  | 0 | 0 | 0 | NONE |
| DUBPLATE (Dubplate) | 0 |  | 0 | 0 | 0 | NONE |
| LOAF BREAKER (LoafBreaker) | 0 |  | 0 | 0 | 0 | NONE |
| Chordism (Chord Synth) (Chordism) | 0 |  | 0 | 0 | 0 | NONE |
| Monk Vocal Synth (Monk) | 0 |  | 0 | 0 | 0 | NONE |

### Scripted (scripted)

| Synth (type) | In dropdown | Unreached list | Fields set | Fields moved | With effects | Verdict |
|---|---|---|---|---|---|---|
| SuperCollider (SuperCollider) | 1 |  | 0 | 0 | 0 | NONE |

### VST Bridge (vstbridge)

| Synth (type) | In dropdown | Unreached list | Fields set | Fields moved | With effects | Verdict |
|---|---|---|---|---|---|---|
| Vital (Wavetable) (Vital) | 1 |  | 0 | 0 | 0 | NONE |
| Odin2 (Hybrid) (Odin2) | 319 |  | 1 | 1 | 0 | GOOD (by count) |
| Tonewheel Organ (TonewheelOrgan) | 1 |  | 0 | 0 | 0 | NONE |
| Melodica (Melodica) | 1 |  | 0 | 0 | 0 | NONE |
| Monique (Monosynth) (Monique) | 26 |  | 120 | 61 | 0 | GOOD (by count) |
| Casio VL-Tone (VL1) | 32 |  | 15 | 12 | 0 | GOOD (by count) |
| Helm (Polyphonic) (Helm) | 1 |  | 0 | 0 | 0 | NONE |
| Sorcer (Wavetable) (Sorcer) | 1 |  | 0 | 0 | 0 | NONE |
| amsynth (Analog) (Amsynth) | 21 |  | 41 | 29 | 0 | GOOD (by count) |
| OB-Xf (Analog) (OBXf) | 1 |  | 0 | 0 | 0 | NONE |

### Demoscene (demoscene)

| Synth (type) | In dropdown | Unreached list | Fields set | Fields moved | With effects | Verdict |
|---|---|---|---|---|---|---|
| WaveSabre Slaughter (WaveSabreSynth) | 0 | 16 | 0 | 0 | 0 | NONE |
| Oidos (OidosSynth) | 0 | 16 | 0 | 0 | 0 | NONE |
| Tunefish 4 (TunefishSynth) | 0 | 12 | 0 | 0 | 0 | NONE |

### Retromulator (retromulator)

| Synth (type) | In dropdown | Unreached list | Fields set | Fields moved | With effects | Verdict |
|---|---|---|---|---|---|---|
| re-rebirth 303 (ReRebirth303) | 0 |  | 0 | 0 | 0 | NONE |
| re-rebirth 808 (ReRebirth808) | 0 |  | 0 | 0 | 0 | NONE |
| re-rebirth 909 (ReRebirth909) | 0 |  | 0 | 0 | 0 | NONE |
| OPL3 (YMF262) (OPL3) | 0 |  | 0 | 0 | 0 | NONE |

## Parameters moved by the lists (script output)

    ## SuperSaw: 20 | kinds {"lead":16,"bass":1,"pad":2,"pluck":1}
     moved(12): voices, detune, mix, stereoSpread, envelope.attack, envelope.decay, envelope.sustain, envelope.release, filter.type, filter.cutoff, filter.resonance, filter.envelopeAmount
     same in all: 
     never set: filterEnvelope.attack, filterEnvelope.decay, filterEnvelope.sustain, filterEnvelope.release
    ## StringMachine: 20 | kinds {"string":12,"bass":1,"pad":5,"pluck":1,"fx":1}
     moved(10): sections.violin, sections.viola, sections.cello, sections.bass, ensemble.depth, ensemble.rate, ensemble.voices, attack, release, brightness
     same in all: 
     never set: 
    ## PWMSynth: 20 | kinds {"pad":7,"string":1,"bass":3,"lead":7,"pluck":1,"key":1}
     moved(15): pulseWidth, pwmDepth, pwmRate, pwmWaveform, oscillators, detune, envelope.attack, envelope.decay, envelope.sustain, envelope.release, filter.type, filter.cutoff, filter.resonance, filt
     same in all: 
     never set: filterEnvelope.attack, filterEnvelope.decay, filterEnvelope.sustain, filterEnvelope.release
    ## PolySynth: 20 | kinds {"pad":9,"string":1,"key":4,"lead":4,"pluck":1,"bass":1}
     moved(11): voiceCount, voiceType, stealMode, oscillator.type, oscillator.detune, oscillator.octave, envelope.attack, envelope.decay, envelope.sustain, envelope.release, portamento
     same in all: 
     never set: 
    ## Organ: 20 | kinds {"key":20}
     moved(9): drawbars, percussion.enabled, percussion.volume, percussion.decay, percussion.harmonic, keyClick, rotary.enabled, rotary.speed, vibrato.depth
     same in all: vibrato.type="C3"
     never set: 
    ## FormantSynth: 20 | kinds {"pad":10,"lead":5,"fx":3,"bass":1,"pluck":1}
     moved(15): vowel, vowelMorph.target, vowelMorph.amount, vowelMorph.rate, vowelMorph.mode, oscillator.type, formants.f1, formants.f2, formants.f3, formants.bandwidth, envelope.attack, envelope.dec
     same in all: 
     never set: 
    ## DrumMachine: 20 | kinds {"drum":20}
     moved(25): drumType, machineType, kick.pitch, kick.decay, kick.drive, kick.envAmount, kick.envDuration, kick.filterFreq, snare.pitch, snare.snappy, snare.envAmount, snare.filterType, clap.tone, c
     same in all: snare.decay=100, snare.filterFreq=1000, tom.envAmount=2, tom.envDuration=100, cowbell.decay=400, cowbell.filterFreq=2640, rimshot.decay=30, rimshot.filterFreqs=[220,500,950], rimshot
     never set: kick.pitchDecay, kick.tone, kick.toneDecay, snare.pitchHigh, snare.tone, snare.toneDecay, snare.envDuration, clap.toneDecay, tom.toneDecay
    ## HarmonicSynth: 8 | kinds {"pad":3,"key":1,"lead":3,"string":1}
     moved(14): harmonics, spectralTilt, evenOddBalance, filter.type, filter.cutoff, filter.resonance, envelope.attack, envelope.decay, envelope.sustain, envelope.release, lfo.rate, lfo.depth, lfo.tar
     same in all: 
     never set: (no default read)
    ## Wavetable: 8 | kinds {"pad":3,"lead":2,"pluck":1,"key":1,"bass":1}
     moved(20): wavetableId, morphPosition, morphModSource, morphModAmount, morphLFORate, unison.voices, unison.detune, unison.stereoSpread, envelope.attack, envelope.decay, envelope.sustain, envelope
     same in all: 
     never set: 
    ## MonoSynth: 9 | kinds {"bass":5,"lead":4}
     moved(13): oscillator.type, envelope.attack, envelope.decay, envelope.sustain, envelope.release, filter.frequency, filter.Q, filterEnvelope.attack, filterEnvelope.decay, filterEnvelope.sustain, f
     same in all: filter.type="lowpass"
     never set: (no default read)
    ## FMSynth: 10 | kinds {"key":5,"bass":2,"lead":1,"fx":1,"pad":1}
     moved(11): oscillator.type, modulationIndex, harmonicity, envelope.attack, envelope.decay, envelope.sustain, envelope.release, modulationEnvelope.attack, modulationEnvelope.decay, modulationEnvel
     same in all: 
     never set: (no default read)
    ## ToneAM: 8 | kinds {"pad":2,"lead":3,"fx":1,"key":2}
     moved(10): oscillator.type, harmonicity, envelope.attack, envelope.decay, envelope.sustain, envelope.release, modulationEnvelope.attack, modulationEnvelope.decay, modulationEnvelope.sustain, modu
     same in all: 
     never set: (no default read)
    ## Synare: 10 | kinds {"drum":10}
     moved(21): oscillator.type, oscillator.tune, oscillator.fine, oscillator2.enabled, oscillator2.detune, oscillator2.mix, noise.enabled, noise.type, noise.mix, noise.color, filter.cutoff, filter.re
     same in all: lfo.target="pitch", envelope.sustain=0
     never set: (no default read)
    ## OidosSynth: 16 | kinds {"pad":5,"bass":2,"key":2,"pluck":1,"fx":2,"lead":2,"string":1,"drum":1}
     moved(18): synth.seed, synth.modes, synth.fat, synth.width, synth.overtones, synth.sharpness, synth.harmonicity, synth.decayLow, synth.decayHigh, synth.filterLow, synth.filterSlopeLow, synth.filt
     same in all: synth.qDecayDiff=0, synth.qDecayLow=0, synth.qHarmonicity=0, synth.qSharpness=0, synth.qWidth=0, synth.qFilterLow=0, synth.qFilterSlopeLow=0, synth.qFilterSweepLow=0, synth.qFilterHi
     never set: (no default read)
    ## TunefishSynth: 12 | kinds {"pad":4,"lead":2,"bass":3,"key":1,"fx":1,"pluck":1}
     moved(33): globalGain, genBandwidth, genNumHarmonics, genDamp, genModulation, genVolume, genOctave, genDetune, genDrive, genUnisono, genSpread, noiseAmount, noiseFreq, noiseBw, lpFilterOn, lpFilt
     same in all: genPanning=0.5, genSlop=0, genGlide=0, genFreq=0.5, genPolyphony=1, genScale=0.5, hpFilterOn=0, hpFilterCutoff=0, hpFilterResonance=0, bpFilterOn=0, bpFilterCutoff=0.5, bpFilterQ=0.5
     never set: (no default read)
    ## WaveSabreSynth: 16 | kinds {"lead":5,"bass":3,"pad":2,"drum":1,"pluck":1,"key":4}
     moved(32): slaughter.waveform, slaughter.pulseWidth, slaughter.cutoff, slaughter.resonance, slaughter.filterEnvAmount, slaughter.ampAttack, slaughter.ampDecay, slaughter.ampSustain, slaughter.amp
     same in all: slaughter.coarse=0, slaughter.fine=0, slaughter.filterType=0, slaughter.filterAttack=0.01, slaughter.filterRelease=0.2, falcon.osc1Waveform=0, falcon.osc1Fine=0.5, falcon.osc2Wavefor
     never set: (no default read)
    ## ChipSynth: 20 | kinds {"lead":14,"bass":2,"drum":3,"fx":1}
     moved(15): channel, pulse.duty, bitDepth, sampleRate, arpeggio.speed, arpeggio.steps, arpeggio.mode, envelope.attack, envelope.decay, envelope.release, noise.mode, noise.period, vibrato.speed, vi
     same in all: arpeggio.enabled=true, arpeggio.speedUnit="hz", envelope.sustain=0
     never set: arpeggio.swing

## Remaining synths, in order, in batches for the next agent

Batch A (lists exist, wire through `SOFT_SYNTH_PRESET_TYPES` or its WASM equivalent, then measure and repair like
this pass): Organ (repair), FormantSynth (add to the differ table), DrumMachine 20, HarmonicSynth 8, Wavetable 8,
ToneAM 8, Synare 10, SpaceLaser 20, FMSynth 10, MonoSynth 9, ChipSynth 20.
Batch B (demoscene, worklet harness `src/engine/__tests__/workletHarness.ts`): Oidos 16, Tunefish 12,
WaveSabre 16 unreached; V2 159 and 4klang-class synths: measure likeness only.
Batch C (Init only or zero, engine facts needed first): Helm, Vital, Amsynth, OBXf, TonewheelOrgan, Melodica,
SunVox, SuperCollider, Sorcer, the five WAM synths, Geonkick, OpenWurli, ModularSynth, V2Speech, Narrator.
Batch D: CZ-101 after the owner decision; DX7 (25 presets, 1 field moved in the config: check the bank path);
Buzz machines with 2 to 3 presets; Mutable Elements 3, Rings 7, Braids 0; Tone core Synth 7, DuoSynth 7,
PluckSynth 7, MembraneSynth 9, MetalSynth 5; the one-shot effect synths (SonarPing, RadioRiser, SubSwell,
OscBass, CrushBass); open-firmware rows with 0 (Lace, Tulle, Bass303, DfdAcid, MiniTone303, Atek303, Fm1Amb,
Fm1Dub, KWasub, Dubplate, LoafBreaker, Chordism, Monk, VibeHost): first check for an own program list.
Batch E (GOOD by count, measure only): WobbleBass 51, Odin2 319, D50 233 (owner-passed, do not change),
ZynAddSubFX 45, CalfMono 36, SetBfree 30, TalNoizeMaker 30, UpRough 30, Monique 26, Plaits 24, PinkTrombone 22.
