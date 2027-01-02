---
date: 2026-12-29
topic: retromulator-retry
tags: [retromulator, dsp56300, wasm, jit, matrix-1000, plan]
status: step 1 and 2 measured, not decided (a run with the owner's ROM is missing)
---

# Retromulator, second try

Source: https://github.com/reales/retromulator @ 33dc671301be0eba6e564790c64da0fd032d9ed1, GPL-3.0.

## Answer

- **By interpreter, no DSP56300 machine plays in real time.** Measured: about 25 MIPS sustained in wasm. A Virus B needs 108.
- **A JIT is the only way, and it is not certain to be enough.** The first step should be a small experiment that can end the project early.
- **The experiment is done (section 7): not decided.** Translated code reaches 240 to 500 MIPS in a Chromium AudioWorklet on code that repeats, 70 on code that does not. One run with the owner's ROM tells which case the firmware is.
- **First machine: Virus B.** One DSP, the lowest known need, and the only one with earlier work here.

## 1. What was measured

The current emulator core with its JIT off, built with emcc 7.0.5 (-O3, SIMD, LTO), run in Node 22 on one core of a 2.1 GHz Xeon under the shared machine lock. The programs are synthetic. "Mix" follows the counts in `thoughts/shared/research/2026-03-25_virus-opcode-profile.md`; "loop" is a hardware DO loop of parallel multiply-adds. No firmware was used. Each figure is 40 runs of 0.15 s.

| Build | Mix, 1,000 instructions: median (best) | Mix, 20,000 instructions | Loop |
|---|---|---|---|
| wasm, interpreter | 28.4 (31.6) MIPS | 23.8 (28.0) | 29.3 (35.9) |
| native, interpreter | 49.9 (53.8) | 40.7 (46.3) | 53.0 (62.1) |
| native, upstream JIT | 386 (441) | 41.3 (71.2) | 214 (382) |

1. The old figure of 30 MIPS is right. The old "5 % of real time" is not explained by it: 30 of 108 is 28 %. What took the rest was not measured.
2. The native JIT is 8 times faster on short code but hardly faster than the interpreter on the long program. The cause is not known. So the gain on real firmware cannot be promised from the short program.

## 2. What each machine needs

| Machine | DSPs | Need per DSP | wasm interpreter at 24 to 28 MIPS |
|---|---|---|---|
| Virus A, B, C | 1 | B: 108 MIPS (our March notes); A and C not established | B: about a quarter |
| Virus TI | 2 | 133 MHz clock base, 153 on some (`virusLib/microcontroller.cpp:127`) | about a fifth, for each of two |
| microQ | 1, 3 with the voice expansion | Not established: input clock 33.9 MHz, multiplied by the firmware | not known |
| Microwave XT | 1 | Not established: input clock 10.24 MHz, multiplied by the firmware | not known |
| Nord Lead 2x | 2 | Not established: input clock 3.33 MHz, multiplied by the firmware | not known |
| JP-8000, SC-55 and SC-88 family | none (Roland's own chips) | Other emulators | this test says nothing |

A faster computer helps but does not close the gap: a core twice as fast as the test machine would give 48 to 57 MIPS, half of a Virus B. That is arithmetic, not a measurement.

The full clock is the worst case: the emulator can skip firmware that only waits (off in this test). How much that saves needs a run with the owner's own ROM.

## 3. What a JIT backend would take

Upstream has one shared layer that decodes DSP code, allocates registers and optimises, and two targets under it, x64 and ARM64. The target-specific files are about 2,100 lines for x64 and 1,900 for ARM64. The shared layer calls about 120 different emitter operations.

A wasm target is a third backend behind `jitemitter`, but not a plain copy of the ARM one:

- **No flags register.** Both existing targets read the processor's carry, zero and overflow flags. wasm has none, so the `jitops_ccr` part must compute them, or defer them until they are read.
- **No free jumps.** Blocks cannot jump into each other. Each returns the next address to a dispatcher, or hot chains are joined into one function.
- **Code is installed as modules.** Each compiled block is a WebAssembly module added to a function table, inside the audio worklet. Blocks must be batched, and compiled ahead of the sound, or notes will click.
- **asmjit has no wasm target here.** The shared layer uses its types throughout, so they need a replacement with the same calls.

The March attempt wrote its own emitter outside this layer, covered about 43 % of the instruction mix and crashed. Its code is gone. This time upstream's JIT tests (`jitunittests.cpp`) can check the backend one instruction at a time.

## 4. Steps, each with a stop rule

1. **Ceiling test.** Translate the two mix programs and the loop to wasm with a small generator, flags and 56-bit accumulators correct, and measure. *Stop if the 1,000-instruction mix stays under 200 MIPS or the 20,000 one under 110.* The margin is for the host processor and the audio ports.
2. **Find why the native JIT is slow on long programs.** The same cause would hit wasm.
3. **Backend.** Moves, multiply-adds and flags first, the interpreter for the rest. Every instruction passes upstream's JIT tests against the interpreter before the next.
4. **Virus B** with a ROM file the owner supplies in his own browser. Nothing is bundled or downloaded. Compare the output with the interpreter's, sample by sample.
5. **Then** Microwave XT or microQ, once their clocks are known. Virus TI last: two DSPs at a higher clock.

## 5. Not proven

- The speed of real firmware: the mix is a static count of the code, not of what runs.
- The clocks of Virus A and C, microQ, Microwave XT and Nord Lead 2x.
- That one worklet can hold the DSP, the host processor and the rest of a song. Two-DSP machines probably need workers and shared memory.
- Any speed in Safari, Firefox or on ARM; only Node on one Intel machine was measured.

## 6. The cores that need no ROM

| Core | Decision |
|---|---|
| Matrix-1000 | Ported: `src/packages/matrix1000`, 151 of 151 controls |
| DX7 | Ported as a second DX7 that needs no ROM, beside the present one: `src/packages/retrodx7`, 183 of 183 controls |
| Akai S1000, SID, AY and YM2149, Hammond, OB-X, OPL3, Wurlitzer | Not ported: DEViLBOX has these already |
| MiniD, Nord Lead 1 and 2 | Not possible: the source is not public |

**Recommendation:** approve step 1 only, and decide on the backend from its numbers. Separately, DEViLBOX's DX7 still asks for a 16 KB firmware ROM. Upstream now has a controller written without it (`source/dx7Lib/clean`); trying that is a much smaller job. It was read here, not run.

## 7. Result of the ceiling test (step 1 and step 2), 2026-12-29

**Verdict: not decided, and what is missing is one run with a ROM.** Translated code runs at 240 to 500 MIPS in a Chromium AudioWorklet when the program repeats stretches of code, as a synthesizer's voice loop does, also for a program of 60,000 instructions. It runs at 70 MIPS when 20,000 different instructions run once each per pass, because the code then does not fit the processor's cache; upstream's own native JIT is as slow there. A Virus B needs 108. Which case real firmware is can only be seen with a ROM (section 7.6). The stop rule of step 1 failed by its letter (68 instead of 110 on the long mix), but it measured the wrong thing; I do not recommend stopping on it. Step 3 (the backend) was not started.

### 7.1 What was built

A generator (scratch, not in the repository) that turns a DSP56300 program into one WebAssembly module: one function per region of basic blocks, registers in locals, the condition codes computed only where a later instruction reads them, the 56-bit accumulators in 64-bit integers, modulo addressing inline, DO loops as wasm loops, and a dispatcher that calls the region of the next address through a table. It covers the instructions of the three test programs only.

Checked: after 18 to 6,114,456 instructions (ten checkpoints per program and layout) every register, the stack and all of X and Y memory equal upstream's interpreter bit for bit. This holds for the loop, the 1,000 and the 20,000 mix, with one function per block and with large functions.

### 7.2 Speed

Node 22 (V8), one core of the 2.1 GHz Xeon, under the shared machine lock, medians of 40 runs of 0.15 s after warm-up, three repeats. MIPS = million DSP instructions per second.

| Program | wasm interpreter | native interpreter | upstream native JIT | translated to wasm, one function per block | translated, functions of up to 2,000 instructions |
|---|---|---|---|---|---|
| Mix, 1,000 instructions | 26 | 45 | 372 | 362 (338 to 373) | 480 (479 to 508) |
| Mix, 20,000 instructions | 15 to 24 | 43 | 68 | 43 (41 to 46) | 68 (68 to 71) |
| Loop | 29 | 55 | not measured again | 461 (446 to 476) | same program, one block |

Stop rule of step 1: 200 on the short mix is passed. 110 on the long mix is **not** reached (68). Section 7.3 shows that the long mix measures the cache of the test machine and not the translation, so the rule as written does not answer the question it was meant for.

Other numbers:

- **Assuming the addressing mode.** The numbers above assume, per address register, that it is in modulo mode with the modulus it has, as upstream's JIT does (it compiles a block again when the mode changes). Without that assumption the short mix gives 177 to 196 MIPS.
- **Dispatcher.** With one function per block the short mix changes function 128 times per 1,000 instructions and runs at 362 MIPS; as one function it runs at 480 to 508. That is about 0.6 ns per change of block. With blocks half as long (221 changes per 1,000) 310 MIPS, with blocks a quarter as long (350 per 1,000) 220 MIPS; with blocks twice as long 383.
- **Compile and install.** The generator needs 1.3 ms per 1,000 DSP instructions (native build). V8 needs 2 to 7 ms per 1,000 for its fast compiler and 30 to 180 ms per 1,000 for the optimising one (wall time; 80 to 150 ms of processor time), more for large functions. A 55,000 word program is 2 to 10 seconds of optimising, once, and belongs in a worker. Instantiating a compiled module takes under 0.4 ms.
- **Fast compiler only** (what runs before the optimiser has finished): 186 MIPS on the short mix, 225 as one function.
- **Size.** 130 to 165 bytes of wasm and about 190 bytes of machine code per DSP instruction. Upstream's JIT makes 114 bytes of machine code per instruction.

### 7.3 Why the native JIT is slow on the long program (step 2)

Measured with counters added to upstream's JIT: on the 20,000 mix it compiles 2,674 blocks once and destroys none. Nothing is recompiled; after 0.4 s of compiling the speed is flat. The compiled code is 2.41 MB. The test machine has 2 MB of second-level cache per core, and the mix walks all of its code once per pass.

Speed against program size, same mix:

| Instructions | 500 | 1,000 | 2,000 | 4,000 | 8,000 | 12,000 | 16,000 | 20,000 | 30,000 |
|---|---|---|---|---|---|---|---|---|---|
| Native JIT, machine code | 60 KB | 121 KB | 239 KB | 483 KB | 967 KB | 1.45 MB | 1.93 MB | 2.41 MB | 3.62 MB |
| Native JIT, MIPS | 537 | 372 | 362 | 345 | 330 | 247 | 108 | 68 | 48 |
| wasm, one function per block, MIPS | 310 | 365 | 341 | 289 | 133 | 60 | 35 | 42 | not measured |

The same 20,000 instructions, run as chunks of 1,000 that each repeat 16 times before the next:

| Looping program | Native JIT | wasm, one function per block | wasm, functions of up to 2,000 instructions |
|---|---|---|---|
| 20,000 instructions (2.4 MB native code) | 266 (249 to 269) MIPS | 200 (198 to 215) | 257 (255 to 260) |
| 60,000 instructions (7.3 MB native code) | 239 (238 to 244) | 182 (181 to 193) | 243 (181 to 252) |

The wasm runs are bit-exact with the interpreter here too (ten checkpoints up to 6.1 million instructions). A program three times the size of the Virus firmware runs at 240 MIPS when each stretch of it repeats before the next.

So the cause is how much different code runs between two visits of the same code, not the size of the program and not recompiling. The earlier 41 MIPS for the native JIT was this effect plus the compile time inside the measured window. wasm reaches the edge earlier (about 0.8 MB of code instead of 1.5 MB) because its code is larger.

Would real firmware hit it? Not established. A synthesizer program runs a voice loop per sample and control code less often, which is the looping case; but the size of the code that runs per sample block is not known without a ROM.

### 7.4 Chromium, inside an AudioWorklet

Chromium 159 from Playwright (headless), page cross-origin isolated. The module is compiled outside the worklet and handed over; the translated code runs inside `process()` of an AudioWorkletProcessor while the context plays. The worklet has only a 1 ms clock, so each figure is the median over 50 calls of about 20 ms. Three runs each.

| Program | Main thread | Inside the AudioWorklet |
|---|---|---|
| Mix 1,000, one function per block | 359 (357 to 379) MIPS | 380 (355 to 384) |
| Mix 1,000, one function | 485 (477 to 513) | 510 (477 to 553) |
| Loop | 440 (431 to 463) | 447 (430 to 450) |
| Mix 20,000, functions of up to 2,000 | 73 (69 to 73) | 70 (69 to 72) |
| Looping 20,000, one function per block | 196 (193 to 199) | 204 (201 to 213) |
| Looping 20,000, functions of up to 2,000 | 280 (267 to 285) | 278 (273 to 291) |
| Looping 60,000, functions of up to 2,000 | 251 (248 to 258) | 257 (253 to 257) |

The worklet is as fast as the main thread and as Node. Compiling inside the worklet instead gave the same speed. The first million instructions on the main thread took 10 ms (mix 1,000) to 725 ms (looping 60,000) while the optimiser was still at work; in the worklet, with the module compiled before, 2 to 15 ms. Whether Chromium keeps optimising a module that was compiled on another thread quickly enough in every case was not looked at further.

### 7.5 Ahead-of-time translation (step 3), from the source only

Established from upstream's source:

- The Virus firmware is not in program memory at reset. A small boot program is copied in, and the DSP itself loads the rest from the host port (`virusLib/dspSingle.cpp`, `romfile.cpp`). So translation starts from a snapshot of program memory after boot, not from the ROM file.
- Upstream expects the firmware to write into its own program memory while it runs: `trackVolatilePMemory` in the JIT carries the comment that the Virus patches a few words of its own code again and again. Upstream ends a block at such a write and compiles the changed block again.
- Upstream keeps one set of compiled blocks per addressing and status mode, and throws a block away when something jumps into its middle. Both happen on real firmware, or the code for them would not be there.
- The Virus A, B, C and TI have no second processor to emulate: the microcontroller side is C++ (`virusLib/microcontroller.cpp`). microQ, Microwave XT and Nord Lead need a 68k emulator beside the DSP.

Not established without a ROM: how many words are patched, how often, and whether they are inside the code that runs per sample; which code is reached through computed jumps (register jumps, return addresses changed on the stack, interrupt vectors); how many mode combinations the hot code runs in.

A design that follows from this: boot in the interpreter, take the snapshot, translate it in a worker into a few large modules (keyed by a hash of the snapshot, kept in IndexedDB), hand the compiled modules to the worklet, and keep the interpreter for everything not translated. A write to program memory leaves the translated code for the interpreter at that address and marks the word; marked words stay with the interpreter. Computed jumps go through the address table. This removes compiling from the audio thread. It does not remove the cache limit of section 7.3.

### 7.6 What is left out, and what is missing

Left out of every number above:

- **Peripherals and interrupts.** The translated code counts instructions and leaves a region when the budget is used up, which is where upstream polls the audio port. The poll itself and the interrupts (a few per sample) are not in the numbers. Estimate, not measured: under 5 %.
- **The need.** For the Virus A, B and C upstream's audio clock counts instructions, not processor cycles (`esaiclock.cpp`, `ClockSource::Instructions`), and the count per sample comes from the clock register the firmware sets. The 108 of our March notes is therefore instructions per second as the emulator runs it, which includes the instructions of the idle loop that waits for the next sample. Its exact value was not re-measured here.
- **The second processor** of microQ, XT and Nord Lead, and the second DSP of the TI.
- **Resampling** from 46,875 Hz to the rate of the browser.
- **Instructions not covered** by the generator. The mix covers the frequent ones; the rare ones would fall back to the interpreter at 25 MIPS.
- **Other browsers and ARM.**

The one missing measurement: with the owner's ROM, in the interpreter, (a) how many different program addresses execute per sample with all voices playing and how often each stretch repeats before the next, (b) how often program memory is written after boot and where, (c) how many instructions per sample the clock asks for. If the firmware behaves like the looping program, the numbers above say a Virus B runs at about twice real time in a worklet (240 to 290 against 108). If it walks 20,000 different instructions for every sample, it does not run in real time on this class of machine (70 against 108).

The smallest tool for that: a page with a file field for the ROM (read in the browser, never uploaded), the existing interpreter build, a five second run of a held 16 voice chord after boot, and a table of those three counts. It is built: section 8.

## 8. The measuring page, 2026-12-30

Address: `/virus-check.html` (on the live site `https://devilbox.uprough.net/virus-check.html`, in development `http://localhost:5174/virus-check.html`). It is in no menu.

What it does: the owner chooses his own ROM file. The page checks it and says which model it is or what is wrong with it. Then a worker boots the firmware in upstream's interpreter, waits one second, holds 16 keys and measures 5 seconds of sound (234,375 samples). The file is read in the browser and handed to the worker; nothing is uploaded or stored, and the result is numbers only. One button copies the result as text.

Parts: `virus-check.html`, `src/virus-check/` (file check, verdict, page), `public/virus-check/worker.js`, `virus-check-wasm/` (the bridge; upstream is not copied in, see `virus-check-wasm/UPSTREAM`). Upstream's files are unchanged: the counts come from its debugger hooks (`onExec`, `onProgramMemWrite`), and its parts (ROMFile, DspSingle, Microcontroller) are driven from one loop in the order of `virusLib/device.cpp`, without its threads.

The three counts:

1. **Instructions per sample**, as run (upstream skips the wait for the next sample, and so does this), and what the audio clock counts. The first is the need.
2. **Different program addresses** that ran within one sample, within 64 samples, and in the whole run.
3. **Writes that changed program memory** while playing, to how many words, how many of those words also ran as code, and what share of all instructions ran from them.

The verdict, from the table of section 7.3 (translated wasm, one function per block): the speed for the number of different addresses of one sample is the hopeful estimate, the speed for those of 64 samples the careful one. Instructions that ran from words the firmware changed are counted at the 25 MIPS of the interpreter. **Go** when the careful estimate is at least 1.5 times the need, **stop** when the hopeful one is under the need, **unsure** between the two or when no sound came out. The factor 1.5 stands for what section 7.6 lists as left out.

Limits, all stated on the page or in its result where they matter:

- Virus A, B and C only. TI and Snow firmware, MIDI update files and zip archives are recognised and turned away.
- The sound that plays is the first sound of the ROM, in single mode, as upstream sets it up. How many voices 16 keys use depends on that sound; a Virus A has fewer than 16.
- The estimate rests on the speed table of one test machine. A slower phone lowers every number; the need does not change.
- Tested with a made-up program image only (section below). The first run with a real ROM is the owner's.

Tested (no ROM is in the repository; the image is made up in the test, in the layout upstream reads, with a boot program that loads a 30 word firmware through the host port as a Virus does):

- The counts of the made-up firmware are exactly what its code gives: 512 instructions per sample, 8 different addresses, one changed word per pass.
- The model message for A, B and C; a wrong file, a zip, a MIDI file, TI firmware, a cut-off file and damaged program blocks each get their own message and start nothing.
- A program that never writes a sample ends with the reason after 100 million instructions.
- Stop in the middle ends the worker; a late result is ignored; a new run is complete.
- In headless Chromium at 1280 and 390 px wide: the page, a real worker, the verdict, the copy button and stop work, with no error and no request other than loading the page.

Not tested: Safari on an iPhone or a Mac (none here; the build uses nothing Safari 15.2 lacks), and any real ROM.

## 9. The first run with a real ROM, 2026-12-31

The owner ran the page of section 8 on his iPhone (Safari 27.2) with his own Virus B ROM. Verdict of the page: **Go**.

| | |
|---|---|
| Model, firmware | Virus B, VB_490T |
| Measured | 5.0 s of sound, 16 keys, 46,875 samples per second, start notice seen, output peak -4.6 dB |
| Start-up | 456,843 instructions |
| Instructions per sample, as run | median 147, 95 % under 2,302, most 2,331 |
| Need | 48.7 million instructions per second |
| Clock | 108.0 MHz, 2,304 instructions per sample; the difference to the need is waiting, which upstream skips |
| Different addresses per sample | median 23, 95 % under 797, most 1,011 |
| Different addresses per 64 samples | median 1,996, most 3,189 |
| Different addresses, whole run | 4,015 of 44,811 program words |
| Program memory changed while playing | 187,687 writes to 17 words, in 73,223 of 234,375 samples |
| Changed words that ran as code | 9, with 3.85 % of all instructions |
| Writes before playing, after loading | 2,572 |
| Estimated translated speed | 229 to 240 million instructions per second |
| Interpreter with the counting hooks, in that Safari | 15.5 million per second, 32 % of real time |

What this settles, against section 7.6: the firmware behaves like the looping program, not like the mix. One sample walks under 1,100 different addresses and 64 samples under 3,200, far below the 20,000 at which the cache limit of section 7.3 bites. The self-modified code is small (17 words) but not negligible: about 4 % of the instructions run from it, so it cannot simply stay in the interpreter at 15 to 25 million per second without costing a sixth of the budget.

What it does not prove:

- **One sound only.** It is the first sound of the ROM with 16 keys held. The median sample runs 147 instructions and only some samples run the full 2,300, so this sound left most of the clock unused. A heavier sound can need up to the clock: 108 million per second, not 48.7.
- **The speed is an estimate, not a measurement.** 229 to 240 comes from the table of a Xeon in section 7.3, looked up with the phone's address counts. Nothing translated has run on the phone.
- **The work comes in bursts.** Most samples are cheap and some cost sixteen times the median. Real time is decided by the worst 128-frame block, not by the average, and the page did not measure block times.
- **The translator did not exist.** The estimate assumes every instruction is translated. What is interpreted (interrupt entry, the changed words, rare instructions) runs at a tenth of the speed.

The next measurement therefore runs the translator itself on the phone: section 10.

## 10. The translator, and the second test of the page, 2027-01-01

Branch `fable/virus-translator`. Upstream stays unchanged; everything new is in `virus-check-wasm/src/xlate/` (the translator and its runtime), `virus-check-wasm/src/compare.cpp` (the test) and `virus-check-wasm/test/` (the proof of single instructions).

### 10.1 What was built

- **Translator** (`translator.cpp`, `ops.cpp`, `gen.h`, `wasm.h`): DSP56300 program words to one WebAssembly module, written byte by byte, no compiler in the page. Translated code is an exact copy of what upstream's interpreter does to its own state, including the flags it keeps for later (`ccrCache`), the instruction counter and the cycle counter. An instruction without an inline translation calls upstream's interpreter function for that one instruction from inside the translated code, so every instruction of the table runs either way.
- **Runtime** (`engine.cpp`): a dispatcher that enters translated code when the processor is in its plain state and runs one instruction in upstream's interpreter otherwise (interrupt entry, scaling and 16 bit modes, a port that is due, an address without code, a program word the firmware changes). Translated code stops before the next port event, so ports, interrupts and the host see the same instruction counts as in the interpreter. Program words that change are noticed through upstream's debugger hook: code that covers them is thrown out, the word is marked, and the next translation leaves it to the interpreter.
- **Only what ran is translated.** The seeds are the addresses that ran; an address that runs later for the first time is interpreted and taken in by the next translation. Section 7.3 says why: speed falls with the size of the code, and the firmware is eleven times larger than what one sound uses.

### 10.2 Proof so far

| What | How | Result |
|---|---|---|
| Single instructions, upstream's own cases | the 187 tests of upstream's `jitunittests`/`interpreterunittests` list run through the translator; registers, flags, stack and every memory write compared after each instruction with upstream's interpreter | 6,871 instructions: 1,704 inline, 325 through the interpreter function, 4,842 left to the dispatcher because the test fixture has a scaling mode set, 5 not repeatable in the interpreter itself (they read a port), **0 different**. 187 of 187 tests end as in the interpreter (185 pass; 2 timer tests fail in upstream's interpreter too in this build) |
| Single instructions, random | every form of upstream's table with random encodings and random state, 300 per form | 68,580 cases, 28,543 inline, 40,037 through the interpreter function, **0 different**. Of 238 forms: 43 always inline, 66 inline for some encodings, 120 never inline (they work, through the interpreter function), 7 left out of the run (WAIT, STOP, RESET, DEBUG, DEBUGcc, DO FOREVER, DOR FOREVER), 2 not reachable |
| Whole programs | made-up firmware in the layout of a ROM (`madeUpRom.ts`): the short one that changes its own code on every pass, the same in an endless DO loop, and four long ones (1,200 to 2,800 words: arithmetic with moves through memory, DO, REP, subroutines, branches on all conditions, one changed word, sound from the main loop or from the transmit interrupt). Both runs from reset through the boot loader and the host's start-up to 2 s of sound | every sample and the instruction count at which it was written the same, registers, counters and all three memories the same after the last sample, in all 7 programs. 1.0 to 2.5 % of the instructions interpreted in the long ones |
| The test itself | one bit of an address register flipped in the translated run | reported as different, at the sample where it was flipped |
| A real browser | the worker with a long made-up program in headless Chrome | same output, 3.4 times real time at 24 million per second needed, 81 million instructions per second |

`npx vitest run src/virus-check` (54 tests with the core-name gate) and `npm run type-check` pass. The single-instruction proofs are run by hand: `virus-check-wasm/test/CMakeLists.txt` says how.

Found on the way, in upstream, not changed: `virusLib::DspSingle` aligns the start of its memory without asking for the room, so the last 32 words of program memory can lie in memory it does not own. The comparison leaves those words out.

### 10.3 The second test on /virus-check.html

Under the first test there is a card "Second test: the translated program" with one button. With the chosen ROM it runs the firmware twice in a worker, on the same 16 keys for 5 s: in upstream's interpreter, then in the runtime. The host's part (reading the host port, start-up commands, the keys) is driven at fixed instruction counts in both, so the two runs must agree in every bit. The translated run translates once when the keys go down, again after half a second (now knowing which words change), and up to eight more times when new code runs or code is thrown out. Translation time is not in the speed; it is reported.

The text to copy has: the first different sample if any, and whether registers and memories agree at the end; the translated speed (times real time, million instructions per second) and the interpreter's in the same browser; block times of 128 samples (worst, 99 %, median, how many late, how many late after the first second, median by quarter of the run, the step of the browser's clock); the share still interpreted, by reason; the instruction forms and addresses that went through the interpreter most; the changed program words with address and whether each is the first or second word of an instruction; size and time of the translation. It names instruction forms and addresses only, never a program word.

