---
date: 2026-12-25
topic: ZynAddSubFX panel after the program's own interface, and own presets
ledger: ZYN-REAL-INTERFACE, ZYN-MORE-PRESETS
status: built, waits for type-check, commit and the owner's eye and ear
---

# ZynAddSubFX: the real interface, control audit

## What the owner's picture shows

`~/Pictures/claude-inbox/CleanShot 2026-12-25 at 19.40.33.png` is **Zyn-Fusion** (the newer interface: dark plates, teal
headings, blue dial arcs), not the grey FLTK interface of the `.fl` files in the reference folder. The reference folder
(`/Users/spot/Code/Reference/Reference Code/zynaddsubfx-master/src/UI/*.fl`) holds only the FLTK one. Decision: the panel
follows the picture (layout and colours of Zyn-Fusion); the `.fl` files are the source for which controls exist.
Colours read off the picture: background #232527, plates #2e3133, graph #1b1d1f, headings #6fd6c0, dial arc #4fb8e8 on
#1c4a7a, buttons #3b3e41, chosen #3498a8, print #d8d8d8.

## What was built

- `src/components/instruments/hardware/ZynAddSubFXHardware.tsx`: one drawn SVG panel (960 x 540, shrinks to 873 px, then
  scrolls). Left side: GLOBAL, EFFECTS, ADD, SUB, PAD with a power button on the three engines (as in the picture).
  Each section: one big graph, a column of choices beside it, three groups of dials with a teal heading. A readout at the
  top names the control last touched and its value.
- Registered in `DEDICATED_UI_MAP` (`HardwareUIWrapper.tsx`, import + one row). The editor view (layout
  `src/constants/synthLayouts/zynaddsubfx.ts`) is untouched; both write the same `instrument.zynaddsubfx` keys through
  `ConfigHardwareUI.onParamChange`. No second parameter mapping: the panel's table holds config keys only.
- Graphs (laws from the upstream source, not drawn by eye):
  - ADD: the voice's base function (`zynOscillatorPoints`, OscilGen) and its harmonics 1 to 32 (Fourier sum of that cycle).
  - SUB: the six harmonic bands at middle C; height = magnitude, width = `SUBnoteParameters::convertBandwidth`.
  - PAD: bandwidth of harmonics 1 to 12 at middle C; `PADnoteParameters::setPbandwidth` and `Pbwscale_translate`.
    The profile's own width correction (`bwadjust`) is not modelled; the caption says so in the source comment.
  - GLOBAL: amplitude envelope, filter envelope, filter response: the editor's own models (`zynCurves`).

## Engine parameters: 63 of 63 on the panel

The engine reads 63 of the 70 config keys (worklet `PARAM_MAP`, the rows that are not `null`). Test
`hardware/__tests__/zynPanelReachesEngine.test.tsx` reads that table from the worklet file and fails when the panel's key
list differs from it in either direction.

| Section | Keys | Control |
|---|---|---|
| ADD | addEnable | power button |
| ADD general | addVolume, addPanning, addOctave, addDetune | 4 dials |
| ADD voice 1 to 4 (tabs) | addVoiceNVolume, addVoiceNDetune, addVoiceNOctave (2 to 4) | 11 dials |
| ADD voice base function | addVoiceNWave | 16 buttons per voice |
| SUB | subEnable | power button |
| SUB general | subVolume, subPanning, subOctave, subDetune | 4 dials |
| SUB bandwidth | subBandwidth, subBandwidthScale, subNumHarmonics (filter stages 1 to 5) | 3 dials |
| SUB magnitude type | subMagType | 5 buttons (Linear, -40, -60, -80, -100 dB as in SUBnoteUI.fl) |
| SUB harmonics | subHarmonic1..6 | 6 dials |
| PAD | padEnable | power button |
| PAD general | padVolume, padPanning, padOctave, padDetune | 4 dials |
| PAD harmonic structure | padBandwidth, padBandwidthScale (8 named steps) | 2 dials |
| PAD quality | padQuality | 4 buttons |
| GLOBAL filter | filterCutoff, filterResonance, filterEnvAmount, filterKeyTrack, filterVelocity | 5 dials |
| GLOBAL filter type | filterType | 6 buttons |
| GLOBAL filter envelope | filterAttack, filterDecay, filterSustain, filterRelease | 4 dials |
| GLOBAL amplitude envelope | ampAttack, ampDecay, ampSustain, ampRelease | 4 dials |
| EFFECTS reverb | reverbWet (mix), reverbSize (preset 1 of 8, named) | 2 dials |
| EFFECTS slot 1 | chorusWet (type, 9 buttons), chorusRate (preset 1 of 8) | buttons + dial |
| EFFECTS slot 3 | distortionWet (type, 9 buttons), distortionDrive (preset 1 of 8) | buttons + dial |

