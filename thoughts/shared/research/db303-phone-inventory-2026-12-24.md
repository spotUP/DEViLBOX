# DB303 panel: control inventory for the phone panel, 2026-12-24

Ledger row MOBILE-BUILD-C. Counted from the JSX of `src/components/instruments/controls/JC303StyledKnobPanel.tsx`
(every `<Knob>`, `<Toggle>`, `<CustomSelect>` and option-button group, read line by line), then compared with
`DB303_CONTROLS` in `src/components/mobile-mock/mockInventories.ts`.

## Count

- Desktop panel: 76 call sites, 75 controls on a DB303 (Waveform is a knob, or a Saw / Pulse toggle on hosts that pass
  `waveformSwitch`; never both).
- Mock list `DB303_CONTROLS`: 75 rows, but not the same 75: it counts both Waveform variants (one too many for a
  DB303) and has no row for the Slide curve buttons LIN / EXP (one missing). It also draws Overdrive Model as a select;
  the real control is a 2-step knob.
- Not controls, not counted: the tab buttons, the quick-tip arrows, the scope, host header actions.
- Phone panel `DB303PhonePanel.tsx`: 75 of 75, proved by `__tests__/db303PhonePanelHasEveryControl.test.tsx`
  (same parameters, knob count, switch names, option buttons and writes as the desktop panel on each of the 5 tabs).

## Rows

