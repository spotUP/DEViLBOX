---
date: 2026-12-27
topic: 68060 assembly plan for the realtime softsynth (Amiga Hybrid and Up Rough Ting)
tags: [amiga, 68060, assembly, amiga-hybrid, up-rough-ting, performance, plan]
status: draft
---

# 68060 softsynth assembly plan

Owner: "we need a plan on how to asm optimize the shit out of the realtime softsynth for the 060 using fable" and
"this is far from the best realtime softsynth on the amiga yet".

Words used here. MEASURED = read on the real A1200 (68060, 50 MHz). COUNTED = instructions counted in Musashi
(1 per instruction, 2 per multiply, 38 per divide; no cache, no pairing, no memory waits). ESTIMATE = my arithmetic,
never run. One block = 572 samples at 28604 Hz = 20 ms = 1,000,000 processor cycles. One point of load = 10,000
cycles per block = 17.5 cycles per sample. Manual = MC68060 User's Manual (M68060UM), page numbers given.

The hardest finding first: the Ting effects cost 10 to 40 times what the Hybrid sends cost for the same job
(Ting Delay 1281 cycles per sample measured, Hybrid Delay 30 counted; Ting Reverb 1479, Hybrid Reverb 59 to 73).
The reason is the number format, not the compiler: every Ting multiply is a 32 bit times Q15 product with rounding,
and the 68060 has no 32x32 to 64 multiply (it traps, Manual appendix C.2), so each one is two `muls.l` and six more
instructions. Bit-equal assembly keeps that multiply. It can win perhaps 1.3 to 1.6 times, not the 5 times the
all-effects goal needs. The 5 times needs owner decisions S1 to S3 in section 6.

## 1. What "best" means, as numbers

Rivals. Nobody publishes load numbers on a real 68060; every such cell is "unknown".

| Rival | What it is | Voices | Filters and effects | Rate and bits | Load on a 68060 | Source |
|---|---|---|---|---|---|---|
| Symphonie Pro | sample mixer, not a synth | 256 channels | resonant filter per channel; global echo, delay, hall | to 50 kHz, 16 bit bus, 2x/4x/8x oversampling | unknown; plain loop 12 to 15 cycles, heaviest 38 to 41 (counted by us) | source read, github.com/MastaTabs/Symphonie c7d8854; thoughts/spot/2026-12-26-symphonie-against-hybrid.md |
| Kocmutron3 beta | one 303 voice | 1 | 303 filter, no effects | about 132 kHz through AHI | "needs 68060", no number | Aminet readme |
| RSSS V0.1 | demo synth | 4 | unknown | unknown | unknown | readme; melody is hardcoded |
| AHX, Hively, Cinter, AmigaKlang, PreTracker, FMC | sounds computed before playback | 4 Paula channels | baked in | Paula 8 bit | not realtime synthesis | AHX from source (hvl_GenFilterWaves); others search summaries only |
| OctaMED SoundStudio, DigiBooster Pro | sample mixers | unknown | unknown | unknown | unknown | summaries only |
| AmigaAMP with AHI | MP3 player | - | - | 44 kHz | 42 to 47 % on a 68060/50 (decoding, not synthesis) | amigaamp.de/AHIresults.shtml |

Not searched: Pouet, Demozoo, the EAB archive. No source found for any realtime Amiga synth with more than one
filtered voice plus effects. So "best" is ours to define, and the bar is set by Symphonie's mixer loop.

Targets. All are HIGHEST load, MEASURED on the A1200, output 28604 Hz, 14 bit stereo, no missed block in 10 minutes.

