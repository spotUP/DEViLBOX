---
date: 2026-12-28
topic: Up Rough Ting on the 68060: the savings that change the sound, as listening pairs
row: TING-SOUND-CHOICES
status: pairs rendered on the host; no 68060 code written; owner listens and chooses
---

# Up Rough Ting: cheaper effects, listening pairs

## The hard answer first

With EVERY form below accepted, all seven effects come to about 639 counted cycles a stereo sample, 36.6 percent of a
block counted, from 1972.8 (112.8 percent counted) today. Carried to the machine by the ratio of today's reading (about 210)
this is **about 88 to 97 percent: the goal of 85 is NOT reached, it is missed by 3 to 12 points**, and this forecast is an
estimate on an estimate. Without the half rate and the mono path the small ones together give only about 97 counted, some
185 on the machine: the two structural forms carry nearly all of it. The Phaser with 4 stages is the worst trade by far
(7 dB under the sound for 1.3 points at half rate); without it the forecast is about 90 to 99.

What every figure is:
- **Cycles**: worked out by hand from the instruction counts of the earlier reports and the counted table of
  `ting-phaser-2026-12-28.md` (1 an instruction, 2 a multiply). NO form here was written in 68060 assembly, none ran on
  Musashi, none on the Amiga. 1 cycle a stereo sample = 0.0572 points of a block.
- **Machine forecast**: two readings of "about 210": it holds the 29 points of no effect (effects 181, 1.6 a counted
  point) gives 29 + 181 x 0.324 = 88; it is the effects alone (1.86 a counted point) gives 29 + 210 x 0.324 = 97.
- **Difference**: measured on the host from the C core, sample by sample against the wet sound of the unchanged form, at the
  place where the two fit best (a form with a shorter delay is shifted by up to 21 samples, 0.7 ms; "as it stands" is in the
  measured file). Loop: two bars at 120 BPM twice and 3.5 s of tail, synthetic (kick, snare, hats left, bass, chord stabs
  right), 28604 Hz, peak 3600 of 8192, all knobs at 128, effect bus only.

## The pairs, most cycles for the least change first

Order: cycles saved divided by the difference as a part of the sound. Folder: `~/Desktop/DEViLBOX Up Rough Ting cheaper effects/`
(20 WAVs and `Read me.txt`).

| # | Form | saves, cycles a stereo sample | points of a block, counted | difference under the wet sound | level change | worst 25 ms step |
|---|---|---|---|---|---|---|
| 1 | Filter with one product a multiply | 80 (and about 40 more in the low pass behind the Distortion, a guess by proportion) | 4.6 (+2.3) | 59.8 dB | 0.00 dB | 0.0 dB |
| 2 | Distortion, Compressor and Filter on the mono sum of the send (the Phaser makes it stereo again) | about 359 (half of 100.1 + 198.3 + 66.5 + 364.7, less 6 for the sum) | 20.5 | 28.5 dB on this loop; grows with how far the send is panned | +0.12 | 0.0 |
| 3 | All seven at half rate, 14302 Hz, a half band of 15 taps down and up | about 1020 (1972.8 -> 952: each effect half, the Reverb 602 -> 217 because its tank already runs at that rate and its rate filters go, 50 for the half bands) | 58.4 | 13.9 dB all seven; Reverb alone 41.2, Phaser alone 16.9 | +0.23 | -1.3 |
| 4 | Reverb with half the rate-filter taps (12 down, 6 a sample up) | about 70 | 4.0 | 33.8 dB | -0.01 | -0.4 |
| 5 | Reverb spring with 12 stages | about 54 | 3.1 | 22.7 dB | 0.00 | -0.3 |
| 5b | Reverb spring with 16 stages | about 36 | 2.1 | 23.1 dB: no better than 12 | 0.00 | -0.2 |
| 6 | Chorus reads the nearest tap | about 20 | 1.1 | 22.7 dB | +0.04 | -0.1 |
| 7 | Reverb's moving line read at the nearest place | about 7 | 0.4 | 28.4 dB | +0.01 | 0.0 |
| 8 | Phaser with 4 stages | about 44 | 2.5 | 6.8 dB: two notches for three, another phaser | +0.70 | -10.0 (a notch, not a gap) |

Form 4 is void when form 3 is taken (no rate filters are left). At half rate the savings of 1, 2, 6 and 8 are halved; 5 and
7 stay (the tank's rate does not change).

| Together | counted cycles | counted percent | difference | machine forecast |
|---|---|---|---|---|
| Today | 1972.8 | 112.8 | - | about 210 (owner's reading) |
| The small ones (1, 4, 5, 6, 7, 8) | about 1658 | 94.8 | 6.8 dB (the Phaser) | about 181 to 205 |
| Everything but the 4 stage Phaser | about 661 | 37.8 | 12.6 dB | about 90 to 99 |
| Everything | about 639 | 36.6 | 6.1 dB | about 88 to 97 |

## Checks

- The trial copy with every switch off gives the same bits as the untouched core: the five "before" renders have the same
  hashes from both builds (00c4c76c, 4a9e256f, 7491e4f7, d7c53c82, db157e0d).
- Dropouts: each pair compared in 25 ms steps. No step of any new form is more than 10 dB under the old one; no new silent
  step inside the loop (Phaser, Filter, Chorus have 36 silent steps in both forms: the rests of the loop).
- Clipping: no WAV sample at full scale (peaks -2.9 to -17.6 dB; the Reverb files are quiet because its wet sound is).
  Inside the effects no sample reaches the limit, except 4 samples in "the small ones together" and 1 in "everything
  accepted" (the 4 stage Phaser is 0.7 dB louder); the old form: 0.
- Equal loudness: each "after" is scaled by its measured level change; one file gain (3.52 dB) for all.
- Tails: last half second the same as before in every pair (all seven: 1.8 against 1.8 to 2.0 steps of 14 bit, the Reverb
  still ringing). The earlier warning that the one product Filter does not end in the full chain was NOT seen in 3.5 s; a
  longer silence was not run.

## Not done, not proven

- No cycle figure is counted on Musashi; each form needs its assembly first. The half rate figure leans on two guesses: 50
  cycles for the half bands, and the Reverb without rate filters (the render kept the core's 12 tap filters at factor 1, so
  the heard Reverb at half rate is a little duller than the form that was costed).
- The spring forms differ from `ting-reverb-tank-2-2026-12-28.md` (6.2 and 8.7 dB there, 22.7 and 23.1 here): there the
  difference was taken as it stands, here at the best place (as it stands: 10.5 and 12.9), and the spring knob stood elsewhere.
- Half rate changes more than the band: knob glides and the 10 ms fades are worked out from the rate and were not checked one by one.
- The loop is synthetic, not a song of the owner; the mono form depends on the panning of the real send.
- If 85 must hold: the next candidates, not rendered, are the Reverb without its spring (about 72 more at 12 stages) and the
  low pass behind the Distortion left out when its colour is open.

## Files

- `thoughts/spot/reports/ting-sound-choices-2026-12-28.pairs.c`: the program (loop, render, measurements, WAVs).
- `thoughts/spot/reports/ting-sound-choices-2026-12-28.trial.patch`: the switches, against `up-rough-ting/core/ur_fx.c` and
  `ur_voice.c`. For a COPY only; never apply to the core. Build: copy the core, apply, `cc -O2 -I. pairs.c ur_fx.c ur_voice.c ur_pack.c tinfl.c -lm`.
- `thoughts/spot/reports/ting-sound-choices-2026-12-28.measured.txt`: the full output of the run.
