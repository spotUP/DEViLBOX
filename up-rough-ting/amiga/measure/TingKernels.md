# Up Rough Ting: kernels and machine facts on the real machine

`TingKernels` is a shell command for an Amiga with a 68060 and AmigaOS 2.04 or better. It runs for some seconds while AmigaOS
goes on, prints a line per kernel and writes the same lines, one by one, to `T:UpRoughTing-Kernels.txt`. No window, no
requester; from the Workbench it does nothing. One small program with no kit and no song: `tk_main.s` (start, facts, timing,
text) and `tk_kernels.s` (the four kernels).

    TingKernels
    TingKernels BLOCKS 1024 TO RAM:kernels.txt

Template `BLOCKS/N/K,TO/K`. BLOCKS: blocks a row, 1 to 1024, 256 without it. Return code 0: done. 10: stopped by Ctrl-C, or the
file could not be written. 20: nothing was timed (arguments, no 68060, the timer is taken). The last line says which.

The file says first what the machine is: processor and revision (PCR), FPU present or not, the cache control register with its
four switches, the translation and transparent registers, and for the memory of the kernels whether the data cache treats it as
copyback, read as the processor does (transparent registers, then the page table of supervisor mode, then the default). On
another processor than a 68060 it says so and measures nothing. The caches are as the system set them; the program changes
no setting (the player sets its own in `tg_caches` of `../tg_head.s`).

Then one filter stage (one sample of `filter_run()` of `../../core/ur_voice.c`, general path) four ways, 572 samples a block,
256 blocks, warm and cold caches, with the lowest, middle and highest block:

| Kernel | What it is |
|---|---|
| Integer exact (today) | `mul()` as the 7 instructions of `ur_voice.c`, four a sample |
| FPU exact | each `mul()` as `fmul`, add 0.5, round down: the same bits |
| FPU double | the same filter with its state in FPU registers, no rounding; samples are doubles in memory |
| 16 bit, Hybrid style | one `muls.w` a product, 16 bit samples and coefficients, nothing rounded |

The two FPU kernels run only when the FPU is proven: the PCR names a 68060 with FPU, does not switch it off, and one FPU
instruction ran without the processor refusing it. Without one the file says `not run: no FPU`.

The clock is timer A of CIA B, asked of `ciab.resource` and handed back; each block is timed alone with interrupts off for
that one block only (well under 20 ms, in supervisor mode, which the cache instructions of the cold rows need); between the
blocks the system's interrupts and programs run, so a disturbed block shows as a highest far above the lowest. The
"Empty call" rows are the cost of the timing itself and are taken off in the last three columns.

The "Clock check (17)" rows are multiplies one after the other, 17 cycles a sample by the Manual: 17 there says the processor
runs at 50 MHz, which the cycles of all rows take for granted.

Build and check (through the queue): `python3.11 up-rough-ting/amiga/measure/tk_build.py --work DIR --program DIR/TingKernels`.
The check runs the kernels' own 68k code on the Musashi host (`tk_host.c` makes it a 68040, for the FPU): both exact multiplies
against `mul()` on 1 million random pairs, the stage against `filter_run()`, the cache mode on made tables, the measuring loop
and the text. Not run on this Mac: the start from a shell, the arguments, Ctrl-C, the reading of the
processor's registers, the FPU proof, the real timer and the writing of the file.