## Config keys with no engine parameter: not drawn (7)

| Key | Why | What the engine needs |
|---|---|---|
| padProfileWidth, padProfileStretch | `null` in PARAM_MAP | bridge rows for `PADnoteParameters::Php.base.par1` and `Php.width`, then a rebuild of the PAD sample |
| reverbDamp | part of the reverb preset | a bridge row for Reverb parameter 9 (damping) |
| chorusDepth | part of the slot preset | a bridge row per effect parameter (`EffectMgr::seteffectpar`) |
| distortionType | same | same |
| eqLow, eqHigh | no EQ band parameters in the bridge | bridge rows for EQ band gain |

The editor view still shows some of these keys; they do nothing there either. Not changed here (out of scope).

## Controls of the original that are not drawn (no engine parameter)

Counted as widgets per window of the FLTK source (`grep` of widget lines): ADnoteUI 151, SUBnoteUI 50, PADnoteUI 72,
OscilGenUI 66, EnvelopeUI 67, LFOUI 14, FilterUI 43, ResonanceUI 23, PartUI 123, EffUI 190. Our engine exposes 63
parameters, so most of the original is missing from the ENGINE, not from the panel. Per group, with what the bridge
(`zynaddsubfx-wasm/zasfx_bridge.cpp`) needs before a control can be drawn:

