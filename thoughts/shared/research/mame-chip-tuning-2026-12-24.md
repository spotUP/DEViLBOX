---
date: 2026-12-24
topic: Pitch of the C352, ICS2115, RF5C400, RolandSA and YMF271 synths
status: code done, uncommitted; owner ear test open
---

# MAME chip synths at the right pitch

Measured on the modules in `public/mame`, headless, by autocorrelation of the output
after a low-pass filter. Values in Hz; the number in brackets is the error in cents.

## Before

| Chip | C-3 (130.81) | A-3 (220.00) | E-4 (329.63) | C-5 (523.25) |
|---|---|---|---|---|
| RolandSA | 156.26 | 156.26 | 156.26 | 156.26 |
| ICS2115 | 94.27 | 141.90 | 254.39 | not measurable |
| RF5C400 | silent | silent | silent | silent |
| C352 | 5.84 (-5384) | 9.82 (-5384) | 14.71 (-5384) | 23.35 (-5384) |
| YMF271 | 16.11 (-3625) | 27.46 (-3602) | 41.01 (-3608) | 65.18 (-3606) |

The RolandSA row used a noise ROM: its idle parts masked the note (note level 0.00133,
idle level 0.00142), so the measured pitch is that of the idle parts. With an empty ROM
the note was silent. The ICS2115 row is a distorted wave, and the lock of the measurement
on it is weak: another measurement without the filter gave 1437, 332, 472 and 751 Hz.

## After

| Chip | C-3 | A-3 | E-4 | C-5 |
|---|---|---|---|---|
| RolandSA | 130.89 (+1.0) | 219.85 (-1.1) | 329.43 (-1.0) | within 5 cents (regression test) |
| ICS2115 | 130.83 (+0.2) | 220.00 (0.0) | 329.59 (-0.2) | 523.25 (0.0) |
| RF5C400 | 130.76 (-0.7) | 219.95 (-0.4) | 329.40 (-1.2) | 522.90 (-1.2) |
| C352 | 130.83 (+0.2) | 220.00 (0.0) | 329.64 (0.0) | 523.27 (+0.1) |
| YMF271 | 130.83 (+0.2) | 220.14 (+1.1) | 329.80 (+0.9) | 522.98 (-0.9) |

The filtered measurement gave a false 37.38 Hz for RolandSA C-5 (fold-back in the bright
test wave). The regression test measures that note correctly. RolandSA note level is now
0.127 against an idle level of 0.00142 with the noise ROM.

## Causes and fixes

- **RolandSA**: the exponential phase table was indexed with a linear frequency. The index
  is now 4096 * log2(4 * samples per tick), and all presets loop one 256-sample cycle.
  The volume offset of velocity was inverted, and exponential envelope speeds were written
  as if linear, so a note never rose above the idle parts.
- **ICS2115**: the 8-bit default wave was read as 16-bit, and its length (512) was ignored.
- **RF5C400**: end address in bytes instead of words, loop length 0, fastest decay, a silent
  pan value and a wrong encoding of the frequency register.
- **RF5C400Synth.ts**: two register writes that worked around those faults are gone (pan, and
  the fixed 0x7000). Note off now sends the current note instead of 0.
- **C352**: 256-sample wave with a frequency value meant for a much shorter cycle. The default
  wave is now 16 samples per cycle.
- **YMF271 pitch**: block and frequency number were three octaves too low.
- **YMF271 detune**: added in the C++ (operator parameter and panel knob). It uses the OPM/OPN
  detune table; that the YMF271 uses the same table is an assumption, noted in the source.
- **YMF271 knobs** (row YMF271-KNOB-SCALE, owner decision): `setParameter` takes the register
  value the panel shows. The TypeScript side no longer divides. LFO Frequency goes to 255,
  Waveform to 6 (7 is external PCM, which the port does not have). Songs already saved with
  this chip sound different.

## Regression test

`src/engine/mame/__tests__/chipsPlayInTune.test.ts` runs on the shipped modules: four notes
within 5 cents and a slide per chip, RF5C400 note off, RolandSA level, velocity and release,
YMF271 detune, and 16 YMF271 knobs at bottom, middle and top.
44 of 44 pass; with three related files 99 of 99 passed before the last edit of the test (a bound
on the search loop of the pitch measurement, which never ended on a sound without a peak).

Against the old modules 44 of 44 fail. The 28 sound cases fail on measured values (C352 about
3000 to 4300 cents off, YMF271 2200 to 3600, ICS2115 280 to 740, RF5C400 and RolandSA silent, detune 0 Hz). The 16
knob cases fail only because the old module has no `getParameter`, so they do not prove the
old knob fault by a value.

## Limits

- No Roland ROM was available. The root pitches of real ROM waves are unknown, and every
  preset loops the first 256 samples.
- C352 notes stop rising at one sixteenth of the output rate (3000 Hz at 48 kHz).
- RF5C400 writes velocity as an attenuation, so velocity 127 is the quietest (level about
  0.0014). Not changed: a fix raises the level by about 35 dB.
- YMF271 note on rewrites the total level of all operators, so the Total Level knob acts only
  on notes that already sound.
- `loadROM` in C352, ICS2115 and RF5C400 writes the default wave over the start of a real ROM and
  points every voice at it, so a loaded ROM is not heard through notes (read in the source, not run).
- C352 note off releases the first active voice, not the voice of the note.
- The `controlChange` message of `public/mame/YMF271.worklet.js` still divides by 127. No
  sender was found in the source.
