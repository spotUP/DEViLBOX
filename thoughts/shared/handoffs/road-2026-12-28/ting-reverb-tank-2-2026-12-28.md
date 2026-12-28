# Up Rough Ting Reverb: tank and the loop around it, 68060, same bits (row TING-REVERB-TANK-2)

Date 2026-12-28. Not in the checkout: handed back as `thoughts/spot/reports/ting-reverb-tank-2-2026-12-28.patch`, made on top of
`ting-voice-render-2026-12-28.patch` (a fresh copy of the working tree, that patch, then this one: `git apply --check` passes and
the three files come out byte for byte as the ones that were checked). Files: `up-rough-ting/amiga/tg_tank.s`,
`up-rough-ting/core/ur_voice.c` (only inside `#ifdef UR_FX_ASM`; one `#define lfo_step per_sample` in the other branch, the same
tokens after the preprocessor), `tools/up-rough-ting-fx-check.py` (text of the help only).

**All cycle figures are COUNTED, NOT HARDWARE**: Musashi, 1 an instruction, 2 a multiply, 38 a divide, no pairing, no cache, for
one stereo sample at 28604 Hz. Nothing ran on the A1200. Because the count knows no pairing, reordering for pairs cannot show in
it and none was done for its own sake; every gain below is fewer instructions, memory reads or divides.

## Counted again first (before this patch, 672.5 in all)

