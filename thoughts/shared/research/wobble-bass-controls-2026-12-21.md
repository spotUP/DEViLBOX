---
date: 2026-12-21
topic: Wobble Bass, every control and preset measured before and after the repair
tags: [wobble-bass, synth, presets, instrument-editor, realtime-dispatch]
status: complete, owner listening test open
---

# Wobble Bass controls and presets

Measured by `src/__tests__/ci/wobbleBassAllControls.test.ts`: the product synth factory rendered offline through real
Web Audio. Set `WOBBLE_TABLE=<file>` to write the tables again. The "before" numbers were taken with the same file on
the old code (`thoughts/spot/wobble-bass-interrupted-2026-12-21/before.md` and `b2.md`). Nobody has listened to it yet.

## Causes

| Owner report | Cause | Change |
|---|---|---|
| Cutoff hits the roof at once | The knob was linear from 20 to 20000 Hz, and the LFO and envelope were added in Hz | Logarithmic knob; LFO and envelope move the cutoff in cents |
| Flat from 1 kHz up | The same Hz offsets left the filter wide open for most of each wobble | The filter closes again in every wobble, also at a high cutoff |
| Drive does nothing | The drive stage was built once, when the synth was created | The stage is swapped on an edit, with level compensation |
| Key Track does nothing | It was never written | Cents per semitone above C3 |
| Mode clicks go weak | Mode and list presets held envelope times in seconds and levels from 0 to 1; the synth reads milliseconds and percent | Presets rewritten in the right units |
| Other dead switches | Sub, FM, unison, distortion and formant nodes existed only if they were on at creation | One update routine serves creation and live edits |
| Bit crusher silent | Its render was silent (-120 dB) | Works at every drive |

The hard distortion used a Tone.js curve that differs from the one its level compensation was computed for. Both now
use the same fold function.

## Controls

Distance is the time-averaged third-octave difference in dB between the two settings: "created" is a new synth with
the value, "held" is the edit on a sounding note. 0.0 is no change. Level is K-weighted loudness on a new synth.
Some rows use a base patch that lets the control show (see the test file).