| Original control group | In the picture | Engine needs |
|---|---|---|
| LFO (frequency, depth, start, delay, stretch, randomness, shape, sync) for amplitude, frequency, filter | LFO group | bridge rows for `LFOParams` of each of the three LFOs per engine |
| Free-mode envelope (points, add, delete, sustain point, forced release, linear/log) | big graph and its buttons | bridge rows for `EnvelopeParams::Penvdt/Penvval/Penvpoints/Penvsustain/Pfreemode` |
| Frequency envelope (per engine and per voice) | FREQUENCY tab | bridge rows for the frequency `EnvelopeParams` |
| Envelope stretch, attack value, decay value, release value | ENVELOPE group | bridge rows; today only A/D/S/R times of the global amplitude and filter envelopes exist |
| Per-engine amplitude and filter envelopes (ADD global, each ADD voice, SUB, PAD) | AMPLITUDE / FILTER tabs per engine | today one envelope pair is written to all engines; separate rows per engine |
| Velocity sensing, punch (strength, time, stretch, velocity), stereo, random grouping | GENERAL group | bridge rows for `PPunch*`, `PAmpVelocityScaleFunction`, `Pstereo`, `Hrandgrouping` |
| ADD voices 5 to 8, voice enable, voice delay, phase, noise type, unison (size, spread, vibrato, phase randomness, invert) | voice grid 1 to 8, VOICE tab | bridge rows per voice; today 4 voices with wave, volume, detune, octave |
| Modulation oscillator (ring, phase, frequency, pulse width modulation; modulator volume, detune, envelope) | MOD-OSC and MODULATION tabs | bridge rows for `PFMEnabled`, `PFMVolume`, `PFMDetune` and the modulator `OscilGen` |
| Oscillator editor (harmonic sliders and phases, base function parameter, wave shaping, filter, modulation, spectrum adjust, adaptive harmonics, harmonic shift) | OSC tab | bridge rows for `OscilGen` (`Phmag[]`, `Phphase[]`, `Pbasefuncpar`, `Pwaveshaping*`, `Pfilter*`, `Pmod*`, `Psa*`, `Padaptive*`) |
| Voice list | VOICE LIST tab | the per-voice rows above |
| Resonance (256-point curve, enable, octaves, centre frequency) | RESONANCE tab | bridge rows for `Resonance::Prespoints[]`, `Penabled`, `PmaxdB`, `Pcenterfreq`, `Poctavesfreq` |
| SUB harmonics 7 to 64, harmonic bandwidth sliders, overtone position type and parameters, start type, band-width envelope | SUB section | bridge rows for `Phmag[6..63]`, `Phrelbw[]`, `POvertoneSpread`, `Pstart`, band-width envelope |
| PAD harmonic profile (base type, width, frequency multiplier, stretch, modulator, amplitude multiplier), overtone positions, sample size, octaves, samples per octave, apply | PAD section | bridge rows for `Php.*`, `Phrpos.*`, `Pquality.*`; padQuality covers sample size only |
| Formant filter, filter category (analog, formant, state variable, Moog, comb), filter stages, gain | FILTER group | bridge rows for `FilterParams::Pcategory`, `Pstages`, `Pgain`, formant tables; filter types 6 to 8 (Peak, Low Shelf, High Shelf) need gain to be of use, the editor offers 0 to 5 and so does the panel |
| Each effect's own dials (EffUI: 190 widgets for reverb, echo, chorus, phaser, alienwah, distortion, EQ, dynamic filter), effect slot 2 as a free slot, system effect sends, effect routing | EFFECTS | `EffectMgr::seteffectpar` rows per slot; today type + preset for slots 1 and 3, mix + preset for the reverb |
| Top bar: master volume, key shift, fine detune, NRPN, file menu, MIDI learn, panic, record | top bar | the instrument's own volume, the tracker's transpose and the app's file menu and MIDI assign already do these jobs for one instrument; not applicable |
| 16 part strip, mixer, kits (16 kit items, kit mode, key and velocity range per item), part settings (portamento, polyphony mode, key limit, velocity sense and offset, controllers), bank browser | left strip | not applicable to one instrument of one part: a DEViLBOX instrument is one part with one kit item; the preset dropdown replaces the browser |
| Virtual keyboard | bottom strip | not applicable: the tracker has its own keyboard and test keys |

## Differences found on the way (not changed)

- SUB band width in the graph: checked against `SUBnoteParameters::convertBandwidth` (lines 260 to 271), same law, relative band width at its default.
- The editor layout names SUB magnitude types `Linear, dB, -40dB, -60dB`; the source (`SUBnoteUI.fl`) has
  `Linear, -40dB, -60dB, -80dB, -100dB`. The panel uses the source's five.
