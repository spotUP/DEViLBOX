# Up Rough Ting: Phaser on the 68060, same bits

Row TING-JOIN-AND-PHASER, 2026-12-28. Nothing here ran on the real Amiga. Every cycle figure is **counted** on Musashi by
`tools/up-rough-ting-fx-check.py` (1 an instruction, 2 a multiply, 38 a divide, no pairing, no cache), not a hardware figure.
Patch: `thoughts/spot/reports/ting-phaser-2026-12-28.patch` (tg_fx.s, the check tg_fx_check.c and the check tool; no file of the core,
so the desktop build cannot change). It goes on top of the two joined patches of part 1 (voice render, tank 2); `git apply --check` passed there.

## Counted, cycles a stereo sample

| Effect | before (part 1 tree) | after | block of 572, percent of 20 ms |
|---|---|---|---|
| Phaser | 280.1 | 239.7 | 16.0 -> 13.7 |
| Distortion (bend), Chorus, Compressor, Output compressor | 100.1, 216.9, 66.5, 68.3 | the same | all [OK] |
| Delay, Reverb, Filter, Distortion low pass (`--tank`) | 184.6, 602.0, 364.7, 198.3 | the same | all [OK] |

40.4 counted cycles a stereo sample, 2.3 points of a block (the C loop is 404.6). The hand count below says 42.
Against the machine figure of about 210 percent for all seven this is some 4 points if the machine ratio holds (estimate):
the goal of 85 is not reached by same-bit work on the Phaser.

## What changed in `tg_phaser` (`up-rough-ting/amiga/tg_fx.s`)

Hand count of the old loop, one side, one sample: about 129 instruction units, of them 78 in the six all-passes (13 each).

1. **The sound is kept ROOM (2^27) higher inside the loop** (the flowing sound, the six kept stages, the last sound d6).
   Holding to -ROOM .. ROOM is then holding to 0 .. 2 ROOM: one compare without sign and one branch that is not taken, in
   place of two compares and two branches. The holding itself (`HOLD`) lies behind the loop. The difference of two values
   that are both ROOM higher is the true difference, and adding a kept stage puts the ROOM back, so no stage needs an extra
   instruction. The feedback and the way out take the ROOM off inside the constant they add anyway (512 - ROOM). On the
   way in and out of a side the seven values get ROOM added and taken off: 16 instructions a block side, not a sample.
   The true values stay below 2^29 in size (the product of mulp() is below 2^28, a stage below 2^27), so ROOM higher fits.
   Saves 2 a stage and 1 at the first holding: 13 a side sample.
2. **A loop for ramps that stand** (feedback and what goes in, both steps 0, as the Chorus has): the two values are shifted
   once a side and read, 1 instruction each in place of 4. Saves 6 a side sample. When a ramp moves the old form runs.
3. **The sample that came in stays in d3** (ROOM no longer needs a register), so the way out does not read it again: 2.

By hand 21 a side sample, 42 a stereo sample.

## Proof of equal bits

All in a copy of the tree with the patch (the tree itself stays at part 1), through the queue, 2026-12-28 about 02:10:

- `python3.11 tools/up-rough-ting-fx-check.py --work DIR`: Phaser [OK] 12 of 12 seeds, exit 0; `--seeds 48`: [OK] 48 of 48.
  The hash covers every output sample and what the effect keeps (stages, last sound, ramps), in runs with moving knobs,
  blocks of odd length, silence (the exact C loop) and the cost run with standing knobs (the new loop for standing ramps).
- `--tank`: Delay, Reverb, Filter, Distortion low pass [OK] 12, numbers unchanged (they share tg_fx.s).
- Mutants, each ends with 1 and Phaser `[ERROR] 12`: `--mutant` (STILL one off, as before), `--mutant 10` (only the holding
  at the top of the room is 1024 off), `--mutant 12` (only the holding at the bottom), `--mutant 11` (only the loop for
  standing ramps reads a value one off).
- A finding on the way: with the check as it was, the first form of mutant 10 did NOT fail, because no seed drove a stage
  to the end of its room; the holding was unchecked in the old assembly too. `tg_fx_check.c` now sets the Phaser's stages
  and last sound to plus or minus ROOM every ninth block (not in the cost run, so the cost figures compare with before).
  With that both holdings fail when wrong. Not run: the old assembly against the new check.
- Not run with this patch: `tools/up-rough-ting-amiga.py --check` (run it after applying, before the commit), the A1200.

After applying: `python3.11 tools/up-rough-ting-fx-check.py --work DIR` (Phaser 239.7 [OK]) and
`python3.11 tools/up-rough-ting-amiga.py --work DIR --check` through the queue, then
`git commit -m "Hold the sound of the Up Rough Ting Phaser to its room with one compare a stage and read ramps that stand, with the same bits, and let the check reach the holding" -- up-rough-ting/amiga/tg_fx.s up-rough-ting/amiga/tg_fx_check.c tools/up-rough-ting-fx-check.py`

## Rest of Filter (364.7) and Reverb (602.0): nothing more with the same bits in this round

Read, not changed:
- Filter (`FRUN` of tg_fx.s): 40 of about 61 to 66 counted units a filter sample are the four exact products `MUL` (10
  each: two multiplies, mask, round, shifts). No shorter form with the same bits exists without a 64 bit product, which the
  68060 does not have; the FPU form was counted not below 10 in the Filter round. The held loops already use one range
  test for two values. The trick of this round (ROOM higher) does not pay there: band and low go into `MUL` as true values
  every sample, so the offset would have to be taken off again.
- Reverb: not opened in this round (budget); the tank and its loop were done in the two rounds before.
What remains large is therefore in the owner choices below and in the earlier reports, not in same-bit assembly.

## Owner choices for the Phaser: forms that change the sound (NOT built, NOT measured)

Cycles are estimates by hand from the new loop, the level of the difference is not measured.

| Form | saves, cycles a stereo sample (estimate) | what changes |
|---|---|---|
| 4 all-passes in place of 6 | about 44 | two notches in place of three: another phaser |
| No holding inside the stages, only at the way in and at the last | about 20 | differs only when a stage passes 8 times full level; then it may wrap |
| The corner stepped once a block, not every sample | about 6 | zipper steps of the sweep at 50 Hz |
| Both sides share one corner (no quarter turn between left and right) | about 6 | the stereo movement of the sweep is gone |