| Control | Before, created / held | After, created / held | Level before | Level after |
|---|---|---|---|---|
| osc1.type sawtooth to square | 2.7 / 2.7 | 3.0 / 3.0 | -15.1 to -13.9 | -12.4 to -11.0 |
| osc1.type sawtooth to sine | 5.5 / 5.5 | 6.9 / 6.9 | -15.1 to -16.0 | -12.4 to -13.8 |
| osc1.octave -1 to 1 | 7.0 / 4.1 | 5.8 / 6.7 | -14.9 to -13.0 | -11.8 to -10.1 |
| osc1.detune 0 to 100 | 2.2 / 2.2 | 2.7 / 2.8 | -14.9 to -14.8 | -11.8 to -11.7 |
| osc1.level 0 to 100 | 1.9 / 1.9 | 17.7 / 17.7 | -16.1 to -14.7 | -17.1 to -11.7 |
| osc2.type sawtooth to triangle | 2.7 / 2.7 | 2.8 / 2.8 | -15.1 to -16.1 | -12.4 to -13.4 |
| osc2.octave -1 to 1 | 3.8 / 3.8 | 4.1 / 4.1 | -14.9 to -13.5 | -11.8 to -10.2 |
| osc2.detune 0 to 100 | 2.9 / 3.1 | 2.9 / 2.8 | -14.5 to -14.8 | -11.6 to -11.8 |
| osc2.level 0 to 100 | 2.0 / 2.0 | 5.9 / 5.9 | -16.0 to -14.9 | -18.0 to -12.3 |
| sub.enabled false to true | 2.7 / 0.0 | 2.7 / 3.4 | -14.3 to -14.9 | -11.0 to -11.8 |
| sub.enabled true to false | 2.7 / 0.0 | 2.7 / 2.7 | -14.9 to -14.3 | -11.8 to -11.0 |
| sub.octave -2 to -1 | 3.1 / 3.6 | 3.4 / 3.6 | -14.9 to -14.0 | -11.8 to -10.9 |
| sub.level 0 to 100 | 2.8 / 2.8 | 4.2 / 4.2 | -14.5 to -15.8 | -11.0 to -12.8 |
| fm.enabled false to true | 1.2 / 0.0 | 1.9 / 2.3 | -14.9 to -14.7 | -11.8 to -11.2 |
| fm.enabled true to false | 1.2 / 0.0 | 1.9 / 1.9 | -14.7 to -14.9 | -11.2 to -11.8 |
| fm.amount 0 to 100 | 1.2 / 0.0 | 3.5 / 3.0 | -15.1 to -14.8 | -14.6 to -13.2 |
| fm.ratio 1 to 5 | 1.1 / 0.0 | 2.1 / 1.4 | -15.4 to -14.9 | -11.8 to -11.8 |
| fm.envelope 0 to 100 | 0.0 / 0.0 | 1.8 / 1.8 | -16.7 to -16.7 | -14.1 to -13.5 |
| unison.voices 1 to 2 | 0.4 / 0.0 | 16.4 / 15.7 | -15.2 to -14.9 | -11.9 to -11.9 |
| unison.voices 1 to 8 | 6.4 / 0.0 | 14.1 / 15.6 | -15.2 to -15.1 | -11.9 to -12.0 |
| unison.voices 8 to 16 | 4.4 / 0.0 | 2.0 / 3.7 | -15.1 to -15.2 | -12.0 to -12.2 |
| unison.voices 16 to 1 | 2.7 / 0.0 | 13.7 / 13.7 | -15.2 to -15.2 | -12.2 to -11.9 |
| unison.detune 0 to 100 | 7.1 / 0.0 | 5.3 / 5.4 | -14.6 to -15.0 | -11.2 to -11.8 |
| unison.stereoSpread 0 to 100 | 9.3 / 0.0 | 16.5 / 16.5 | -14.9 to -14.9 | -11.8 to -11.8 |
| filter.type lowpass to bandpass | 26.8 / 26.8 | 17.5 / 17.5 | -14.9 to -36.5 | -11.8 to -16.1 |
| filter.type lowpass to highpass | 23.0 / 23.0 | 21.9 / 21.9 | -14.9 to -20.9 | -11.8 to -13.8 |
| filter.type lowpass to notch | 2.8 / 2.8 | 6.0 / 6.0 | -14.9 to -15.2 | -11.8 to -12.8 |
| filter.cutoff 100 to 1000 | 9.1 / 9.1 | 13.3 / 13.3 | -13.9 to -14.9 | -11.8 to -11.9 |
| filter.cutoff 1000 to 8000 | 2.1 / 2.1 | 5.7 / 5.7 | -14.9 to -15.2 | -11.9 to -12.5 |
| filter.resonance 0 to 100 | 4.2 / 4.2 | 7.7 / 7.7 | -15.2 to -14.1 | -12.7 to -10.4 |
| filter.rolloff -12 to -24 | 1.2 / 1.2 | 2.0 / 2.0 | -15.1 to -14.9 | -12.4 to -11.8 |
| filter.rolloff -24 to -48 | 2.2 / 2.2 | 3.6 / 3.6 | -14.9 to -14.2 | -11.8 to -10.5 |
| filter.drive 0 to 100 | 5.3 / 0.0 | 3.3 / 3.3 | -13.7 to -18.7 | -12.2 to -11.2 |
| filter.keyTracking 0 to 100 | 0.0 / 0.0 | 3.2 / 3.2 | -13.2 to -13.2 | -9.9 to -10.2 |
| filterEnvelope.amount 0 to 100 | 5.3 / 5.3 | 3.8 / 3.8 | -14.5 to -15.0 | -11.5 to -11.9 |
| filterEnvelope.amount 0 to -100 | 0.0 / 0.0 | 4.8 / 4.8 | -14.5 to -14.5 | -11.5 to -11.5 |
| filterEnvelope.attack 0 to 1000 | 1.5 / 1.5 | 2.5 / 2.5 | -17.0 to -17.0 | -14.1 to -14.0 |
| filterEnvelope.decay 20 to 2000 | 1.4 / 1.4 | 2.6 / 2.6 | -17.0 to -17.0 | -14.1 to -14.0 |
| filterEnvelope.sustain 0 to 100 | 3.1 / 3.1 | 6.2 / 6.2 | -17.0 to -17.1 | -14.0 to -14.0 |
| filterEnvelope.release 10 to 2000 | 1.6 / 1.6 | 2.1 / 2.1 | -16.0 to -16.1 | -12.8 to -12.9 |
| wobbleLFO.enabled false to true | 3.4 / 3.4 | 5.5 / 5.5 | -14.8 to -14.9 | -12.1 to -11.8 |
| wobbleLFO.enabled true to false | 3.4 / 3.4 | 5.5 / 5.5 | -14.9 to -14.8 | -11.8 to -12.1 |
| wobbleLFO.sync 1/2 to 1/8 | 2.1 / 2.1 | 5.8 / 6.4 | -14.9 to -14.9 | -11.8 to -11.7 |
| wobbleLFO.rate 1 to 10 | 2.0 / 2.0 | 5.6 / 5.5 | -14.9 to -14.9 | -11.8 to -11.7 |
| wobbleLFO.shape sine to saw | 1.2 / 1.2 | 3.5 / 3.5 | -14.9 to -14.9 | -11.8 to -11.8 |
| wobbleLFO.shape sine to triangle | 0.5 / 0.5 | 1.5 / 1.5 | -14.9 to -14.9 | -11.8 to -11.8 |
| wobbleLFO.shape sine to square | 1.2 / 1.2 | 3.4 / 3.4 | -14.9 to -14.9 | -11.8 to -11.6 |
| wobbleLFO.shape square to sample_hold | 0.0 / 0.0 | 7.3 / 7.3 | -14.9 to -14.9 | -11.4 to -11.9 |
| wobbleLFO.amount 0 to 100 | 2.6 / 2.6 | 6.2 / 6.2 | -14.9 to -14.9 | -12.1 to -11.6 |
| wobbleLFO.pitchAmount 0 to 100 | 0.0 / 0.0 | 3.8 / 3.8 | -14.9 to -14.9 | -12.5 to -12.4 |
| wobbleLFO.fmAmount 0 to 100 | 0.0 / 0.0 | 1.3 / 1.4 | -14.9 to -14.9 | -14.4 to -14.3 |
| wobbleLFO.phase 0 to 180 | 2.9 / 2.9 | 8.8 / 8.8 | -14.9 to -14.9 | -11.8 to -11.7 |
| wobbleLFO.retrigger false to true | 0.0 / 0.0 | 7.6 / 7.6 | -17.0 to -17.0 | -14.1 to -14.0 |
| envelope.attack 0 to 1000 | 4.6 / 4.6 | 6.1 / 6.1 | -17.0 to -20.7 | -14.1 to -17.1 |
| envelope.decay 20 to 2000 | 3.4 / 3.4 | 4.0 / 4.0 | -22.1 to -18.7 | -18.1 to -15.4 |
| envelope.sustain 10 to 100 | 9.8 / 9.8 | 12.3 / 12.3 | -24.5 to -16.6 | -20.4 to -13.8 |
| envelope.release 10 to 2000 | 10.6 / 10.5 | 13.7 / 13.6 | -17.4 to -16.0 | -14.5 to -12.8 |
| distortion.enabled false to true | 3.9 / 0.0 | 6.2 / 6.2 | -11.9 to -14.9 | -11.0 to -11.8 |
| distortion.enabled true to false | 3.9 / 0.0 | 6.2 / 6.2 | -14.9 to -11.9 | -11.8 to -11.0 |
| distortion.type soft to hard | 10.9 / 0.0 | 10.9 / 10.9 | -14.9 to -12.2 | -11.8 to -12.9 |
| distortion.type soft to fuzz | 4.6 / 0.0 | 5.4 / 5.4 | -14.9 to -20.8 | -11.8 to -11.3 |
| distortion.type soft to bitcrush | 29.0 / 0.0 | 4.8 / 4.8 | -14.9 to -120.0 | -11.8 to -11.1 |
| distortion.drive 0 to 100 (soft) | 6.0 / 0.0 | 8.2 / 8.2 | -12.3 to -18.8 | -11.4 to -11.4 |
| distortion.drive 0 to 100 (hard) | 15.5 / 0.0 | 18.1 / 18.1 | -11.9 to -11.9 | -14.6 to -14.5 |
| distortion.drive 0 to 100 (fuzz) | 5.4 / 0.0 | 5.1 / 5.1 | -17.0 to -24.6 | -11.6 to -11.1 |
| distortion.drive 0 to 100 (bitcrush) | 0.0 / 0.0 | 14.7 / 14.7 | -120.0 to -120.0 | -11.1 to -9.1 |
| distortion.tone 0 to 100 | 8.9 / 8.9 | 11.3 / 11.3 | -15.3 to -15.1 | -12.9 to -12.4 |
| formant.enabled false to true | 0.6 / 0.0 | 5.9 / 5.9 | -14.9 to -14.5 | -11.8 to -13.9 |
| formant.enabled true to false | 0.6 / 0.0 | 5.9 / 5.9 | -14.5 to -14.9 | -13.9 to -11.8 |
| formant.vowel A to I | 0.7 / 0.7 | 4.4 / 4.4 | -14.5 to -14.4 | -13.9 to -12.2 |
| formant.vowel O to E | 0.5 / 0.5 | 2.9 / 2.9 | -14.5 to -14.4 | -12.9 to -13.0 |
| formant.morph 0 to 100 | 0.0 / 0.0 | 3.6 / 3.6 | -14.5 to -14.5 | -13.9 to -13.0 |
| formant.lfoAmount 0 to 100 | 0.0 / 0.0 | 2.5 / 2.5 | -14.5 to -14.5 | -13.9 to -12.3 |