A count by address (the check's own counter with a table by symbol, scratch only), Reverb row, kit setting, 12 seeds:

| Part | Counted cycles a stereo sample |
|---|---|
| Tank in tg_tank.s (`tank`: spring 126, way up to the sound's rate 97, all-passes about 72, four lines about 78, way out about 19) | 391.8 |
| Two tone filters (`tone`) | 94.5 |
| Way down to the tank's rate and rumble (`tg_tank_rate`) | 45.5 |
| `reverb()` in C: the loop over the samples, the calls, fold_taps in each block | 73.7 |
| `ur_voice_render` with `controls()` in it | 15.9 |
| `tg_out` 15.8, `tg_in` 9.8, `tune_from` 1.9, small ones 1.2 | 28.7 |
| 64 bit helpers of libgcc called once a block (`__divdi3`, `__muldi3`: controls(), the LFO step) | about 22 |

So the older "about 370 tank, about 174 C" was: 532 in assembly (tank with both rate filters and the tone filters), 140 in C,
of which 49 is work done once a block of 32, not once a sample.

## What changed (all the same bits)

| Change | Counted gain a sample |
|---|---|
| Spring, 24 stages: each value is written as the pointer moves on and worked on in place (18 instructions for two stages, 21 before) | 18 |
| New `tg_reverb` in tg_tank.s: the whole per-sample loop of `reverb()` (l + r made small into the ring, the count, the sine for the moving line, the call of `tg_tank_rate`, the wet sound out of `ahead`), 32.0 where the C took about 62 | 30 |
| `fold_taps()` once for a rate, not in each block (kept in a static next to `reverb()`, key: the rate) | about 6 (inside the 73.7 -> 9.1 + 32.0 of reverb) |
| SMALL (the C's `small()`): 2.0 is added first so one compare finds both ends, 6 instructions for 7; three uses a tank sample | 1 |
| First all-pass: its hold left out. By arithmetic: what goes in is at most ROOM/16 and .6 of what the line holds, which stays inside ROOM from any state the C can leave | 2 |
| The tone filters go straight to the spring: no second load of the three constants and of the sample | 2 |
| `ramp()`: a ramp that stands sets step 0 without the divide (0 / n) | 2.4 (Reverb; also Delay, Filter) |
| `controls()`: `left == 0` gives move 0 without the 64 bit multiply and divide | about 10.4, every effect |
| The LFO step (`per_sample()`, a 64 bit divide) once for a speed and a rate, not in each block | about 8.7, every effect |

## Result, counted (12 seeds, `--tank`)

| Effect | C on 68060 | before (voice render patch) | after | same bits |
|---|---|---|---|---|
| Reverb | 823.8 | 672.5 | **602.0** (-70.5, 10.5 %) | [OK] 12 of 12 |
| Delay | 244.6 | 206.3 | 184.6 | [OK] 12 of 12 |
| Filter | 450.2 | 381.8 | 364.7 | [OK] 12 of 12 |
| Distortion low pass | 273.6 | 214.3 | 198.3 | [OK] 12 of 12 |

Where the Reverb's 602 now lie (about; the count by address was taken one small change earlier): tank 369 (spring 108, way up
97), tone filters 94.5, way down 45.5, tg_reverb 32, reverb() 9, voice render 15, tg_out 15.8, tg_in 9.8, the rest 11.

Without `--tank`: all five rows [OK], figures unchanged (100.1, 216.9, 66.5, 68.3, 280.1): those rows run ur_fx.c, not the voice
section.

## Mutants (each ends with 1)

| Call | Wrong | Result |
|---|---|---|
| `--tank --mutant 7` | tg_reverb: the place of the moving line times 2, not 4 | Reverb [ERROR] 4 of 4, exit 1; the other rows [OK] |
| `--tank --mutant 8` | SMALL adds one too many | Reverb [ERROR] 4 of 4, exit 1 |
| `--tank --mutant 9` | spring: the second stage adds the wrong neighbour | Reverb [ERROR] 4 of 4, exit 1 |
| `--tank --mutant 1`, `2`, `3` | as before | Reverb [ERROR] 4 of 4 each |
| `--mutant` without `--tank` | as before | Chorus, Phaser [ERROR] |

No mutant for the three C changes that skip a divide (they give the 0 the divide gave, or the number kept from the same call) and
for the hold left out of the first all-pass (by arithmetic above; the 12 seeds include full-scale steps and agree).

## Looked at, not built (same bits, small or no gain in the count)

- Longer runs between wraps of the eight delay lines: the wrap test is 2 instructions a line (8 a sample in all). A run without
  tests needs the eight places in registers at once (7 address registers, 4 hold the sums of the lines), or a second copy of the
  tank for blocks without a wrap; the shortest line wraps every 41 tank samples, so 4 blocks in 10 would still take the tested
  copy: about 3 a sample for twice the code. Not built.
- Instruction pairing: not visible in this count, needs the A1200 to judge. The spring now alternates a store, a load and a
  subtract in front of each multiply.
- Way up, way down: 39 multiplies a tank sample is the least for these taps (earlier report); 12 counted for a folded pair is
  already load, load, two copies, add, subtract, two multiplies, two adds.
- Tone filters: 80 of their 189 a tank sample are the eight exact products, 32 the eight holds; the rest are shifts whose
  direction is read from the tuning.
- reverb() and voice render still spend about 24 a sample once a block (controls(), three tune_from, two ramps): C, left.

## Owner choices: forms that change the sound (NOT built)

Measured on the host: C core against changed C core, kit setting of the Reverb (only wet), 9000 blocks (10 s) of a saw bass, a
chord and noise hats with gaps for the tails. "Below" is the difference against the wet sound, sample by sample; for A, B and F
that figure says "another reverb", not "how much worse": an all-pass that is left out or moved turns the phase, the level stays
(+0.00 to +0.07 dB). Savings are worked out from the instruction count, not built.

| Form | saves a sample (worked out) | difference below the wet sound | largest step |
|---|---|---|---|
| A. Spring with 12 stages, not 24 | about 54 | 6.2 dB | 4178 of 32768 |
| F. Spring with 16 stages | about 36 | 8.7 dB | 3430 |
| B. Moving all-pass read at the nearest place, not between two | about 7 | 16.4 dB | 1903 |
| D. Tap 12 of the rate filter made to mirror (14729 -> 14730) | about 6.5 | 61.5 dB | 6 |
| C. Half of the lines' sum by a shift (rounds down, not towards zero) | about 1 | 83.9 dB | 2 |
| E. No holds inside the tank (three all-passes, four lines, the last one) | about 16 | none on this sound, same bits; on overload the values wrap instead of clipping | 0 |
| Half as many taps between the rates (earlier report) | about 70 | NOT measured, needs new tables | - |

A and F want a listening test (the spring's "boing" gets shorter); D and C are far below hearing; E is free on normal levels and
a loud crack when a tail overloads, so not advised.

## Not done, not checked

- A1200: nothing ran there. Program and disk not rebuilt.
- `tools/up-rough-ting-amiga.py --check` (whole program against the browser's core) not run with this patch; it links tg_tank
  already, so `tg_reverb` resolves.
- No unit tests, no wasm build, no TypeScript check: no TypeScript touched and the C outside `UR_FX_ASM` is the same after the
  preprocessor (read, not diffed as preprocessor output).
- The two statics (the folded taps; the LFO step) live outside `ur_voice`; two voice sections with different rates or LFO speeds
  in one program would make them again in turn (right, only slower). Into the struct when its layout is free.