| # | Section | Desktop label | Phone label | Kind | Writes | Note |
|---|---------|---------------|-------------|------|--------|------|
| 1 | header | ENGINE | Engine | select | `engineType` | hidden when the host passes a title (SID 303, ProTrekkr) |
| 2 | header | PRESET | Preset | select | `preset load` | never disabled |
| 3 | classic | Tone | Tone | knob | `tuning` |  |
| 4 | classic | Cutoff | Cutoff | knob | `filter.cutoff` |  |
| 5 | classic | Wide (under Cutoff) | Wide Cutoff | toggle | `devilFish.extendedCutoff` |  |
| 6 | classic | Reso | Resonance | knob | `filter.resonance` |  |
| 7 | classic | EnvMod | Envelope Modulation | knob | `filterEnvelope.envMod` |  |
| 8 | classic | Wide (under EnvMod) | Wide Envelope Modulation | toggle | `devilFish.extendedEnvMod` |  |
| 9 | classic | Decay | Decay | knob | `filterEnvelope.decay (+ devilFish.normalDecay)` |  |
| 10 | classic | Accent | Accent | knob | `accent.amount` |  |
| 11 | classic | Level | Level | knob | `volume` |  |
| 12 | osc | Waveform | Waveform | knob | `oscillator.waveformBlend` | DB303; hosts with waveformSwitch get the Saw / Pulse toggle instead (second call site, same parameter) |
| 13 | osc | Pulse W | Pulse Width | knob | `oscillator.pulseWidth` |  |
| 14 | osc | P->PW | Pitch to Pulse Width | knob | `oscillator.pitchToPw` |  |
| 15 | osc | Sub Osc | Sub Oscillator | knob | `oscillator.subOscGain` |  |
| 16 | osc | Sub Wave | Sub Wave | knob | `oscillator.subOscBlend` |  |
| 17 | mojo | Bass | Bass | knob | `devilFish.passbandCompensation` |  |
| 18 | mojo | Rez | Rez | knob | `devilFish.resTracking` |  |
| 19 | mojo | Satur | Saturation | knob | `devilFish.filterInputDrive` |  |
| 20 | mojo | Bite | Bite | knob | `devilFish.diodeCharacter` |  |
| 21 | mojo | Tension | Tension | knob | `devilFish.duffingAmount` | -1..1 |
| 22 | mojo | LP/BP | Low Pass / Band Pass | knob | `devilFish.lpBpMix` |  |
| 23 | mojo | StgNL | Stage Nonlinearity | knob | `devilFish.stageNLAmount` |  |
| 24 | mojo | FILTER | Filter | select | `devilFish.filterSelect` |  |
| 25 | mojo | KORG | Korg Filter On | toggle | `devilFish.korgEnabled` |  |
| 26 | mojo | Bite | Korg Bite | knob | `devilFish.korgBite` | desktop shows it only while Korg is on; phone always |
| 27 | mojo | Clip | Korg Clip | knob | `devilFish.korgClip` | desktop shows it only while Korg is on; phone always |
| 28 | mojo | Xmod | Korg Cross Modulation | knob | `devilFish.korgCrossmod` | desktop shows it only while Korg is on; phone always |
| 29 | mojo | Q-Sag | Korg Q-Sag | knob | `devilFish.korgQSag` | desktop shows it only while Korg is on; phone always |
| 30 | mojo | Sharp | Korg Sharp | knob | `devilFish.korgSharpness` | desktop shows it only while Korg is on; phone always |
| 31 | mojo | Stiff | Korg Stiff | knob | `devilFish.korgStiffness` | desktop shows it only while Korg is on; phone always |
| 32 | mojo | Warm | Korg Warm | knob | `devilFish.korgWarmth` | desktop shows it only while Korg is on; phone always |
| 33 | mojo | FiltFM | Korg Filter FM | knob | `devilFish.korgFilterFm` | desktop shows it only while Korg is on; phone always |
| 34 | lfo | ON | LFO On | toggle | `lfo.enabled` |  |
| 35 | lfo | WAVE (6 buttons) | Wave | buttons | `lfo.waveform` |  |
| 36 | lfo | Rate | Rate | knob | `lfo.rate` |  |
| 37 | lfo | Contour | Contour | knob | `lfo.contour` | -1..1 |
| 38 | lfo | PWM Mod | Pulse Width Modulation | knob | `lfo.pwmDepth` |  |
| 39 | lfo | Pitch | Pitch | knob | `lfo.pitchDepth` |  |
| 40 | lfo | Filter | Filter | knob | `lfo.filterDepth` |  |
| 41 | lfo | Tension | Tension | knob | `lfo.stiffDepth` |  |
| 42 | devilfish | DF | Devil Fish On | toggle | `devilFish.enabled` |  |
| 43 | devilfish | Filt FM | Filter FM | knob | `devilFish.filterFmDepth` |  |
| 44 | devilfish | Filt Trk | Filter Tracking | knob | `devilFish.filterTracking` |  |
| 45 | devilfish | Slide | Slide | knob | `slide.time` |  |
| 46 | devilfish | SLIDE LIN / EXP | Slide Curve | buttons | `slide.mode` | NOT in DB303_CONTROLS (mock list) |
| 47 | devilfish | S.Atk | Soft Attack | knob | `devilFish.softAttack` |  |
| 48 | devilfish | Acc Atk | Accent Attack | knob | `devilFish.accentAttack` |  |
| 49 | devilfish | N.Dec | Normal Decay | knob | `devilFish.normalDecay` |  |
| 50 | devilfish | Acc Dec | Accent Decay | knob | `devilFish.accentDecay` |  |
| 51 | devilfish | Acc Soft | Accent Soft Attack | knob | `devilFish.accentSoftAttack` |  |
| 52 | devilfish | VEG Dec | Volume Envelope Decay | knob | `devilFish.vegDecay` |  |
| 53 | devilfish | VEG Sus | Volume Envelope Sustain | knob | `devilFish.vegSustain` |  |
| 54 | devilfish | Ensem | Ensemble | knob | `devilFish.ensembleAmount` |  |
| 55 | devilfish | Acc Sweep | Accent Sweep | toggle | `devilFish.accentSweepEnabled` |  |
| 56 | devilfish | Hi Reso | High Resonance | toggle | `devilFish.highResonance` |  |
| 57 | devilfish | Tempo Rel | Tempo Relative | toggle | `tempoRelative` |  |
| 58 | devilfish | Speed | Speed | select | `devilFish.sweepSpeed` |  |
| 59 | devilfish | Muffler | Muffler | select | `devilFish.muffler` |  |
| 60 | devilfish | OS | Oversampling | select | `devilFish.oversamplingOrder` |  |
| 61 | fx | DIMENSION Mode (5 buttons) | Dimension Mode | buttons | `chorus.mode / chorus.enabled` |  |
| 62 | fx | Mix | Dimension Mix | knob | `chorus.mix` |  |
| 63 | fx | PHASER On | Phaser On | toggle | `phaser.enabled` |  |
| 64 | fx | Rate | Phaser Rate | knob | `phaser.rate` | 0..100 |
| 65 | fx | Depth | Phaser Depth | knob | `phaser.depth` | 0..100 |
| 66 | fx | Feedback | Phaser Feedback | knob | `phaser.feedback` | 0..100 |
| 67 | fx | Mix | Phaser Mix | knob | `phaser.mix` | 0..100 |
| 68 | fx | Time | Delay Time | knob | `delay.time` | turning it switches the delay on |
| 69 | fx | Feedback | Delay Feedback | knob | `delay.feedback` | turning it switches the delay on |
| 70 | fx | Tone | Delay Tone | knob | `delay.tone` | turning it switches the delay on |
| 71 | fx | Mix | Delay Mix | knob | `delay.mix` | turning it switches the delay on |
| 72 | fx | Spread | Delay Spread | knob | `delay.stereo` | turning it switches the delay on |
| 73 | fx | Amount | Overdrive Amount | knob | `overdrive.amount` | 0..100 |
| 74 | fx | Dry/Wet | Overdrive Dry / Wet | knob | `overdrive.dryWet` | 0..100 |
| 75 | fx | Model | Overdrive Model | knob | `overdrive.modelIndex` | a 2-step knob on the desktop panel; the mock list draws a select |

Per section: header 2, classic 9, osc 5, mojo 17, lfo 8, devilfish 19, fx 15.

## Differences between phone and desktop, on purpose

- The eight Korg knobs are on the Mojo page at all times (desktop mounts them only while Korg Filter On is set).
- Labels are full English words.
- The four effect groups use the knob's own value readout instead of a separate number beside a small knob.
- Hosts that limit the panel (`enabledParams`: Aggressor 3o3, ProTrekkr, SID 303) get the same disabled controls as on the desktop panel; on a DB303 nothing is disabled.