### 10.4 What is not proven

- **Nothing has run on Safari.** The module is made with synchronous `WebAssembly.Module` in a worker and its functions are put into the table of the main module; Chrome takes that. Whether Safari does, and how fast its tiers make functions of 300 instructions each (about 250 bytes of WebAssembly per instruction) fast, is what the owner's run shows. If Safari refuses, the text says "TRANSLATIONS THAT GAVE NO CODE".
- **No real firmware has run through the translator.** The made-up programs use a small part of the instruction table inline; real firmware will lean on forms that are still handed to the interpreter function (bit tests with jumps, MOVEP, MOVEC, RTI, indexed moves). They are correct but slow. The report lists them with counts: that list decides the next batch of inline translations.
- **The first blocks after a new module are late.** In Chrome the first block after a translation took 7 to 40 ms against 2.73 allowed, and up to 36 of 549 blocks in the first second were late, none or few after it: the browser compiles a function when it is first called and makes it fast later. The runtime cannot prevent that from the outside. The real synth has to switch to a new module only after it has been run once elsewhere or accept the interpreter speed for those blocks; this needs its own measurement.
- **The 4 % on changed words** stays interpreted. Whether a cheaper way exists (reading the changed word from memory inside translated code) depends on whether the changed words are opcodes or second words; the report says which.
- **One sound**, as in section 9.

