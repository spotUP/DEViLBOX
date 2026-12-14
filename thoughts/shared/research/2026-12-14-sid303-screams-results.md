---
date: 2026-12-14
topic: SID 303 acid screams and squelches - measurements and results
spec: thoughts/shared/research/2026-12-14-sid303-screams-spec.txt
code: src/lib/gtultra/sid303AcidModes.ts
status: implemented, measured headless; not yet heard by the owner
---

# SID 303 acid screams and squelches: results

All numbers: GoatTracker Ultra WASM (vendored playroutine + classic reSID), model 8580,
48 kHz, note C-2 (65 Hz), headless lab in the session scratchpad (not kept). Levels are
rms dBFS of the lab output; only differences between rows mean anything.

## Stage 1 - what the emulated 8580 filter does (static voice)

- Cutoff register 0 with the voice routed into the filter is silence (-180 dB). Register 1
  is the lowest usable value (-22.4 dB, sawtooth, low pass, resonance 15).
- Low pass, sawtooth, resonance 15: -19.6 dB at cutoff 8, -20.1 at 24, -20.3 at 64..255.
  The fundamental is always the loudest partial.
- Resonance 0 -> 15 in low pass changes the level by 0.6 dB (-20.6 -> -20.0). The classic
  reSID 8580 filter has Q of about 0.7 to 1.7. It is linear: no self-oscillation, no overdrive.
- Band pass, sawtooth, resonance 15: loudest partial 327 Hz at cutoff 8, 1047 Hz at 24,
  2944 Hz at 64, about 5 dB above the fundamental. Level -25.9 / -30.6 / -35.1 dB.
- Band pass, resonance 0 -> 15 at cutoff 16: loudest partial over fundamental 0.6 -> 5.2 dB.
- Band pass with a narrow pulse: 12 % duty 10.7-13.5 dB over the fundamental; 6 % duty
  15.5-19.0 dB (level -22.1 / -28.2 / -32.1); 3 % duty 15.8-25.4 dB. Sawtooth + pulse in
  band pass at cutoff 64: 14.3-15.8 dB.
- Low pass + band pass together (mode nibble 3): 0.5-1 dB louder than low pass alone
  (sawtooth -18.7 / -19.7 / -20.1 at cutoff 8 / 24 / 64); with a 6 % pulse the loudest
  partial is 5.4 dB over the fundamental at cutoff 8.
- Low pass levels by waveform, resonance 15: sawtooth -19.6..-20.3; pulse 50 % -15.2..-15.6;
  25 % -16.2..-16.7; 12 % -17.8..-19.0; 6 % -20.3..-21.6; 3 % -22.9..-24.8;
  sawtooth + pulse -18.5..-19.0.

Conclusion: resonance alone cannot scream on this chip model. A scream is a band pass (or
low + band) output, a narrow pulse or sawtooth + pulse source, resonance 15, and the cutoff
sweeping registers of about 24 to 130 (1 to 6 kHz).

## What was built

`src/lib/gtultra/sid303AcidModes.ts`, a post-pass on the compiled SID 303 patch
(`compileSid303` calls `applyAcid` after the Devil Fish pass). It rebuilds each voice's
filter table program and, where asked, the wave and pulse table programs.

- Filter output: Low Pass, Low Pass + Band Pass, Band Pass.
- Cutoff envelope: Fall (the 303 law, unchanged), Rise (bent rise to the peak, then hold),
  Rise Then Fall. Rise time knob 0..1 on the same time law as Decay.
- Resonance step: Tail Resonance (resonance below the middle of the sweep) and Accent
  Resonance, so the resonance moves inside one note.
- Pulse Width knob ($080..$800) and a Sawtooth + Pulse waveform switch.
- Rise On Accents Only.
- 21 named modes (10 sound modes, 6 squelches, 5 screams) that set the 303 knobs and the
  acid settings in one pick.
- State is stored in the fourth instrument name ("303S ..."), like the other SID 303 state.

## Per-mode measurement (held note, 48 frames)

