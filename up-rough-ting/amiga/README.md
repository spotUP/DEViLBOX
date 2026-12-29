# Up Rough Ting on the Amiga

A player for an Amiga with a 68060: the four groups of pads on the keyboard, a song, the seven effects and their controls. It comes as a
boot disk (AGA, Kickstart 2 or better, 4 MB of fast memory) and as a program that runs beside the system, see the end of this page. Both
play the shared sound core `../core` unchanged and show what they play and what it costs. Both have a designed screen, see "Screens" below.

| File | What it does |
|---|---|
| `tg_play.c`, `tg_play.h` | Kit file, song, keys and test voices. Portable: the Amiga and the check both compile it. |
| `tg_main.c` | Start from disk, fast memory, load meter, keyboard, the screen. |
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
| Keypad 8, 2 | The control before or after: Tempo, Volume and the settings of the seven effects. The screen names it with its value. |
| Keypad 4, 6 | Turn the control down or up: 1 BPM for Tempo, 8 of 128 for the others. |
| Keypad 0 | The song plays all its bars, or loops bar 1, 2 and so on. The change comes at the end of the bar that plays. |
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
load over 100 %. The rule is `tg_load` in `tg_play.c`; the byte check never calls it. On the Mac, with a forced load, and with the tempo, bars and song of a kit file:

    cc -Wall -Wextra -DHS_VOICES=0 -DHV_SIZE=2 -I../core -o <folder>/tg_over_check tg_over_check.c tg_play.c && <folder>/tg_over_check

## Kit file

Big endian. `URTK`, number of controls (16 bits), number of sounds (16 bits). A control is block, index, number, 0 (bytes) and a
32-bit value, as `ur_set` takes them. A sound is its number (16 bits), rate (16 bits), length (32 bits) and 8-bit samples, padded to 4.

A song may follow: `SONG`, number of bars (16 bits), number of lanes (16 bits, 128 at most). A lane is pad (0 to 47), note (0 to 127, 0 = the
pad's own sound), velocity, length in rows (bytes, the length is for a note) and one 16-bit word for each bar, a bit for each of its 16
rows, the highest bit first. Without it the song of `tg_play.c` plays. The tempo is control 1 of the master block, in 1/100 BPM; the
rows are placed to 4 samples and the rest is carried on, so the song keeps the tempo however long it plays.
`python3.11 tools/up-rough-ting-amiga.py --song-kit FILE` writes the built-in kit and song as such a file, and `FILE.info`: a project icon whose default tool is `UpRoughTingMT`. A double click on it on the Workbench opens it in the program beside the system and starts its song (F9 stops it), as long as the program is in the same drawer or in the path; so does a click on the program's icon with Shift held and a double click on any kit file.

In DEViLBOX, Save Amiga Kit on the front of Up Rough Ting writes the instrument and the song as such a file, without an icon. The writer
is `core/ur_song_kit.c`; it tells what the player cannot play. `src/engine/upRoughTing/__tests__/upRoughTingKitFile.test.ts` compares its
bytes with those of the Python tool and reads its file back with `tg_play.c`. With vasm it also runs `--song-check KIT PROJECT`
(`tg_song_check.c`): the player with the kit file must make every byte that the core makes from the controls, sounds and notes of the app.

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
it ends by itself (without it: until Esc). `KIT` names a kit file to play in place of the built-in one, and may stand alone: `UpRoughTingMT KIT=Work:Songs/My.kit SONG`. `AHEAD` is the number of blocks made before they sound, 2 to 8, 2 without it: a key is heard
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

## Screens

Both follow `thoughts/shared/design/player-ui/player-screens.html`: song data at the top, bars with caps, the keys named beside the
part they control. Every number is one the program has measured or set itself.

**The disk (and the same program from a drawer)**, `tg_main.c`: 640 by 256 in two bitplanes, four colours that the copper list changes per
text row (dark 222, text EEE, dim 999, amber E91; red E44 for the name, cyan 2CE for the caps, green 2C6 or red for the missed blocks).
Top: song (built in or of the kit, plays or off), tempo, bar, looped bar, Paula's bits and rate, volume, voices sounding. Then the 48 pads
as their key caps, lit while the pad sounds (`ur_sounding`); the seven effects with on, off or stopped and both controls with their values,
the control of the keypad lit; three bars: output left and right (the peak of the high bytes of the block made last) and the processor
load of that block, whose cap is the highest load measured; average, highest, blocks measured, missed blocks. Bottom: a scroller with the
key help, 1 low resolution pixel a frame through BPLCON1; the fetch starts 32 pixels early (DDFSTRT $34) and the other rows hide them.
The bars and the scroller move once a frame, the text every 5 blocks. All of it is drawn in the main loop, which the sound interrupt
interrupts: drawing cannot delay a block. Chip memory at CHIP_BASE: audio buffers, planes at $2000 and $7000, copper list at $C000,
scroller text at $C400 (CHIP_LEN $E000 in the tool).

**The window**, `tw_main.c`: the system's default font and the pens of the screen (GetScreenDrawInfo: lit cells in the fill pens). The same
parts in 21 rows: song line, voices, pads, effects with their controls, three bars, the numbers, the keys. No scroller: a Workbench
window does not scroll text. A second task at priority 0 draws it: the bars 25 times a second, the text 5 times, and only rows that
changed. The close gadget or Esc ends it; it gives back the window, the sound channels and all memory.
