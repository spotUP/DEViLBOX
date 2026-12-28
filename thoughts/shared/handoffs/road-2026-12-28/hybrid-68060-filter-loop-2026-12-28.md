# Amiga Hybrid on a 68060: what the per-sample loops still give (2026-12-28)

Row HYBRID-FILTER-LOOP. Goal T3 of `thoughts/shared/plans/2026-12-27-68060-softsynth-assembly.md`.
All cycle figures are counted in Musashi (1 an instruction, multiply 2, rts 7, movem 1 a register;
17.48 cycles a sample = 1 % of a 50 MHz 68060 at 28604 Hz). Nothing here was timed on a real 68060.

## 1. Hardest finding first: the T3 figure of 63.0 % never ran four sends

`awake.hyb` has switch byte 0x15 at header offset 0x19: only delay 1 and the reverb are on. The core
masks the sends of every voice with those switches (`hs_sendmask`), so the "16 filtered voices plus
four sends" figures of the earlier reports (63.0 % steady, 71.6 % moving) ran TWO sends a voice.
The 57.2 cycles a voice-sample confirm it: oscillators 15 + filter 30 + two sends of 6 = 57.
Real four sends cost 12 cycles a voice-sample more (about 11 points at 16 voices), plus the two
other effects. Switch bytes of the songs: test-song 0x00, test-song-four-channels 0x00,
ladder-weather 0x1d, acid-grit 0x15, cold-static-halo 0x17, awake 0x15, test-song-effects 0x1f.
Only test-song-effects has all four on. So T3 as written is further away than reported.

## 2. Repair: the steady-skip core broke the Up Rough Ting

Cause: `up-rough-ting/core/ur_kit.c` held its own copy of the size of a voice record of the hybrid
core, `VOICE_SIZE 332u`. The steady-skip change (row HYBRID-SKIP-STEADY-CONTROL) grew the record
to 352 bytes for its key. The Amiga screen (`tg_play.c`) reads `HV_SIZE` out of `hy_core.s`, the
kit did not, so the kit read and wrote every voice but the first at the wrong address: stage, level,
position, patch. A loop that was switched off was therefore not seen as let go, hence "a loop that
is switched off counts as a sounding voice" and 8 voices = 12 voices in TingTimes.
Fix: `VOICE_SIZE 352u`, plus a compile guard: a build that passes `HS_VOICES` / `HV_SIZE` read from
the core (`tools/up-rough-ting-amiga.py` does) stops with `#error` when they differ from the kit's
copy. The skip itself is not at fault. Proof: see section 5 (Ting check).

## 3. Built, same bits: one loop for a voice with all four sends (`sendFour`)

`.sendLoop` runs once a send: 6 counted cycles a voice-sample each, 24 for four. `sendFour` reads
the mono voice once and adds it into the four buses in one pass: 18. It is taken only when all four
send bytes of the voice are non-zero after the mask; every other case runs the old loop. The gains
are made by the same code as before (macro `FOURGAIN`). Saves 6 cycles a voice-sample for such a
voice, nothing for a voice with fewer sends. Files: `amiga-hybrid/core/hy_core.s`,
`amiga-hybrid/cost-table.json` (row `sendFour`), `src/engine/__tests__/amigaHybridCostTable.test.ts`.
The meter counts `ran_send` four times with the `sendLoop` cost, so it now shows about 3 cycles a
voice-sample too much for such voices (the safe side).

## 4. Not built

Same bits, next step:
- Fold the four sends into the stereo filter loop (no drive): gains on the stack, bus pointer in a0.
  29 + 16 = 45 instead of 30 + 24 = 54 (18 with `sendFour`): 9 a voice-sample against the old code,
  3 more than `sendFour`. About 8 points at 16 voices against the old code. Needs four more FILTERS
  variants (code size, and the 68020/030 256-byte loop rule does not hold for them).
- A centre form of the filter loop for voices panned to the middle: about 3 a voice-sample.
- Oscillator loop (15) and filter core (30): no further bit-equal saving found; the filter is at
  3 multiplies and its state already lives in registers.

Changes the sound (owner choices; dB not measured, nothing built):
| Change | Saving, counted | Effect on sound |
|---|---|---|
| Filter with 2 multiplies (Chamberlin form) | 3 to 4 a voice-sample, about 3 points at 16 voices | other resonance near the top of the range; not measured |
| Sends at half rate | about half of the send cost: 6 to 12 a voice-sample with four sends | sends lose the band above 7 kHz; aliasing not measured |
| 2 instead of 4 coefficient runs a slice while the cutoff moves | about 2.2 a sample for each moving voice (of 4.5) | coarser steps in a sweep; not measured |
| Longer slices than 32 samples | in the plan already | control rate drops |

Coefficient work after a cutoff change: `.filterrun` costs about 36 counted cycles, 4 runs a slice
of 32 = 4.5 cycles a sample for each moving voice. Bit-equal savings there: none found beyond the
skip of the earlier row.

## 5. Proof

See row HYBRID-FILTER-LOOP in `thoughts/spot/todos.md` for the run results (SHA-1 old = new on the
7 songs x 200 s, stress seeds, the same with all four effects switched on, a mutant that must
differ, counted cycles with 16 real voices, and the Ting check).

## 6. Not verified

- No run on a real 68060 or on the A1200.
- The public wasm files and disks were not rebuilt; the Up Rough Ting wasm must be rebuilt together
  with the core (record size 352 in both).
- Type-check not run (no TypeScript source changed except one test list).