Columns: level; cutoff register at frame 4 > maximum @ frame > at frame 47; resonance values
seen; filter mode nibble (1 low, 2 band, 3 low + band); control register; spectral centroid
range; loudest partial over the fundamental @ frame. "[knobs only]" is the same 303 knob
setting without the acid pass (the Before row).

Reading notes: the first frames of a note still show the cutoff left by the previous lab
note (hard restart and first-frame delay of the playroutine), so the "frame 4" value of the
accent rows of the rising modes (80, 88, 75) is the earlier note's hold value. The compiled
programs start at the base register. The mode and resonance columns in "[knobs only]" rows
are read at frame 10.

```
name | note | rms dB | cutoff start>max@frame>end | res | mode | ctl | centroid Hz min..max | loudest partial over fundamental
Plain 303 (default knobs) | normal | -22.7 | 0>26@6>1 | 0/15 | 1 | 21 | 0..404 | 131Hz +0.7dB@3
Plain 303 (default knobs) | accent | -22.7 | 1>42@6>1 | 0/15 | 1 | 21 | 0..469 | 131Hz +0.6dB@3
Classic 303 Acid [knobs only] | normal | -20.7 | 1>32@6>6 | 0/15 | 1 | 21 | 0..432 | 131Hz +0.6dB@3
Classic 303 Acid [knobs only] | accent | -20.7 | 6>48@6>6 | 0/15 | 1 | 21 | 0..488 | 131Hz +0.6dB@3
Classic 303 Acid | normal | -20.7 | 6>32@6>6 | 0/15 | 1 | 21 | 0..432 | 131Hz +0.6dB@3
Classic 303 Acid | accent | -20.7 | 6>48@6>6 | 0/15 | 1 | 21 | 0..488 | 131Hz +0.6dB@3
Deep Bubble [knobs only] | normal | -20.2 | 6>15@6>2 | 0/15 | 1 | 21 | 0..326 | 131Hz +0.8dB@3
Deep Bubble [knobs only] | accent | -20.2 | 2>28@6>2 | 0/15 | 1 | 21 | 0..413 | 131Hz +0.6dB@3
Deep Bubble | normal | -20.0 | 2>15@6>2 | 0/15/8 | 3 | 21 | 0..412 | 131Hz +0.6dB@3
Deep Bubble | accent | -20.1 | 2>28@6>2 | 0/15/8 | 3 | 21 | 0..537 | 131Hz +0.5dB@3
Rubber Squelch [knobs only] | normal | -15.9 | 2>42@6>4 | 0/15 | 1 | 41 | 0..397 | 65Hz +0.0dB@3
Rubber Squelch [knobs only] | accent | -15.9 | 4>68@6>4 | 0/15 | 1 | 41 | 0..440 | 65Hz +0.0dB@3
Rubber Squelch | normal | -15.0 | 4>42@6>4 | 0/15 | 3 | 41 | 0..520 | 131Hz +2.8dB@3
Rubber Squelch | accent | -15.0 | 4>68@6>4 | 0/15 | 3 | 41 | 0..581 | 131Hz +2.8dB@3
Nasal Acid [knobs only] | normal | -16.6 | 4>38@6>12 | 0/15 | 1 | 41 | 0..387 | 65Hz +0.0dB@3
Nasal Acid [knobs only] | accent | -16.6 | 12>57@6>12 | 0/15 | 1 | 41 | 0..426 | 65Hz +0.0dB@3
Nasal Acid | normal | -26.7 | 12>38@6>12 | 0/15 | 2 | 41 | 0..1584 | 1831Hz +19.3dB@3
Nasal Acid | accent | -26.7 | 12>57@6>12 | 0/15 | 2 | 41 | 0..2378 | 2354Hz +18.7dB@3
Resonant Acid [knobs only] | normal | -20.9 | 12>53@6>8 | 0/15 | 1 | 21 | 0..495 | 131Hz +0.6dB@3
Resonant Acid [knobs only] | accent | -20.9 | 8>85@6>8 | 0/15 | 1 | 21 | 0..549 | 131Hz +0.6dB@3
Resonant Acid | normal | -20.1 | 8>53@6>8 | 0/15 | 3 | 21 | 0..644 | 131Hz +0.6dB@3
Resonant Acid | accent | -20.1 | 8>85@6>8 | 0/15 | 3 | 21 | 0..717 | 131Hz +0.5dB@3
Screaming Acid [knobs only] | normal | -21.3 | 8>80@6>16 | 0/15 | 1 | 21 | 0..542 | 131Hz +0.6dB@3
Screaming Acid [knobs only] | accent | -21.3 | 16>131@6>16 | 0/15 | 1 | 21 | 0..586 | 131Hz +0.6dB@3
Screaming Acid | normal | -19.5 | 16>80@6>16 | 0/15/12 | 3 | 61 | 0..650 | 65Hz +0.0dB@3
Screaming Acid | accent | -19.6 | 16>131@12>16 | 0/12/15 | 3 | 61 | 0..648 | 65Hz +0.0dB@3
Rave Acid [knobs only] | normal | -16.6 | 16>78@6>20 | 0/15 | 1 | 41 | 0..453 | 65Hz +0.0dB@3
Rave Acid [knobs only] | accent | -16.6 | 20>123@6>20 | 0/15 | 1 | 41 | 0..484 | 65Hz +0.0dB@3
Rave Acid | normal | -17.5 | 20>78@6>20 | 0/15 | 3 | 41 | 0..600 | 131Hz +2.8dB@3
Rave Acid | accent | -17.5 | 20>123@9>20 | 0/15 | 3 | 41 | 0..407 | 131Hz +3.0dB@3
Hard Acid [knobs only] | normal | -16.6 | 20>61@6>10 | 0/15 | 1 | 41 | 0..433 | 65Hz +0.0dB@3
Hard Acid [knobs only] | accent | -16.6 | 10>112@6>10 | 0/15 | 1 | 41 | 0..480 | 65Hz +0.0dB@3
Hard Acid | normal | -18.6 | 10>61@6>10 | 0/15 | 3 | 41 | 0..694 | 262Hz +9.2dB@3
Hard Acid | accent | -18.6 | 10>112@6>10 | 0/15 | 3 | 41 | 0..773 | 196Hz +9.1dB@3
Industrial Acid [knobs only] | normal | -21.4 | 10>88@6>24 | 0/15 | 1 | 21 | 0..550 | 131Hz +0.6dB@3
Industrial Acid [knobs only] | accent | -21.4 | 24>152@6>24 | 0/15 | 1 | 21 | 0..591 | 131Hz +0.6dB@3
Industrial Acid | normal | -29.7 | 24>88@6>24 | 0/15 | 2 | 61 | 0..3544 | 2093Hz +15.7dB@6
Industrial Acid | accent | -29.7 | 24>152@6>24 | 0/15 | 2 | 61 | 0..5603 | 2093Hz +15.7dB@5
Experimental SID Acid [knobs only] | normal | -16.5 | 24>85@6>8 | 0/15 | 1 | 41 | 0..456 | 65Hz +0.0dB@3
Experimental SID Acid [knobs only] | accent | -16.5 | 8>136@6>8 | 0/15 | 1 | 41 | 0..489 | 65Hz +0.0dB@3
Experimental SID Acid | normal | -27.9 | 8>85@16>8 | 0/8/15 | 2 | 41 | 0..3175 | 2943Hz +21.6dB@17
Experimental SID Acid | accent | -28.2 | 8>136@16>8 | 0/8/15 | 2 | 41 | 0..4608 | 5363Hz +21.2dB@14
Deep Bubbling Squelch [knobs only] | normal | -22.6 | 8>11@6>1 | 0/15 | 1 | 21 | 0..283 | 131Hz +0.8dB@3
Deep Bubbling Squelch [knobs only] | accent | -22.6 | 1>21@6>1 | 0/15 | 1 | 21 | 0..373 | 131Hz +0.6dB@3
Deep Bubbling Squelch | normal | -19.6 | 1>11@6>1 | 0/15/8 | 3 | 21 | 0..354 | 327Hz +0.9dB@3
Deep Bubbling Squelch | accent | -19.6 | 1>21@6>1 | 0/15/8 | 3 | 21 | 0..478 | 131Hz +0.4dB@3
Sharp Rubbery Squelch [knobs only] | normal | -15.9 | 1>49@6>4 | 0/15 | 1 | 41 | 0..414 | 65Hz +0.0dB@3
Sharp Rubbery Squelch [knobs only] | accent | -15.9 | 4>75@6>4 | 0/15 | 1 | 41 | 0..449 | 65Hz +0.0dB@3
Sharp Rubbery Squelch | normal | -15.0 | 4>49@6>4 | 0/15 | 3 | 41 | 0..543 | 131Hz +2.8dB@3
Sharp Rubbery Squelch | accent | -15.0 | 4>75@6>4 | 0/15 | 3 | 41 | 0..594 | 131Hz +2.8dB@3
Nasal Squelch [knobs only] | normal | -16.6 | 4>29@6>10 | 0/15 | 1 | 41 | 0..358 | 65Hz +0.0dB@3
Nasal Squelch [knobs only] | accent | -16.6 | 10>48@6>10 | 0/15 | 1 | 41 | 0..409 | 65Hz +0.0dB@3
Nasal Squelch | normal | -25.8 | 10>29@6>10 | 0/15 | 2 | 41 | 0..1200 | 1308Hz +19.1dB@3
Nasal Squelch | accent | -25.8 | 10>48@6>10 | 0/15 | 2 | 41 | 0..2022 | 2354Hz +18.8dB@3
Metallic Squelch [knobs only] | normal | -21.2 | 10>54@6>16 | 0/15 | 1 | 21 | 0..497 | 131Hz +0.6dB@3
Metallic Squelch [knobs only] | accent | -21.2 | 16>92@6>16 | 0/15 | 1 | 21 | 0..556 | 131Hz +0.6dB@3
Metallic Squelch | normal | -28.4 | 16>54@6>16 | 0/15 | 2 | 61 | 0..2272 | 2224Hz +14.8dB@3
Metallic Squelch | accent | -28.5 | 16>92@6>16 | 0/15 | 2 | 61 | 0..3636 | 4120Hz +13.0dB@3
Aggressive Squelch [knobs only] | normal | -16.5 | 16>72@6>8 | 0/15 | 1 | 41 | 0..446 | 65Hz +0.0dB@3
Aggressive Squelch [knobs only] | accent | -16.5 | 8>136@6>8 | 0/15 | 1 | 41 | 0..490 | 65Hz +0.0dB@3
Aggressive Squelch | normal | -17.8 | 8>72@6>8 | 0/15 | 3 | 41 | 0..720 | 262Hz +9.2dB@3
Aggressive Squelch | accent | -17.8 | 8>136@6>8 | 0/15 | 3 | 41 | 0..777 | 196Hz +9.1dB@3
Short Chirp [knobs only] | normal | -21.4 | 8>70@6>39 | 0/15 | 1 | 21 | 0..527 | 131Hz +0.6dB@3
Short Chirp [knobs only] | accent | -21.4 | 39>108@6>39 | 0/15 | 1 | 21 | 0..571 | 131Hz +0.6dB@3
Short Chirp | normal | -21.2 | 39>70@6>39 | 0/15 | 3 | 21 | 0..689 | 131Hz +0.5dB@3
Short Chirp | accent | -21.2 | 39>108@6>39 | 0/15 | 3 | 21 | 0..740 | 131Hz +0.5dB@3
Classic Rising Scream [knobs only] | normal | -21.3 | 39>80@6>16 | 0/15 | 1 | 21 | 0..542 | 131Hz +0.6dB@3
Classic Rising Scream [knobs only] | accent | -21.3 | 16>118@6>16 | 0/15 | 1 | 21 | 0..578 | 131Hz +0.6dB@3
Classic Rising Scream | normal | -19.7 | 16>80@16>80 | 0/12/15 | 3 | 61 | 0..673 | 65Hz +0.0dB@3
Classic Rising Scream | accent | -19.8 | 80>118@16>118 | 0/12/15 | 3 | 61 | 0..719 | 65Hz +0.0dB@3
Fast Rave Scream [knobs only] | normal | -16.6 | 118>118@1>24 | 0/15 | 1 | 41 | 0..461 | 65Hz +0.0dB@3
Fast Rave Scream [knobs only] | accent | -16.6 | 24>126@6>24 | 0/15 | 1 | 41 | 0..486 | 65Hz +0.0dB@3
Fast Rave Scream | normal | -34.3 | 24>88@9>88 | 0/15 | 2 | 41 | 0..3553 | 785Hz +18.0dB@3
Fast Rave Scream | accent | -35.8 | 88>126@9>126 | 0/15 | 2 | 41 | 0..4854 | 785Hz +18.1dB@3
Descending Scream [knobs only] | normal | -16.8 | 126>126@1>16 | 0/15 | 1 | 41 | 0..463 | 65Hz +0.0dB@3
Descending Scream [knobs only] | accent | -16.8 | 16>131@6>16 | 0/15 | 1 | 41 | 0..485 | 65Hz +0.0dB@3
Descending Scream | normal | -29.7 | 16>93@6>16 | 0/15 | 2 | 41 | 0..3679 | 4447Hz +18.9dB@3
Descending Scream | accent | -29.8 | 16>131@6>16 | 0/15 | 2 | 41 | 0..4992 | 6017Hz +18.8dB@3
Long Evolving Scream [knobs only] | normal | -21.5 | 16>89@6>23 | 0/15 | 1 | 21 | 0..553 | 131Hz +0.6dB@3
Long Evolving Scream [knobs only] | accent | -21.5 | 16>127@6>23 | 0/15 | 1 | 21 | 0..584 | 131Hz +0.6dB@3
Long Evolving Scream | normal | -19.7 | 16>63@47>63 | 0/8/15 | 3 | 61 | 0..600 | 65Hz +0.0dB@3
Long Evolving Scream | accent | -19.8 | 75>89@47>89 | 0/8/15 | 3 | 61 | 0..703 | 65Hz +0.0dB@3
Accented Scream [knobs only] | normal | -20.9 | 107>107@1>8 | 0/15 | 1 | 21 | 0..464 | 131Hz +0.6dB@3
Accented Scream [knobs only] | accent | -20.9 | 8>117@6>8 | 0/15 | 1 | 21 | 0..578 | 131Hz +0.6dB@3
Accented Scream | normal | -20.4 | 8>40@6>8 | 0/15/12 | 3 | 21 | 0..605 | 131Hz +0.6dB@3
Accented Scream | accent | -20.1 | 8>117@10>8 | 0/15 | 3 | 21 | 0..319 | 327Hz +3.3dB@3
```