## Cutoff sweep

Level above 1.2 kHz in dB, lowest and highest moment within the wobble.

| Cutoff | Before, lowest | Before, highest | After, lowest | After, highest |
|---|---|---|---|---|
| 20 Hz | -13.5 | -63.5 | -15.1 | -63.2 |
| 50 Hz | -13.0 | -45.5 | -12.5 | -38.3 |
| 100 Hz | -13.9 | -33.1 | -11.8 | -30.2 |
| 200 Hz | -14.6 | -25.4 | -11.6 | -24.8 |
| 400 Hz | -14.8 | -22.8 | -11.3 | -19.0 |
| 800 Hz | -14.9 | -22.5 | -11.8 | -19.4 |
| 1000 Hz | -14.9 | -23.0 | -11.9 | -19.7 |
| 2000 Hz | -15.0 | -24.8 | -12.2 | -19.2 |
| 4000 Hz | -15.1 | -26.1 | -12.4 | -19.5 |
| 8000 Hz | -15.2 | -27.1 | -12.5 | -20.4 |
| 20000 Hz | -15.1 | -27.1 | -12.6 | -22.8 |

Loudness at the lowest cutoff went from -13.5 to -15.1 dB and the sound is as dark as before.

## Level change of a switch, default patch, dB

| Switch | Change |
|---|---|
| filter.type bandpass | -4.4 |
| filter.type highpass | -2.0 |
| filter.type notch | -1.0 |
| distortion.type hard, distortion.drive 10 | -1.4 |
| distortion.type hard, distortion.drive 40 | -1.1 |
| distortion.type hard, distortion.drive 100 | -2.7 |
| distortion.type fuzz, distortion.drive 10 | 0.3 |
| distortion.type fuzz, distortion.drive 40 | 0.5 |
| distortion.type fuzz, distortion.drive 100 | 0.7 |
| distortion.type bitcrush, distortion.drive 10 | 0.7 |
| distortion.type bitcrush, distortion.drive 40 | 0.7 |
| distortion.type bitcrush, distortion.drive 100 | 2.6 |
| distortion.enabled false | 0.7 |
| formant.enabled true | -2.1 |
| sub.enabled false | 0.8 |
| fm.enabled true | 0.3 |
| wobbleLFO.enabled false | -0.3 |
| unison.voices 1 | -0.1 |
| unison.voices 16 | -0.1 |

