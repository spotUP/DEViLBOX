---
date: 2026-12-28
topic: Up Rough Ting on the 68060, round 2 of the savings that change the sound
row: TING-SOUND-CHOICES-2
status: trial forms in a scratch copy, counted on Musashi, pairs rendered on real riddims; repo source unchanged; nothing on the Amiga
---

# Up Rough Ting: cheaper effects, round 2

## The hard answer first

Goal: 949 counted cycles a stereo sample -> 615 (334 off). **Only the set with every choice of this round reaches it, with
nothing to spare (602 as counted; about 616 with the kit's real block lengths), and its Reverb is another reverb.** The set
without the two-line Reverb misses by about 33 to 63 as counted and reaches only by an estimate (Reverb loop in assembly).
The one cut that would reach alone, all effects at a quarter of the rate (about 362 by estimate), could not be built: the
core does not run under 8000 Hz. Counted cycles are a plan: no figure here is from the Amiga.

## Method

- Scratch copy of `up-rough-ting/core`, `amiga` and the check tool, with `ting-asm-2.patch` applied (the 949 state), then
  compile switches `TV_*` (`.trial-edit.py`). Switches off: the tool gives the known rows (Reverb 696.5, Half rate 112.7...).
- Count: `tools/up-rough-ting-fx-check.py`, 12 seeds, 1 an instruction, 2 a multiply. Column "68060" of a trial is the trial
  as built: new C beside the present assembly. "In assembly" is an estimate: the C figure times 0.72 (Reverb, 696.5 / 964.6)
  or 0.83 (half band, 112.7 / 135.3), or the parts named.
- Sound: host render of the effect bus, all knobs at 128, 8 s of `slengteng softsynths.wav` / `bambam softsynths.wav`
  (Desktop, DEViLBOX riddim softsynths; 28604 Hz, peak 3600 of 8192) and 3.5 s of tail. "Before" = the form the owner
  passed (the scratch copy with all switches off). Difference = after minus before at the best place (0 to 71 samples),
  under the wet sound of before.

## The choices (cycles a stereo sample of the sound)

| # | Choice | saved, as built (counted) | saved, in assembly (estimate) | difference under the sound | level | 50 ms steps, worst |
|---|---|---|---|---|---|---|
| 1 | Controls every 128 samples (UR_VOICE_BLOCK 32 -> 128) | 125.6: Delay 26.9, Reverb 15.8, Filter 15.0, Distortion low pass 10.6 and bend 4.1, Chorus 8.7, Compressor 6.0, Phaser 8.2, half band 30.5. All in the present assembly, C = 68060 hashes [OK] | the same; about 112 in the kit (286 samples = 3 blocks, not 2.2) | 19.1 dB (all seven) | -0.64 dB | -2.8 / +0.3 |
| 2 | Reverb tank at a quarter of the rate (7151 Hz): two samples averaged in, a straight line out | 120.5 (696.5 -> 455.5 a sample of the effect; the loop is C) | about 160 (tank 174, about 14 for the way in and out) | 7.8 dB (Reverb alone) | +0.14 | -1.6 / +0.9 |
| 3 | Reverb tone filters with one pole each (one product) | 34.7 (696.5 -> 627.2; it loses the four-loop form); C against C 118 | about 60 (139 -> about 20 a tank sample); 30 with choice 2 | 10.4 dB | -0.41 | -1.0 / 0.0 |
| 4 | Reverb with two lines and two diffusers | C against C 52.4 (964.6 -> 859.8) | about 38; 19 with choice 2 | the difference is 2.9 dB LOUDER than the sound | +1.59 | -3.7 / +10.8: another reverb |
| 5 | Reverb spring with 6 stages | C against C 29.6 (964.6 -> 905.5) | about 21; 11 with choice 2 | 23.4 dB | 0.00 | -0.1 / +0.1 |
| 6 | Half band of 7 taps (8931, -739) | 7.9 (112.7 -> 104.8, C against the present assembly) | about 25 | 32.3 dB (all seven) | +0.03 | -0.4 / +0.2 |
| 7 | Half band without multiplications (1 2 1 down, straight line up) | 38.0 (-> 74.7; with choice 1: 44.5) | about 50 | 27.8 dB | +0.05 | -0.7 / +0.3 |
| 2+3+4+5 | All four Reverb choices | 180.8 (696.5 -> 335.0, nearly all C) | about 214 (C 371.5 x 0.72) | 3.4 dB louder than the sound | +1.26 | -3.9 / +10.4 |
| 8 | All effects at a quarter of the rate | NOT BUILT | about 362: every row but the half band halves (836.5 / 2), a second half band costs about 56 | not rendered: `ur_voice_init` holds the rate to 8000 Hz at least; the trial through the present core had 25 silent steps and was thrown away | | |

Larger cuts looked at and dropped, with the reason:
- One filter with one pole for the Filter and for the low pass behind the Distortion: both have a resonance peak at the
  middle of their knobs (q 1606 and 2500); one pole has none. Not a cheaper form, another effect.
- Leaving out the idle half of the Filter (the high pass at 20 Hz while the knob is left, the low pass open while it is
  right): free in sound, but saves nothing at the middle of the knob, where both filters peak and where the cost counts.
- Phaser and Chorus on one side (13 to 44, 12 to 40 from the earlier report): not built this round, estimates unchanged.

## Sets

| Set | counted cycles (goal 615) | reaches | sound, slengteng / bambam |
|---|---|---|---|
| Now (the form that passed, with ting-asm-2) | 949.2 | - | - |
| B: 1 + 2 + 3 + 7 tap half band | about 678 (rows added up; this mix was not counted in one run) | NO, 63 short | 7.0 / 4.9 dB under, -1.3 dB, steps to -5.1 |
| B with the half band without multiplications | about 648 | NO, 33 short | not rendered as a set |
| B, Reverb loop written in assembly | about 592 (estimate) | by estimate only | as B |
| B + Phaser and Chorus on one side | about 510 to 570 (estimates on estimates) | by estimate only | not rendered |
| A: every choice (1 to 5 and 7) | 602.4 as built (bend 23.7, low pass 42.6, Compressor 23.0, Filter 84.5, Phaser 89.7, Chorus 80.0, Delay 65.6, Reverb 149.0, half band 44.5); about 616 in the kit's blocks; about 570 with the tank in assembly | YES, by 12, or on the line | difference 4.0 / 2.5 dB louder than the sound, +2.4 / -1.0 dB, steps -7.5 to +14.7: the Reverb is another one |

## Checks on the files (50 ms steps, on what is in each WAV)

18 WAVs (2 riddims without effects, 3 before, 13 after) in `~/Desktop/DEViLBOX Up Rough Ting cheaper effects round 2/` and `Read me.txt`. Every file: 0 new silent steps
(after under -80 dB where before is over -60), 0 new holes (a step 20 dB under both neighbours that before has not),
0 click steps (largest jump between two samples over 3 times before's in the same and the next steps, or over 1.5 times
before's largest), 0 samples at full scale; peaks -3.1 to -22.1 dB; inside the effects 0 samples at the limit. One file gain
(3.98 dB) for all; each after scaled to the level of its before. Full numbers: `.measured.txt`.

## Not done, not proven

- No trial form is written in assembly; "as built" mixes new C with the present assembly. Nothing ran on the Amiga.
- Choice 1 also slows every knob glide four times (they count blocks); the constants were not changed. Its 19 dB is with
  still knobs (compressor and LFO steps move once in 128 samples).
- Choice 3: the tail ended in 3.5 s (last half second 0.0); a longer silence was not run. Knob moves were not tried on any form.
- Set B was counted by adding rows, not in one run. The one-pole and quarter forms were measured with knobs at 128 only.
- The two-line Reverb was not tuned: lines 2 and 4 (271, 1051) and diffusers 3 and 4 as they are; another pick may sound better.

## Files

- `ting-sound-choices-2-2026-12-28.trial-edit.py`: the switches, for a COPY of the core with ting-asm-2.patch applied; never the repo.
- `.render.c`, `.pairs.py`: render and measurements. `.measured.txt`: all counted rows and all pair numbers.
