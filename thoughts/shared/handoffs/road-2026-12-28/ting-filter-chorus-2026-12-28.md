# Up Rough Ting: Filter and Chorus on the 68060, same bits

Row TING-FILTER-CHORUS-68060, 2026-12-28. Nothing here ran on the real Amiga. Every cycle figure is **counted** on Musashi by
`tools/up-rough-ting-fx-check.py` (1 an instruction, 2 a multiply, 38 a divide, no pairing, no cache), not a hardware figure.
Lines marked estimate are added up by hand. The dB figures are measured on the host from the C core.

## What was already tried, and not repeated

- Chorus: first assembly (cea9c06aa6, 377.8 -> 269.0), second trim (725020286a), one product for the line product
  (685fb43ddd, 256.1). The split shift of the trial was not taken.
- Filter: no assembly existed. The one product filter (`exact = 0`) was tried in the one-product round and taken out of the
  Filter and the Distortion low pass, because the tail does not end in the full chain. Not put back.
- FPU, double and 16 bit kernels of `mul` exist in `up-rough-ting/amiga/measure/tk_kernels.s` and wait for machine numbers.
  By the manual the exact FPU form is not below the 10 counted cycles of the two product form. Not repeated.

## What went in (same bits as the C core)

| Effect | before | after | block of 572, percent of 20 ms |
|---|---|---|---|
| Chorus | 256.1 | 216.9 | 14.6 -> 12.4 |
| Filter (low pass + high pass) | 450.1 (C) | 403.5 | 25.8 -> 23.1 |
| Delay, Reverb, Distortion, Compressor, Output compressor, Phaser | unchanged | unchanged | all [OK] |

Together 85.8 counted cycles a stereo sample, 4.9 points of a block. On the machine figure of 210 to 222 percent this is about
8 to 9 points if the machine ratio holds (estimate). The goal of 85 is not reached by same-bit work on these two.

Chorus (`tg_fx.s`):
- THIRD (18918/32768) is one product: (a*18918+16384)>>15 = (a*9459+8192)>>14, and |a| <= 131072 on that path.
- When both ramps (feedback, in) stand for the block, the loop reads the two values instead of stepping them.
- The shifts by 12 are one shift by a register instead of two.

Filter (`tg_filter` in `tg_fx.s`, called from `filter_still_as` in `ur_voice.c` under `UR_FX_ASM`):
- `filter_run()` by hand, 16 loops (high or low, held to ROOM or not, shift up or down, even or not), no test in the loop.
- Held loops: one range test for band + 2 steps; the half way value is then within ROOM too. The two clamps are out of line.
  This needs low and band within ROOM at entry; the C side checks it and takes the C loop otherwise (settle() can leave more).
- The same loop now also serves the exact filters of the Delay and of the Distortion low pass.

## Proof

- `python3.11 tools/up-rough-ting-fx-check.py --tank --work DIR`: Delay, Reverb, Filter [OK] over 12 seeds, exit 0.
- Without `--tank`: Distortion, Chorus, Compressor, Output compressor, Phaser [OK] over 12 seeds, exit 0.
- `--tank --mutant`: Filter [ERROR] 12 of 12 (the kept lows are 1 off), exit 1.
- `--mutant`: Chorus [ERROR] 12 (9460 for 9459), Phaser [ERROR] 12, exit 1. Before this row the Chorus mutant did not fail:
  its wrong number sits in the two product loop `ch_two`, which no seed reaches.
- `--mutant 2`: Chorus [ERROR] 12 with only the loop for standing ramps wrong, so that loop is reached and checked.

## Where the rest of the Filter sits (counted profile, one seed, a stereo sample)

Two filter loops about 255 (66 and 61 a filter sample, estimate from the profile of the first version), in and out of
`ur_voice_render` 57, the gain loops of `scaled()` 39, `small_enough` 19, memset 12. The in/out part is common to Delay,
Reverb and the Distortion low pass; an assembly form of it would help all four. Not started (outside the named loops).

## Owner choices: forms that change the sound (NOT put in)

Difference measured on the host: C core against the changed C core, 3000 blocks of a bass, a chord and a hat, both knobs in
the middle. Cycles saved are estimates, not counted.

| Form | saves, cycles a stereo sample (estimate) | difference below the sound |
|---|---|---|
| Filter with one product a multiply | about 80 of 403 | 58.8 dB, largest step 47 of 32768. Warning: the earlier round found the tail does not end in the full chain |
| Chorus reads the nearest sample of the line, no blend of two | about 20 of 217 | 23.6 dB |
| Chorus does not keep the lows apart | about 30 of 217 | 5.9 dB: another sound, not advised |
| Mono path, half rate, one 16 bit coefficient, knob ramps once a block | see ting-68060-all-effects report, A, B, D, E | not measured here |

## Open

- Not measured on the A1200. The Amiga program and the disk were not rebuilt; `tools/up-rough-ting-amiga.py` already links
  `tg_fx` with `tg_tank` and `tg_delay`, so `tg_filter` resolves. `up-rough-ting/amiga/measure/build.py` does not use UR_FX_ASM.
- `ch_two` of the Chorus is reached by no seed of the check (as before this row).
- Edited beyond the two named files, for the proof only: `up-rough-ting/amiga/tg_tank_check.c` (kind 3 = Filter) and
  `tools/up-rough-ting-fx-check.py` (row Filter, tg_fx in the tank link). `ur_voice.c` and the tool also carry the open change
  of TING-REVERB-RATE-FILTERS; that change is untouched.
