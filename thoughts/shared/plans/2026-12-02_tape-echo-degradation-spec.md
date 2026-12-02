# IMPLEMENTATION PROMPT: PROGRESSIVE TAPE DEGRADATION IN A TAPE ECHO SOFTSYNTH

## 1. OBJECTIVE

Implement a tape echo effect where every successive echo repeat progressively loses sound quality, simulating the behavior of an analogue tape loop.

The first repeat should sound relatively clean. Each subsequent repeat should become progressively:

- darker and more bandwidth-limited
- softer and less transient-rich
- more saturated and compressed
- noisier, if noise is enabled
- less pitch-stable, if wow and flutter are enabled
- slightly less defined and more diffuse

The degradation must accumulate from one repeat to the next.

Do not simply apply the same filter and distortion to every echo. The sound of repeat 2 must be derived from the already-degraded repeat 1, and repeat 3 from repeat 2, and so on.

The goal is to simulate an ageing tape loop, not a collection of identical digital echoes.

The implementation must be efficient enough for a classic Amiga 68k CPU.

## 2. CORE SIGNAL ARCHITECTURE

Implement the echo as a feedback delay network:

INPUT
  |
  +-----------------------> DRY OUTPUT
  |
  v
INPUT GAIN
  |
  v
FEEDBACK MIX
  |
  v
TAPE DEGRADATION
  |
  v
DELAY BUFFER
  |
  +-----------------------> WET OUTPUT
  |
  +-----------------------> FEEDBACK TO NEXT REPEAT

The important principle:

Every signal passing through the feedback path must be degraded before it is stored for the next repeat.

The feedback loop should therefore contain the tape degradation stages.

## 3. PER-REPEAT DEGRADATION

Create a degradation state that becomes progressively stronger with every repeat.

Use a repeat counter:

repeat_number = 1, 2, 3, 4...

Calculate a normalized degradation amount:

degradation = 1 - pow(feedback_retention, repeat_number)

For a low-CPU implementation, do not calculate pow() during playback.

Instead use a small lookup table:

REPEAT 1 = 0.10
REPEAT 2 = 0.19
REPEAT 3 = 0.28
REPEAT 4 = 0.36
REPEAT 5 = 0.43
REPEAT 6 = 0.50
REPEAT 7 = 0.56
REPEAT 8 = 0.62

These are starting values, not fixed requirements.

The degradation curve should be adjustable.

Avoid making the sound completely unusable after only two or three repeats. The degradation should be musical and gradual.

## 4. PROGRESSIVE HIGH-FREQUENCY LOSS

This is the most important tape degradation component.

Every repeat should lose a little more high-frequency content.

Use a one-pole low-pass filter in the feedback path.

Conceptually:

filtered += coefficient * (input - filtered)

For each repeat, reduce the filter cutoff.

Example starting progression:

REPEAT 1: 12000 Hz
REPEAT 2: 9000 Hz
REPEAT 3: 7000 Hz
REPEAT 4: 5500 Hz
REPEAT 5: 4300 Hz
REPEAT 6: 3400 Hz
REPEAT 7: 2800 Hz
REPEAT 8: 2200 Hz

These frequencies must be scaled to the actual audio sample rate.

Do not assume the engine always runs at 44.1 kHz.

Expose a TAPE DARKNESS control that determines how quickly the cutoff decreases.

At zero darkness, repeats remain relatively bright.

At maximum darkness, the echoes become heavily muffled.

## 5. PROGRESSIVE SATURATION

Tape saturation should accumulate across repeats.

Use a cheap waveshaper lookup table.

Recommended curves:

- CLEAN
- SOFT TAPE
- WARM TAPE
- HARD TAPE
- OVERLOADED TAPE

Apply a small amount of saturation on the first repeat.

Increase the effective drive for later repeats.

Example:

REPEAT 1: 5% drive
REPEAT 2: 10% drive
REPEAT 3: 15% drive
REPEAT 4: 20% drive
REPEAT 5: 25% drive
REPEAT 6: 30% drive

Use a bounded curve so that later repeats do not suddenly turn into harsh digital clipping.

The saturation should round transients and add harmonics.

Do not allow integer overflow to create uncontrolled distortion.

## 6. PROGRESSIVE TRANSIENT SOFTENING

Tape echoes should gradually lose their sharp attack.

Implement a very inexpensive transient-softening stage.