- `PARAMETER_ROUTES` has no `zyn.*` rows (only `zyn.eqLow` / `zyn.eqHigh` as stored routes, two keys the engine ignores).
  The dials carry `paramKey="zyn.<key>"` (the ids of `ZYNADDSUBFX_NKS_PARAMETERS`), so they follow a route the moment
  rows exist. MIDI CC routes for ZynAddSubFX are therefore missing in both the editor and the panel. Fix: one row in
  `storedKnobRoutes.ts` (`rows('zyn', 'zynaddsubfx', ...)` with each key's range). Not done here: it touches the shared
  route tests and was outside the brief.
- Effect slot names: the bridge calls them EFX1 and EFX3 and has a separate reverb. Whether the reverb is slot 2 was not
  read from the bridge; the panel says "EFFECT SLOT 1", "REVERB", "EFFECT SLOT 3".

## Presets

The reference source holds no `.xiz` instruments, so the 24 new sounds are our own, as flat configs in
`ZYNADDSUBFX_PRESETS` (`src/engine/zynaddsubfx/ZynAddSubFXSynth.ts`), which already feeds the normal preset dropdown
(`ZYNADDSUBFX_FACTORY_PRESETS`). Each has a level trim in dB applied to the three engine volumes together.
Level table: see the section "Preset levels" below (from `src/engine/__tests__/zynPresetLevels.test.ts`).

Names: three first choices (Choir, Saw Lead, Wind) were already names of file presets, so ours are Vowel Choir,
Bright Saw Lead and Storm Wind.

## Preset levels

`src/engine/__tests__/zynPresetLevels.test.ts`, offline render at 44100 Hz, velocity 0.8, loudest 100 ms per note,
synth level offset (-8 dB) included. Run 3 of 2026-12-25 (dB at C-2 C-3 C-4 C-5 C-6, peak):

| Sound | C-2 | C-3 | C-4 | C-5 | C-6 | peak |
|---|---|---|---|---|---|---|
| Warm Pad | -15.8 | -15.3 | -14.7 | -12.9 | -13.0 | 0.47 |
| Glass Pad | -14.8 | -15.0 | -14.8 | -15.0 | -14.8 | 0.36 |
| Wide Strings | -23.2 | -14.5 | -14.7 | -14.8 | -17.7 | 0.34 |
| Slow Strings | -16.3 | -16.2 | -14.9 | -14.1 | -15.5 | 0.48 |
| Vowel Choir | -16.3 | -15.5 | -14.6 | -12.5 | -13.8 | 0.50 |
| Dark Choir | -17.5 | -17.5 | -14.9 | -13.8 | -15.1 | 0.43 |
| Glass Bell | -14.2 | -14.1 | -14.9 | -15.9 | -17.7 | 0.38 |
| Tubular Bell | -14.8 | -13.4 | -15.1 | -15.8 | -16.9 | 0.56 |
| Sub Bass | -13.7 | -14.1 | -14.7 | -16.6 | -20.5 | 0.31 |
| Saw Bass | -13.8 | -14.2 | -14.7 | -15.4 | -16.0 | 0.41 |
| Hollow Bass | -20.9 | -17.1 | -14.7 | -13.8 | -14.7 | 0.46 |
| Bright Saw Lead | -12.4 | -13.0 | -14.7 | -14.9 | -16.6 | 0.45 |
| Square Lead | -12.9 | -14.1 | -14.6 | -15.1 | -15.6 | 0.32 |
| Chirp Lead | -14.0 | -14.3 | -14.7 | -15.7 | -17.5 | 0.41 |
| Drawbar Organ | -14.6 | -14.7 | -14.7 | -14.7 | -14.8 | 0.29 |
| Reed Organ | -20.7 | -14.4 | -14.7 | -15.4 | -18.3 | 0.22 |
| Saw Pluck | -11.4 | -12.7 | -14.7 | -17.6 | -21.7 | 0.53 |
| Harp Pluck | -13.5 | -14.0 | -14.7 | -16.4 | -18.9 | 0.31 |
| Blown Pluck | -15.4 | -16.8 | -14.8 | -17.5 | -17.2 | 0.51 |
| Deep Drone | -13.8 | -14.2 | -14.6 | -13.5 | -13.2 | 0.58 |
| Shimmer Drone | -13.1 | -14.8 | -14.9 | -17.5 | -15.8 | 0.56 |
| Storm Wind | -14.1 | -14.8 | -14.8 | -15.1 | -15.4 | 0.79 |
| Alien Sweep | -14.5 | -12.8 | -14.7 | -16.6 | -16.5 | 0.63 |
| Metal Hit | -14.5 | -14.5 | -14.6 | -15.2 | -17.3 | 1.04 |

Run 3 failed on one line only: Metal Hit peak 1.04. Its trim went from 4 to 2.5 dB. Run 4 passed (exit 0): Metal Hit
-15.9 -16.0 -16.2 -17.2 -20.3, peak 0.85; the other rows unchanged; spread at C-4 1.6 dB.

## Render proof

Headless Chrome with its own temporary profile, muted, on a static page written by the panel test
(`ZYN_PANEL_HTML=<file>`). Compared with the owner's picture: same structure (logo and readout on top, part strip with
power buttons on the left, tabs, large graph with a button column, three headed groups of dials). Repaired after the
first render: a caption without a separator (PAD graph), dial arcs too thin. Picture:
`/Users/spot/Desktop/DEViLBOX ZynAddSubFX/zynaddsubfx-panel-five-sections.png`.
The "Saw" base function draws as a symmetric ramp: that is the editor's own model (`zynOscillatorPoints`), and upstream
`basefunc_saw` with its parameter at the centre is that shape.

