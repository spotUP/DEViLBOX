# Braids parameter audit (2026-12-17)

Upstream: Mutable Instruments Braids by Emilie Gillet (MIT). DSP vendored in `braids-wasm/upstream/braids/` (macro
oscillator, `settings.h`, `quantizer`, `signature_waveshaper`, `vco_jitter_source`). The firmware files `braids.cc`,
`ui.cc`, `settings.cc` and `cv_scaler.cc` are NOT in the vendored tree and were not downloaded; rows that depend on them
(pot ranges, jack scaling, menu order) follow `settings.h` plus the module manual, and are marked as such. Before this
audit the faceplate was a knob grid with 0 `<svg>` and the FM/Timbre/Color jacks, attenuverters, Coarse, Fine and META
had no control at all.

**Result: 44 of 44 applicable controls exposed (50 rows, 6 not applicable with reason).**

Files: bridge `braids-wasm/src/braids_synth.c` (35 parameters, indices 25-34 new), config
`src/engine/braids/BraidsSynth.ts` (`BRAIDS_CONFIG_KEYS`, `BRAIDS_STEPPED_MAX`, `BRAIDS_MODEL_CODES`), editor
`src/components/instruments/controls/BraidsControls.tsx`, faceplate
`src/components/instruments/hardware/BraidsHardwareUI.tsx` (SVG, eurorack parts, 4-character display), MIDI
`routeBraidsKnob` (`parameterRouter.ts`, every key of `BRAIDS_CONFIG_KEYS`), NKS `BRAIDS_NKS_PARAMETERS`
(`synthParameterMaps.ts`, pages 3 and 4 new). Gate: `hardware/__tests__/modulePortGate.test.tsx` (Braids in
`MODULE_VIEW_SYNTHS`), behaviour: `openFirmwareHardwareUI.test.tsx` Braids case.

Jack sources follow the Elements pattern: 0 unpatched, 1 velocity, 2 LFO, 3 random per note. Attenuverter centre 0.5 = 0.