### 10.5 For the steps after this

- The module holds absolute addresses of the main module's memory; a cache of translated modules must be keyed by the layout as well as by the firmware and the changed words.
- In the synth the translation runs in a worker and the module is handed to the worklet; whether Safari can pass a `WebAssembly.Module` to an AudioWorklet is untested.
- `compare.cpp` holds its host side in a class `Host` that a synth bridge can take over; the translator and runtime carry no synth name.
- The runtime is one object per processor; it keeps arrays per program word (about 3 MB for the Virus).

## 11. The translator test on real firmware, iPhone, 2027-01-02

ROM Virus B VB_490T, Safari 27.2 (iPhone), the program of commit a2015caa2. Verdict of the page: same output, too slow.

- **Exact:** all 281,497 samples from reset on are the same in both runs, with the instruction count of each; registers, flags, counters and memories at the end too. Peak -4.6 dB.
- **Speed:** 0.41 times real time, 19.9 million instructions per second where 48.8 were needed (clock 108). The interpreter in the same browser: 0.30 times.
- **Blocks of 128 samples (2.73 ms):** median 6, 99 % under 14, worst 34 ms; every block was late. Median by quarter 7, 6, 6, 6 ms: no gain over time.
- **Interpreted: 34.32 % of 219,480,679 instructions.** Handed over by translated code 7.56 %. Dispatcher 26.76 %: scaling or 16 bit modes 14.57, loop ends 6.97, changed words 3.80, interrupts 0.93, no code 0.36, port due 0.13.
- **Entries into translated code:** 11,357,265, one per 19 instructions.
- **Translation:** 7,330 instructions, 25 functions, 2.0 MB of WebAssembly; 140 and 183 ms; 8 more while timing (1,383 ms).