## Detail round 2

Owner verdict on round 1: "it lacks all details from the ref image". Reference:
`/Users/spot/Pictures/claude-inbox/CleanShot 2026-12-25 at 19.40.33.png`
(Zyn-Fusion window 1434 x 798 inside a 1486 x 832 picture). The panel was
rebuilt on the same plan at 0.837 of the reference: 1200 x 668, so that 11 to
13 px print stays readable. Colours were sampled from the reference picture.

Status words: HAS = drawn and working, DIFFERS = drawn in another form (reason
given), LACKS = not drawn (reason given; nothing is drawn that does not work).

| Reference detail | Status | Note |
|---|---|---|
| Window frame, dark grey #383839, black edges | HAS | same colour, 1 px dark edge |
| Logo: two-tone Z mark + ZYN | HAS | drawn by us, no bitmap |
| Top readout: name in blue, rule, value line | HAS | names the dial last turned and its value |
| FILE / MIDI / LEARN menus, stop / pause / play | LACKS | no file, MIDI learn or transport in the engine bridge; the app has its own |
| FINE / NRPN / VOLUME / KEY SHIFT bars | LACKS | master parameters are not in the worklet PARAM_MAP |
| Level meter and panic triangle | LACKS | no meter tap or panic call in the bridge; the app header has its own meter |
| Top right status fields | DIFFERS | shows engine state lamps (ADD / SUB / PAD on or off) and the filter type, all real values |
| Side bar plate with stacked buttons | HAS | GLOBAL, EFFECTS, ADD, SUB, PAD, same plate gradient and lit teal |
| Power switch beside ADD / SUB / PAD | HAS | wired to addEnable, subEnable, padEnable |
| Voice grid under ADD | DIFFERS | 4 cells (the bridge serves 4 voices), not 8 |
| PART SETTINGS, part grid 1 to 16, kit grid 1 to 16 | LACKS | the bridge runs one part, no kits |
| BROWSER / MIXER / KITS / MIDI LEARN buttons | LACKS | views of the original with no data in the bridge; presets live in the app's own preset list |
| Side bar density | DIFFERS | ours adds ENGINE LEVELS bars (real add / sub / pad volume); the rest of the column stays empty because the rows above have no engine data |
| Tab row with lit tab and bright underline | HAS | one lit heading tab per section |
| VOICE / OSC / MOD-OSC / MODULATION / VOICE LIST / RESONANCE tabs | LACKS | modulator oscillator, voice list and resonance have no engine parameters; voice and oscillator values are on the ADD section |
| Power, minus, VCE n, plus stepper | DIFFERS | the voice grid in the side bar is the one voice selector (no second entry point) |
| Copy / paste C and P buttons | LACKS | no clipboard in the bridge |
| Graph area: near-black field, grid, filled area, 2.5 px blue line | HAS | same colours (#212121, fill #1a2930, line #39c5ec) |
| Envelope points as small squares, sustain rule | HAS | drawn from attack, decay, sustain, release |
| Free-form envelope: FREE / ADD / DELETE, sustain point stepper | LACKS | EnvelopeParams free mode is not in the bridge; the envelope is the four-stage one |
| Time readout under the graph controls | DIFFERS | times are in the graph caption (attack, decay, sustain, release in real units) |
| Right column of large plates | HAS | used for real choices: filter type, SUB magnitude type, PAD quality; read-only value fields on ADD and EFFECTS |
| Three module boxes with title bars | HAS | same position, title bar colour and blue title print |
| Knob: flat grey face, white pointer, thick blue value arc on dark blue track | HAS | new `flat` variant of the shared knob; bipolar dials fill from the top |
| Knob legend under the dial | DIFFERS | full English words (ATTACK, not A.DT), house rule |
| GENERAL: VOL, PAN | HAS | VOLUME, PANNING, plus OCTAVE and DETUNE which the engine serves |
| GENERAL: SCALE, STRETCH, STRENGTH, TIME, STEREO, RND GRP | LACKS | punch and velocity-scale parameters are not in PARAM_MAP |
| ENVELOPE: A.DT, D.DT, S.VAL, R.DT | HAS | ATTACK, DECAY, SUSTAIN, RELEASE for amplitude and for filter |
| ENVELOPE: STRETCH, FRCR, LIN/LOG | LACKS | not in PARAM_MAP |
| LFO module (FREQ, DEPTH, START, STR, DELAY, A.R., F.R., shape, SYNC) | LACKS | no LFO parameter in PARAM_MAP at all; about 9 bridge rows per LFO would serve it |
| Bottom graph tabs AMPLITUDE / FREQUENCY / FILTER | DIFFERS | AMPLITUDE, FILTER ENVELOPE, FILTER RESPONSE; no frequency envelope in the bridge |
| Harmonic bars (OSC view) | HAS | ADD: waveform + 32 harmonic bars of the voice's base function; SUB and PAD: harmonic bands, all from real values |
| Keyboard strip with light keys | HAS | 57 white keys C0 to C8 plus black keys; plays through the app's normal note path |
| Pitch wheel left of the keys | LACKS | no pitch bend route in the bridge |
| VELOCITY dial | HAS | sets the velocity of the drawn keys |
| OCTAVE dial | HAS | shifts the drawn keys by one octave either way |
| VRND dial, QWERTY dropdown, C.VAL dial, MIDI CC dropdown | LACKS | velocity random and controller send are not in the bridge; computer keys are the app's own |
| Print: condensed bold capitals | DIFFERS | panel print is the UI font at 11 to 13 px, normal weight (project panel rule) |
| Spacing and proportions | HAS | same boxes at 0.837 scale: graph 904 x 261, modules 354 wide, keyboard strip at the bottom |
| PAD harmonic profile | DIFFERS | module area drawn with a note; profile width and stretch are config keys the engine ignores (2 bridge rows would serve them) |

Counts: 40 rows; 19 HAS, 9 DIFFERS, 12 LACKS. Every LACKS row is a control with
no engine parameter. Nothing dead is drawn.

Small bridge changes that would serve whole groups (not started, no wasm build):
- LFO module: about 9 rows per LFO (amplitude, frequency, filter) in the bridge and PARAM_MAP.
- Envelope STRETCH / forced release / linear: 3 rows per envelope.
- GENERAL punch (STRENGTH, TIME, STRETCH) and velocity SCALE, STEREO, RND GRP: 6 rows.
- Voices 5 to 8: 16 rows (wave, volume, detune, enable per voice).
- Master VOLUME / KEY SHIFT / FINE: 3 rows.
- PAD profile width and stretch: 2 rows.

Other changes in this round:
- `eurorack/EurorackKnob.tsx`: new `variant="flat"` (grey face, dark collar). The `cap` and `trimmer` looks are unchanged.
- New test `__tests__/zynPanelKeyboard.test.tsx`: a drawn key sends note on and note off with the dial's velocity; the octave dial moves the keys.
- The note code in the panel is a third copy of the D50 / Braids pattern; no shared helper exists yet.

Picture method this round: no browser. The test's `ZYN_PANEL_HTML` page is
rasterised per section with `sharp` (librsvg). Print therefore uses the system
fallback font, not Inter as in the app. Three renders compared against the reference crop, with repairs after the
first two (dial size, arc width, print size, module row spacing, key range). Pictures:
`/Users/spot/Desktop/DEViLBOX ZynAddSubFX/Zyn panel round 2 - ours beside the real one.png`
and `/Users/spot/Desktop/DEViLBOX ZynAddSubFX/Zyn panel round 2 - all sections.png`.
