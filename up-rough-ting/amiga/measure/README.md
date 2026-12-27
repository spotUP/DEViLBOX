# Up Rough Ting: timing on the real machine

`TingTimes` is a program for a drawer on an Amiga with a 68060, Kickstart 2 or better and 4 MB of fast memory. Start it, wait about
four minutes (the screen is dark grey and the sound of each case is heard, then the colour steps through 16 shades without sound),
and read `T:UpRoughTing-Times.txt`. A requester says when it is done or why it could not start. Do not play other sound meanwhile.

It times the same code as the player `../tg_main.c`: the same head, kit, song, test voices and sound interrupt. Only the main file
is another (`tm_main.c`), and `tm_head.s` adds one call.

| Run | What is on |
|---|---|
| 1 | As in the player: its screen (one bitplane, copper), Paula plays the four channels, the level 4 interrupt mixes each block. |
| 2 | Everything off: no interrupt, no DMA; the main program calls the same block code into the same chip RAM buffers. |

Per run 16 parts: nothing sounding, the song with no effect, with each of the seven effects, with Distortion and Filter, with all
seven; then 4, 8 and 12 test voices, 12 sent to the effect bus, and those with all seven. For each: average, highest, the block of
the highest (and its song row), missed blocks. A third table is run 1 less run 2: what the player's surroundings add.

The clock is timer A of CIA B (E clock, 1.41 us a step, PAL). It turns round after 92 ms, so the line counter of CIA B (64 us, read only) says how
often it did. The program asks `ciab.resource` for it and hands it back; if another
program holds it, it says so and does nothing. The machine is borrowed by `tg_visit` and given back by `tg_leave` of `../tg_head.s`,
as the player does from a drawer. Not in run 1: the player's text drawing between the blocks and its keyboard reading.

Build and check (through the queue): `python3.11 up-rough-ting/amiga/measure/build.py --work DIR --program DIR/TingTimes`. The check
runs every case of both runs on the Musashi host and reads the text the 68k code made. Its numbers are not a 68060's. Taking the
machine, giving it back, the timer of the real CIA and the writing of the file run only on an Amiga.
