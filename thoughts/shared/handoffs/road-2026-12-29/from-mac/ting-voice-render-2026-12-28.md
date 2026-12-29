# Up Rough Ting: the samples around the effect loops of ur_voice_render in 68060 assembly (2026-12-28)

Row TING-VOICE-RENDER-ASM. Same bits as the C core. Not in the checkout: handed back as
`thoughts/spot/reports/ting-voice-render-2026-12-28.patch`, made against the working copy that holds the open changes of
TING-REVERB-RATE-FILTERS and TING-FILTER-CHORUS-68060 (`git apply --check` passes on it; apply with `git apply <patch>`).

## What changed (all behind UR_FX_ASM; the C and wasm path is the same text after the preprocessor)

| Part | Form |
|---|---|
| way in, `in[] * 512` | `tg_in` in `up-rough-ting/amiga/tg_fx.s`, four samples a turn |
| way out, `(x + 256) >> 9` held to a short | `tg_out`, 7 instructions a sample; the hold is a compare of the word made long again |
| gain loop of `scaled()` when the ramp stands | `tg_scaled`, `tg_scaled_more` (mul() by hand, four a turn); a moving ramp stays in C |
| `small_enough` | the first row of a chain hears a short x 512, always in -1.0 to below 1.0: the scan of the block is left out when the room is 1.0 or more (`STRAIGHT`, peak 2). Later rows still scan: an assembly scan is 3 instructions a sample, as the compiler's |
| memset of the side bus | left out when no row has a bus (nothing reads it then) |

`hold()` after a row is not touched: Filter, Delay, Reverb and the low pass all report "held already", so it never runs for them.

## Counted cycles a stereo sample (Musashi count of tools/up-rough-ting-fx-check.py, 12 seeds: COUNTED, NOT HARDWARE)

| Effect | C | 68060 before | 68060 after | same bits |
|---|---|---|---|---|
| Delay | 244.6 | 226.7 | 206.3 | [OK] 12 of 12 |
| Reverb | 823.8 | 691.0 | 672.5 | [OK] 12 of 12 |
| Filter | 450.2 | 403.5 | 381.8 | [OK] 12 of 12 |
| Distortion low pass (new row, kind 4) | 273.6 | 232.5 | 214.3 | [OK] 12 of 12 |

"Before" is the working copy with only the new check row added. Without `--tank` all five rows [OK], figures unchanged
(Distortion bend 100.1, Chorus 216.9, Compressor 66.5, Output compressor 68.3, Phaser 280.1).

## Mutants (the check must end with 1; it does)

| Call | Wrong | Rows that fail |
|---|---|---|
| `--tank --mutant 4` | `tg_in` shifts by 8 | all four, 12 of 12 |
| `--tank --mutant 5` | `tg_out` adds 257 | all four, 12 of 12 |
| `--tank --mutant 6` | `tg_scaled` gain one step up | Delay and Filter 12 of 12; Reverb and the low pass [OK], which do not reach it |
| `--tank --mutant` (1, as before) | old numbers | all four |
| `--mutant` without `--tank` | as before | Chorus, Phaser |

Mutants 4 to 6 pass `-DRMUTANT` so the older mutants of tg_filter and tg_delay stay off. No mutant for the two C changes
(scan left out, memset left out): a wrong skip of the scan only shows when a filter reaches ROOM.

## Owner choices: forms that change the sound (NOT built)

Measured on the host, C core against changed C core, 3000 blocks of a bass, a chord and a hat. Cycles are estimates.

| Form | saves, cycles a stereo sample (estimate) | difference below the sound |
|---|---|---|
| Gain loop with one product (mulq) | about 12 of 382, Filter only | 75.4 dB, largest step 3 of 32768 |
| Way out without the half step (cut, not rounded) | about 2, every effect | Filter 75.8 dB, low pass 77.8 dB, largest step 1 |

## Open

- Not measured on the A1200. `tools/up-rough-ting-amiga.py --check` (program against the browser's core byte for byte) was
  not run with this patch; it links tg_fx already, so the four new names resolve.
- The scan of `small_enough` for the second row of the Filter (about 6 cycles a stereo sample) and the per-block work of
  `controls()` remain in C.
- Files of the patch: up-rough-ting/amiga/tg_fx.s, up-rough-ting/core/ur_voice.c, up-rough-ting/amiga/tg_tank_check.c,
  tools/up-rough-ting-fx-check.py.