| # | Control | Upstream | Config key | Editor control | Faceplate control | MIDI route | Status |
|---|---------|----------|------------|----------------|-------------------|------------|--------|
| 1 | Fine pot | panel FINE (cv_scaler.cc absent; +-1 semitone from manual) | fine | Knob (Panel Pitch) | EurorackKnob | braids.fine | exposed |
| 2 | Coarse pot | panel COARSE (cv_scaler.cc absent; +-24 semitones chosen) | coarse | Knob (Panel Pitch) | EurorackKnob | braids.coarse | exposed |
| 3 | FM attenuverter | panel FM trimmer | fmAmount | Knob (Modulation) | EurorackKnob trimmer | braids.fmAmount | exposed |
| 4 | Timbre pot | MacroOscillator::set_parameters param 0 | timbre | Knob (Oscillator) | EurorackKnob | braids.timbre | exposed |
| 5 | Modulation (timbre) attenuverter | panel MODULATION trimmer | timbreAmount | Knob (Modulation) | EurorackKnob trimmer | braids.timbreAmount | exposed |
| 6 | Color pot | MacroOscillator::set_parameters param 1 | color | Knob (Oscillator) | EurorackKnob | braids.color | exposed |
| 7 | Encoder turn | ui.cc (absent): edits current page | per page | every page key below | EurorackKnob "Encoder (page)", stepped | per page key | exposed |
| 8 | Encoder click | ui.cc (absent): next page | none (UI state) | n/a, editor shows all pages at once | PushButton "Encoder Click" | n/a, UI navigation | exposed |
| 9 | 4-character display | ui.cc (absent) | none | model select shows full name | SVG display `braids-display`, model code or page value | n/a, output only | exposed |
| 10 | TRIG jack | braids.cc (absent) trigger | note gate | keyboard / pattern note | Jack "Trigger" (patched, click strikes C3) | note on/off | exposed |
| 11 | V/OCT jack | braids.cc (absent) pitch CV | note pitch | keyboard / pattern note | Jack "Volt per Octave" (patched) | note number, pitch bend | exposed |
| 12 | FM jack | fm CV into pitch | fmSource | CustomSelect "FM Source" | Jack "FM", click steps source | braids.fmSource | exposed |
| 13 | TIMBRE jack | timbre CV | timbreSource | CustomSelect "Timbre Source" | Jack "Timbre", click steps source | braids.timbreSource | exposed |
| 14 | COLOR jack | color CV | colorSource | CustomSelect "Color Source" | Jack "Color", click steps source | braids.colorSource | exposed |
| 15 | OUT jack | audio out | volume | Knob Volume | Jack "Output" | braids.volume | exposed |
| 16 | WAVE page (model) | settings.h:130 SETTING_OSCILLATOR_SHAPE | model | CustomSelect (50 models) | encoder page WAVE, display code | braids.model (NKS selector) | exposed |
| 17 | BITS page | settings.h:131 SETTING_RESOLUTION | bits | Knob | encoder page BITS | braids.bits | exposed |
| 18 | RATE page | settings.h:132 SETTING_SAMPLE_RATE | rate | Knob | encoder page RATE | braids.rate | exposed |
| 19 | TSRC page | settings.h:134 SETTING_TRIG_SOURCE | none | - | - | - | not applicable |
| 20 | TDLY page | settings.h:135 SETTING_TRIG_DELAY | trigDelay | Knob | encoder page TDLY | braids.trigDelay | exposed |
| 21 | META page | settings.h:136 SETTING_META_MODULATION | meta | Toggle "Meta Mode (FM Jack Selects Model)" | encoder page META | braids.meta (NKS boolean) | exposed |
| 22 | RANG page | settings.h:137 SETTING_PITCH_RANGE | pitchRange | Knob | encoder page RANG | braids.pitchRange | exposed |
| 23 | OCTV page | settings.h:138 SETTING_PITCH_OCTAVE | octave | Knob | encoder page OCTV | braids.octave | exposed |
| 24 | QNTZ page | settings.h:139 SETTING_QUANTIZER_SCALE | scale | Knob / select | encoder page QNTZ | braids.scale | exposed |
| 25 | FLAT page | settings.h:140 SETTING_VCO_FLATTEN | flatten | Knob | encoder page FLAT | braids.flatten | exposed |
| 26 | DRFT page | settings.h:141 SETTING_VCO_DRIFT | drift | Knob | encoder page DRFT | braids.drift | exposed |
| 27 | SIGN page | settings.h:142 SETTING_SIGNATURE | signature | Knob | encoder page SIGN | braids.signature | exposed |
| 28 | BRIG page | settings.h:143 SETTING_BRIGHTNESS | none | - | - | - | not applicable |
| 29 | ATTK page (internal AD) | settings.h:144 SETTING_AD_ATTACK | adAttack | Knob | encoder page ATTK | braids.adAttack | exposed |
| 30 | DECY page | settings.h:145 SETTING_AD_DECAY | adDecay | Knob | encoder page DECY | braids.adDecay | exposed |
| 31 | ADFM page | settings.h:146 SETTING_AD_FM | adFm | Knob | encoder page ADFM | braids.adFm | exposed |
| 32 | ADTI page | settings.h:133 SETTING_AD_TIMBRE | adTimbre | Knob | encoder page ADTI | braids.adTimbre | exposed |
| 33 | ADCO page | settings.h:147 SETTING_AD_COLOR | adColor | Knob | encoder page ADCO | braids.adColor | exposed |
| 34 | ADVC page | settings.h:148 SETTING_AD_VCA | adVca | Knob | encoder page ADVC | braids.adVca | exposed |
| 35 | ROOT page | settings.h:149 SETTING_QUANTIZER_ROOT | root | Knob / select | encoder page ROOT | braids.root | exposed |
| 36 | CAL page | settings.h:153 SETTING_CALIBRATION | none | - | - | - | not applicable |
| 37 | CV tester page | settings.h:154 SETTING_CV_TESTER | none | - | - | - | not applicable |
| 38 | MARQ page | settings.h:155 SETTING_MARQUEE | none | - | - | - | not applicable |
| 39 | Version page | settings.h:156 SETTING_VERSION | none | - | - | - | not applicable |
| 40 | FM jack attenuation by source | DEViLBOX source model | fmAmount x fmSource | as rows 3, 12 | as rows 3, 12 | as rows 3, 12 | exposed |
| 41 | Internal LFO rate (jack source 2) | DEViLBOX extra | lfoRate | Knob "LFO Rate" | EurorackKnob "Oscillator Rate" (side) | braids.lfoRate | exposed |
| 42 | Modulation depth (mod wheel) | DEViLBOX extra | modulationDepth | Knob "Modulation Depth" | EurorackKnob "Depth" (side) | braids.modulationDepth, CC 1 | exposed |
| 43 | Damping / Breath | DEViLBOX extra (model-specific) | damp | Knob | EurorackKnob (side) | braids.damp | exposed |
| 44 | Attack | DEViLBOX voice envelope | attack | Knob (Envelope) | EurorackKnob (side) | braids.attack | exposed |
| 45 | Decay | DEViLBOX voice envelope | decay | Knob (Envelope) | EurorackKnob (side) | braids.decay | exposed |
| 46 | Sustain | DEViLBOX voice envelope | sustain | Knob (Envelope) | EurorackKnob (side) | braids.sustain | exposed |
| 47 | Release | DEViLBOX voice envelope | release | Knob (Envelope) | EurorackKnob (side) | braids.release | exposed |
| 48 | Volume | DEViLBOX output level | volume | Knob | EurorackKnob (side) | braids.volume | exposed |
| 49 | Velocity as jack source (1) | DEViLBOX source model | *Source = 1 | CustomSelect option | jack click step | braids.*Source | exposed |
| 50 | Random per note as jack source (3) | DEViLBOX source model | *Source = 3 | CustomSelect option | jack click step | braids.*Source | exposed |

## Not applicable

| Row | Reason |
|-----|--------|
| TSRC (trigger source: external / auto) | Every MIDI or pattern note is the trigger; there is no free-running unpatched mode to choose. |
| BRIG (display brightness) | Display brightness of the LED module only; no sound effect. |
| CAL (V/OCT calibration) | No analogue V/OCT input to calibrate; pitch comes from note numbers. |
| CV tester | Hardware diagnostic for the CV ADC; no ADC here. |
| MARQ (marquee text) | Scrolling display text only; no sound effect. |
| Version page | Firmware version readout only. |

## Not verified

- Coarse +-24 semitones, Fine +-1 semitone and FM +-12 semitones are chosen values: `cv_scaler.cc` and `ui.cc` are absent.
- No browser or audio run: sound of the new parameters, META model offset, jack sources.
- Trigger-jack click: release is scheduled 300 ms after attack without awaiting it; a fast double click may overlap.
- Faceplate positions follow the panel from memory, not measured from a panel drawing.
