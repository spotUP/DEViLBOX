# Up Rough Ting: timing on the real machine

`TingTimes` is a shell command for an Amiga with a 68060, AmigaOS 2.04 or better and 4 MB of fast memory. It times the block code
of Up Rough Ting while AmigaOS runs: no window, no screen, no requester, no Paula, no sound interrupt. It prints a line per part
and writes the same lines to a text file, so it can be started over the network. From the Workbench it does nothing.

    TingTimes                                  the 16 parts, 384 blocks, 3 passes: about 10 minutes
    TingTimes EFFECT reverb BLOCKS 96 PASSES 3 the song with Reverb: some seconds
    TingTimes VOICES 8 EFFECT delay+filter     8 test voices
    TingTimes EFFECT all TO RAM:new.txt

Template: `EFFECT/K,VOICES/N/K,SENT/N/K,SONG/S,BLOCKS/N/K,PASSES/N/K,ALL/S,TO/K`.

| Argument | Meaning | Without it |
|---|---|---|
| EFFECT | delay, reverb, distortion, chorus, filter, compressor, phaser, joined with `+`; or all; or none | none |
| VOICES | test voices, 0 to 12 | 0, and then the song plays |
| SENT | how many of the voices go to the effect bus | 0 |
| SONG | the song plays also with test voices | |
| BLOCKS | blocks a pass, 1 to 4096; 384 is the song once | 384 |
| PASSES | times each part is taken, 1 to 9 | 3 |
| ALL | the 16 parts, also when a part is asked | when no part is asked |
| TO | the text file | `T:UpRoughTing-Times.txt` |

Return code 0: done. 10: stopped by Ctrl-C, or the file could not be written. 20: could not start (arguments, no 68060, memory,
the timer is taken). The last line printed says which. The file is written a row at a time, so what was measured stays.

A row: lowest, middle and highest of the passes, for the average block and for the highest block, in percent of a block (572
samples, 20 ms); the block number of the highest; and `Int`:

- `off`: the interrupts were off for each single block (`Disable`), nothing disturbs the figure. Only for parts whose blocks stay
  under 17 ms: the 8 blocks before each pass, taken with interrupts on, decide it.
- `on`: the blocks are longer, so only other programs wait (`Forbid`) and the system's interrupts are in the figure. The three
  passes show how much that disturbs.
- `Over`: blocks that held the interrupts longer than 20 ms before the part went to `on` (one at most a part).

After every block the program waits for the system's next tick (`Delay(1)`), so the network and all programs run.

The clock is timer A of CIA B (E clock, 1.41 us a step, PAL), with the line counter of CIA B for blocks over 92 ms. The program
asks `ciab.resource` for it and hands it back on every way out; if another program holds it, it says so and measures nothing.

## What it leaves out against the player

- The sound interrupt and Paula: the player mixes inside the level 4 interrupt while Paula reads the buffers by DMA. Here the
  block code is called by a program and nothing plays.
- The player's own screen (one bitplane). Here the Workbench screen is on, and its DMA slows the writes to chip memory more or
  less with its depth.
- The caches: as the system set them (the register is in the first lines of the file). The player from its own disk sets
  0xA0C08000 itself. Between two blocks the system runs, so each block starts with caches other programs have used; in the
  player the blocks follow each other.
- The player's text drawing and keyboard reading between the blocks.

So the figures compare two versions of the code on the same machine; they are not the load of the playing program. The earlier
TingTimes, which took the whole machine for four minutes (run 1 with Paula and the interrupt, run 2 with everything off), is in
git before this change; its run 1 cannot be taken while AmigaOS runs.

## Build and check

Through the queue: `python3.11 up-rough-ting/amiga/measure/build.py --work DIR --program DIR/TingTimes`. The check runs the 16
parts, three passes, on the Musashi host and reads the text the 68k code made. Its numbers are not a 68060's. The start from a
shell, the arguments, Forbid and Disable, the real timer, the file and Ctrl-C run only on an Amiga.