Handed over, in thousands: ADD with IFcc 6,681; NEG with IFcc 4,244; MOVE X:(Rn+xxx) 1,483; MOVE Y:(Rn+xxx) 1,420; MOVEM P: 790; MOVE X:(Rn+xxxx) 335; MAC S,#n 316; JScc xxx 276; MOVE Y:(Rn+xxxx) 138; JScc ea 122; JSR ea 118; ASL S1,S2,D 118; JSET 118; CLR with IFcc 79.

By the dispatcher, in thousands: MAC with X Y 11,827; X Y moves 5,132; MAC with X 5,052; MPY with X Y 4,192; NOP 3,326; MACR with X Y 2,547; MACR with X 2,526; X moves 1,726; MAC with Y 1,679; MAC with L 1,562; MAC with X and register 1,457; Tcc 1,410; JScc xxx 1,345; Y moves 1,253. The scaled or 16 bit stretch is around $02b29e to $02b2a9.

Changed words that run as code are all first words, in one routine: $000a7f, $000a8f, $000a9f, $000aaa, $000ab0, $000ab1; three more are second words: $000d9c, $000e21, $000e3d (JMP ea, 917,837 runs).

**What follows.** Estimate, not measured: at the interpreter's speed the 34 % take about 5 of the 11 seconds, more than the 4.5 s of sound on their own. The other 66 % take about 6 seconds, only some 24 million instructions per second; on the Xeon in Chrome translated code ran many times faster. So removing the interpreted share alone is not enough: the cause of the slow translated part in Safari (cost of each entry, a compiler tier that never changes, size of the functions) has to be found first. Whether an iPhone reaches real time is open. A run on a Mac is missing.
