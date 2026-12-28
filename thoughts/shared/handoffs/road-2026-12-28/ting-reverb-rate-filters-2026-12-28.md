# Up Rough Ting Reverb: the two rate filters in 68060 assembly, same bits (row TING-REVERB-RATE-FILTERS)

Date 2026-12-28. Files: `up-rough-ting/amiga/tg_tank.s` (new entry `tg_tank_rate`, macro `UP`), `up-rough-ting/core/ur_voice.c`
(only inside `#ifdef UR_FX_ASM`: `fold_taps()`, the call), `tools/up-rough-ting-fx-check.py` (`--mutant 2`, `--mutant 3`).
Not committed. The C that the browser runs is not changed by one token.

**All cycle figures are counted, not measured**: Musashi, 1 an instruction, 2 a multiply, no pairing, no cache, for one stereo
sample of sound at 28604 Hz (the tank runs at half of it). Nothing ran on the A1200.

## Where the Reverb's 756.5 counted cycles went (before this change)

| Part | Counted cycles a sample | How it was found |
|---|---|---|
| Low pass down to the tank's rate, 24 taps for each tank sample (C) | 54 | compiler listing: 2 x 52 + 4 for a tank sample |
| Low pass back up, 2 sides x 2 samples x 12 taps (C) | 158 | compiler listing: 2 x 158 for a tank sample |
| **The two rate filters together** | **212 (28 %)** | sum; the fall after the change (below) agrees |
| Tank in tg_tank.s: 24 spring stages about 126, two tone filters about 75, 4 all-passes about 62, 4 lines about 68, way out and call about 38 | about 370 | added up by hand from the source, not exact |
| The rest in C: each sample into the ring, the wet sound out, level stage, the frame of the voice section | about 174 | what is left |

So the earlier "about 28 points for the filters inside the Reverb" is these two low passes between the rates, not the tone filters.

## The change

The low pass has 24 taps that read the same from both ends, except one: taps 11 and 12 are 14730 and 14729 (the rounding of the
core's own sine table). Measured with the core's `ur_voice_init` on the host; a table made with an ideal sine mirrors fully,
which is why the first attempt (mirror or nothing) never ran.

- Way down: two samples that share a tap are added first: 12 multiplies for 24.
- Way up: the two samples between two of the tank are each other's mirror, so sum and difference of the samples times sum and
  difference of the taps give both: 12 multiplies for 24 on each side.
- The one pair that does not mirror: its difference (1) times its sample is added, one small multiply in each of the three sums.
- The rumble shift, the two tone filters and the tank follow in the same call (`tg_tank_rate`), so the kit's case has one call
  for a tank sample.
- Same bits by arithmetic: whole numbers summed in another order. Twice the sum is formed on the way up, so `fold_taps()`
  refuses when a sum could pass 2^30 (the taps of one place add up to 27276 of 32768 allowed) or when more than one pair
  differs; then the C loops run as before. It also runs as before when the tank is not at half the rate, when the rumble knob
  is not 0, or while a tone filter moves.

## Result, counted

| | C core on 68060 | 68060 assembly |
|---|---|---|
| Reverb before | 823.8 | 756.5 |
| Reverb after | 823.8 | **691.0** (-65.5, 8.7 % of the Reverb, 31 % of the two filters) |
| Delay | 244.6 | 226.7 (not touched) |

The two rate filters now cost about 146 counted cycles a sample (212 before).

Forecast for the machine, NOT measured: with the old measured pair (888 counted, 90.3 percent with 8 voices, 16 of it voices)
one counted cycle is 0.084 points. 756.5 gives about 79, 691 gives about 74 percent for 8 voices and the Reverb. The real 68060
pairs instructions and waits for memory, so the gain can be larger or smaller than the 5.5 points counted.

## Proof

- `python3.11 tools/up-rough-ting-fx-check.py --tank --work DIR`: Delay [OK], Reverb [OK], 12 seeds, assembly equal to the C core
  (sound, the row, its lines). The cost seeds and the first blocks of every seed take the new way (kit setting, rumble 0).
- `--tank --mutant` (a number of the tank), `--tank --mutant 2` (the way up one shift off), `--tank --mutant 3` (the way down one
  shift off), 4 seeds each: Reverb [ERROR] 4 every time. So the check sees each of the two new loops. (The Delay's number is off
  in all three and shows [ERROR] as well.)
- `python3.11 tools/up-rough-ting-fx-check.py --work DIR`: all five [OK], figures unchanged; `--mutant`: Phaser [ERROR].
- The whole Amiga program against the browser's core (`tools/up-rough-ting-amiga.py --check`): queued, see the ledger row.

## What is left in these filters, and what it costs

| Step | Counted gain a sample | Bits |
|---|---|---|
| Make the folded numbers once at init, not in each block of 32 (needs 28 ints in `ur_voice`; left because lane 060-LAYOUT-L4 has that struct open) | about 5 | same |
| Make the table mirror fully (tap 12: 14729 to 14730), no odd pair | about 8 | other: one tap by 1 of 14730, about -84 dB below the wet sound (worked out from the tap, not rendered) |
| Half as many taps (12 down, 6 for each sample up) | about 70 (worked out, not built) | other: the difference in dB was NOT measured in this lane; it lets more fold-back through around 7 kHz. Owner choice, needs a render first |

With the same bits the rate filters cannot go much below about 140: 36 multiplies for a tank sample are the least for these taps.
The larger part of the Reverb is the tank itself (about 370), which the lanes before this one worked on.

## Not done, not checked

- A1200: nothing ran there.
- The even-pair branch of `fold_taps()` (the odd pair at an even place) never runs with the core's taps; it is by arithmetic only.
- No vitest and no wasm build: the C outside `UR_FX_ASM` is unchanged. Type-check: no TypeScript touched.
- Patch `scratchpad/layout/layout.patch` (lane 060-LAYOUT-L4): the lines around the two old entries of tg_tank.s that it uses
  as context were left as they were, and new lines went in above them; not tried with `git apply --check`.
