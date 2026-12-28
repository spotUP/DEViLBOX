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
| Help | The overload rule off or on. |
| Esc | Silence. |

## The load meter

CIA B counts raster lines of 64 microseconds around each block. A block of 572 samples lasts 312.5 lines (20 ms), so one line is
0.32 %. Average, highest and missed blocks start again 8 blocks after each change, so the start of the voices is not in the numbers.
The time is that of the whole sound interrupt's work: keys, song, kit and effects. The screen text is drawn outside it.

## The overload rule

When a block took longer than it sounds, or the smoothed load is over 15/16 of a block, the effect that was switched on last is
stopped (it fades out in 10 ms); voices and older effects play on. Still too much 4 blocks later: the next newest. The screen and
the result file name the stopped effects; the setting of the person stays. The one stopped last comes back first, when the smoothed
load plus what its stop saved (measured over those 4 blocks, half a block at most) has been under 3/4 of a block for 2 s without a
break. A return that is stopped again within that time takes the block that ran over as its cost and doubles the wait, up to
64 s; a key that changes the load makes it 2 s again. Help, or `KEEP` from a shell, switches the rule off: use it to measure a
load over 100 %. The rule is `tg_load` in `tg_play.c`; the byte check never calls it. On the Mac, with a forced load:

    cc -Wall -Wextra -DHS_VOICES=0 -DHV_SIZE=2 -I../core -o <folder>/tg_over_check tg_over_check.c tg_play.c && <folder>/tg_over_check

## Kit file

Big endian. `URTK`, number of controls (16 bits), number of sounds (16 bits). A control is block, index, number, 0 (bytes) and a
32-bit value, as `ur_set` takes them. A sound is its number (16 bits), rate (16 bits), length (32 bits) and 8-bit samples, padded to 4.

## The program that runs beside the system

`python3 tools/up-rough-ting-amiga.py --work <folder> --multitask <file>` also writes a second program (`tw_head.s`, `tw_main.c`) and its icon.
It is the same kit, song, test voices and core, and the tool fails unless it makes every byte of the disk's sound. It needs the C headers of
the NDK 3.2 (`NDK_INCLUDE`, the `Include_H` folder), Kickstart 2.04, a 68020 or better and 3 MB.

AmigaOS keeps running: the four channels are asked from audio.device (precedence -50) and every block is a write to each of them, two blocks
ahead; the blocks are made in the program's own task at priority 5; keys and numbers are in a window on the Workbench, drawn by a second
task at priority 0 (drawing it takes 0.2 to 0.4 s on the A1200; in the sound task that was a missed block at every drawing). Nothing of the
hardware is touched directly. Esc, the close gadget or Ctrl-C end it, and all is given back.

From a shell it needs no key and shows no requester:

    UpRoughTingMT EFFECTS=25 VOICES=8 SENT=3 SECONDS=30 SONG KEEP

`EFFECTS` takes the digits of F1 to F7 (25 = Reverb and Filter), `VOICES` and `SENT` are the arrow keys, `SONG` is F9, `KEEP` switches the overload rule off (Help), and after `SECONDS`
it ends by itself (without it: until Esc). `AHEAD` is the number of blocks made before they sound, 2 to 8, 2 without it: a key is heard
`AHEAD` - 1 to `AHEAD` blocks of 20 ms later (20 to 40 ms at 2), and each block more lets another task hold the processor 20 ms longer. `PRIORITY` is the task priority of the sound, 5 without it; 21 keeps input.device out of the measured time, for measuring only. The result is printed and written to `T:UpRoughTing-Result.txt`; an error is one line
`FAILED: ...` in the same file and return code 20.

The load here is the time from the start to the end of the work for a block, read from the E clock (1.4 microseconds a step), against the
time a block sounds. Interrupts and tasks of a higher priority that ran meanwhile are in it, so it reads the same as the disk's meter or
higher, never lower; the disk counts the same work in raster lines of 64 microseconds with the system stopped. "Time outside the work
for blocks" is spare time only when no block was missed: after a missed block the program waits, so a load over 100 % still shows time
outside the work. A missed block is not Paula repeating a block as on the disk: the channels ran dry, and the program pauses 20 ms for
the other tasks and starts the channels again together. The result also names the longest time between two wake-ups of the sound task,
from a wake-up to waiting again and for drawing the window, the fewest blocks waiting at a wake-up and the numbers of the first ten
missed blocks.

On the A1200 (68060, AmigaOS 3.2, 27 December 2026, 8 voices, 15 s each, 2 blocks ahead): no effect 16.2 % average and 25.9 % highest,
Delay 54.7 and 62.5, Filter 52.6 and 58.3, Chorus 44.3 and 48.1, no missed block in any. The sound task once woke 13.5 ms late (33.5 ms
between two wake-ups); at 2 blocks ahead a block is missed when that and the work for a block pass 20 ms together.
