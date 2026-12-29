---
date: 2026-12-28
topic: Up Rough Ting effect bus, savings that change the sound, round 3
status: pairs rendered, owner listens
---
# Up Rough Ting: sound choices, round 3

Goal: all seven effects in 615 counted 68060 cycles a stereo sample, with the same-sounding reverb.
Nothing in the repo source tree was changed. All work was on a scratch copy (`ting-asm-2.patch` + round 2 switches +
`ting-sound-choices-3-2026-12-28.trial-edit.py`). Nothing ran on a real Amiga.

## Result

| Form, all seven effects on | C | 68060 assembly build | C and assembly same bits | of a 20 ms frame |
|---|---|---|---|---|
| The kit as it stands (patch applied) | 1337.0 | 978.9 | yes, 12 seeds | 56.0 % |
| Base the owner passed, Reverb loop still in C | 917.1 | 676.2 | yes | 38.7 % |
| Base, Reverb loop in assembly (`tg_quick`) | 917.1 | **660.9** | yes | 37.8 % |
| Base + Phaser on one side | 844.1 | 616.7 | yes | 35.3 % |
| Base + Chorus on one side | 857.1 | 629.0 | yes | 36.0 % |
| Base + Phaser and Chorus on one side | 776.2 | **577.4** | yes | 33.0 % |

Base = controls every 128 samples + Reverb tank at a quarter rate + one-pole Reverb tone + half band without multiplications.
Only the last row reaches 615. Phaser alone misses by 1.7. Question 3 (everything at a quarter rate) was therefore not done,
as the coordinator ordered.

## What is counted, what is estimated

- COUNTED: every number in the table. Each is ONE run: 40 calls of 572 samples through the real `ur_fx_render` with the real
  voice sections (Delay, Reverb, filters) linked in, on Musashi, 1 cycle an instruction, 2 a multiply, 38 a divide
  (new `--whole` mode of the check tool, in the scratch copy only). Knobs stand at the middle in the cost run; the
  bit compare runs use random knobs, lengths and levels.
- The one-run figure for the kit as it stands is 978.9, not the 949 of round 2: 949 was rows added up, and the rows miss the
  work between the effects. Round 2's guesses for the base (648 by rows, 592 with the loop in assembly) were too low: 660.9.
- ESTIMATED: nothing in the table. Counted cycles are a plan, not a timing: counted and real time differed by 0.95 to 1.4
  in earlier effects.
- NOT DONE: no run on an A1200; question 3; the trial forms are not in the repo.

## Question 2: the base, Reverb loop in assembly

`tg_quick` in `tg_tank.s` (scratch): the loop of `reverb()` for the quarter-rate tank (two samples averaged in, a straight
line out) with the rumble shift and the two one-pole tone filters, calling `tg_tank`.
- Reverb row (`--tank`, per sample of the effect): C 408.3, assembly 318.6, same bits over 12 seeds.
- Fault 1 (`--mutant 18`, one-pole product shifted by 1 in place of 2): caught in the Reverb rows and in the one run
  (12 of 12 seeds differ, exit 1).
- Fault 2 (`--mutant 19`, rounding toward zero of the straight line left out): NOT caught, and that is right: both terms are
  multiples of 1024, so the sum is always even and the rounding does nothing. The three instructions can go
  (Reverb row 318.6 -> 317.1). Not removed in the counted table.
- Moving the loop to assembly saves 15.3 of the one run (676.2 -> 660.9).

## Question 1: Phaser and Chorus on one side

Trial form: the effect joins `ONE_SIDE` (works on the sum of both sides); the assembly skips its right side block
(`TV_PH1`, `TV_CH1`). Rows per sample of the effect, base flags: Phaser 179.4 -> 92.1, Chorus 159.9 -> 82.5, same bits;
a fault (`--mutant 1`) is caught in both. In the one run: Phaser -44.2, Chorus -31.9, both -83.5.

Sound, measured (`.measured.txt`; "under" = dB the difference lies under "before", level before loudness matching):

| Pair | under | level | worst 50 ms step | width before | width after |
|---|---|---|---|---|---|
| slengteng, Phaser alone | 4.0 dB | -0.55 dB | -11.9 / +5.9 | -5.4 dB, alike 0.556 | -53.2 dB, alike 1.000 |
| bambam, Phaser alone | 6.4 | +0.45 | -6.6 / +3.5 | -8.3, 0.751 | -73.3, 1.000 |
| slengteng, Chorus alone | 5.4 | -0.44 | -6.8 / +3.6 | -7.0, 0.671 | -49.7, 1.000 |
| bambam, Chorus alone | 8.6 | -0.21 | -5.9 / +3.2 | -11.1, 0.857 | -69.3, 1.000 |
| slengteng, all seven, Phaser | 6.4 | +0.92 | -5.2 / +6.3 | -3.8, 0.420 | -4.0, 0.438 |
| slengteng, all seven, Chorus | 5.8 | +0.56 | -3.5 / +5.3 | -3.8, 0.420 | -3.4, 0.380 |
| slengteng, all seven, both | 2.9 | +1.98 | -6.2 / +6.0 | -3.8, 0.420 | -3.7, 0.401 |
| bambam, all seven, both | 5.4 | +1.59 | -1.1 / +4.6 | -2.8, 0.312 | -2.6, 0.288 |

Width = side against middle in dB; alike = correlation of the two sides. Riddims dry: slengteng -10.1 dB / 0.831, bambam -16.1 dB / 0.952.

Findings:
1. Alone, the one side form makes the whole output mono, the dry riddim included (width -50 dB or lower). That is a plain
   audible loss with one effect on.
2. With all seven on the width stays (within 0.4 dB): it comes from Delay and Reverb, and Distortion, Compressor and Filter
   already fold to the sum before the Phaser.
3. The difference signal is large in every pair (3 to 9 dB under "before"). The form is a different sound, not a close copy;
   the ear decides. With both on one side the bus is up to 2 dB louder before loudness matching (cause not measured).
4. 50 ms checks: no new holes, clicks or clipping. One silent step in "slengteng - Chorus - after" where "before" has a rest above -60 dB.

Not built, recommended next if finding 1 fails the listening: keep the side signal and run the effect on the middle only
(out = effect(middle) +/- side). Width of the dry riddim stays; cost about a handful of instructions per half-rate sample (estimate, not counted).

## Files

- Pairs: `~/Desktop/DEViLBOX Up Rough Ting cheaper effects round 3/` (16 WAV + `Read me.txt`).
- Beside this report: `.trial-edit.py` (the switches and `tg_quick`), `.count.sh` and `.count.txt` (every count, raw),
  `.pairs.py`, `.measured.txt`.
