---
date: 2026-12-12
topic: MSX RAD player frame budget (3.58 MHz Z80 + Moonsound)
status: open
---

# MSX RAD player: worst-tick T-state budget

Target: one 50 Hz tick on a 3.58 MHz Z80 = 71590 T (3579545 / 50).
Owner decision: stay on MSX2 + Moonsound at 3.58 MHz and optimise the player.

Measured with `tools/msx-rad-player/verify/check.ts` (xz80 harness, +1 T per opcode
fetch for the MSX M1 wait, Moonsound BUSY reads 0) over the 126 local .rad tunes that
fit the cartridge. Every verdict is register-exact against the reference player
(write sequence `ref === msx`, 3000 ticks).

## Results

| Step | Commit | Worst tick T | Median of per-tune worst T | Tunes within 71590 | Register check |
|------|--------|--------------|----------------------------|--------------------|----------------|
| Baseline (SDCC C) | f252a0ba8b | 327710 (xcessiv.rad) | 185121.5 | 0 / 126 | 126 pass |
| LoadInstrumentOPL3 in Z80 asm | see git log | 232493 (xcessiv.rad) | 135824.5 | 0 / 126 | 126 pass |

The budget is not met. The worst tick is 3.25x the budget; the median tune's worst
tick is 1.9x.

## Cost per function, worst tick (xcessiv.rad, harness tick 2689, after the asm step)

| Function | T | Share |
|----------|---|-------|
| PlayNote | 45627 | 19.6% |
| LoadInstrumentOPL3 (asm, own code) | 38238 | 16.4% |
| oplWr (shadow + Moonsound write, no meter) | 30717 | 13.2% |
| PlayNoteOPL3 | 27760 | 11.9% |
| UnpackNote | 27118 | 11.7% |
| oplSet (with key-on meter) | 15180 | 6.5% |
| TickRiff | 14962 | 6.4% |
| Update | 12897 | 5.5% |
| PlayLine | 7110 | 3.1% |
| SetVolume | 4160 | 1.8% |
| ResetFX | 3354 | 1.4% |

Before the asm step LoadInstrumentOPL3 cost 125121 T and oplSet 54144 T (262 writes).

This tick re-loads the instrument on all 9 channels (OPL3 4-op, 23 register writes
each). The reference writes 262 OPL registers in it. The floor for the writes alone:
each write needs two BUSY polls and two OUTs, about 100-150 T with the shadow store,
so 26-39k T. That is already half the budget before any note decoding.

## Where the rest goes

- PlayNote / PlayNoteOPL3 / UnpackNote / TickRiff are SDCC frame-pointer code: every
  local lives at `n (ix)` (19 T per access), `&Channels[channum]` is a 6-step
  `sla/rl (ix)` loop (about 350 T per call), `&Instruments[n]` a 5-step loop. Hand asm
  of these four could take roughly 50-60% off them: about 60k T on this tick.
- Even with all of that, this tick lands near 120k T: still about 1.7x the budget.

## Options

1. **Spread the instrument load across ticks.** Not possible without changing the
   per-tick register state, which the register check (and the reference) forbids:
   the OPL must hold the new instrument before the key-on of the same tick.
   Rejected unless the owner accepts a one-tick-late instrument load.
2. **Skip writes whose value equals the shadow.** Changes the write sequence (the
   check compares sequences, not end-of-tick state). It would need the check to
   compare end-of-tick register state instead; with that, a re-trigger of the same
   instrument costs almost nothing. Most worst ticks are re-loads of instruments
   already in the OPL, so this is the largest single win. Owner decision.
3. **Hand asm for PlayNote, PlayNoteOPL3, UnpackNote, TickRiff, ContinueFX.**
   Estimated 60k T off the worst tick. Not enough alone; enough for many median
   tunes (median worst 135.8k T would fall to about 85-95k T: still over).
4. **R800 (turbo R) or a 7 MHz turbo.** R800 runs most instructions in 1-2 cycles at
   7.16 MHz: the current code would fit with room to spare. Moonsound BUSY waits
   become the bound. This changes the target machine (owner chose 3.58 MHz MSX2).
5. **Over-budget ticks steal the next frame.** Let the player run late on rare heavy
   ticks (instrument re-load on every channel) and catch up: the register state stays
   exact, only the timing of that one tick shifts by up to 3 frames. Audible as a
   small hiccup at pattern starts. Cheapest to build.

Recommended order: 2 (needs the check to compare end-of-tick state), then 3; keep 5
as the fallback for what is left.

## How to measure

- Build: `OUT_DIR=<dir> nice -n 19 sh tools/msx-rad-player/build.sh` (quick build).
- Check all tunes: `OUT_DIR=<dir> nice -n 19 npx tsx tools/msx-rad-player/verify/check.ts`
  (prints `[PASS] <file> <worst tick T>`).
- Per-function profile of one tick: harness built with `-DPROFILE` counts per-address
  T-states; attribute with the `_CODE` labels of `radplay.lst` (+0x100 load offset).
