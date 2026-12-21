# Modular synth: four ledger bugs fixed, and port facts for the preset author

Date: 2026-12-21. Code: `src/engine/modular/`. Not listened to in the browser.

"Measured" means an offline Web Audio render or a test. "Read" means read from the code only.

## Fix these before writing presets

1. **Every VCO is out of tune (measured, not fixed).** It plays the note plus 440 Hz: note 48 gives 570 Hz, 60 gives 702 Hz, 72 gives 964 Hz (should be 131, 262 and 523). Cause: `osc.frequency.value = 440` in `VCOModule.ts` is added to the note's pitch signal. Likely fix: 0. Presets tuned by ear before this fix will be wrong after it. Ledger: MODULAR-VCO-440-OFFSET.
2. **Filter modulation is too small to hear (read, not fixed).** A cutoff cable at amount 1 moves the cutoff by 100 Hz, linear. The matrix knob stops at 1. Changing the scale changes every preset with a filter envelope. Ledger: MODULAR-VCF-CUTOFF-SCALE.
3. **Shared effects get louder with polyphony (measured, not fixed).** With a Delay before Output, one note peaks at 0.61 with polyphony 1 and 2.45 with polyphony 4. Reverb uses the same cabling (read). Ledger: MODULAR-DELAY-LOUDNESS.

## The four rows

All four reproduced with a failing test first. After the fixes: 17 tests in 4 files under `src/engine/modular` pass, and `npm run type-check` has 0 errors.

| Row | Cause | Commit |
|---|---|---|
| MODULAR-MATRIX-AMOUNT | The graph builder never read `connection.amount` | 1991869dd3 |
| MODULAR-CV-PORTS | A control cable was made only when the port had a scale node | 1991869dd3 |
| MODULAR-VCO-OCTAVE | Octave was read only when a note set the pitch | 5af398bd1c |
| MODULAR-SHARED-GATE | Notes were sent to the voices only, not to shared modules | 2c0c1bc34e |

Tests: `modularSynthCablesCarryTheSignal.test.ts`, `modularSynthSharedModuleGates.test.ts`.

## Input ports

The cable multiplies the source by `amount`. Sources: ADSR gives 0 to the note's velocity. LFO gives -depth to +depth, or 0 to depth when not bipolar.

| Module | Port | Cable works | What amount 1 gives | Basis |
|---|---|---|---|---|
| VCO | pitch | yes | 1 octave (1 semitone = 0.0833) | measured |
| VCO | fm | yes, control signal only | 1 octave | measured |
| VCO | pwm | no | nothing | measured |
| VCF | input | yes | audio | measured |
| VCF | cutoff | yes | +100 Hz, linear | read |
| VCF | resonance | yes | +1 Q | read |
| VCA | input | yes | audio | measured |
| VCA | cv | yes | +`gain` (0 to 2), on top of `bias` | read |
| ADSR | gate, retrigger | no | nothing; every note triggers it anyway | read |
| LFO | rate | yes | +1 Hz | measured |
| LFO | sync | no | control signal refused (measured); no action in the module | read |
| Mixer | in1 to in4 | yes | audio | read |
| Output | input | yes | audio | measured |
| Ring Modulator | carrier, modulator | yes | audio | read |
| Compressor | input | yes | audio | read |
| Compressor | sidechain | wrong | control signal refused (measured); audio is mixed into the sound | read |
| Delay | input | yes | audio, wet only | measured |
| Delay | time | yes | +1 s (2 s maximum in total) | read |
| Delay | feedback | yes | +1; a total of 1 or more runs away | read |
| Reverb | input | yes | audio | read |
| Waveshaper | input | yes | audio | read |
| Waveshaper | drive | yes | +1x input gain | read |
| Sample and Hold | input | no | nothing | measured |
| Sample and Hold | clock | no | nothing | read |
| Arpeggiator | clock | no | nothing | read |

Noise has no inputs. MIDI In is a source only.

**Audio into a control port is refused** (measured, with a console warning). VCO to VCO FM is therefore not possible. Bell sounds need the Ring Modulator.

## Parameters and modules that do nothing or behave wrongly

| Where | Problem | Basis |
|---|---|---|
| VCF `keyTracking` | No effect (0 and 1 render the same level) | measured |
| Delay `mix` | 0 is silence. It scales only the wet sound; patch dry through a Mixer | measured |
| Sample and Hold | Gets the note gate now, but always samples 0 | read |
| MIDI In | gate is always 0, velocity always 1 | read |
| VCA `gain` | Scales only the control signal: no cable to cv and bias 0 is silence | read |
| VCA `bias` | Cannot be lowered while playing | read |
| VCO `pulseWidth` | Acts only on the square wave | read |
| Waveshaper `drive` | Raises input gain and also changes the curve, so it counts twice | read |
| Ring Modulator `internalOsc` | An amount added to the external modulator, default 1. Use 0 for external only | read |
| Arpeggiator | First step one interval late; `octaves` only in pattern 7; pattern 6 "Chord" equals Up; BPM read at start only; releasing the last pressed key releases the voice | read |

To use the arpeggiator: cable `cv` to VCO `pitch`, amount 1, polyphony 1. The cv is in octaves relative to the last key pressed.

Ranges: VCF cutoff 20 to 20000 Hz, resonance 0 to 30 (dB for low pass and high pass, plain Q for band pass and notch). ADSR attack and decay 0.001 to 2 s, release 0.001 to 5 s. LFO 0.01 to 20 Hz, free running, not restarted per note. Compressor and Reverb parameters are mostly 0 to 1.

## Why the current presets sound wrong

All of them except Percussion are out of tune from the 440 Hz offset.

| Preset | Reason | Basis |
|---|---|---|
| Percussion | Almost silent: peak 0.02, the others reach 0.5 to 0.75. Narrow band pass at 800 Hz on noise with a fixed level of 0.3 is the likely cause; the envelope moves the filter only 80 Hz | level measured, cause read |
| FM Bell | vco2 to vco1 fm is refused, so no FM and vco2 is not heard. The second envelope to fm (0.6) is live since 1991869dd3 and now sweeps the pitch by up to 0.6 octave | refusal measured, sweep read |
| Pad | Described with LFO modulation, but the patch has no LFO: one saw per voice | read |
| Bass | Filter envelope moves only tens of Hz around 800 Hz | read |
| Lead | The LFO to pitch cable is live since 1991869dd3: about 36 cents of vibrato each way | read |

The fixes changed how FM Bell and Lead sound, because cables that did nothing now work.
