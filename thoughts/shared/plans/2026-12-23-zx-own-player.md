# Our own Z80 player for Furnace AY songs on the ZX Spectrum 128

Built 2026-12-23 (ledger row ZX-OWN-PLAYER). Player: `public/zx/furplayer.asm`. Converter: `src/lib/export/zx/furSong.ts`.
Build: `tools/build-zx-fur.sh`. Check: `tools/zx-fur-check.ts`, results in `test-data/zx-fur-check.json`.

## Base

The base is Furnace's own playback code (dev258): `playback.cpp`, `macroInt.cpp`, `platform/ay.cpp`, `pitchTable.cpp`.
Furnace's command stream export (`cmdStream.cpp`) has the same shape: rows are walked in advance, the driver plays commands
and macros. Its reference drivers exist only for the 6502 and the SPC700 and ignore the vibrato shape and range, so they were
followed for the idea and not copied. The tape carries song data (orders, rows, macros, tables), never a register recording.

## Routes

- Furnace AY song with linear pitch: this player.
- Furnace AY song with non-linear pitch: still converted to PT3, with a warning in the export dialog.
- Real .pt3 song: PT3 player, unchanged.
- Vectrex: unchanged (`pt3Song.ts`).
- The app's export (corrected 2026-12-23, ROM26): the dialog first rewrote the song through the older Scramble writer, which lost
  tick rate, macros and effects in all ten songs; only the check tool used the loaded file. `liveAyModule` (`zxPt3Export.ts`)
  now takes the loaded .fur with the grid edits, or the module writer for a song composed in the app.

## Song data and banks

- Common block in the fixed memory: header (2 flag bytes with Furnace's compatibility flags, arpeggio speed, tempo step, order
  lists, instrument table, loop pointers, title, author), pitch table at 0xA100 (256 notes x 4 bytes), vibrato tables, order lists.
- Blocks and instruments at 0xC000 in banks 0, 1, 3, 4, 6 and 7. An order entry is a bank byte and an address; equal blocks are stored once.
- The converter walks orders, speeds, grooves, virtual tempo, jumps and delays, so the stream holds waits in ticks.
- Pitch is linear, 128 steps per semitone. The period is read as `DivPitchTable::get` does: note period plus a straight line to the next note.

## Tick order

1. Tempo: 0 or more song ticks for each interrupt (8.8 fixed point step, changed by effects C0-C3 and F0).
2. Rows of channels A, B and C.
3. For each channel: cuts, volume slide, tremolo, vibrato, pitch slide, arpeggio, legato delay.
4. For each channel: macros, then tone period, key on/off and automatic envelope period.
5. Mixer, envelope slide, then only the registers that changed. R13 is written only when Furnace writes it.

## Cycles

A 128 frame has 70,908 T-states. The worst tick of the ten songs took 47,031 (AY-3-8910_Jam); the others stay under 40,000.
Measured in MAME with memory contention. The screen runs in the time that is left.

## Macros

"Songs" is how many of the ten check songs use it. 0 = built from the Furnace source, not measured against Furnace.

| Furnace macro | Songs | State |
|---|---|---|
| Volume | 10 | played |
| Arpeggio, relative and fixed | 10 | played |
| Noise frequency | 9 | played |
| Waveform (tone, noise, envelope) | 10 | played |
| Pitch, absolute and relative | 5 | played |
| Phase reset | 1 | played |
| Envelope shape | 8 | played |
| Automatic envelope numerator, denominator | 8, 8 | played |
| Force period, envelope period (ex4, ex5) | 0 | played, not measured |
| ADSR form | 1 | played; rates of files before version 245 are converted as Furnace does |
| LFO form | 1 | played; same conversion |
| Timer effect, numerator, denominator, lower limit, PWM boundary | 0 | NOT played: needs a timer faster than one tick; the export warns |

## Effects

| Effect | Songs | State |
|---|---|---|
| 00 arpeggio, 01 02 pitch slide, 03 portamento, 04 vibrato, 0A volume slide | 3-9 each | played |
| 09 0F speed and groove, 0B 0D jumps, ED delay, FF stop | 2-4 each | played (walked by the converter) |
| E0 arpeggio speed, E1 E2 slide to note, E5 fine pitch, EC cut, F0 tempo, F9 volume step down | 1-4 each | played |
| 20 mode, 21 noise, 22 envelope, 23 24 envelope period, 25 26 envelope slide, 29 automatic envelope | 1-2 each | played |
| 05 06 07 0C D3 D4 DC E3 E4 E6 E7 E8 E9 EA F1-F8 FA FC FD FE C0-C3 | 0 | played, not measured |
| E3 with the random shape | 0 | plays as a sine; the export warns |
| 20 high digit, 2C timer | 0 | NOT played: needs a timer faster than one tick; the export warns |
| 2E 2F I/O ports | 0 | NOT played: port A of the 128 drives the keypad and RS232; the export warns |
| 08 80-8F panning | 0 | NOT played: the 128 sound is mono; no warning |
| 10-1F 90-9F sample effects, sample instruments | 0 | NOT played: no sample output in this player; no warning |

