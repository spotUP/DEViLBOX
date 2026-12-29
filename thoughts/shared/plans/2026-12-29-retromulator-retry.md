---
date: 2026-12-29
topic: retromulator-retry
tags: [retromulator, dsp56300, wasm, jit, matrix-1000, plan]
status: proposed (the JIT needs the owner's decision)
---

# Retromulator, second try

Source: https://github.com/reales/retromulator @ 33dc671301be0eba6e564790c64da0fd032d9ed1, GPL-3.0.

## Answer

- **By interpreter, no DSP56300 machine plays in real time.** Measured: about 25 MIPS sustained in wasm. A Virus B needs 108.
- **A JIT is the only way, and it is not certain to be enough.** The first step should be a small experiment that can end the project early.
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
| Akai S1000, SID, AY and YM2149, Hammond, OB-X, DX7, OPL3, Wurlitzer | Not ported: DEViLBOX has these already |
| MiniD, Nord Lead 1 and 2 | Not possible: the source is not public |

**Recommendation:** approve step 1 only, and decide on the backend from its numbers. Separately, DEViLBOX's DX7 still asks for a 16 KB firmware ROM. Upstream now has a controller written without it (`source/dx7Lib/clean`); trying that is a much smaller job. It was read here, not run.
