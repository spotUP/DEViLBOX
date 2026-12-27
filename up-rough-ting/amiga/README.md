# Up Rough Ting on the Amiga, step 1: the engine test disk

A boot disk for an Amiga with a 68060, AGA, Kickstart 2 or better and 4 MB of fast memory. It plays the shared sound core `../core`
unchanged and shows as plain text what each case costs. There are no designed screens yet.

| File | What it does |
|---|---|
| `tg_play.c`, `tg_play.h` | Kit file, song, keys and test voices. Portable: the Amiga and the check both compile it. |
| `tg_main.c` | Start from disk, fast memory, load meter, keyboard, text screen. |
| `tg_head.s` | Calls between C and the 68k core, the processor's caches, the sound interrupt (`amiga-hybrid/amiga/hy_amiga.s`). |
| `tg.ld`, `string.h` | How the program is linked, and the two library functions it has. |
| `tg_check.c` | The same player on the browser's 68k host, for the check. |

The same program also starts from any drawer (`--program FILE`: one file, the kit inside, and its icon). There the system is only
borrowed: Kickstart 2 or better opens a PAL screen, the interrupts, DMA, vectors and the display are saved, the processor's caches stay
as `68060.library` set them, and Esc gives all of it back. Del is silence there. Do not play other sound meanwhile.

Build the disk: `python3.11 tools/up-rough-ting-amiga.py --work DIR --adf OUT.adf`. Add `--check` (through buildq) to compare every
byte for Paula with the browser's build of the same sources. The tool makes all sounds itself; none comes from a pack.

## Keys

| Key | What it does |
|---|---|
| Rows from 1, Q, A, Z | The twelve pads of group A, B, C, D. The rows A and Z also use Return, Space and the right Shift. C and D are loops: the same key stops them. |
| Arrow up, down | More or fewer test voices, 0 to 12. Each is a loop at its own pitch. |
| Arrow right, left | How many of the test voices go to the effect. |
| F1 to F7 | Delay, Reverb, Distortion, Chorus, Filter, Compressor, Phaser on or off. |
| F8 | All effects off. |
| F9 | Song on or off. |
| F10 | Measure anew. |
| Esc | Silence. |

## The load meter

CIA B counts raster lines of 64 microseconds around each block. A block of 572 samples lasts 312.5 lines (20 ms), so one line is
0.32 %. Average, highest and missed blocks start again 8 blocks after each change, so the start of the voices is not in the numbers.
The time is that of the whole sound interrupt's work: keys, song, kit and effects. The screen text is drawn outside it.

## Kit file

Big endian. `URTK`, number of controls (16 bits), number of sounds (16 bits). A control is block, index, number, 0 (bytes) and a
32-bit value, as `ur_set` takes them. A sound is its number (16 bits), rate (16 bits), length (32 bits) and 8-bit samples, padded to 4.
