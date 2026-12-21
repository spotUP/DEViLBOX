# Modular synth: port facts for the preset author

Date: 2026-12-21, updated the same day after the engine fixes. Code: `src/engine/modular/`. Not listened to in the browser.

"Measured" means an offline Web Audio render or a test. "Read" means read from the code only.

## State of the engine

Fixed, each with a test that failed first. Tests are in `src/engine/modular/__tests__/`.

| Row | Before | After | Commit | Test |
|---|---|---|---|---|
| MODULAR-MATRIX-AMOUNT, MODULAR-CV-PORTS | `amount` ignored, control cables dropped | both work | 1991869dd3 | `modularSynthCablesCarryTheSignal` |
| MODULAR-VCO-OCTAVE | octave acted at the next note | acts on the held note | 5af398bd1c | `modularSynthCablesCarryTheSignal` |
| MODULAR-SHARED-GATE | shared modules never got the note | they do | 2c0c1bc34e | `modularSynthSharedModuleGates` |
| MODULAR-VCO-440-OFFSET | every note 440 Hz too high | within 2.1 Hz of the note | 043303a887 | `modularSynthPlaysTheRightPitch` |
| MODULAR-DELAY-LOUDNESS | shared effects 4 times too loud with 4 voices; Delay mix 0 silent | same level with 1 and 4 voices; mix 0 is dry | c8f5abde4e | `modularSynthSharedEffectLoudness` |
| MODULAR-VCF-CUTOFF-SCALE | +100 Hz at amount 1, linear | 5 octaves at amount 1 | 1341622b9b | `modularSynthFilterCables` |
| MODULAR-DEAD-PORTS | many ports and knobs did nothing | all work except MIDI In `pitch` | 72ec17f3de | `modularSynthEveryPortWorks` |
| MODULAR-ARP-REST | late first step and more, see below | fixed | d3fe859919 | `modularSynthArpeggiatorPlays` |

## Input ports

The cable multiplies the source by `amount`. Sources: ADSR gives 0 to the note's velocity. LFO gives -depth to +depth, or 0 to depth when not bipolar. Every output can go to every input, sound into control ports included. A loop of cables gets a delay of 128 samples.

| Module | Port | Unit | What amount 1 gives (full signal) | Useful range | Basis |
|---|---|---|---|---|---|
| VCO | pitch | octaves | +1 octave; 1 semitone = 0.0833 | vibrato 0.01 to 0.04; pitch drop 0.5 to 1 | measured |
| VCO | fm, from a control signal | octaves | +1 octave | as pitch | measured |
| VCO | fm, from sound | part of the carrier frequency | deviation of 4 times the carrier frequency; 0.25 at equal pitch is FM index 1 | 0.05 to 0.5; above that very bright | measured |
| VCO | pwm | pulse width | +1.0, added to `pulseWidth`, kept in 0.02 to 0.98; square wave only | 0.1 to 0.4 | measured |
| VCF | input | sound | unchanged | 1 | measured |
| VCF | cutoff | octaves | +5 octaves above the `cutoff` knob, kept inside the filter range | 0.2 (1 octave) to 0.8 (4 octaves); negative closes the filter | measured |
| VCF | resonance | same as the knob | +1 | small effect, knob goes to 30 | read |
| VCA | input | sound | unchanged | 1 | measured |
| VCA | cv | gain | +`gain` (0 to 2), on top of `bias` | 1 for the amplitude envelope; 0.1 to 0.5 for tremolo | read |
| ADSR | gate | on above 0.1, off below 0.05 | opens and closes the envelope while the key is held | 1 | measured |
| ADSR | retrigger | rising edge, as gate | restarts the envelope on every edge | 1 | measured |
| LFO | rate | Hz | +1 Hz | up to 1 | measured |
| LFO | sync | rising edge, as gate | restarts the wave | 1 | measured |
| Mixer | in1 to in4 | sound | unchanged | 1 | read |
| Output | input | sound | unchanged; 0.7071 per channel at centre pan | 1 | measured |
| Ring Modulator | carrier, modulator | sound | unchanged | 1 | read |
| Compressor | input | sound | unchanged | 1 | measured |
| Compressor | sidechain | sound or control | ducks the sound at `input`; not heard itself | 1 | measured |
| Delay | input | sound | unchanged | 1 | measured |
| Delay | time | seconds | +1 s, 2 s maximum in total | 0.001 to 0.01 for chorus | read |
| Delay | feedback | feedback amount | +1; a total of 1 or more runs away | keep the total under 0.9 | read |
| Reverb | input | sound | unchanged | 1 | measured |
| Waveshaper | input | sound | unchanged | 1 | read |
| Waveshaper | drive | input gain | +1x (the knob covers 1x to 11x) | up to 1, a small effect | read |
| Sample and Hold | input | any | the value that is sampled | 1 | measured |
| Sample and Hold | clock | rising edge, as gate | takes a sample; a key press also takes one | 1 | measured |
| Arpeggiator | clock | rising edge, as gate | one step per edge, instead of the tempo | 1 | measured |