Findings from the table:

- Low + band modes keep or gain level against the plain patch (for example Rubber Squelch
  -15.9 -> -15.0 dB, Screaming Acid -21.3 -> -19.5 dB) and lift the loudest partial by 3 to
  9 dB with a pulse source (Hard Acid 262 Hz +9.2 dB).
- Band pass modes give the real scream spectrum: loudest partial 13 to 22 dB over the
  fundamental at 0.8 to 6 kHz (Experimental SID Acid 2943 Hz +21.6 dB, Descending Scream
  4447 Hz +18.9 dB). They cost 9 to 19 dB of level (Nasal Acid -16.6 -> -26.7 dB, Fast
  Rave Scream -16.6 -> -34.3 dB).
- Rising modes reach the peak late and hold it (Classic Rising Scream maximum at frame 16,
  Long Evolving Scream at frame 47).

## Not possible on the emulated SID (measured, not faked)

- Self-oscillating resonance and a screaming resonance peak in low pass: resonance 0 -> 15
  is 0.6 dB.
- Filter overdrive or saturation: the classic reSID 8580 filter is linear.
- Level make-up for band pass modes: the voice sustain is already 14 of 15, so the 9 to
  19 dB loss stays. Raise the other voices' relation in the mix instead.
- Oscillator sync or ring modulation on the 303 voice inside these modes: both need a
  second voice (the SID-only effects module covers those).
- A new scream on a slid note: the slide command does not restart the filter program. A
  rise needs a held step (tie or slide instrument) long enough for the rise time.

## Not done

- No browser check through the MCP and no listening test; the numbers above are headless.
- No scream gesture lists for the performance engine (`sid303Performance.ts` belongs to
  another task).
- The 6581 model was not measured.