One approach is to blend the signal with a short smoothed version:

smoothed = previous_sample + smoothing * (input - previous_sample)

output = mix(input, smoothed, degradation_amount)

Increase smoothing as the repeat count increases.

Alternatively, use a small low-pass stage as the transient-softening mechanism.

Do not introduce a complicated compressor.

The objective is to make later repeats less sharp and more diffuse.

## 7. PROGRESSIVE NOISE

Add optional tape hiss.

Noise should accumulate gently with each repeat.

Use a small pseudo-random noise generator, such as a linear-feedback shift register.

Do not call an expensive random function for every sample.

Example:

REPEAT 1: almost inaudible
REPEAT 2: very low hiss
REPEAT 3: low hiss
REPEAT 4: moderate hiss
REPEAT 5+: increasingly audible hiss

The noise must be added inside the feedback path if it is intended to accumulate and become part of subsequent repeats.

Provide a NOISE control.

At zero, no additional noise should be introduced.

At higher settings, the echoes develop a tape-like noise floor.

Keep noise level bounded so that feedback does not build into uncontrolled noise.

## 8. WOW AND FLUTTER

Add optional tape-speed instability.

Use a low-frequency oscillator to modulate delay read position or playback rate.

WOW:
- slow pitch movement
- approximately 0.1–1.5 Hz

FLUTTER:
- faster pitch movement
- approximately 3–12 Hz

Use lookup-table oscillators.

Do not use floating-point sine calculations during playback.

The effect should be subtle by default.

For each repeat, optionally increase the amount of wow and flutter slightly.

Example:

REPEAT 1: 5% modulation depth
REPEAT 2: 8%
REPEAT 3: 11%
REPEAT 4: 14%
REPEAT 5: 17%

Keep the maximum bounded.

Do not randomly change delay time abruptly, as this causes clicks.

Interpolate delay read positions if the delay implementation supports fractional reads.

If fractional delay is too expensive, use a slower block-rate modulation or omit wow and flutter from the first version.

## 9. PROGRESSIVE LEVEL LOSS

Each repeat should become quieter.

Use the feedback amount to control the decay.

For example:

FEEDBACK 50%:

REPEAT 1: 50%
REPEAT 2: 25%
REPEAT 3: 12.5%
REPEAT 4: 6.25%

Do not confuse level decay with quality degradation.

The signal should become both quieter and progressively more degraded.

Keep the feedback gain below the level that produces runaway oscillation.

## 10. OPTIONAL STEREO DEGRADATION

If stereo processing is available, introduce small differences between the left and right channels.

Possible differences:

- slightly different filter cutoff
- slightly different delay time
- different modulation phase
- different noise sequence

Keep the stereo differences subtle.

Do not make the echoes excessively wide.

Preserve mono compatibility.

For a mono Amiga implementation, omit this section entirely.

## 11. FEEDBACK FILTERING

The feedback loop should include:

1. Low-pass filtering
2. Saturation
3. Optional transient softening
4. Optional noise
5. Feedback attenuation

Recommended signal order:

DELAY OUTPUT
  |
  v
LOW-PASS FILTER
  |
  v
SATURATION
  |
  v
TRANSIENT SOFTENING
  |
  v
NOISE MIX
  |
  v
FEEDBACK GAIN
  |
  v
DELAY INPUT

This creates progressive degradation because every repeat passes through the same chain again.

Do not apply a second independent degradation chain to the final wet output unless deliberately creating an additional effect.

## 12. IMPORTANT IMPLEMENTATION DETAIL: ACCUMULATING DEGRADATION

There are two possible implementation methods.

### METHOD A: REPEATED FEEDBACK PROCESSING

Use a normal feedback delay.

Every time the signal circulates through the feedback path, it passes through the degradation stages again.

This is the recommended method.

Advantages:

- very efficient
- naturally cumulative
- no need to identify individual repeats
- works with overlapping echoes
- works with continuous input

The repeat number is not needed for the DSP itself. The feedback loop naturally accumulates the degradation.

Use global controls to determine the amount of degradation per circulation.

### METHOD B: SEPARATE REPEAT BUFFERS

Store each repeat separately and process it according to its repeat number.

This gives more explicit control but requires more memory and processing.

Only implement this if the synth needs individually programmable repeat characteristics.

For the Amiga version, METHOD A is strongly preferred.