"Useful range" is advice worked out from the units. It was not judged by ear.

MIDI In outputs: `gate` is 1 while any key is held, `velocity` is the last key's velocity, 1 before the first key (measured). `pitch` always gives 0, on purpose: a VCO already follows its key, so a real pitch signal here would count the note twice.

## Parameters to know about

| Where | Behaviour | Basis |
|---|---|---|
| VCF `keyTracking` | Cutoff follows the key around note 60; 1 is one octave per octave | measured |
| VCF ranges | Cutoff 20 to 20000 Hz. Resonance 0 to 30: dB for low pass and high pass, plain Q for band pass and notch | read |
| VCA `bias` | The gain with no control signal. Moves both ways while playing | measured |
| VCA `gain` | Scales only the control signal: no cable to cv and bias 0 is silence | read |
| VCO `pulseWidth` | Acts only on the square wave | read |
| Sample and Hold `slew` | Glide time in seconds | measured |
| Delay `mix` | 0 is dry, 1 is wet | measured |
| Waveshaper `drive` | Raises the input gain and also changes the curve, so it counts twice. Start low | read |
| Ring Modulator `internalOsc` | An amount added to the external modulator, default 1. Use 0 for external only | read |
| ADSR ranges | Attack and decay 0.001 to 2 s, release 0.001 to 5 s | read |
| LFO | 0.01 to 20 Hz, free running. For a restart per note, cable MIDI In `gate` to `sync` | range read; sync measured with a control signal, the MIDI In cable not |

VCO FM of a VCO by itself adds overtones and also raises the pitch: at 110 Hz, amount 0.05 stays at 110, 0.1 gives 112 and 0.2 gives 122 Hz (measured).

Shared effects (Delay, Reverb and others) keep one loudness for any polyphony when they come before or after a per-voice VCA with `bias` 0. Exceptions, all read:

- A VCA with `bias` above 0 lets shared sound through in idle voices too, so it is louder with more voices.
- Shared sound into a per-voice VCF and then a Waveshaper or Compressor meets that module at a lower level with more voices, so it distorts or compresses less. The same goes for shared sound into a Ring Modulator with no VCA after it.

## The arpeggiator

Cable `cv` to VCO `pitch`, amount 1. The cv is in octaves relative to the last key pressed. Add `gate` to VCA `cv` or ADSR `gate` for separate notes.

- The first step sounds at the key press. With a Clock In cable it sounds at the next clock edge.
- Gate length is a part of the step. The full length ties the notes.
- Octaves (knob 0 to 1 = 1 to 4 octaves, 0.34 = 2) act in every pattern. Pattern "Octave Up" is therefore the same as Up.
- A tempo change acts from the next step.
- One voice plays the arpeggio until the last key is released, at any polyphony.
- Chord repeats all held keys together, one voice for each. Polyphony must be at least the number of keys; with 1, only the last key plays.
- Steps run on the page timer, so they can jitter slightly when the page is busy.

Measured: all of these except the Down-Up and Random patterns, Chord at polyphony 1 and the jitter, which are read.

## What the present presets do now

Nobody has listened to them after the fixes. All of this is read from the patches and the port facts above; `src/constants/modularPresets.ts` was not changed.

| Preset | Change |
|---|---|
| All with a VCO | In tune |
| Init, Bass, Pad | The filter envelope at 0.5 now opens the filter 2.5 octaves instead of 50 Hz. Key tracking acts at 0.5 |
| Percussion | The envelope at 0.8 sweeps the filter 4 octaves instead of 80 Hz. Before the fixes it was almost silent (peak 0.02, measured, others 0.5 to 0.75); its level was not measured again |
| FM Bell | vco2 to vco1 fm at 0.8 is now real, strong FM (index about 3.2 at equal pitch). The second envelope to fm at 0.6 also sweeps the pitch by up to 0.6 octave, which a bell probably does not want |
| Lead | LFO to pitch gives about 36 cents of vibrato each way. Key tracking acts at 0.7 |
| Pad | Described with LFO modulation, but the patch has no LFO |

Patches saved by users change in the same ways: in tune, stronger filter movement, lower level of shared effects with several voices, and cables that did nothing before are now heard.
