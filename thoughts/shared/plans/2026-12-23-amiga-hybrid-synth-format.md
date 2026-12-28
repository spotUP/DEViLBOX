---
date: 2026-12-23
topic: Amiga hybrid format, realtime synth plus samples, Amiga with 68020 or better, main target A1200 with 68060
tags: [amiga, 68060, softsynth, format, paula, 14-bit, replayer, wasm]
status: owner answers applied (all 19), ready for build step 0
brief: thoughts/spot/briefs/amiga-hybrid-synth.md
questions: thoughts/spot/briefs/amiga-hybrid-synth-questions.md
---

# Amiga hybrid synth format: plan, second draft, owner answers applied

Paper plan only. Nothing here was compiled, assembled, run or measured. No
source file was changed. All 19 owner questions are answered (questions file,
"Owner answers", rounds 1 to 5); this draft follows the answers, also where
they differ from the option the first draft recommended. No OPEN marks are
left; what is still uncertain is marked **guess** and listed in section 14.

Owner's hard rule, verbatim: "the amiga hybrid format needs to be 100%
optimized asm for all time critical parts".

How numbers are marked in this plan:

- **calculated**: summed by hand from the timing table in 5.1 or derived by
  arithmetic from a constant. Never measured.
- **from a source**: taken from a named document. Where the document was not
  reread it says "from memory".
- **guess**: no source and no derivation; a placeholder until a build step
  replaces it.

Nothing in this plan is measured. The only measured figure quoted is the
68020 ladder cost from the Up Rough demo system, and it is labelled as such.

## Interpreted

Answers that contradict each other, or that I had to read in one of several
ways. Each line is my reading; the owner can overrule any of them.

1. **Q3 (no limit) against Q12 (one block per frame) and Q16 (the player
   never refuses and never lowers quality).** A song may cost more than one
   frame of processor time per frame of sound. Reading: this is allowed and
   the result is defined, not prevented. Section 4.3 states exactly what is
   heard: blocks repeat, the song slows down, nothing is dropped. DEViLBOX
   warns; it does not block the export.
2. **Q16 "does not refuse" against the instruction set.** The player uses
   68020 instructions (scaled indexing, 32-bit multiply). A 68000 or 68010
   cannot execute it at all. Reading: "does not refuse" means no refusal and
   no change because of speed. The start-up code still checks for a 68020 or
   better and prints one line instead of crashing. That is the only check.
3. **Q10 "8-bit only, one loop family" against Q4 "sample voice with optional
   filter".** Reading: one source format (8-bit signed). The family still has
   variants picked per instrument: with or without linear interpolation, with
   or without filter and drive. There is no 16-bit sample path anywhere.
4. **Q8 "all of them, each switchable" for master level and limit.** A master
   level cannot be off; off means unity. The clip at the output cannot be off
   either (without it a loud sum wraps around). Reading: "limit off" means a
   hard clip, "limit on" means a soft knee below the clip.
5. **Q1 four 8-bit channels against Q8 stereo effects and pan.** Four hard
   panned channels have no pan. Reading: in that mode every track names its
   Paula channel, the pan byte is ignored, and the effects return on channel
   0 (left) and channel 1 (right). Design choice of mine, not an owner answer.
6. **Q9 "integer only" against the first draft's "floating point at load
   time".** Reading: no floating point instruction anywhere in the player,
   also not at load. All tables (wavetables, pitch steps, filter
   coefficients, envelope rates, saturation curves) are generated on the host
   when the player is built and are data inside the player binary. Q19 (no
   size limit) allows that.
7. **Q12 "one block per frame (about 572 samples)" against Q2 (two rates).**
   A block is 572 samples at 28604 Hz and 440 at 22030 Hz, timed by Paula.
   That is 50.007 and 50.069 blocks per second against 49.970 video frames
   (calculated), so the mixer's place inside the video frame drifts: one full
   turn in about 27 s and 10 s (calculated). Reading: accepted for the first
   version; locking the block to the vertical blank is listed in section 14.
8. **Q11 "only how channels and the interrupt are obtained differs".** Under
   the operating system a mixer that runs for a large part of a frame inside
   an interrupt stops task switching. Reading: the layer also decides where
   the mixer is called from. Takeover: inside the audio interrupt, with the
   interrupt level lowered. System-friendly: the interrupt signals a task,
   the task calls the same mixer. The mixer itself is identical.
9. **Q7 "one byte per parameter" against values that do not fit a byte.**
   Sample length, loop points and sample rate are not parameters a composer
   turns; they live in the instrument table as 32-bit and 16-bit fields. The
   patch block holds only byte parameters.
10. **Q15 "any patch parameter".** Instruments are shared between tracks, so
    a command cannot change the stored patch. Reading: every track holds a
    working copy of its current patch block; set and slide act on that copy.
    The same two commands also reach the effect block (delay time, reverb
    decay and so on), which is the patch of the effects.
11. **Q3 "DEViLBOX shows the cost" against Q9 "DEViLBOX runs the 68k code in
    its emulator".** The emulator does not model 68060 timing. Reading: the
    player counts how many samples each loop variant ran; DEViLBOX multiplies
    those counts with a cost table per target machine (section 11). The cost
    shown is therefore calculated, and becomes measured only after the timing
    step on real hardware.
12. **Q5 "reserved".** Instrument kind 3 (rendered at load) exists in the
    file layout. The first player plays it as silence and DEViLBOX does not
    offer it.
13. **Q14 "working name".** Working magic `HYB1`, working extension `.hyb`,
    working prefix `hy_`. All three are named in one constants file so the
    owner's name replaces them in one place.

## 1. Decisions, from the owner's answers

| Q | Decision | Where in this plan |
|---|----------|--------------------|
| Q3 | No fixed limit on processor use. Voice count per song. DEViLBOX shows the cost. | 4.3, 7, 11 |
| Q1 | Output mode per song: 14-bit stereo mix on four Paula channels, or four 8-bit channels each with its own mix. | 3, 5.9 |
| Q9 | Integer only. DEViLBOX runs the assembled 68k player. No TypeScript player. | 6 |
| Q4 | Three voice types: subtractive synth, sample voice with optional filter, acid voice (303-style ladder). No FM. | 5, 9 |
| Q5 | Rendered-at-load instruments later; kind reserved. | 8 |
| Q2 | Mixing rate per song: 28604 Hz (period 124) or 22030 Hz (period 161). | 2, 8 |
| Q6 | New voices designed for realtime; presets tuned by ear. No equality test against the old engine. | 9 |
| Q8 | All effects: per-voice filter and soft drive; sends delay, second delay, reverb, chorus; master level and soft limit. Each switchable. | 5, 11 |
| Q18 | One voice per track. Track count per song. | 8 |
| Q12 | One mix block per frame. | 4.2 |
| Q11 | Takeover and system-friendly through one small layer. | 4.1 |
| Q16 | "the musician has to adapt his song for the target he has in mind". The song names a target machine. The player does not refuse and does not lower quality. | 4.3, 4.4 |
| Q10 | Samples are 8-bit only. | 5.2, 5.3 |
| Q7 | Fixed-size patch block per voice type, one byte per parameter, stored as the player uses it. | 9 |
| Q15 | One set command and one slide command reach any patch parameter; plus the usual pitch and volume commands. | 10 |
| Q13 | One built-in correction table for the 14-bit output, measured once on the owner's A1200; plain split as fallback. | 5.9, 13 |
| Q17 | No import of `.uprough-song.json`. | - |
| Q19 | No size limit. The 4k and 64k softsynth stays a separate track. | - |
| Q14 | Working name until the first song plays. | Interpreted 13 |

### What the 14-bit output is used for when samples are 8-bit

- The synth and acid voices are computed in 16 bits.
- A sample multiplied by its volume and envelope: an 8-bit sample at one
  sixteenth of full level still has all 8 bits of signal, where an 8-bit
  output would leave 4.
- Interpolated sample points lie between the 8-bit steps.
- The filter and drive of a sample voice produce 16-bit results.
- The sum of many voices needs headroom; 14 bits keep quiet voices audible
  under loud ones.
- Effect tails (delay, reverb) fade far below the 8-bit floor.

## 2. Hardware facts and their sources

| Fact | Value | Mark |
|------|-------|------|
| PAL colour clock | 3546895 Hz | from a source: Amiga Hardware Reference Manual, 3rd edition, audio chapter (from memory); same constant in the demo system, `thoughts/shared/research/2026-12-05-tiny-voice-parameter-block.md` section 5 (read) |
| Lowest Paula period with DMA on a 15 kHz screen | 124 | from a source: same manual (from memory) |
| Rate at period 124 | 3546895 / 124 = 28604.0 Hz | calculated |
| Rate at period 161 | 3546895 / 161 = 22030.4 Hz | calculated |
| PAL frame rate | 3546895 / (227.5 x 312) = 49.970 Hz | calculated from the line and frame length in the manual |
| Block length | 572 samples at 28604 Hz (20.00 ms), 440 at 22030 Hz (19.97 ms); both even, Paula counts words | calculated |
| 68060 cycles per sample at 50 MHz | 1748 at 28604 Hz, 2269 at 22030 Hz | calculated |
| Any other machine | cycles per sample = clock in Hz / rate | calculated |
| Paula data: chip RAM, 8-bit signed, length in words, pointer and length reloaded when a block ends, level 4 interrupt at that moment | - | from a source: same manual (from memory); the demo system's `amiga/synth_glue.s` lines 11-14 does exactly this (read) |
| Stereo wiring | channels 0 and 3 left, 1 and 2 right | from a source: same manual (from memory) |
| Volume register | 0 to 64 | from a source: same manual (from memory) |
| 14-bit method: one channel at volume 64 carries the high 8 bits, its partner at volume 1 the low 6 bits | - | from a source: method of the AHI Paula driver and CyberSound (from memory; not in the manual) |
| A1200 output filter corner | about 7 kHz | from a source: demo system `tools/softsynth_engine.py`, `PAULA_MODELS` (read) |
| 68060 lacks the 64-bit multiply and divide forms, `movep`, `cas2`, `chk2`, `cmp2` (they trap) | - | from a source: MC68060 User's Manual, page 8-8 (read 2026-12-23). The player uses none of them |
| 68060 caches | 8 KB instruction, 8 KB data | from a source: same manual, page 1-4 (read 2026-12-23) |
| Chip RAM longword write from an accelerator | 28 cycles at 50 MHz | **guess**: two colour-clock slots; differs per accelerator card |
| Interrupt request must be cleared twice on fast processors | - | **guess** from common practice, not from a source |
| DEViLBOX 68k host | `musashi-host/src/amiga_host.c` sets a 68020 | read this session |
| Assembler and linker on the build Mac | `vasmm68k_mot`, `vlink` in `/opt/homebrew/bin` | read this session |