## 13. AMIGA 68K OPTIMIZATION

Keep the implementation simple.

Use:

- integer arithmetic
- fixed-point coefficients
- lookup-table saturation
- one-pole filters
- circular delay buffers
- lookup-table LFOs
- block-rate parameter updates

Avoid:

- floating-point calculations in the audio loop
- FFT processing
- convolution
- expensive random functions
- complex multiband processing
- unnecessary buffer copying

Use fixed-point filter state.

Precalculate filter coefficients when the user changes TAPE DARKNESS.

Do not calculate filter coefficients for every sample.

Use power-of-two delay buffers where practical to simplify circular buffer indexing.

## 14. USER INTERFACE PARAMETERS

Expose the following controls:

### TAPE ECHO

- TIME: delay time
- FEEDBACK: number and persistence of repeats
- MIX: dry/wet balance
- DARKNESS: progressive high-frequency loss
- SATURATION: progressive tape distortion
- AGE: overall degradation intensity
- HISS: tape noise
- WOW: slow speed instability
- FLUTTER: fast speed instability
- SOFTNESS: transient loss

Do not expose internal filter coefficients or buffer positions.

### AGE MACRO

Create a single AGE macro that controls several parameters together:

- increases high-frequency loss per repeat
- increases saturation per repeat
- increases transient softening
- increases noise if enabled
- increases wow and flutter if enabled

The AGE macro should not alter delay time or feedback level.

This lets users control the character of the tape without changing the rhythm of the echoes.

## 15. PRESET PROFILES

Create these starting presets.

### CLEAN DIGITAL

- minimal filtering
- no saturation
- no noise
- no wow/flutter
- stable repeats

### WARM TAPE

- moderate high-frequency loss
- gentle saturation
- slight transient softening
- very low hiss
- subtle wow

### OLD TAPE

- strong progressive high-frequency loss
- moderate saturation
- audible hiss
- moderate wow/flutter
- softer transients

### DAMAGED TAPE

- aggressive high-frequency loss
- stronger saturation
- more noise
- noticeable pitch instability
- dark, increasingly indistinct repeats

### DUB ECHO

- moderate darkness
- warm saturation
- moderate feedback
- strong low-frequency preservation
- optional filter movement
- long, musical decay

### LO-FI CASSETTE

- limited bandwidth
- gentle compression/saturation
- moderate hiss
- subtle flutter
- relatively short delay

## 16. VALIDATION AND SAFETY

Implement safeguards:

- feedback must remain below a safe maximum
- filter state must not overflow
- waveshaper output must be clamped
- noise must be bounded
- delay buffer indices must wrap correctly
- delay-time modulation must not create invalid reads
- parameter changes must not create sudden discontinuities

Add a feedback safety limiter or automatic reduction if the feedback loop becomes unstable.

## 17. TESTING

Test with:

1. A short snare hit
2. A hi-hat
3. A sustained synth note
4. A bass note
5. A vocal sample
6. A short percussion loop

Listen for the following:

- Does every repeat become darker?
- Does saturation accumulate naturally?
- Do transients gradually soften?
- Does noise remain controlled?
- Does the feedback decay rather than grow?
- Does the echo remain musically useful after several repeats?
- Are there clicks when parameters change?

The effect should remain convincing at both short and long delay times.

## 18. DEVELOPMENT PRIORITY

Implement in this order:

VERSION 1:
- feedback delay
- one-pole low-pass in feedback path
- saturation lookup table
- feedback control

VERSION 2:
- progressive transient softening
- optional tape hiss
- AGE macro

VERSION 3:
- wow and flutter
- stereo variation
- additional tape profiles

Do not implement every feature simultaneously.

## 19. FINAL DESIGN PRINCIPLE

The defining characteristic is not simply that the echoes become quieter.

It is that every trip around the feedback loop changes the sound.

The first echo should retain most of the original character.

The second should be slightly darker and warmer.

The third should be softer and more saturated.

Later echoes should gradually dissolve into dark, indistinct, noisy repetitions.

The result should feel like sound being repeatedly recorded, played back, and recorded again on ageing tape.

**The degradation must happen inside the feedback loop, not merely on the final wet output.**


One particularly important implementation choice: use the repeated feedback-processing method rather than trying to track individual repeat numbers. It naturally creates cumulative degradation, handles overlapping echoes, and is much cheaper for the 68k.