## Presets

Loudness in dB: new synth / applied to a held note / next note after that. Default patch: before -14.9, after -11.8,
next note -14.1. The next note on a new synth is within 0.1 dB of the third value for every preset. The last three
rows are the factory presets in `src/constants/factoryPresets/bass.ts`; only Growl Bass changed there.

| Preset | Before | After | Peak after, dBFS |
|---|---|---|---|
| Classic Dubstep [classic] | -44.1 / -12.7 / -44.7 | -10.8 / -10.8 / -13.0 | -9.0 |
| Reese Bass [reese] | -44.3 / -13.2 / -47.0 | -12.0 / -12.4 / -14.6 | -9.0 |
| Filthy Growl [growl] | -98.7 / -32.2 / -66.0 | -10.6 / -9.5 / -13.9 | -1.2 |
| Neuro Bass [fm] | -44.8 / -13.0 / -48.9 | -12.0 / -11.6 / -14.7 | -9.8 |
| Riddim Wobble [classic] | -38.8 / -11.8 / -39.1 | -9.8 / -10.3 / -12.3 | -8.4 |
| FM Grind [fm] | -43.8 / -13.0 / -48.4 | -11.8 / -11.6 / -14.4 | -11.6 |
| Vowel Yoi [growl] | -44.5 / -13.4 / -46.8 | -13.8 / -13.8 / -16.9 | -4.4 |
| Hybrid Monster [hybrid] | -43.1 / -12.2 / -46.0 | -13.5 / -14.2 / -16.9 | -4.3 |
| Tearout [growl] | -65.9 / -35.0 / -69.4 | -10.3 / -11.0 / -13.9 | -8.4 |
| Liquid DnB [reese] | -45.0 / -13.2 / -47.4 | -12.4 / -12.9 / -13.7 | -2.6 |
| Foghorn [classic] | -39.4 / -12.0 / -41.9 | -11.1 / -11.1 / -13.0 | -9.8 |
| Scary Monsters [growl] | -61.8 / -35.5 / -67.5 | -10.8 / -10.6 / -14.9 | -4.5 |
| Classic Wobble [classic] | not measured | -11.8 / -11.8 / -14.1 | -8.1 |
| Growl Bass [growl] | not measured | -14.0 / -15.6 / -18.3 | -2.9 |
| Reese Wobble [reese] | not measured | -11.9 / -12.7 / -13.9 | -9.0 |

## Known limits

- Songs saved with an old mode or list preset keep the old envelope values and stay weak. Apply the preset again.
- The default patch is about 3 dB louder than before, and every saved Wobble Bass song sounds different.
- An envelope edit applies to the sounding note only where the envelope stage has not passed; the next note has it.
- A synced wobble takes a new song tempo at the next note, not in the middle of a held one (from reading, not tested).
- The drum pad XY map (`src/midi/drumpadXYMap.ts:77`) drives `wobbleBass.filter.frequency` and
  `wobbleBass.wobbleLFO.rate`. From reading: the synth has no `set` method and the field is `filter.cutoff`, so neither
  axis does anything. Not changed.