| # | Target | Today |
|---|---|---|
| T1 | Ting: 8 voices and all seven effects at once, highest at most 85 % | 289 / 300 |
| T2 | Ting: 8 voices and any one effect, highest at most 60 % | Reverb 106 / 116, Delay 95 / 104 (new Delay not measured yet) |
| T3 | Hybrid: 16 filtered synth voices and four sends, highest at most 60 %; stretch 24 voices | never measured; 72 to 80 % counted at the fullest moment of the show song |
| T4 | Unexplained peak above the average at most 3 points | 7 to 11 points, cause unknown |
| T5 | Every hot routine has a measured cycles-per-sample number in a file; counted is within 10 % or the correction is known | Musashi misses by up to a quarter |
| T6 | Plain sample loop at most 12 cycles per sample measured (Symphonie's counted 12 to 15) | 12 counted, not measured |

Output stays 28604 Hz, 14 bit. 44 kHz is decided only after T1 and T3 are met (owner: "later if measured better").

## 2. Where the time goes today

Ting, MEASURED (8 voices, average / highest %): no effect 21.7 / 29.1; Compressor 38.1 / 48.9; Distortion 53 / 64.3;
Chorus 53.8 / 63.6; Phaser 63.1 / 72.9; Filter 69.3 / 79; Delay 95 / 104; Reverb 106.3 / 115.8; all seven 289 / 300.

| Part | Points over bare voices (measured) | Cycles per sample | Counted (calc) | Note |
|---|---|---|---|---|
| 8 voices, mix, output, song | 21.7 | 380 | 1.7 % per voice, 4.2 % at 0 voices | not the problem |
| Compressor | 16.4 | 287 | 5.8 | |
| Distortion | 31.3 | 547 | 25.7 | |
| Chorus | 32.1 | 561 | 23.5 | |
| Phaser | 41.4 | 724 | 36.0 | |
| Filter | 47.6 | 832 | 40.0; `filter_still` 300k per block | new build counted 56.5 against 64.3, not measured |
| Delay | 73.3 | 1281 | 56.0 | new build counted 59.3 against 84.7; expected 60 to 65 / 70 to 76 |
| Reverb | 84.6 | 1479 | 88.7; `reverb` 368k per block | 12 double spring stages, 4 diffusers, 4 damped lines per tank sample at 14062 Hz |
| Send read back as 14 bit in C | about 7 | about 120 | 70k | paid whenever one send sounds |
| Peaks | 7 to 11 on the machine only | - | flat | never looked for on the machine |

The machine is over the count by 0 (Distortion), 2 (Chorus), 5 (Filter), 5.6 (Reverb), 10 (Delay) points. The gap
grows with memory traffic, so caches are the first suspect. `ur_voice.c` compiles to 32.7 KB against an 8 KB
instruction cache (Manual section 5: 8 KB, 4 ways, 128 sets, 16 byte lines).

Hybrid, COUNTED only (`amiga-hybrid/cost-table.json` says "Nothing is measured yet"), cycles per sample: plain
sample 12; interpolated 22; synth one oscillator with filter 34; unison 3 stereo with filter 96; acid 55 (97 with
oversampling); wavetable with filter 58; vowel filter 46 per side; Delay 30; Chorus 37; Reverb half rate 59 (73 with
motion); Compressor 22; all four sends 156.5 (9 points); output stage 14 bit 37. Guesses in that table, not facts:
chip RAM 28 cycles per longword, control 6, tick 4. The measuring disk `amiga-hybrid/measure/timing.s` exists; I
found no result of it from the real A1200 (ledger grep only, so unverified).

## 3. Techniques, gain and certainty

Timing facts are from the Manual. Gains are ESTIMATES until lane L0 measures them.

| Technique | 68060 fact (Manual) | Use | Gain | Certainty |
|---|---|---|---|---|
| Multiply cost | `muls.w`, `muls.l` 32 bit result: 2 cycles (table 10-9, p. 10-16). 64 bit result traps (C.2). `divs.l` 38 | one multiply per product, never two; no divide in a loop | the whole plan turns on this | fact |
| Exact Q15 multiply in the FPU | `fmul` 3, `fadd` 3, `fint` 3, `fmove` to memory 1, from Dn 3, to FPCR 6 to 8 (table 10-25, p. 10-24) | 32 bit x 17 bit fits 53 bits; `fmul`, add 0.5, round down (mode set once per block) = 9 cycles against about 10 integer | about none alone; integer work can overlap | low; test in L1 |
| Plain double arithmetic in the FPU | same table; integer instructions keep running beside a started FP instruction (p. 10-7) | filter state in FP registers, no rounding step: about 4 `fmul` + 5 `fadd` per filter side, about 27 cycles | 3 to 5 times on filter-class effects | medium; needs S1; denormals trap and must never occur |
| Whole-block loops, state in registers | load-use of an address register read from memory: 1 cycle stall (p. 10-10) | one loop per effect per block, state loaded once, written once | 10 to 25 % of a C loop | medium |
| Instruction pairing | pairs: add, sub, and, asr, lsr, move, lea, ext, cmp, tst, moveq. Alone: `muls`, `swap`, `dbf`, `addx`, bit fields (table 10-2). Second of a pair may not use what the first makes, except after `move.l ea,Rx` (p. 10-8) | order every loop as independent pairs; put the two sides' work side by side | 15 to 35 % of non-multiply work | medium |
| Address stalls | index `Xi.l*2`, `*8`, `.w`: 3 cycles; `*1`, `*4` and a changed base: 2; none after `lea`, `moveq`, `(An)+` (p. 10-10) | walk with `(An)+`; no `.w` index; no scale 2 (16 bit tables use `*1` on a doubled index) | 2 to 3 cycles per table read | fact |
| Branches | predicted taken 0, not taken 1, wrong 7 (p. 10-21); 256 entries | no data-dependent branch per sample; limits by `small_enough` per block (exists) or branch-free clamp | up to 7 per avoided miss | fact |
| Cache layout | data cache miss 2 + bus wait; misaligned read +1, write +2 (p. 10-12) | hot loops contiguous and 16-aligned; one effect's state in adjacent lines; align delay lines to 16 | closes part of the 5 to 10 point gap | low until measured |
| Copyback, delay lines | write-through misses do not fill a line; store buffer 4 entries (section 5) | check the board's cache mode in L0; write delay lines in order; `move16` for block copies | unknown | low |
| Chip RAM | no Manual fact; table guess 28 cycles per longword | write the Paula buffer once per block as longwords, never read it back | up to 1.6 points per pass saved | low |
| Generated code per voice setup | instruction cache 8 KB; changed code needs a cache flush (`cpush` synchronises the pipeline) | Hybrid: build the voice loop per setup at note-on, not per block | 5 to 15 % of Hybrid voices | low; cache flush cost unknown |
| Joining effects into one pass | - | Ting: chain stays in registers between effects, no bus buffers, no 14 bit read back | 7 to 10 points | medium |
| Control rate | - | Ting already steps coefficients per block; keep; nothing per sample that the ear cannot follow | already taken | - |
| Skipping silent voices and effects | - | an effect whose input and tail are below one step runs nothing | lowers average, not highest | high |
| Stereo packed in one register | pairing makes two separate registers as cheap | only for the 8 bit four-channel output | near 0 on the 68060 | medium |
| Tables | index stalls above; 8 KB data cache | at most 4 KB of table per hot loop | per case | medium |

## 4. The measuring tool comes first (lane L0)

Reuse `amiga-hybrid/measure/timing.s`; do not write a second tool. It already times whole calls with two CIA-B
timers, interrupts off, screen off, caches as booted and all on, and writes `Results.txt`. Extend it:

1. Per routine: a table of entries (routine, setup, block count). Each runs 256 blocks; cycles per sample =
   timer ticks x 70.5 / (256 x 572) (one E-clock tick is 70.5 cycles at 50 MHz, so 256 blocks resolve to 0.001).
2. Each routine four ways: caches cold (flushed first) and warm; state in fast RAM and, for the output stage, chip RAM.
3. Ting routines enter through a new program `up-rough-ting/measure/` that links the same objects as the player.
4. Machine facts written at the top: processor and FPU present (PCR), cache control register, whether pages are
   copyback, E-clock rate. The FPU question decides S1; the Ting is built `-msoft-float` today.
5. Peak hunt: 3000 blocks of the bare 8-voice case, three runs (interrupts off; system running; the player's real
   interrupt path). The file holds a histogram and the 16 worst blocks with beam line and pending interrupt bits.
   Suspects in order: higher-level interrupts inside the timed span; the meter's own raster-line count; instruction
   cache refill after other code ran (32.7 KB of code); data cache refill; note-on branches. Also the Hybrid disk's
   "PROCESSOR 999 %" row (SOFTDISK-LOAD-999, `lines` in `amiga-hybrid/disk/hy_disk.s`).
6. Output `Timing.txt` beside the program, plain text, one routine per line. The owner copies the file back the way
   UpRoughTing2 went over (path not known to me); an agent reads it. The owner reads no numbers.
7. `tools/measure-compare.py`: reads `Timing.txt` and `cost-table.json`, prints counted against measured per routine.

## 5. Order of work

Lanes share no files. Assembly lanes use fable. Each lane ends with one A1200 run by the owner, about 5 minutes.
Proof is bit-equal against the C core on the existing emulated cases unless a tolerance is stated.

| Lane | Work | Files | Budget | Expected gain (estimate) | Proof | A1200 check |
|---|---|---|---|---|---|---|
| L0 | Measuring tool and peak hunt (section 4) | `amiga-hybrid/measure/*`, `tools/amiga-hybrid-measure-disks.py`, new `up-rough-ting/measure/`, new `tools/measure-compare.py` | fable, 1 agent, 40 calls | none itself; T5; names the cause of 7 to 11 points | tool gives the same ticks twice in the emulator | `Timing.txt` |
| L1 | Four trial kernels of one filter stage in the tool: integer exact (today), FPU exact, FPU double, 16 bit Hybrid style | new `amiga-hybrid/measure/kernels.s` only | fable, 25 calls | decides S1 with machine numbers | exact kernels bit-equal to `mul()` on 1 million random pairs | same run as L0 |
| (running) | Ting Filter, Phaser, Chorus, Distortion, Compressor in bit-equal assembly | row TING-AMIGA-ALL-EFFECTS, other agent | - | 1.3 to 1.6 times on 169 points | theirs | theirs |
| L2 | Ting Reverb and Delay in bit-equal assembly, whole block, state in registers | new `up-rough-ting/amiga/tg_tank.s`, `tg_delay.s`; starts when rows TING-AMIGA-SPEED and ALL-EFFECTS close | fable, 45 calls | Reverb 84.6 to about 55 to 65, Delay to about 30 to 35 | bit-equal | Reverb and Delay rows |
| L3 | One pass: chain in registers, no 14 bit read back, silent effects skipped | `up-rough-ting/core/ur_kit.c`, `up-rough-ting/amiga/tg_play.c` | fable, 30 calls | 7 to 10 points highest; more on average | bit-equal | all-effects row |
| L4 | Layout: hot code contiguous and aligned, state and delay lines aligned, cache mode | linker order and `tg_head.s`; Hybrid `hy_core.s` section order | fable, 25 calls, after L0 result | 0 to 10 points; unknown until L0 | bit-equal by construction | compare `Timing.txt` |
| L5 | Hybrid voice loops: pair order, stall-free indexing, loop per voice setup, silent voice skip | `amiga-hybrid/core/hy_core.s`, `hy_mix.s`, `cost-table.json` | fable, 45 calls, after L0 | 10 to 20 % of voices; loops are already near the count floor | 17 of 17 rig cases bit-equal | `Results.txt` |
| L6 | After S1: effect core in the chosen number format, C core and assembly together | `up-rough-ting/core/ur_voice.c`, `ur_fx.c`, wasm rebuild, new assembly files | fable, 2 agents in turn, 45 calls each | filter-class effects 3 to 5 times | browser equals Amiga bit for bit; against today's sound a stated tolerance and an owner listen | all rows |
| L7 | After S2, S3: reverb options and effect rate | `ur_voice.c` reverb, both sides | fable, 30 calls | see section 6 | browser equals Amiga | Reverb, all-effects |

Serves both programs: L0, L1, L4 rules, the voice mix (`hy_mix_two`, already shared), the output stage, the peak
hunt. Ting only: L2, L3, L6, L7. Hybrid only: L5.

What fits after each stage (Ting, 8 voices, highest %, ESTIMATE; today's one-effect rows are measured):

| Stage | One effect | All seven |
|---|---|---|
| Today | all but Delay and Reverb under 85 | 300 |
| Bit-equal assembly done (running lane, L2, L3, L4) at 1.4 times | every one under 85 except Reverb at about 85 to 90 | about 210 |
| L6 with format B of S1, at 4 times on filter-class effects | every one under 60 | about 120 to 130 |
| L7 with S2 (E+D+B) and S3 (half rate returns) | every one under 50 | about 75 to 90 |

Hybrid: no stage estimate before L0; its targets rest on a count that has never met the machine.

## 6. Sound decisions for the owner

Kept apart from the bit-equal work above. Each changes the browser too, so both stay the same, unless stated.
None has been listened to.

S1. Number format of the Ting effects.
- A. Keep today's 32 bit Q15 (two multiplies per product). Points won: 0. The ear: nothing. T1 is out of reach.
- B. Double-precision floating point on both sides, 68060 rounding set to double so browser and Amiga give the same
  bits (recommended, if L1 measures at least 3 times and the board has an FPU). Points won: about 130 to 150 of 267.
  The ear: nothing expected; differences sit at the last bits. Not equal to today's files bit for bit.
- C. The Hybrid's 16 bit loops (Delay 30, Reverb 59 to 73 cycles counted). Points won: about 240. The ear: other
  effects than today, more noise in long tails and at low filter settings.

S2. Reverb (from `thoughts/spot/reports/ting-amiga-speed-2026-12-27.md`; counted points, today 100.7).
- E. Tone filters on mono before the tank: 81.7. The ear: little; the two sides share one tone colour (recommended first).
- E+D. Tank at 9.5 instead of 14.3 kHz as well: 71.2. The ear: duller, nothing above 4.7 kHz (now 7 kHz).
- E+D+B. 12 instead of 24 spring stages as well: 67.9. The ear: shorter chirp. Only this one is expected under 85
  alone with format A.
- A. One high pass instead of two: 91.5; up to 3 dB more below 40 Hz. C. Shorter multiply on the Amiga only: 87.1;
  noise in the tail and the Amiga no longer equals the browser. Not recommended.

S3. Rate of the effect returns: full 28604 Hz (today) or half, 14302 Hz, for Delay, Chorus and Phaser returns.
Points won: about half of those effects' remaining cost. The ear: nothing above 7 kHz in the returned sound; the dry
voices stay full. Recommended only if T1 is still missed after S1.

S4. May the Amiga sound different from the browser? Recommended: no.

S5. Overload: when a block would run over, drop the newest effect tail instead of a block (Symphonie stops the song).
The ear: a tail cut short instead of a click. Recommended: yes. No points won; removes the drops.

S6. 44 kHz output: recommended not before T1 and T3 are measured as met. 22030 Hz stays as the fallback.

## 7. What this plan reaches and what it probably does not

- Reaches: T5 and T6 (the tool), a named cause for the peaks (T4 only if the cause is ours and not the system's),
  T2 for every effect except perhaps Reverb with bit-equal work alone.
- Reaches only with S1 B or C: T2 for Reverb with margin.
- Probably does not reach: T1 with today's sound. All seven effects under 85 % needs S1 and S2 and S3 together, and
  my estimate even then is 75 to 90, so it can still miss. A 5 times gain from assembly alone will not happen.
- Unknown: T3. The Hybrid has never been measured on the machine; if the machine is a quarter over the count, 16
  filtered voices with four sends lands near 60 % only at the lighter voice kinds.
- Unknown and staying so: how we compare with rivals on real hardware. No rival number exists; the claim "best" can
  be stated only as our own measured table against their feature lists.
- Not verified in this plan: the double-precision kernel (reasoned from the Manual, never run), whether the A1200's
  68060 has its FPU, the cache mode of the board, the 70.5 cycles per E-clock tick (PAL 709379 Hz assumed), and every
  number marked ESTIMATE.


Owner answers, 2026-12-27: S2 Reverb option E (tone filters before the tank). S5 yes: on overload the newest effect tail stops, not the block. S1 and S3 wait for measured kernels.