## Why the rest is not played (count of 2026-12-23)

All 457 .fur files in `public/data/songs/furnace` were read. 11 have a single AY and can go on the tape (the ten check songs and
`blank/SURVIVE.fur`). Songs with more chips cannot use this player, so what they hold is only listed.

| Not played | In the 11 songs | In multi-chip songs | Reason |
|---|---|---|---|
| Timer effects (macros and 20 high digit, 2C) | 0 | 1 (GRINDCORE LIVE ON STAGE) | no song needs it; costs a timer faster than one tick, beside the 47,031 cycle tick |
| Samples | 0 | not counted | no song needs it; needs the same fast timer |
| Panning (08, 80-8F) | 0 | 1 (super_fantasy_zone_mango) | the machine is mono |
| Random vibrato (E3) | 0 | 0 | no song needs it; the export warns |
| I/O ports (2E, 2F) | 0 | 0 | on the 128, port A drives the keypad and RS232 |

## Result

Different register ticks against Furnace's VGM render, over 9,000 ticks or to the end of the render:

| Song | Ticks | Different | Bytes |
|---|---|---|---|
| AY-3-8910_Jam | 5,377 | 0 | 4,135 |
| AyMate | 4,993 | 0 | 3,397 |
| Drifting in Colour | 7,177 | 0 | 15,704 |
| Flat Wave Society | 9,000 | 0 | 6,826 |
| Second_Addition | 9,000 | 0 | 10,069 |
| Vectrex_Torture | 2,337 | 0 | 3,611 |
| cardboardmywater | 4,441 | 0 | 3,363 |
| demoscenetypebeat | 6,145 | 0 | 4,167 |
| remark_music | 3,181 | 0 | 4,139 |
| vibe_zone | 3,073 | 0 | 4,179 |

Three songs had 1 different tick until ROM26 (2026-12-23):

- AyMate, Drifting in Colour, the last tick: on FF Furnace's `nextTick` returns before the chip is ticked, so the registers hold for
  that tick. The song data now ends with a stop command (F2) that skips the chip once, and then the note off.
- demoscenetypebeat, the loop tick: Furnace's reset at the loop writes only R7-R10, so the chip keeps its envelope period. The player
  now clears its variables at the loop and leaves the chip registers alone (`RESET`, apart from `INIT`).
  Known limit: an envelope slide that starts after the loop starts from the kept period, Furnace's from 0. No check song does this.

All ten songs fit in one bank. Bank switching was checked by pretending that a bank is smaller (`--bank-size`): Drifting in Colour
and Second_Addition over 5 banks and Vectrex_Torture over 2 give the same counts.

Not checked: ticks after the loop point (Furnace's VGM ends there), a real Spectrum, sound by ear, songs over 16 KB.
The check converts for the song's own chip clock, so that the numbers can be equal; the tape uses the Spectrum's clock.

## Vectrex later

Plan only, nothing is built. Answer: the same song data can feed a 6809 player. ROM is no problem, RAM is tight, cycles are not proven.

**ROM (measured sizes, estimated player).** The cartridge holds 32,768 bytes. The present player with screen is 3,336 bytes, about 1.7 KB
of it PT3 core and tables, so about 1.6 KB is screen. With a player as large as the Z80 one (7,010 bytes) and the largest song
(Drifting in Colour, 15,704 bytes) that is about 24.5 KB: all ten songs fit without banks, with about 8 KB free for the largest.

**RAM (counted by hand).** The Z80 player's variables take about 615 bytes, 360 of them the 12 macro slots of 10 bytes for each channel.
The Vectrex has 1 KB, and beside the BIOS and the screen about 540 bytes stay free without the PT3 core (the top of the stack was not
checked). Eight slots for each channel save 120 bytes and are enough for the ten songs, which use at most 7 macros in one instrument.
A song with more must be refused or warned about.

**Cycles.** 1.5 MHz gives 30,000 cycles in a 50 Hz frame and 25,000 at 60 Hz. The Z80 needs 31,494 to 47,031 T-states for its worst
ticks. No 6809 count exists, so whether a tick fits is unknown. The screen is redrawn in every frame and is already cut down for its
frame budget (`player.asm`), and six of the ten songs tick at 60 Hz, so a 50 Hz frame sometimes needs two ticks. This is the main risk.

**What changes in the data:** no bank bytes, words with the high byte first, a pitch table for the Vectrex AY clock.
**What changes in the player:** register 7 keeps port A as input (the buttons), 8 macro slots, ticks counted against the frame rate.

**Order of work:**
1. Measure the cycles of the present screen and PT3 core in the emulator. Stop here if the screen leaves less than about half a frame.
2. Port the volume, arpeggio and pitch code only, and measure Jam's worst tick. Go on only if the screen and the tick fit.
3. The rest of the player, with the same register check against Furnace.

**Cheap gain, independent of a new player:** the Vectrex export still goes through the lossy Scramble writer
(`exportFurnaceAyScrambleFile('vectrex')`). `liveAyModule` could feed `furnaceToPt3` there as it now does for the tape.
