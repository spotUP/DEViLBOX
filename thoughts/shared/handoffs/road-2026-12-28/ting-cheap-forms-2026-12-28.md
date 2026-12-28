---
date: 2026-12-28
topic: Up Rough Ting, the cheap forms of the effects built for real (row TING-CHEAP-FORMS-BUILD)
status: built in the tree, C and 68060 assembly bit equal on Musashi, NOT committed, NOT on the Amiga
---

# Up Rough Ting: the cheap forms, built

## The hard answer first

All seven effects cost 1014.7 counted cycles a stereo sample of the sound now, from 1972.8: 58.0 percent of a block counted,
from 112.8. That is 51 percent of before, NOT the 32 percent (639 cycles) the forecast of
`ting-sound-choices-2026-12-28.md` promised. Carried to the machine the way that report did it (29 points without effects,
effects 181 to 210 points today), all seven with 8 voices come to **about 122 to 137 percent of a block: the goal of 85 is
missed by far**, and only the Amiga can say the real figure. The forecast was wrong in three places, all now counted on Musashi:

| Part | forecast, cycles | counted | why |
|---|---|---|---|
| Reverb | about 156 (217 less spring and moving line) | 388.9 | the forecast took the rate filters for two thirds of the Reverb; the tank itself is about 750 cycles a sample of its own, and at 14302 Hz it still runs for every second sample of the sound |
| Half band down and up | about 50 | 137.8 | 2 sides x (8 products down + 8 up) for two samples is about 83 by hand; the rest is the copying around blocks of 32 in the check (the kit hands 572 at once, so the machine pays less of that) |
| Distortion, Compressor, Filter on one side | half | 0.55 to 0.87 of the stereo form at the same rate | the voice section's fixed work for a block (way in, way out, ramps) does not halve |

## What is built

Shared C core (`up-rough-ting/core/ur_fx.c`, `ur_fx.h`, `ur_voice.c`, `ur_voice.h`) and 68060 assembly
(`up-rough-ting/amiga/tg_fx.s`, `tg_tank.s`), together:

1. All seven effects at half the rate (14302 Hz). `ur_fx_render` takes two samples in, makes one for the chain through a half
   band low pass of 15 taps (Hamming; weights 10100, -2498, 762, -172 of 32768 a side, middle 16384), and makes two out through
   the same filter. Any block length: a sample without its pair and a sample made too early wait in `ur_fx` (`odd`, `before`,
   `behind`, `over`). `ur_fx_init(f, memory, rate)` still takes the rate of the sound and halves it for its hosts. The output
   compressor (`ur_fx_master`) stays at the rate of the sound.
2. Distortion (bend and its low pass), Compressor and Filter work on the sum of both sides (`ur_voice.mono`, one side through
   the voice section). While one of them fades in or out, the dry sound stays stereo and the wet sum goes to both sides.
3. Phaser with 4 stages. Chorus reads the nearest sample of its line. Reverb: spring with 12 stages, moving line read at the
   nearest place (`ur_voice.cheap`, set only by `ur_fx_init`: the browser's own voice section keeps its Reverb).
4. Reverb at 14302 Hz: its tank now runs at the rate of its sound, so the low pass down to the tank and up from it is left
   out (`bare` in `reverb()`), as the sound report said ("its rate filters go").
5. New in assembly: `tg_half_down`, `tg_half_up` (tg_fx.s). `tg_distortion` takes one side; `tg_gain` takes right = 0.

Left out, with numbers:
- **Filter with one product**: built and measured, then taken out again. With the Filter on one side at half rate the C form
  saves 14.8 cycles a sample of the effect in the Filter and 9.9 in the Distortion's low pass (C against C: 255.6 -> 240.8,
  154.7 -> 144.8), so at most 12 cycles a sample of the sound if it were written in assembly; as built (C beside the exact
  assembly) it COSTS 11.0 and 9.7 more (199.2 -> 210.2, 106.4 -> 116.0). Not worth its risk (tails that do not end).
- **Reverb with half the rate-filter taps**: void, as ordered.

Not touched: the overload rule (newest effect tail, `tg_load` in the Amiga player), `amiga-hybrid/`, `ur_kit.c` (its
uncommitted voice size repair is kept as it was).

## Counted cycles (Musashi, tools/up-rough-ting-fx-check.py: 1 an instruction, 2 a multiply, 38 a divide)

A row of the check is a stereo sample of the effect: at half rate, half of it counts for a sample of the sound.

| Effect | before, 68060 | after, a sample of the effect | after, a sample of the sound |
|---|---|---|---|
| Distortion (bend + low pass) | 100.1 + 198.3 = 298.4 | 55.3 + 106.3 | 80.8 |
| Compressor | 66.5 | 57.7 | 28.9 |
| Filter | 364.7 | 199.0 | 99.5 |
| Phaser | 239.7 | 195.8 | 97.9 |
| Chorus | 216.9 | 177.2 | 88.6 |
| Delay | 184.6 | 184.8 | 92.4 |
| Reverb | 602.0 | 777.7 | 388.9 |
| Half rate down and up | - | - | 137.8 (C: 158.2) |
| **All seven** | **1972.8** (112.8 % of a block) | | **1014.7** (58.0 %) |
| Output compressor (not an effect of the seven) | 68.3 | | 70.6 |

Not in the sum: the folding to one side and back in `chain()` (about 3 instructions a sample of the effect).

## Bit equality

`tools/up-rough-ting-fx-check.py`: PASS for every row, 12 seeds, plain (Distortion, Chorus, Compressor, Output compressor,
Phaser, Half rate down and up) and `--tank` (Delay, Reverb, Filter, Distortion low pass, Reverb with the tank at half the
rate). The harnesses now run the effects as the kit does (14302 Hz, cheap tank, one side for the filters). Two rows are new:
"Half rate down, up" runs the whole `ur_fx_render` with no effect on (odd block lengths and full scale samples in it);
"Reverb, tank at half" keeps `tg_reverb` and `tg_tank_rate` under check, which the kit no longer reaches.
Mutants, each exit 1: plain 1, 2, 10, 11, 12, new 16 (tg_half_down), 17 (tg_half_up); `--tank` 1 to 9. Plain 4, 5, 6 change
tg_in, tg_out, tg_scaled, which only the `--tank` rows run: caught there.

## What changes in the sound beyond what the owner heard

- The Reverb pair he heard at half rate kept a low pass before and behind the tank in the trial; the built form has none
  (the tank is at the rate of its sound). Flatter top, one sample less delay.
- The effect bus comes 15 samples (0.5 ms) later, and nothing above 7 kHz passes it, as soon as one effect is on.

## What would still be free, not built

- The Reverb's loop for the bare tank in assembly (the loop of `reverb()` is C around `tg_tank_tone` now): a guess of 20 to 40
  cycles a sample of the sound, same bits.
- Anything that reaches 85 percent needs about 400 cycles more and is a new choice for the ear: the tank at a quarter of the
  rate (7151 Hz; Reverb about 389 -> about 230), a shorter half band, Phaser and Chorus on one side.

## Switching on and off

With no effect alive the kit sends nothing to the bus (`ur_kit.c`, `send` is 0 when `fx.live` is 0), so the 15 samples of the
half band are never heard as a jump of the dry sound. The half band's memory is cleared when the first effect is switched on.

## Still open when this was written

Queued behind other jobs, results not seen: the Ting tests (`src/engine/upRoughTing/__tests__`), the browser wasm
(`public/up-rough-ting/`), and UpRoughTingMT + TingTimes into the scratch folder `out/`. Result files are named in the ledger
row. No expected value of a test has been changed yet.