No 68060 measurement exists in either project (the demo system says so
itself: `2026-10-26-device-speed/profile-68060-jit.md`, "NOT a valid 68060
cost"). The one measured relative: the present device ladder filter costs
about 660 cycles per sample on a 68020 (measured, demo system,
`2026-12-05-tiny-voice-parameter-block.md` section 5). My calculated ladder
voice is 45 cycles on the 68060. That gap is larger than the usual rule of
thumb between the two processors, so my figures may be optimistic; this is
why every total in section 11 is also shown times 1.5.

## 3. Output modes (Q1) and rates (Q2)

Both are fields of the song header. The player has both paths; the song
picks one.

| | 14-bit stereo | Four 8-bit channels |
|---|---|---|
| Buses | one stereo mix bus, 32-bit | four mono mix buses, 32-bit, one per Paula channel |
| Paula | left: channel 0 at volume 64 (high byte), channel 3 at volume 1 (low 6 bits); right: channel 1 at 64, channel 2 at 1 | channels 0 to 3 each play their own bus |
| Pan | free, per voice | none; each track names its channel |
| Voice loops | stereo (two gains) | mono (one gain), 4 cycles cheaper per voice |
| Master level | a multiply in the output stage | Paula volume registers, free |
| Effect returns | into the stereo bus | left into channel 0, right into channel 1 (Interpreted 5) |
| Correction table (Q13) | yes, default; plain split as fallback | not applicable |

Chip RAM: two buffers per Paula channel, 572 bytes each at most: 4 x 2 x 572
= 4576 bytes (calculated). Everything else is in fast RAM when the machine
has any.

## 4. Player structure

### 4.1 Two parts: the core and the layer (Q9, Q11)

- **Core** (`hy_core`): one position-independent 68k binary, all assembly,
  integer only, 68020 instruction set. It touches no hardware register and
  calls no operating system function. It gets pointers: the song, a block of
  work memory, the output buffers. Entry points, through a jump table at the
  start of the binary:

  | Entry | Purpose |
  |-------|---------|
  | `hy_size` | work memory the song needs |
  | `hy_init` | set up tables, voices, effects for a song |
  | `hy_mix_block` | run ticks, voices, effects and the output stage for one block into the given buffers |
  | `hy_note_on`, `hy_note_off` | play a note on a track (keyboard in the editor) |
  | `hy_set_param` | write one byte of a track's working patch or of the effect block |
  | `hy_set_pos` | jump to an order position and row |
  | `hy_state` | pointer to the public state: position now mixing, block counter, overrun counter, loop statistics |

- **Layer** (`hy_amiga`): the only code that knows Paula and interrupts.
  - Takeover: owns the level 4 vector and the four channels. The handler
    calls `hy_mix_block` with the interrupt level lowered to 2, so vertical
    blank and audio interrupts are still served during the mix.
  - System-friendly: allocates the four channels through audio.device and
    sets the channel 0 audio interrupt vector through the operating system;
    the handler signals a mixer task, which calls `hy_mix_block`. (From
    memory of the ROM Kernel Reference Manual, Devices, audio chapter: a
    program that holds the channels may drive the hardware itself. To be
    reread in the step that builds it.)
- **DEViLBOX**: runs the same core binary on the Musashi host and reads the
  four output buffers. It needs no Paula emulation: it rebuilds the level
  from the bytes (high byte x 64 + low 6 bits per side in 14-bit mode;
  channels 0 + 3 and 1 + 2 in four-channel mode).

The file validator is the only C: it is not time-critical, and the same
source is compiled for the Amiga loader and into the DEViLBOX host. It checks
every offset and count against the file length before the core sees the song.

### 4.2 One block (Q12)

1. Clear the mix bus (and the send buses that are switched on).
2. Cut the block into control slices of at most 32 samples. A song tick that
   falls inside the block ends a slice early, so ticks land on exact sample
   positions. Tempo is counted in samples; no CIA timer.
3. Per slice: run the tick if due (pattern row, commands), then per active
   track: step envelopes, LFO and glide, look up filter coefficients, compute
   the gains, pick the loop variant, run it over the slice.
4. Per slice: run the send effects that are switched on.
5. Output stage: bus to bytes, into the chip RAM buffers that are not
   playing.

One voice at a time over a slice: all data registers serve one voice, tables
stay in the cache, the loop branch is always predicted. End conditions
(sample end, loop point) cut the slice into runs outside the inner loop.
Voices are specialised loops picked per slice, never flags tested per sample.
Finished voices are skipped.

Sound is heard one to two blocks (20 to 40 ms) after it is mixed
(calculated). `hy_state` gives the position of the block that is playing, so
a demo can sync to what is heard.

### 4.3 What happens when a frame is overrun (Q3, Q16)

Stated plainly, because the player has no limit and never adapts:

- The handler runs at the start of every Paula block. If the mixer is idle
  it points Paula's next block at the other buffer and mixes into it. That
  mix has one block of time.
- If the mix is not finished when that time is up, Paula starts playing the
  buffer that is still being filled. The interrupt arrives while the mixer
  is busy; the handler adds one to the overrun counter, writes nothing and
  returns. Paula therefore plays the same buffer once more.
- **What is heard:** that block twice in a row. The first time its
  unfinished part still holds sound from two blocks earlier; the second time
  it is complete. A click or a 20 ms stutter.
- **What happens to the song:** song time is counted in mixed samples, so
  the song falls behind by one block per overrun. A song that always costs
  between one and two frames plays at half speed with every block doubled;
  between two and three frames, at a third.
- **What happens to the rest of the machine:** the program below the
  interrupt gets only what is left. At a cost of 1.5 frames it gets half a
  frame out of every two. At an exact multiple it gets almost nothing.
- **What the player never does:** drop a voice, switch off an effect, lower
  the rate, or stop.
- The overrun counter is in `hy_state`. A demo or a test can read it.
- DEViLBOX itself never overruns (the emulator is not tied to real time
  there). It shows the cost against the target instead, marks rows above 100
  percent, and still lets the song be saved and exported.

### 4.4 Target machine (Q16)

The song header names the target: a processor family (68020, 68030, 68040,
68060) and a clock. The player ignores both fields. DEViLBOX uses them to
turn loop counts into a share of that machine (section 11).

What a machine without a 68060 needs:

1. A 68020 or better. The same binary runs: it uses no instruction the 68060
   added, none the 68060 removed, no floating point unit, no memory
   management unit.
2. A song written for it: fewer tracks, the 22030 Hz rate, cheaper voice
   variants (no interpolation, no filter), effects switched off. The player
   plays whatever the song asks for; too much gives section 4.3.
3. Fast RAM, strongly advised. Without it the mix buffers and tables sit in
   chip RAM and every access is slower (**guess**: unusable for more than a
   few plain sample voices).
4. A cost table for that processor in DEViLBOX: `amiga-hybrid/cost-table.json`
   has one for all four (step 0, section 11.5). The older processors are
   dominated by the multiply: `muls.w` and `muls.l` between registers take 16
   and 20 cycles on a 68040 (manual page 10-25), 28 and 46 on a 68030 (11-29),
   27 and 45 on a 68020 (8-30), against 2 on the 68060. A synth voice (two
   oscillators, filter) costs 155 cycles on a 68040, 348 on a 68030 and 362 on
   a 68020, against 41 (calculated; the last two are upper bounds). A 40 MHz
   68040 carries about 7 such voices at 28604 Hz, a 50 MHz 68030 about 3
   (the first draft guessed 5), a
   stock 14 MHz A1200 about 2 plain sample voices at 22030 Hz in 14-bit mode or
   4 in four-channel mode (**guess**: control and tick work scaled by the
   synth voice's ratio, chip RAM wait by the clock). DEViLBOX labels these
   targets "estimated" until someone measures them.
5. A 68000 or 68010: cannot run the player; one line of text at start
   (Interpreted 2).

Left out on purpose: a second set of multiply-free loops (volume tables) for
slow processors. It would be a second loop family; add it only if the owner
wants songs for machines below a 68040.

## 5. Inner loops in 68060 assembly

### 5.1 Timing table used

From a source: MC68060 User's Manual, chapter 10, reread on 2026-12-23
(step 0). The data file `amiga-hybrid/cost-table.json` holds every
instruction class with document page and cycles for all four processors.

| Instruction class | Cycles | Page |
|-------------------|--------|------|
| Register or immediate arithmetic, logic, move, shift, swap, ext, `addx` between registers | 1 | 10-3, 10-4, 10-15 to 10-19, 10-22 |
| Move or arithmetic with one memory operand, data cache hit, also `(d8,An,Xn*scale)` | 1 | 10-14 to 10-16 |
| `muls.w`, `muls.l` with 32-bit result (operand in a register, `(An)` or `(d16,An)`) | 2 | 10-16 |
| Conditional branch predicted right: taken 0, not taken 1 | 0 or 1 | 10-21 |
| Conditional branch predicted wrong | 7 | 10-21 |
| Wait when a register is used in an address too soon after it was changed: long index with scale 1 or 4, or base register | up to 2 | 10-10 |
| The same for a word index, or scale 2 or 8 | up to 3 | 10-10 |

The last two rows were missing from the first draft. Each cycle of other work
between the change and the use takes one cycle off the wait (derived from the
pipeline on page 1-8). The loops below are ordered so that no wait is left;
the test checks it. The loop branch is predicted wrong once at the end of
every run; those 7 cycles per run belong to the control work of 5.10.

Counting rule: one instruction per cycle, no credit for the 68060 running two
instructions at once and no charge for cache misses. Every total below is **calculated** with this rule.

Number formats: a voice signal is 16-bit signed. A gain word is 0 to 32767
with 2048 as unity. The mix bus is 32-bit; a full-level voice at unity gain
reaches 2^26. The bus wraps above 32 such voices in phase; DEViLBOX warns
from the sum of the gains (**guess** that this headroom is enough).

### 5.2 Sample voice, plain, straight to the stereo bus: 12 cycles

```
; a0 sample, d0 position, d1 fraction, d5/d6 step, d4 left gain, d7 right gain
.loop   move.b  (a0,d0.l),d2    ; 1
        add.l   d5,d1           ; 1  fraction
        addx.l  d6,d0           ; 1  position plus carry
        lsl.w   #8,d2           ; 1  sample to 16 bits, sign included
        move.w  d2,d3           ; 1
        muls.w  d4,d2           ; 2  left
        muls.w  d7,d3           ; 2  right
        add.l   d2,(a1)+        ; 1
        add.l   d3,(a1)+        ; 1
        cmpa.l  a4,a1           ; 1
        bne.s   .loop           ; 0
```

### 5.3 Sample voice, linear interpolation, straight to the stereo bus: 22 cycles

```
.loop   move.b  (a0,d0.l),d2    ; 1  s0
        move.b  1(a0,d0.l),d3   ; 1  s1
        move.l  d1,d7           ; 1
        add.l   d5,d1           ; 1
        addx.l  d6,d0           ; 1
        ext.w   d2              ; 1
        ext.w   d3              ; 1
        sub.w   d2,d3           ; 1  s1 - s0
        swap    d7              ; 1
        lsr.w   #8,d7           ; 1  fraction, 8 bits
        muls.w  d7,d3           ; 2
        lsl.w   #8,d2           ; 1  s0 to 16 bits
        add.w   d3,d2           ; 1  interpolated, 16 bits (word wrap is exact here)
        move.w  d2,d3           ; 1
        muls.w  (a5),d2         ; 2  left gain
        muls.w  2(a5),d3        ; 2  right gain
        add.l   d2,(a1)+        ; 1
        add.l   d3,(a1)+        ; 1
        cmpa.l  a4,a1           ; 1
        bne.s   .loop           ; 0
```

### 5.4 Source loops into the 16-bit scratch block

Every voice with a filter, a drive or a send is a source loop into a scratch
block of one slice, then a post loop (5.5).

| Source | Cycles | How counted |
|--------|--------|-------------|
| Sample, plain | 6 | `move.b`, `add.l`, `addx.l`, `lsl.w #8`, store, `cmpa` |
| Sample, interpolated | 16 | loop 5.3 without its 7 gain and bus cycles, plus one store |
| One wavetable oscillator | 6 | read, copy, `lsr.l`, store, `add.l`, `cmpa` |
| Two wavetable oscillators | 14 | loop below |
| Pulse with variable width (two saw reads) plus a second oscillator | 18 | loop below plus copy, width, shift and one subtract from memory (4); written out in the data file |

Each wavetable holds one cycle of 2048 words, band-limited for its octave;
the note's step picks the table. Saw, triangle, sine, square and noise are
tables.

An oscillator's phase is one 32-bit register; the top 11 bits are the table
index, so the wrap is free. (The first draft added the step with `addx.w` from
memory. The 68000 family has no such instruction; that loop did not
assemble.)

```
; d0/d1 phases, d5/d6 steps, d7 = 21, d4 level of oscillator 2, a0/a2 tables
; the indexes in d2/d3 are made one sample ahead
.loop   move.w  (a2,d3.l*2),d3  ; 1
        muls.w  d4,d3           ; 2  osc 2 level
        asr.l   #7,d3           ; 1
        move.w  (a0,d2.l*2),d2  ; 1
        add.w   d3,d2           ; 1
        add.l   d6,d1           ; 1
        move.l  d1,d3           ; 1
        lsr.l   d7,d3           ; 1  next index of osc 2
        move.w  d2,(a1)+        ; 1
        add.l   d5,d0           ; 1
        move.l  d0,d2           ; 1
        lsr.l   d7,d2           ; 1  next index of osc 1
        cmpa.l  a4,a1           ; 1
        bne.s   .loop           ; 0
```

### 5.5 Post loops: filter, drive, gain, pan

| Post loop (stereo) | Cycles | How counted |
|--------------------|--------|-------------|
| Gain and pan only | 9 | read, copy, two `muls.w`, two `add.l`, `cmpa` |
| Filter, gain, pan | 28, high pass 34 | loop below |
| Drive, gain, pan | 18 | 9 plus drive 9 |
| Filter, drive, gain, pan | 37, high pass 43 | the same plus drive 9 |
| Keep the mono result for sends | +1 | one store |
| Mono form of any of them (four-channel mode) | -4 | no copy, one `muls.w`, one `add.l` fewer |

Filter: state variable filter solved exactly for each sample (trapezoidal
integrators), since 2026-12-24. The Chamberlin form before it stopped at one
sixth of the mix rate and had 8-bit coefficients. The coefficients A, B and G
are words with one common shift, so G has 13 bits at every cutoff. While the
cutoff moves, a slice is four runs of the loop with coefficients in equal parts
between the last slice and this one.

```
; low pass, gain, pan. d1, d2 the integrators, d5 A, d6 B, d7 the shift,
; a5 -> left, right, amount; 96(a5) G; 100(a5) damping (high pass only)
.loop   move.w  (a1)+,d0        ; 1
        ext.l   d0              ; 1
        sub.l   d2,d0           ; 1
        muls.l  d5,d0           ; 2
        move.l  d1,d3           ; 1
        muls.l  d6,d3           ; 2
        sub.l   d3,d0           ; 1
        asr.l   d7,d0           ; 1
        add.l   d0,d1           ; 1
        move.l  d1,d4           ; 1
        muls.l  96(a5),d4       ; 2
        asr.l   d7,d4           ; 1
        add.l   d0,d1           ; 1
        add.l   d4,d2           ; 1
        move.l  d2,d3           ; 1
        add.l   d4,d2           ; 1
        asr.l   #2,d3           ; 1
        move.w  d3,d4           ; 1
        muls.w  (a5),d3         ; 2
        muls.w  2(a5),d4        ; 2
        add.l   d3,(a2)+        ; 1
        add.l   d4,(a2)+        ; 1
        cmpa.l  a4,a1           ; 1
        bne.s   .loop           ; 0
```

The high pass has six cycles more: it takes G x band and damping x band off the
input. With drive the loop is entered with the first sample read.

```
; low pass, drive, gain, pan. a0/a6 clamp limits
.loop   muls.l  d5,d0           ; 2
        move.l  d1,d3           ; 1
        muls.l  d6,d3           ; 2
        sub.l   d3,d0           ; 1
        asr.l   d7,d0           ; 1
        add.l   d0,d1           ; 1
        move.l  d1,d4           ; 1
        muls.l  96(a5),d4       ; 2
        asr.l   d7,d4           ; 1
        add.l   d0,d1           ; 1
        add.l   d4,d2           ; 1
        move.l  d2,d3           ; 1
        add.l   d4,d2           ; 1
        asr.l   #2,d3           ; 1
        muls.w  4(a5),d3        ; 2
        asr.l   #8,d3           ; 1
        cmp.l   a0,d3           ; 1
        bgt.w   .high           ; 1
        cmp.l   a6,d3           ; 1
        blt.w   .low            ; 1
        asr.l   #4,d3           ; 1
        move.w  (a1)+,d0        ; 1
        ext.l   d0              ; 1
        sub.l   d2,d0           ; 1
        move.w  (a3,d3.l*2),d3  ; 1
        move.w  d3,d4           ; 1
        muls.w  (a5),d3         ; 2
        muls.w  2(a5),d4        ; 2
        add.l   d3,(a2)+        ; 1
        add.l   d4,(a2)+        ; 1
        cmpa.l  a4,a2           ; 1
        bne.s   .loop           ; 0
```

### 5.6 Acid voice: one oscillator and a 4-pole ladder with saturation: 55 cycles

```
; a6 step, d1 phase, d4 = 15, d2 index one sample ahead, a0 wave, a3 saturation table
; a1, d5, d6, d7 the four stages, the last one with four more bits
; a5 what moves from run to run: the steps of the four stages, the feedback
.loop   move.w  (a0,d2.l*2),d0      ; 1
        muls.w  hv_drive(a5),d0     ; 2
        sub.l   hv_phase2(a5),d0    ; 1
        move.l  d0,d3               ; 1
        asr.l   #6,d3               ; 1
        add.l   d3,hv_phase2(a5)    ; 1
        move.l  d7,d3               ; 1
        muls.l  16(a5),d3           ; 2
        sub.l   d3,d0               ; 1
        swap    d0                  ; 1
        move.w  d0,d3               ; 1
        add.w   #4096,d3            ; 1
        cmp.w   #8192,d3            ; 1
        bcc.w   .clip               ; 1
        add.l   a6,d1               ; 1
        move.l  d1,d2               ; 1
        lsr.l   d4,d2               ; 1
        lsr.l   #6,d2               ; 1
        move.l  (a3,d0.w*4),d0      ; 1
        sub.l   a1,d0               ; 1
        muls.l  (a5),d0             ; 2
        asr.l   d4,d0               ; 1
        adda.l  d0,a1               ; 1
        move.l  a1,d3               ; 1
        sub.l   d5,d3               ; 1
        muls.l  4(a5),d3            ; 2
        asr.l   d4,d3               ; 1
        add.l   d3,d5               ; 1
        move.l  d5,d3               ; 1
        sub.l   d6,d3               ; 1
        muls.l  8(a5),d3            ; 2
        asr.l   d4,d3               ; 1
        add.l   d3,d6               ; 1
        move.l  d6,d3               ; 1
        lsl.l   #4,d3               ; 1
        sub.l   d7,d3               ; 1
        muls.l  12(a5),d3           ; 2
        asr.l   d4,d3               ; 1
        add.l   d3,d7               ; 1
        move.l  d7,d3               ; 1
        asr.l   #4,d3               ; 1
        move.w  d3,d0               ; 1
        muls.w  hv_left(a5),d3      ; 2
        muls.w  hv_right(a5),d0     ; 2
        add.l   d3,(a2)+            ; 1
        add.l   d0,(a2)+            ; 1
        cmpa.l  a4,a2               ; 1
        bne.w   .loop               ; 0
```

The filter has the response of DB303: every stage has its own step and the
first is slower than the others, a high pass in front of the ladder
(`hv_phase2`) takes away the lowest bass, and the feedback is found per cutoff
(`tab_acid`, or `tab_acidtwice` with oversampling, 16 rows per octave over six
octaves, made by `tools/amiga-hybrid-tables.py`). The steps, the feedback and
the level move to their new values in four runs per slice. The table is 24000
tanh(16 i / 4500), and the place in it is checked, because the ringing can
reach its ends; the check is never taken for a normal patch.

Until 2026-12-25 this was a plainer ladder with equal stages (46 cycles) and
byte 20 was its Accent Drive. The owner chose the new voice as the only one;
the old one is deleted. Step 6 and its notes below describe the old one.

### 5.7 Sends

Each voice has four send levels (delay 1, delay 2, reverb, chorus). A send is
the loop `sendLoop` over the voice's mono result into a mono send bus: read 1,
`muls.w` 2, `add.l` 1, `cmpa` 1 = 5 cycles per send that is not zero. A send
bus of an effect that is switched off does not exist; sends to it cost
nothing. The send is taken behind the voice's volume and before its pan. Send
255 of a voice at full level is 1/8 of the bus's full scale, so eight such
voices fit; what an effect gives back is raised by the same 8.

### 5.8 Effects

Built in step 8; the loops are in `amiga-hybrid/core/hy_core.s`, one
instruction list each in the cost table.

| Effect | Cycles per output sample | Loops |
|--------|--------------------------|-------|
| Delay, stereo, feedback, own time per side | 29 | `delay` |
| Second delay | 29 | the same loop |
| Reverb: 4 damped combs, 2 allpasses, run at half rate | 57.5 | (`reverbInput` 9 + 4 x `reverbComb` 16 + 2 x `reverbAllpass` 21) / 2 |
| Chorus: one line, two modulated taps with interpolation | 36 | `chorusWrite` 5 + `chorusTaps` 31 |
| Clearing a send bus | 1.25 each | `clearSend`, 5 for four samples |

Delay: both sides share one line of 65536 words, left in the even and right in
the odd words, so a word index wraps by itself and needs no `and`. A side reads
its tap, adds it to the mix, multiplies it by the feedback, adds the send and
writes. A sum that overflows a word leaves the loop to a handler that stops at
full scale; so do the combs and allpasses of the reverb. The first draft had
no such stop (13 cycles per side against 14.5).

Reverb: the four combs run one after another over the whole slice, each with
its own line (1447, 1543, 1657 and 1759 reverb samples at most; the size
setting shortens them), then one allpass per side (149 and 197), which also
writes the two output samples of each reverb sample with a straight line
between them. The long lines do not fit the data cache; they are read in
order, so **guess** 2 to 3 more cycles per sample.

The totals leave out what runs once per slice: the end of each loop run
(7 cycles for the mispredicted branch) and the runs that the reverb splits at
the end of a line.

### 5.9 Output stage

14-bit stereo, per side, unrolled four times so each Paula buffer gets one
longword per four samples:

```
        move.l  (a0)+,d0        ; 1  from the mix bus
        asr.l   #8,d0           ; 1
        muls.l  d7,d0           ; 2  master level
        asr.l   #8,d0           ; 1
        asr.l   #3,d0           ; 1  to 16 bits
        cmp.l   a5,d0           ; 1
        bgt.s   .high           ; 1  not taken: below the knee
        cmp.l   a6,d0           ; 1
        blt.s   .low            ; 1
        move.w  d0,d1           ; 1
        lsr.w   #8,d1           ; 1
        lsl.l   #8,d2           ; 1
        move.b  d1,d2           ; 1  high 8 bits
        lsr.b   #2,d0           ; 1
        lsl.l   #8,d3           ; 1
        move.b  d0,d3           ; 1  low 6 bits
; after four samples: move.l d2,(a1)+ and move.l d3,(a2)+ to chip RAM,
; counted as 1 per sample
```

17 per sample plus 1 for the writes = 18 per side, 36 stereo, 1 for the loop:
**37 calculated**. Chip RAM: one longword per sample over the four channels,
**guess 28 cycles** of bus wait. Total 65.

- Soft limit (Q8): the two branches compare against the knee. Below the knee
  nothing more happens. Above it, code outside the loop reads the limited
  value from a small curve table. Cost in the normal path: none. "Limit off"
  sets the knee at the clip level.
- Master level: the multiply above (2 cycles per side, already counted).
  256 is unity and also the highest value: the bus shifted by 8 fills 24
  bits, so a larger factor would wrap a full bus. (The first draft shifted by
  5 at the end, unity 1024, and wrapped from 8 full voices in phase; step 1
  has a test with 16.)
- Correction table (Q13, flag bit 1): the level goes to 14 bits and one read of
  a two-byte entry replaces the split; the table has 16384 entries, 32 KB
  (`hy_correction.i`). Built in step 9: 17 per side, **35 calculated** for the
  whole stage. The table is four times the data cache, so loud wideband music
  misses the cache often. **Guess: 0 to 30 cycles per sample more.** Step 2
  measures it. Until step 13 the table holds the plain split. The limiter
  works at 16 bits as in the plain split.

Four 8-bit channels (flag bit 0), written in step 9, one channel after the
other, per sample:

```
        move.l  (a0)+,d0        ; 1  from the bus of the channel
        asr.l   d7,d0           ; 1  to 8 bits
        cmp.l   a5,d0           ; 1
        bgt.w   .high           ; 1
        cmp.l   a6,d0           ; 1
        blt.w   .low            ; 1
        lsl.l   #8,d2           ; 1
        move.b  d0,d2           ; 1
; after four samples: move.l d2,(a1)+, subq.w and bne, 0.5 per sample
```

8.5 per channel, **34 calculated** for four (the draft said 41), plus the same
**guess 28** for chip RAM. Total 62. Master level is the Paula volume register,
(level + level / 128) / 4, so 0 to 64. The player writes it once per block.

### 5.10 Control rate and fixed work

| Item | Cycles per sample | Mark |
|------|-------------------|------|
| Per active voice: envelopes, LFO, glide, coefficient lookup, gains, loop choice, register load, wrongly predicted loop ends | 6 without filter, 9 with filter (about 190 and 290 per slice of 32 samples); 10 and 12 for a synth voice whose pitch moves every slice | **estimate** from the instructions counted in step 4, until step 2 measures the real machine |
| Song tick, interrupt entry, buffer swap | 4 | **guess** |
| Clearing the mix bus | 2 in 14-bit mode, 5 in four-channel mode | calculated |

The first draft put all control work for 16 voices at 9 cycles per sample.
That was too low; the second draft used 4 per voice, still too low by step 4's
count.

## 6. DEViLBOX side (Q9, Q3)

- One new engine: the Musashi host (`musashi-host/`, as `eagleplayer-wasm`
  and `stonetracker-wasm` use it) loads the core binary and the song image,
  calls `hy_mix_block` per block and turns the output bytes into audio. No
  TypeScript player, no C twin, no translated copy. The worklet node is
  dropped with `endWorklet`.
- Emulator speed in the browser for a full song is not measured (**guess**:
  fine; step 3 measures it as a multiple of realtime).
- File reading, writing and checking is C++ in the same WebAssembly module
  (project rule: importers in WebAssembly). It uses the validator of 4.1.
- Editing: the editor writes bytes into the song image in emulated memory
  through `hy_set_param`, so a knob turn is heard through the real player.
- Three instrument editors (sample, subtractive, acid) and one effects
  editor, built from `Knob` (with `paramKey`), `Toggle`, `CustomSelect`.
  Each is usable without a loaded song: the engine starts with an empty song
  and takes `hy_note_on` from the keyboard.
- The patch layouts of section 9 live in one layout file. The assembler
  include, the editor controls and the automation command help are generated
  from it, so there is one list of parameters.
- Pattern grid: standard cells; the cell holds the note as typed, transpose
  is a patch byte applied at play time (`docs/FORMAT_TYPED_NOTE_GRID.md`).
  The commands of section 10 get an MCP help topic.
- Cost meter: per block the core reports, in `hy_state`, how many samples
  each loop variant and each effect ran. DEViLBOX multiplies with the cost
  table of the song's target, adds the fixed work, and shows: percent of the
  target now, the peak of the song, and the rows above 100 percent. The cost
  table is one data file, filled from section 11 and later from measurements.
  Targets other than the 68060 are labelled "estimated".
- Song settings in the editor: target machine, rate, output mode, track
  count, effect switches.
- Export: the song file; an Amiga disk through
  `src/lib/export/amiga/adfExport.ts` with a new template built by
  `third-party/amiga-adf/build_adf.py`, the way the ProTracker 4 template was
  added. The export never refuses a heavy song; it shows the cost.
- The existing `UpRoughSoftsynth` instrument stays untouched.

## 7. What the first version leaves out

Named so nobody takes them for forgotten: FM voice (Q4), 16-bit samples
(Q10), rendered-at-load instruments (Q5, kind reserved), import of old songs
(Q17), size targets (Q19), a damping filter inside the delays, return-level
knobs per effect (the send level sets the amount), dither or noise shaping in
four-channel mode, ping-pong sample loops, multiply-free loops for slow
processors, locking the block to the vertical blank.

## 8. File layout, byte by byte

Working extension `.hyb`. Big-endian. All offsets are from the start of the
file. The file is loaded in one piece and used in place; samples stay where
they are (fast RAM). Reserved bytes are zero and the validator rejects
anything else, so later versions can use them.

### 8.1 Header, 64 bytes

| Offset | Size | Field |
|--------|------|-------|
| 0x00 | 4 | magic `HYB1` (working name) |
| 0x04 | 2 | format version: 1, or 2 when cells have extra commands |
| 0x06 | 2 | flags: bit 0 output mode (0 = 14-bit stereo, 1 = four 8-bit channels); bit 1 use the 14-bit correction table (0 = plain split); bit 2 every note has the pitch of the ProTracker period table (2026-12-26); bits 3 to 15 zero |
| 0x08 | 2 | Paula period: 124 or 161, nothing else |
| 0x0A | 2 | block length in samples: 572 with period 124, 440 with period 161 |
| 0x0C | 1 | target processor: 2, 3, 4 or 6 (68020, 68030, 68040, 68060). The player ignores it |
| 0x0D | 1 | extra commands per cell, x: 0 in version 1, 1 to 3 in version 2 |
| 0x0E | 2 | target clock in units of 10 kHz (5000 = 50 MHz, 1419 = 14.19 MHz). The player ignores it |
| 0x10 | 1 | track count, 1 to 255 (one voice per track) |
| 0x11 | 1 | instrument count, 1 to 255 |
| 0x12 | 2 | pattern count |
| 0x14 | 2 | order list length |
| 0x16 | 2 | restart position in the order list |
| 0x18 | 1 | ticks per row at start |
| 0x19 | 1 | effect switches: bit 0 delay 1, bit 1 delay 2, bit 2 reverb, bit 3 chorus, bit 4 soft limit; bits 5 to 7 zero |
| 0x1A | 2 | samples per tick at start (572 at 28604 Hz is 50 ticks per second) |
| 0x1C | 4 | reserved |
| 0x20 | 4 | offset of the track table |
| 0x24 | 4 | offset of the order list |
| 0x28 | 4 | offset of the pattern table |
| 0x2C | 4 | offset of the instrument table |
| 0x30 | 4 | offset of the effect block |
| 0x34 | 4 | offset of the text block, 0 = none |
| 0x38 | 4 | file length |
| 0x3C | 4 | reserved |

### 8.2 Track table: one byte per track

14-bit mode: start pan, 0 left, 128 centre, 255 right. Four-channel mode:
Paula channel 0 to 3.

### 8.3 Order list: one word per position

Pattern number.

### 8.4 Pattern table: 8 bytes per pattern

| Offset | Size | Field |
|--------|------|-------|
| 0 | 4 | offset of the pattern data |
| 4 | 2 | row count, 1 to 256 |
| 6 | 2 | reserved |

Pattern data: rows x tracks x (6 + 4x) bytes, not packed; x is header byte 0x0D.

| Byte | Field |
|------|-------|
| 0 | note: 0 none, 1 to 96 = C-0 to B-7, 97 = note off |
| 1 | instrument: 0 none, else 1 to instrument count. A number reloads the track's working patch |
| 2 | volume: 0 none, 1 to 65 = volume 0 to 64 |
| 3 | command (section 10) |
| 4 | first parameter |
| 5 | second parameter |
| 6 + 4n | extra command n, 0 none (version 2) |
| 7 + 4n | zero |
| 8 + 4n, 9 + 4n | its first and second parameter |

### 8.5 Instrument table: 24 bytes per instrument

| Offset | Size | Field |
|--------|------|-------|
| 0 | 1 | kind: 0 sample, 1 subtractive synth, 2 acid, 3 rendered at load (reserved, silent in version 1) |
| 1 | 1 | reserved |
| 2 | 2 | sample rate in Hz at the base note (kind 0, else 0) |
| 4 | 4 | offset of the patch block, 48 bytes |
| 8 | 4 | offset of the sample data, 8-bit signed (kind 0, else 0) |
| 12 | 4 | sample length in bytes |
| 16 | 4 | loop start in bytes |
| 20 | 4 | loop length in bytes, 0 = no loop |

### 8.6 Effect block: 32 bytes

Section 9.5.

### 8.7 Text block (optional; the player never reads it)

32 bytes song title, then 24 bytes per instrument name, padded with zero.
Names are what the composer typed; none are invented.

### 8.8 Patch blocks and sample data

Anywhere after the tables, at the offsets given. Sample data is followed by
one extra byte equal to the loop start sample (or zero), so the interpolating
loop may read one byte past the end.

## 9. Patch block per voice type

48 bytes for every kind, one byte per parameter. A byte is what the player
uses: mostly an index into a table inside the player (times, cutoff,
levels). "Signed" means -128 to 127. Bytes not listed are reserved and zero.
The byte offset is the parameter number used by the pattern commands.

### 9.1 Bytes 0 to 11, the same for every kind

| Byte | Parameter |
|------|-----------|
| 0 | volume |
| 1 | pan (ignored in four-channel mode) |
| 2 | transpose, signed semitones |
| 3 | fine tune, signed, 1/64 semitone |
| 4 | send to delay 1 |
| 5 | send to delay 2 |
| 6 | send to reverb |
| 7 | send to chorus |
| 8 | amplitude attack |
| 9 | amplitude decay |
| 10 | amplitude sustain |
| 11 | amplitude release |

### 9.2 Kind 0, sample voice

| Byte | Parameter |
|------|-----------|
| 12 | switches: bit 0 linear interpolation, bit 1 filter, bit 2 drive |
| 13 | base note (the note that plays the sample at its stored rate) |
| 14 | filter type: 0 low pass, 1 band pass, 2 high pass |
| 15 | cutoff |
| 16 | resonance |
| 17 | filter envelope amount, signed |
| 18 | filter attack |
| 19 | filter decay |
| 20 | filter sustain |
| 21 | filter release |
| 22 | cutoff key follow |
| 23 | drive amount |
| 24 | LFO rate |
| 25 | LFO shape: 0 sine, 1 triangle, 2 saw, 3 square |
| 26 | LFO to pitch |
| 27 | LFO to cutoff |

### 9.3 Kind 1, subtractive synth

| Byte | Parameter |
|------|-----------|
| 12 | switches: bit 0 oscillator 2, bit 1 filter, bit 2 drive |
| 13 | oscillator 1 wave: 0 saw, 1 pulse (variable width), 2 triangle, 3 sine, 4 noise |
| 14 | oscillator 1 pulse width |
| 15 | oscillator 2 wave: 0 saw, 1 square, 2 triangle, 3 sine, 4 noise |
| 16 | oscillator 2 pitch, signed semitones |
| 17 | oscillator 2 detune, signed, 1/64 semitone |
| 18 | oscillator 2 level |
| 19 | glide time |
| 20 | filter type |
| 21 | cutoff |
| 22 | resonance |
| 23 | filter envelope amount, signed |
| 24 | filter attack |
| 25 | filter decay |
| 26 | filter sustain |
| 27 | filter release |
| 28 | cutoff key follow |
| 29 | drive amount |
| 30 | LFO rate |
| 31 | LFO shape |
| 32 | LFO to pitch |
| 33 | LFO to cutoff |
| 34 | LFO to pulse width |
| 35 | pitch envelope amount, signed |
| 36 | pitch envelope decay |

Variable pulse width exists on oscillator 1 only (it uses two table reads);
oscillator 2 has a fixed square. Design choice of mine.

### 9.4 Kind 2, acid voice

| Byte | Parameter |
|------|-----------|
| 12 | wave: 0 saw, 1 square |
| 13 | cutoff |
| 14 | resonance, as in a 303: it never reaches the edge of oscillation; the filter rings longest at a high cutoff |
| 15 | envelope modulation; the envelope swings the cutoff around the value of byte 13, as in a 303 |
| 16 | decay: time until under 1 % is left, exponential |
| 17 | accent amount: loudness and cutoff |
| 18 | slide time: time until under 1 % of the distance is left, exponential; 20 is 62 ms, as in a 303 |
| 19 | drive (level into the saturation) |
| 20 | not used: ignored (Accent Drive until 2026-12-25), written as 0 |
| 21 | bit 0: oversampling, the ladder runs twice per sample. Bit 1 is ignored (some files of 2026-12-25 have it set); the other bits are 0 |

Files with byte 20 or bit 1 of byte 21 set still load. Acid patches from before 2026-12-25 play with the new voice and sound different.
Accent and slide per note come from pattern command 0x12.

### 9.5 Effect block, 32 bytes, parameter numbers 0x80 to 0x9F

| Byte | Parameter |
|------|-----------|
| 0 | delay 1 time left, units of 128 samples |
| 1 | delay 1 time right |
| 2 | delay 1 feedback |
| 4 | delay 2 time left |
| 5 | delay 2 time right |
| 6 | delay 2 feedback |
| 8 | reverb size |
| 9 | reverb decay |
| 10 | reverb damping |
| 12 | chorus rate |
| 13 | chorus depth |
| 14 | chorus base delay |
| 16 | master level |
| 17 | soft limit knee |

Delay memory is 32768 words per side (**guess** at the size; up to 1.1 s at
28604 Hz, calculated). Which effects run is the switch byte in the header.

## 10. Pattern commands

Two parameter bytes per cell, p1 and p2. "p1p2" is one 16-bit value. Pitch
units are 1/64 semitone.

| Command | Name | Parameters |
|---------|------|------------|
| 0x00 | none | - |
| 0x01 | pitch slide up | p1p2: step per tick |
| 0x02 | pitch slide down | p1p2: step per tick |
| 0x03 | slide to the note in the cell | p1p2: step per tick |
| 0x04 | vibrato | p1 rate, p2 depth |
| 0x05 | arpeggio | p1, p2: semitones |
| 0x06 | volume slide | p1 up per tick, p2 down per tick |
| 0x07 | set pan | p2 (14-bit mode only) |
| 0x08 | note cut | p2: after this many ticks |
| 0x09 | note delay | p2: ticks |
| 0x0A | sample offset | p1p2: units of 256 bytes (sample voice only) |
| 0x0B | position jump | p1p2: order position |
| 0x0C | pattern break | p2: row in the next pattern |
| 0x0D | set speed | p2: ticks per row |
| 0x0E | set tempo | p1p2: samples per tick |
| 0x10 | set parameter | p1: parameter number, p2: value |
| 0x11 | slide parameter | p1: parameter number, p2: signed step per tick, stops at 0 and 255 |
| 0x12 | acid note | p2: bit 0 accent, bit 1 slide into this note |
| 0x13 to 0x19 | ProTracker 1, 2, 3, 4, A, 5, 6 | p1 0, p2 the ProTracker parameter; on every tick as ProTracker does, with its memory; `docs/formats/amiga-hybrid-effects.md` |
| 0x1A | pattern loop | p1 0; p2 0 marks the row, 1 to 15 rounds; per track |
| 0x1B | step sample start | p1:p2 signed, in 256 bytes: the note starts that far from the last start of its track (set by 0x0A or 0x1B); past the end it starts at 0, before the beginning at the last whole step; sample instruments only |

The extra commands of a version 2 cell run behind the first one, from left to
right, on every tick. 0x03, 0x09, 0x15 and 0x18 decide how the note starts, so
only the first column takes them. 0x12 is read from every column.

Parameter numbers: 0x00 to 0x2F are the bytes of the track's working patch
(section 9); 0x80 to 0x9F are the effect block (9.5). Other numbers do
nothing. A working patch keeps its changes until a cell names an instrument
again.

## 11. Cycle budget

Cycles per output sample. The cost per sample does not depend on the rate;
the share does: 1748 cycles per sample at 28604 Hz, 2269 at 22030 Hz, for a
68060 at 50 MHz (calculated). "Calculated" figures come from the timing table
in 5.1, read from the MC68060 User's Manual. Every calculated total is the sum
of an instruction list in `amiga-hybrid/cost-table.json`; the test
`src/engine/__tests__/amigaHybridCostTable.test.ts` compares the two. Nothing
here is measured.

### 11.1 Per voice (14-bit mode; four-channel mode is 4 less)

| Voice | Cycles | Mark | Share at 28604 Hz | Share at 22030 Hz |
|-------|--------|------|-------------------|-------------------|
| Sample, plain | 12 | calculated | 0.69 % | 0.53 % |
| Sample, interpolated | 21 | calculated | 1.20 % | 0.93 % |
| Sample, plain, filter | 31.25 | calculated | 1.79 % | 1.38 % |
| Sample, interpolated, filter | 40.25 | calculated | 2.30 % | 1.77 % |
| Synth, one oscillator, no filter | 14.25 | calculated | 0.82 % | 0.63 % |
| Synth, one oscillator, filter | 30.5 | calculated | 1.74 % | 1.34 % |
| Synth, two oscillators, filter | 39.25 | calculated | 2.25 % | 1.73 % |
| Synth, pulse plus second oscillator, filter | 43.25 | calculated | 2.47 % | 1.91 % |
| Acid | 55 | calculated | 3.15 % | 2.42 % |
| Acid, oversampling | 97 | calculated | 5.55 % | 4.28 % |
| Add: drive | 9 | calculated | 0.51 % | 0.40 % |
| Add: first send (keep the mono result 1, send 4) | 5 | calculated | 0.29 % | 0.22 % |
| Add: first send on a sample voice without filter (it leaves its direct loop) | 7 | calculated | 0.40 % | 0.31 % |
| Add: first send on an acid voice (its loop writes mono, then the gain-only post loop runs) | 10 | calculated | 0.57 % | 0.44 % |
| Add: each further send | 4 | calculated | 0.23 % | 0.18 % |
| Add: vowel filter, each side | 46 | calculated | 2.63 % | 2.03 % |
| Add: control work, every active voice without filter | 6 | estimate until step 2 | 0.34 % | 0.26 % |
| Add: control work, every active voice with filter | 18 | estimate until step 2 | 1.03 % | 0.79 % |
| Add: control work, synth voice without filter, pitch moves every slice | 10 | estimate until step 2 | 0.57 % | 0.44 % |
| Add: control work, synth voice with filter, pitch moves every slice | 21 | estimate until step 2 | 1.20 % | 0.93 % |

The two "pitch moves" rows replace the 6 and 18 for a voice with an LFO to
pitch, a glide or a pitch envelope at work (decided 2026-12-24).

### 11.2 Per effect

| Effect | Cycles | Mark | Share at 28604 Hz | Share at 22030 Hz |
|--------|--------|------|-------------------|-------------------|
| Filter (inside a voice) | 16.25 over the gain-only post loop, high pass 25 | calculated | 0.93 % | 0.72 % |
| Drive (inside a voice) | 9 | calculated | 0.51 % | 0.40 % |
| Delay 1 | 16 + 0.625 bus | calculated | 0.95 % | 0.73 % |
| Delay 2 | 16 + 0.625 bus | calculated | 0.95 % | 0.73 % |
| Reverb, half rate | 56 + 0.625 bus | calculated | 3.24 % | 2.50 % |
| Chorus | 19.5 + 0.625 bus | calculated | 1.15 % | 0.89 % |
| Reverb with motion, in place of the plain reverb | 70.625 | calculated | 4.04 % | 3.11 % |
| Reverb pre-delay | 2.25 | calculated | 0.13 % | 0.10 % |
| Stereo width, 14-bit mode only | 7.5 | calculated | 0.43 % | 0.33 % |
| Compressor, 14-bit mode (21.75 in the loops, 5.5 estimated per slice; the loops twice with four channels) | 27.25 | calculated | 1.56 % | 1.20 % |
| Master level, 14-bit mode | 4, inside the output stage | calculated | 0.23 % | 0.18 % |
| Master level, four-channel mode | 0 (Paula volume) | calculated | 0 | 0 |
| Soft limit | 0 below the knee | calculated | 0 | 0 |
| All four sends on | 110 | calculated | 6.29 % | 4.85 % |

An effect that is switched off costs nothing.

All four send effects run at half rate since 2026-12-28: a slot of a send bus is
the mean of two samples, a send costs 8 per slot (4 per sample), and what a
delay or the chorus gives goes to both samples. The low pass has two
multiplications instead of three: its band state is kept times the cutoff.

These figures count one instruction at a time. With instruction pairs the vowel
filter is 29 per side, stereo width 6, the compressor about 19, the pre-delay
1.25 and reverb motion 2 on top of the plain reverb (calculated, not measured).

### 11.3 Per output mode, with the fixed work

| Mode | Output stage | Chip RAM wait | Bus clear | Tick and interrupt | Total | Share at 28604 Hz | Share at 22030 Hz |
|------|--------------|---------------|-----------|--------------------|-------|-------------------|-------------------|
| 14-bit stereo, plain split | 37 calculated | 28 guess | 2 calculated | 4 guess | 71 | 4.06 % | 3.13 % |
| 14-bit stereo, correction table | 35 calculated | 28 guess | 2 calculated | 4 guess | 69, plus 0 to 30 guess for cache misses | 3.95 to 5.66 % | 3.04 to 4.36 % |
| Four 8-bit channels | 34 calculated | 28 guess | 5 calculated | 4 guess | 71 | 4.06 % | 3.13 % |

### 11.4 How many voices fit in one frame, 68060 at 50 MHz

Calculated: (cycles per sample - fixed work - effects) / (voice + control
work: 6, or 18 with filter, 10 and 21 for a synth voice whose pitch moves every
slice; the acid voice counts as one with filter). The
second figure in each cell divides the whole machine by 1.5 first, the
safety factor against cache misses and everything not measured (the factor itself is
a **guess**). Pairing of instructions on the 68060 should pull the truth
toward the first figure.

| Case | 28604 Hz | 22030 Hz |
|------|----------|----------|
| 14-bit, no effects, synth voices (two oscillators, filter) | 29 / 19 | 38 / 25 |
| 14-bit, no effects, synth voices (two oscillators, filter), pitch moves every slice | 27 / 18 | 36 / 23 |
| 14-bit, no effects, acid voices | 22 / 14 | 30 / 19 |
| 14-bit, no effects, interpolated sample voices | 62 / 40 | 81 / 53 |
| 14-bit, no effects, plain sample voices | 93 / 60 | 122 / 80 |
| 14-bit, all four send effects, synth voices each with one send | 25 / 15 | 33 / 21 |
| Four 8-bit channels, no effects, synth voices | 31 / 20 | 41 / 27 |

Step 0 result: **no voice count drops** (the counts dropped later, on
2026-12-24, when the control work went from 4 to 6 and 9, and again when
the smooth filter took it from 9 to 18). The base times were
right. The
address waits of page 10-10, which the first draft did not know, would have
cost 1 cycle per sample voice, 3 per oscillator and 6 per acid voice in the
first draft's instruction order (two-oscillator synth voices 33 instead of 37
at 28604 Hz, with control work 4); the reordered loops avoid them.

Two whole songs, as examples (14-bit, calculated):

| Song | Cycles | 28604 Hz | 22030 Hz |
|------|--------|----------|----------|
| Demo soundtrack: 4 synth voices with a delay send, 4 plain sample voices, delay 1 | 408.625 | 23.4 % (35.1 % times 1.5) | 18.0 % (27.0 %) |
| Competition song: 8 synth and 2 acid voices each with one send, 8 interpolated sample voices each with one send, all four effects | 1117 | 63.9 % (95.9 % times 1.5) | 49.2 % (73.8 %) |
| The same competition song, the pitch of all 8 synth voices moves every slice | 1141 | 65.3 % (97.9 % times 1.5) | 50.3 % (75.4 %) |

### 11.5 Other targets

Cycles per output sample, calculated from the manuals named in the data file
(68040: execute column; 68030 and 68020: instruction-cache case, zero wait
states, no credit for overlapping instructions, multiplies at their longest,
so upper bounds). Not measured; DEViLBOX shows these targets as "estimated".

| Loop or sum | 68060 | 68040 | 68030 | 68020 |
|-------------|-------|-------|-------|-------|
| Sample, plain | 12 | 45 | 96 | 99 |
| Sample, interpolated | 21 | 73 | 158 | 163 |
| Sample, plain, filter | 31.25 | 106.75 | 244.5 | 251.5 |
| Sample, interpolated, filter | 40.25 | 134.75 | 298.5 | 305.5 |
| Synth, one oscillator, no filter | 14.25 | 48.75 | 116.5 | 123.5 |
| Synth, one oscillator, filter | 30.5 | 105.5 | 239 | 246 |
| Synth, unison 3, stereo, no filter | 43.25 | 144.75 | 336.5 | 346.5 |
| Synth, unison 3, stereo, filter | 89.75 | 304.25 | 697.5 | 715.5 |
| Synth, unison 3, one side, filter | 55.5 | 179.5 | 417 | 430 |
| Synth, unison 5, stereo, no filter | 51.25 | 160.75 | 372.5 | 384.5 |
| Synth, unison 5, stereo, filter | 97.75 | 320.25 | 733.5 | 753.5 |
| Synth, unison 5, one side, filter | 63.5 | 195.5 | 453 | 468 |
| Synth, unison 7, stereo, no filter | 59.25 | 176.75 | 408.5 | 422.5 |
| Synth, unison 7, stereo, filter | 105.75 | 336.25 | 769.5 | 791.5 |
| Synth, unison 7, one side, filter | 71.5 | 211.5 | 489 | 506 |
| Synth, wavetable, no filter | 39 | 127 | 270 | 277 |
| Synth, wavetable, filter | 55.25 | 183.75 | 392.5 | 399.5 |
| Synth, phase modulation, no filter | 25 | 86 | 210 | 219 |
| Synth, phase modulation, filter | 41.25 | 142.75 | 332.5 | 341.5 |
| Synth, wavetable, phase modulation, filter | 65.25 | 218.75 | 478.5 | 487.5 |
| Add: oscillator 2 with a wavetable or phase modulation | 9 | 30 | 66 | 70 |
| Add: vowel filter, each side | 46 | 145 | 326 | 351 |
| Frozen, mono, no send | 20 | 75 | 172 | 177 |
| Frozen, two sides, no send | 28 | 108 | 248 | 254 |
| Frozen, mono, sends (then each send) | 23 | 80 | 190 | 197 |
| Frozen, two sides, sends (then each send, twice) | 36 | 120 | 280 | 288 |
| Synth, two oscillators, filter | 39.25 | 134.75 | 298.5 | 307.5 |
| Synth, pulse plus second oscillator, filter | 43.25 | 142.75 | 316.5 | 326.5 |
| Acid | 55 | 209 | 481 | 494 |
| Acid, oversampling | 97 | 373 | 855 | 871 |
| Add: drive | 9 | 31 | 60 | 65 |
| Add: first send (keep the mono result 1, send 4) | 5 | 15.5 | 36 | 39.5 |
| Add: each further send | 4 | 12.5 | 30 | 32.5 |
| Delay 1 | 16.625 | 53.375 | 113.25 | 120.25 |
| Reverb, half rate | 56.625 | 149.875 | 328.25 | 349.25 |
| Reverb with motion | 70.625 | 203.875 | 454.25 | 475.25 |
| Reverb pre-delay | 2.25 | 3.75 | 10 | 11 |
| Chorus | 20.125 | 58.375 | 129.75 | 136.25 |
| All four sends on | 110 | 315 | 684.5 | 726 |
| Stereo width | 7.5 | 27.5 | 77 | 84 |
| Compressor | 21.75 | 62.25 | 138.5 | 145.5 |
| Output stage, 14-bit | 37 | 95 | 202 | 216 |
| Output stage, 14-bit with correction table | 35 | 95 | 206 | 222 |
| Output stage, four channels | 34 | 64 | 127 | 132 |
| Clear the four buses | 5 | 7 | 30 | 34 |

## 12. Build steps, in order

Every step ends with a proof a machine can check. Builds go through the
project's build queue; tests are the affected files only.

| Step | Work | Finish line | Proof a machine can check |
|------|------|-------------|---------------------------|
| 0 (done 2026-12-23) | Reread the MC68060 timing chapter (and the multiply and branch timings of the 68040, 68030, 68020). Write the cost table as one data file: per loop variant its instruction list with cycles, per target | No "from memory" left on a timing row of this plan; the data file exists | A test sums each instruction list and compares with the totals in the data file and with section 11 of this plan |
| 1 (done 2026-12-23; code `amiga-hybrid/core/hy_core.s`, test `src/engine/__tests__/amigaHybridCore.test.ts`) | Smallest core: jump table, `hy_init`, `hy_mix_block` with the plain sample loop and the 14-bit plain split. Assembled with `vasmm68k_mot`, run on the Musashi host from a test | One block comes out of the real 68k code in DEViLBOX's host | A test feeds a sample with known bytes at known gain and compares every output byte with values worked out by hand in the test |
| 2 | Timing program for the real A1200 (needs the owner, section 13): each loop of step 0 for 50 blocks, timed with a CIA timer; chip RAM write time; correction-table cache cost. Runs beside the later steps; nothing waits for it | A result file from the real machine | A script reads the result file into the "measured" column of the cost data file and reports each loop's ratio to the calculated figure |
| 3 (done 2026-12-24; layer `amiga-hybrid/amiga/hy_amiga.s`, disk `amiga-hybrid/disk/hy_disk.s`, check `tools/amiga-hybrid-disk.py`, results `test-data/amiga-hybrid-disk.json`, notes below the table) | Amiga takeover layer: buffers, interrupt, overrun counter; a boot disk that plays one sample in a loop | The disk plays in the emulator rig | The rig dumps the first 250 blocks of the Paula buffers; a script compares them byte for byte with the Musashi output of step 1's test. Overrun counter read back as 0. Emulator speed in the browser logged as a multiple of realtime |
| 4 (done 2026-12-24; core `amiga-hybrid/core/hy_core.s`, tables `tools/amiga-hybrid-tables.py`, same test, disk and check as steps 1 and 3, notes below the table) | Control slices, envelopes, LFO, pitch tables; sample voice variants (interpolation, filter, drive) | A fixed test instrument plays a scale | Buffer equality as in step 3; closed-form tests: a constant input through the open low pass comes out at the same level, an envelope reaches sustain at the slice the table says |
| 5 (done 2026-12-24; same files as step 4, disk kind `synth`, notes below the table) | Subtractive synth voice | Fixed test patch plays | Buffer equality; the loop statistics show the expected variant for each switch combination |
| 6 (done 2026-12-24; same files as step 4, disk kind `acid`, notes below the table) | Acid voice with accent and slide | Fixed test line plays | Buffer equality; the ladder input stays in the table range for every cutoff and resonance byte (a test runs all 65536 pairs on the host) |
| 7 (done 2026-12-24; same files as step 4, disk kind `song`, plus `amiga-hybrid/core/hy_validate.c`, `hy_validate.h`, `hy_limits.h`; notes below the table) | Song layer: validator, patterns, ticks, all commands of section 10, working patch copies | A hand-written test song plays to the end and loops | Per-tick dump of the track state equal on emulator rig and Musashi host; the validator rejects a truncated file, a bad offset and a nonzero reserved byte (three tests) |
| 8 (done 2026-12-24; same files as step 4, disk kind `effects`; notes below the table) | Sends and effects: delay 1, delay 2, reverb, chorus, soft limit; switches | Each effect audible alone | Impulse tests: delay echo at exactly time x 128 samples with the feedback ratio; with a switch off the effect's sample counter stays 0 and the output equals a song without that send |
| 9 (built 2026-12-24, core test rerun and the rig run of four channels at 22030 Hz still open; same files as step 4 plus `amiga-hybrid/core/hy_correction.i`, disk options `--four`, `--rate 22030`, `--correction`; notes below the table) | Four-channel output mode, 22030 Hz rate, correction-table path (filled with the plain split until step 13) | The test song plays in all four combinations | Buffer equality in each; the correction path with the plain table gives the same bytes as the plain split |
| 10 (engine, load, play, save and note preview built 2026-12-24: `amiga-hybrid-wasm/`, `src/engine/amigahybrid/`, test `src/engine/__tests__/amigaHybridEngine.test.ts`; editors, effects, song settings, song shape, sample load, new song, cost meter, command help topic, play from the cursor and track scopes built 2026-12-24; open: type-check of the last part and the owner tests, ledger rows AMIGA-HYBRID-STEP10-*; of the meter in section 6 the peak of the song, the rows above 100 percent and other target processors are not built) | DEViLBOX engine and editors: instrument kinds, effects editor, song settings, grid, save and load, cost meter, command help topic | A song can be written from an empty project and saved | Type-check passes; load, save, load gives identical bytes; a test walks the layout file and finds a control for every parameter (count stated); the dropped-worklet gate test passes; the meter test: a song with known voices shows the percentage of section 11.4 |
| 11 | System-friendly layer (audio.device, mixer task) | A player starts from Workbench in the emulator rig and quits cleanly | The rig runs it, then a second program allocates all four channels and succeeds |
| 12 | Disk export and the demo system music backend | An exported disk boots and plays; the demo system builds with the player | Rig: block counter advances, overrun counter 0; the demo build exits 0 |
| 13 | Real A1200 session with the owner (section 13) | Correction table measured and built in; timings in the cost file | The table file exists and the step 9 test still passes with the plain table selected; cost file has no empty "measured" cell for the 68060 |
| 14 | Owner listens on the real machine; owner names the format | Verdict and name | Name replaces the working constants in the one constants file; a search finds no `HYB1` outside old test files |

Step 3, measured 2026-12-24 (Amiberry, emulated A1200; not real 68060 timing):

| Machine | Voices | Blocks compared | Blocks different | Blocks mixed | Overruns |
|---|---|---|---|---|---|
| 68060, 8 MB fast RAM | 1 | 250 | 0 | 658 | 0 |
| 68060, 8 MB fast RAM | 8 | 250 | 0 | 656 | 0 |
| 68020, chip RAM only | 1 | 250 | 0 | 654 | 0 |
| 68020, chip RAM only | 8 | 250 | 0 | 422 | 421 |

- The last row proves that the overrun counter counts and that a late mix still
  gives the right bytes. In the 0-overrun rows the check also reads Paula's
  pointer writes: buffers A and B alternate, one block (20.00 ms) apart.
- The handler may not run before channels 1 to 3 have fetched their first
  pointers, so `hy_start` enables the interrupt two raster lines after the DMA.
- `hy_state` returns the address of two longwords in d0: blocks mixed (written
  by the core), overruns (written by the layer). Position and loop statistics
  come with the song layer. `hs_voices` is now at offset 304.
- The layer has no stop routine yet: the disk never exits. Step 12 needs one.
- **Musashi host speed, in multiples of realtime** (one block = 20 ms; the Mac
  was busy). The browser itself is not measured; Node.js runs the same
  WebAssembly engine as Chrome:

  | Build | 1 voice | 8 voices |
  |---|---|---|
  | native | 53 to 64 | 21 to 26 |
  | WebAssembly, default flags (as `MusashiHost.cmake` builds today) | 4.9 | 1.6 |
  | WebAssembly with `-sSUPPORT_LONGJMP=wasm` | 38 | 10.3 |

  Musashi's instruction loop calls `setjmp`; by default Emscripten then sends
  every emulated instruction through JavaScript. Step 10 must build the host
  with that flag, or a normal song will not play in real time.

Step 4, measured 2026-12-24 (Amiberry, emulated 68060, 8 MB fast RAM; not real
68060 timing): a C major scale up and down, 16 notes, each through the next of
the 16 variants of the sample voice. 250 blocks compared, 0 different,
0 overruns.

- `hs_voices` is now at offset 392; a voice record is 120 bytes. The core is
  19 KB, most of it tables, written by `tools/amiga-hybrid-tables.py`.
- **Voices that fit** at 28604 Hz, 14-bit, no effects, rule of section 11.4
  (whole machine / divided by 1.5). Loop cycles are calculated, not measured:

  | Sample voice | Cycles per sample | Control work 4 (the old guess) | Control work 6, with filter 9 |
  |---|---|---|---|
  | plain | 12 | 104 / 68 | 93 / 60 |
  | interpolated | 22 | 64 / 42 | 59 / 39 |
  | plain, drive | 24 | 59 / 39 | 55 / 36 |
  | interpolated, drive | 34 | 44 / 28 | 41 / 27 |
  | plain, filter | 33 | 45 / 29 | 39 / 26 |
  | interpolated, filter | 43 | 35 / 23 | 32 / 21 |
  | plain, filter, drive | 42 | 36 / 23 | 32 / 21 |
  | interpolated, filter, drive | 52 | 29 / 19 | 27 / 17 |

  The filter rows of this table are from before the smooth filter of 2026-12-24;
  section 11 has the present numbers.

- **The guess of 4 cycles for control work is too low.** Counted on the Musashi
  host outside the inner loops: 149 to 151 instructions per slice for a voice
  without filter or drive, 174 with drive, 218 to 220 with filter, 235 to 239
  with both; 6 to 11 of them are multiplications. With 2 cycles for each of
  those that is 5 to 8 cycles per sample, before divisions and wrongly
  predicted branches; 6 and 9 above add **a guess** for them. `cost-table.json`
  and section 11 use 6 and 9 since step 5, as an estimate until step 2.
- Resonance is capped by the lowest damping: 92 low pass, 104 band pass, 160
  high pass, of 256; the worst measured gain stays at or below 4. The high pass
  damping starts at 240.
- Not built: `hy_set_param`, `hy_set_pos`.

Open questions of step 4. The plan does not define these; the nearest rule was
taken and each can still change without touching an inner loop:

1. Cutoff byte: 32 steps per octave up to 232 (2.9 kHz), then about 11 per octave
   to 12.1 kHz at 255 (since 2026-12-24; before, 4767 Hz was the top). The acid
   voice kept 32 steps per octave and 4767 Hz until 2026-12-25; now
   `tab_acid` reaches six octaves from 200 Hz.
2. Resonance: low pass Q of about 2.8 at most. More would cost one bit of
   precision in the filter.
3. Volume is linear; pan is a linear balance with unity on both sides in the
   centre; track pan and patch pan add up.
4. Envelopes are linear, one slice to about 10 s, square law. Times are per
   slice, so they are 30 percent longer at 22030 Hz, and the short slice at the
   end of a block counts as a full one.
5. LFO: 0.05 to 25.6 Hz, restarts at every note; depth is in 1/64 semitone and
   in cutoff steps.
6. Key follow 255 moves the cutoff one octave per octave. The filter envelope
   amount is in cutoff steps.
7. Drive is 1 to 32 times into a tanh curve.
8. A note with instrument 0 keeps the working patch.
9. A voice at the resonance cap can reach four times full level, so the bus can
   wrap with 8 such voices instead of the 32 of risk 9.

Step 5, measured 2026-12-24 (Amiberry, emulated 68060, 8 MB fast RAM; not real
68060 timing): the same scale, each note through the next of 16 variants of the
subtractive voice. 1 voice and 8 voices: 250 blocks compared, 0 different,
0 overruns each. The sample voice with 8 voices still passes.

- Built: saw, pulse, triangle, sine and noise; oscillator 2 with its own wave,
  pitch, detune and level; pulse width with LFO; pitch envelope; glide; and the
  filter, drive, envelopes and LFO of step 4.
- **Loop statistics:** `hy_state` + 8 holds 15 longwords, the samples each loop
  ran, in the order of `hs_ran` in `hy_core.s`. `hs_voices` is now at offset
  452; a voice record is 148 bytes.
- The core is 130 KB: 27 oscillator tables of 4 KB, one per octave and wave
  (10 saw, 9 square, 6 triangle, 1 sine, 1 noise). It needs no table building
  at the start.
- **Voices that fit** at 28604 Hz, 14-bit, no effects, control work 6 and 9
  (whole machine / divided by 1.5). Calculated, not measured:

  | Subtractive voice | Cycles per sample | Voices |
  |---|---|---|
  | one oscillator | 15 | 79 / 52 |
  | two oscillators | 23 | 57 / 37 |
  | pulse, with or without oscillator 2 | 27 | 50 / 33 |
  | one oscillator, filter | 33 | 39 / 26 |
  | two oscillators, filter | 41 | 33 / 21 |
  | pulse, with or without oscillator 2, filter | 45 | 31 / 20 |

  The filter rows of this table are from before the smooth filter of 2026-12-24;
  section 11 has the present numbers.

- **6 and 9 are too low for a voice whose pitch moves;** the cost table and
  section 11 now use 10 and 12 for it. Counted on the Musashi
  host as in step 4, instructions plus one cycle for each multiplication, per
  sample, before divisions and wrongly predicted branches:

  | Subtractive voice | Steady pitch | Pitch moves every slice |
  |---|---|---|
  | one oscillator | 5.5 | 6.9 |
  | two oscillators | 5.8 | 8.4 |
  | two oscillators, filter | 7.9 | 10.6 |
  | everything on (pulse, oscillator 2, filter, drive, pitch envelope) | not counted | 11.8 |

  A moving pitch also does one division per oscillator and slice.

Open questions of step 5. The plan does not define these; the nearest rule was
taken and each can still change without touching an inner loop:

1. Level: one oscillator peaks at a quarter of full scale (section 5.6), so a
   synth voice is 12 dB below a full-level sample at the same volume byte.
2. The base note is C-4 = 261.63 Hz.
3. Each oscillator table serves one octave and never folds, so the top octave
   of harmonics is missing at the low end of each. Below 28 Hz a saw stops at
   512 harmonics.
4. Noise is the same at every pitch: it jumps in its table every slice, since
   a repeating table would be a tone.
5. Phases restart at every note.
6. Glide only when the voice still sounds, linear, and it takes the same time
   for any distance. It and the pitch envelope use the times of the envelopes.
7. Pulse width stays within 1 to 255 of 256.
8. A wave byte above 4 reads outside the tables. The validator of step 7 must
   reject it.

Step 6, measured 2026-12-24 (Amiberry, emulated 68060, 8 MB fast RAM; not real
68060 timing): a line of 32 steps with accents, slides and rests, each note
through the next of 16 acid patches. 1 voice and 3 voices: 250 blocks compared,
0 different, 0 overruns each.

- Built: the loop of section 5.6 with saw and square from the oscillator tables
  of step 5, cutoff envelope, accent, slide and drive. It has no variants and
  writes straight to the stereo bus.
- **A note call carries accent and slide:** `hy_note_on` takes d2 = note + 256
  accent + 512 slide into this note. Pattern command 0x12 sets these bits in
  step 7. The other kinds ignore them.
- The loop statistics hold 16 longwords now (`ran_acid` is the last);
  `hs_voices` is at offset 456 and a voice record is 180 bytes. The core is
  146 KB; the saturation table takes 16 KB of it.
- The test compares the core with a separate model over both waves, cutoff,
  resonance, envelope, decay, accent, slide, drive and pitch, and checks the
  ladder input for all 65536 pairs of cutoff and resonance.
- Control work, counted on the Musashi host (instructions plus one cycle for
  each multiplication, per sample, before wrongly predicted branches): 4.8
  steady, 5.4 accented, 5.7 while a slide runs. The 9 of section 11 stands
  until step 2, so 31 / 20 acid voices fit at 28604 Hz.
  The laws of 2026-12-24 (exponential envelope and slide, accent capacitor,
  bass make-up) add about 1.2 cycles per sample, counted in the source and not
  measured: about 6.0, 6.6 and 7.2, still inside the 9.

Open questions of step 6. The plan does not define these; the nearest rule was
taken and each can still change without touching the inner loop:

1. Level: full level is half that of the other voices, because full accent
   doubles it. The test line peaks between 6 and 32 of 127.
2. Drive runs from 1/8 to 1 times the full oscillator level into the
   saturation.
3. Resonance 255 is 1.2 times the edge of oscillation at each cutoff and byte
   212 is the edge (changed 2026-12-24, before that 255 was the edge). The
   voice gets up to twice as loud with resonance, because the ladder loses its
   bass; a send gets the same.
4. Accent makes the note up to twice as loud and shortens the decay to 0.2 s at
   most. Changed 2026-12-24: it no longer adds to the envelope. It charges a
   capacitor from the envelope (a 16th of the difference per slice, 18 ms) that
   opens the cutoff by up to two octaves at full resonance and empties by a
   128th per slice (0.14 s), so accents close to each other climb.
5. Slide is exponential in pitch since 2026-12-24 (table `tab_fall`) and takes
   the same time for any distance. It keeps phase, envelopes and filter. After
   a note-off it is a normal note.
6. The filter envelope is exponential since 2026-12-24 (`tab_fall`); in a
   straight line it hardly moved within a note. The subtractive voice keeps the
   straight lines of step 4.
7. Solved 2026-12-24: cutoff steps were coarse at the low end, because the filter
   coefficient had 8 bits.
8. A normal note restarts the phase and empties the filter.
9. Second generation, 2026-12-25 (patch bytes 20 and 21). With oversampling the
   phase and the ladder move two half steps per sample, and the feedback goes
   through a high pass of 1/128 per half step. The high pass keeps the bass
   under resonance, so a plain note no longer starts 7 dB weak. The limit of the
   feedback is 5 instead of 4, the table `tab_ladderedgetwice` holds the edge.

Step 7, measured 2026-12-24 (Amiberry, emulated 68060, 8 MB fast RAM; not real
68060 timing): a hand-written song, 5 tracks, 7 instruments (acid, synth and
sample voices), 4 patterns, order list of 5, restart position 1. It uses every
command of section 10. Its first 640 ticks go through the whole order list and
back to the restart position. Position, effect block and all voice records (984
bytes per tick) equal on the rig and the Musashi host at 640 of 640 ticks; 250
blocks compared, 0 different, 0 overruns.

- Ticks fall on exact samples: a control slice ends early at a tick. The tick
  runs before the first sample it belongs to.
- **The validator** is `hy_validate` in `amiga-hybrid/core/hy_validate.c`: C89
  without a library, for the Amiga loader and for DEViLBOX. It returns 0 or a
  text. The highest value of every parameter byte is one table, written by
  `tools/amiga-hybrid-tables.py` to `hy_tables.i` (the core clamps
  `hy_set_param` and commands 0x10 and 0x11 with it) and to `hy_limits.h` (the
  validator). A reserved byte has the limit 0, so nothing can set it.
- `hy_set_pos` with a position behind the order list stops the song and returns
  -1; sounding voices go on. This is also the stop call. A song without an
  order list only plays `hy_note_on`.
- `hy_state`: +72 order, row, tick, ticks per row, samples per tick, playing
  (words); +84 working effect block (32 bytes); +116 and +120 trace address and
  ticks to trace (longwords, for tests, 0 = off).
- `hs_voices` is at offset 524, a voice record is 188 bytes. The core is 147 KB.
- The master level of the effect block works. The other effect bytes are kept
  and can be changed, but nothing reads them before step 8.
- One tick of the test song, 5 tracks, counted on the Musashi host: 207
  instructions on average (115 to 1006), 2.3 of them multiplications or
  divisions. That is 0.4 instructions per sample. Cycles on a real 68060: not
  measured (step 2). The volume column and the pitch slide add 9 instructions
  per slice to the control work of a voice (counted in the source).

Open questions of step 7. The plan does not define these; the simplest rule was
taken and the file format does not depend on them:

1. Slides 0x01, 0x02, 0x03, 0x06 and 0x11 run on every tick of the row, the
   first one too. There is no effect memory: a parameter of 0 is 0.
2. A pitch slide stays after its row until the next note, and stops 96
   semitones from the note.
3. Vibrato is a sine, 256 / p1 ticks per cycle, p2 / 64 semitones deep. Vibrato
   and arpeggio end with their row.
4. Slide to a note starts a normal note when nothing sounds or the instrument
   changes.
5. An instrument without a note reloads patch and volume under the sounding
   note; another instrument than the note's ends the note.
6. Delay (0x09) delays the whole cell; at or above the ticks per row the note
   never comes. Cut (0x08) at tick 0 silences the note at once.
7. Jump and break in one row work together. A break row the pattern does not
   have is row 0. With several jumps in a row the last track wins.
8. Pan (0x07) stays until the next pan command; an instrument does not reset it.
9. A sample offset behind the end starts at the loop, or is silent without one.
10. Speed and tempo from the header count only at the start of the song. The
    loop keeps what the last pattern set.
11. An instrument of kind 3 or without a sample silences its track.

Step 8, 2026-12-24 (Amiberry, emulated 68060, 8 MB fast RAM; not real 68060
timing): the test song of step 7 with sends to all four effects, all switches
on, and commands 0x10 and 0x11 that move the delay feedback and the reverb decay.
In every run (15) all 250 blocks and all 640 ticks (984 bytes each) are equal
on the rig and the Musashi host. **The 0 overruns are not reliable:** of 10 runs at
normal priority 7 had no late block and 3 had 1 to 5; all 5 runs at low priority
(nice 19) had 9 to 43 late blocks and 8 to 40 overruns.
The late blocks are different ones in each run, and there are more of them when
the emulator gets less of the Mac (0.62 to 0.85 of real speed; at 0.95 and above
every run was clean). The dry song had none in 7 runs. So it is probably the
emulator that falls behind, because the effects double the emulated work; this
is not proven, and only the real 68060 (step 2) can show the time that is left.

- Cost per effect: sections 5.7, 5.8 and 11 (calculated from the manual).
- Memory, only for an effect that is switched on: 131072 bytes per delay, 17408
  for the reverb, 4100 for the chorus. All of it is in `hy_size`.
- An effect that is switched off runs no code and its sends are ignored.
- A full send (255) of a full voice is 1/8 of the scale of the send bus and
  comes back with the same factor. So eight such voices fit before the bus
  clips, and an echo is a multiple of 8 in 16 bits.
- `hy_state` +124: samples counted per effect (4 longwords), +140: samples of
  the send loop. `hs_voices` moved to offset 1348. The core is 155 KB.
- The validator takes a delay that is switched on with a time of 0: the core
  counts 0 as 1 (since 2026-12-28; it was refused before).
- **Fault of step 7 found and fixed:** a control slice whose length is not a
  multiple of 4 samples lost samples in the output stage, and one of 1 to 3
  samples wrote far too much. The core now carries 0 to 3 samples to the next
  slice. The step 7 disk on the Desktop still has the old core.

Open questions of step 8. The plan does not define these; the simplest rule was
taken and the file format does not depend on them:

1. A delay time of 0 counts as 1 (128 samples), from the file and from a song
   command.
2. A delay time change is a jump, not a tape glide.
3. Effect settings can act up to 3 samples before their tick.
4. The sends are mono, taken after the voice's volume and before its pan, so an
   effect does not follow the pan of a voice. No song command has its own number
   for a send; commands 0x10 and 0x11 reach the patch bytes 4 to 7.
5. Both chorus taps share one rate and move in opposite directions.
6. The reverb runs at half the sample rate.
7. The tail of the reverb can stop on a constant level below 1 percent of full
   scale (`shortcut` comment in the core).
8. The switches cannot be changed by a song command, because they set the
   memory size. The soft limit works on the final mix only.
9. Starting the song again does not empty the delay and reverb lines.

Step 9, 2026-12-24: on the emulated 68060 the test song plays with 250 of 250
blocks and 640 of 640 ticks equal to Musashi and no overrun: four channels at
28604 Hz, 14-bit at 22030 Hz, and the correction path at both rates. Four
channels at 22030 Hz has run on Musashi only; its rig run is open (Mac full).
On Musashi the correction path gives the bytes of the plain split for both test
songs at both rates. The first rig runs passed without testing anything: hy_init
read the flags from the wrong address, so every mode played as plain 14-bit, on
both sides of the comparison. Equality with Musashi cannot show that; the core
tests now check which path runs.

- In four-channel mode the byte of a track in the track table is its Paula
  channel, 0 to 3. Voices write one gain instead of two: 4 cycles per sample
  less, 5 less with drive.
- The effects come back left on channel 0 and right on channel 1.
- `hs_voices` moved to offset 1636. The core is 191 KB, 32 KB of it the
  correction table.
- **Step 10 must know:** the mix block does not apply the master level in
  four-channel mode. The caller sets it as the Paula volume, per block.
- 14-bit output without the correction flag is byte for byte that of step 8.

Open questions of step 9; the simplest rule was taken:

1. The master level has 65 steps in four-channel mode and changes only at the
   start of a block, because it is the Paula volume.
2. The pan command and the pan of a patch are ignored in four-channel mode.
3. Flag bit 1 (correction table) is ignored in four-channel mode.
4. The soft limit works on each of the four channels by itself.
5. Envelopes and LFOs step once per 32 samples, so at 22030 Hz they run 0.77
   times as fast; filter cutoffs also scale with the rate. A song keeps the
   rate it was written for.

## 13. What needs the owner's real A1200

1. **Timing (step 2).** Real cycles per loop, the chip RAM write wait, the
   cache cost of the correction table. No emulator in either project gives
   real 68060 timing.
2. **The 14-bit correction table (Q13, step 13).** A test disk plays every
   high-byte level and the low-bit steps; the line output is recorded on a
   sound card of at least 16 bits; a script turns the recording into the
   table. The owner runs the disk and makes the recording.
3. **Overrun behaviour (4.3).** A test song set far above 100 percent: the
   overrun counter rises, the machine does not hang, the sound is the
   repeated block described.
4. **Drift of the mixer inside the video frame (Interpreted 7)** next to a
   running demo effect: whether it is visible.
5. **Listening:** treble at 28604 against 22030 Hz, the 14-bit mode against
   the four-channel mode, with and without the correction table.
6. **Chip RAM speed of the owner's card.** The owner chose a 68060 at 50 MHz
   as the target (2026-12-23) and confirmed: a song over budget gets a
   warning in DEViLBOX, never a blocked export.

## 14. Open risks

1. **Nothing is measured.** The instruction times are from the manuals
   (step 0), but cache misses, bus waits and pairing are not in the sums.
   Step 2 closes this.
2. **Control work per voice (6 cycles, 9 with filter) is an estimate.** It
   weighs a fifth of a filtered synth voice and half of a plain sample voice.
   It is counted instructions plus a guess for divisions and wrongly
   predicted branches. A synth voice whose pitch moves every slice counts as
   10, or 12 with filter, also estimates (step 5 notes). Step 2 measures it.
3. **Chip RAM bus speed differs per accelerator card;** 28 cycles per
   longword is a guess. If it is several times worse, the output stage is
   the largest fixed cost in both modes.
4. **The correction table may cost more than it gains** on a 68060 with an
   8 KB data cache (guess: up to 30 cycles per sample). The plain split
   stays selectable.
5. **Overruns are legal (4.3).** A song over budget stutters and slows
   instead of failing cleanly, and in system-friendly mode a song far over
   budget leaves the desktop very little time. This follows from Q3 and Q16;
   the meter in DEViLBOX is the only guard.
6. **Mixer position drifts through the video frame** (Interpreted 7). A demo
   with tight raster timing may need the block locked to the vertical blank
   (alternating block lengths). Not in version 1.
7. **System-friendly mode is the least certain part:** the audio.device
   rules are from memory, and the mixer task's priority and behaviour under
   load are guesses.
8. **Integer filters at extreme settings** (very low cutoff, high resonance)
   can ring or become unstable. The cutoff and resonance tables must cap the
   range; the caps are found in steps 4 to 6. Those of the sample voice
   are in the step 4 notes of section 12.
9. **Mix bus headroom:** more than 32 full-level voices in phase wrap the
   bus. A warning in the editor, not a guard in the player.
10. **Targets below the 68060 are calculated, not measured.** To be trusted
    their cost tables need a measurement on such a machine,
    which the owner may not have.
11. **Emulator speed in the browser** for a heavy song is unmeasured.
12. **Sound against the existing softsynth:** the new integer voices will not
    match the old float voices; "resembles" is the owner's ear (Q6).
13. **Loops marked "instruction list only"** are less certain than the loops written out.
14. **Scope:** three voice types, four send effects, two output modes, two
    rates, two layers, an editor, an export and a demo backend. Step 1 is
    small on purpose so the one-source route is proven before the rest.
