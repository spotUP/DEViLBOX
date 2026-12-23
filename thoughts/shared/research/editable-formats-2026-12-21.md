---
date: 2026-12-21
topic: Formats whose pattern grid was compared with the real player
tags: [formats, grid, provenance, nuade]
status: in progress
---

# Editable formats: grid compared with the player

Method: the song runs headless in the vendored C player (nuade). The test compares every note start with the grid, tick by tick.

| Format | Player | What was wrong | Songs and result | Label |
|---|---|---|---|---|
| earAche | `third-party/nuade/players/earache` | Grid one octave too high; instrument count fixed at 4; restart position not read from the order list; notes above index 60 | bladerunner 896 notes, skythebest 2968 notes, 0 wrong (cbd9a76023) | WALK |
| jankoMrsicFlogel | `jankomrsicflogel.c`, `step()` and `start_over()` | Grid went on after the player starts the song over (58 extra notes) | spacestation, the only song on disk, 0 wrong (8f580c1234) | WALK |
| paulShields | `third-party/nuade/players/paulshields`, `ps_sequencer.c` and `ps_voice.c` | Note starts were right. The order list's PitchTune was written into the cell; it is now in `playTranspose`. The sample tune stays in the cell, as for Ron Klaren samples | airball-gameover 285 notes, amigasoccer-1 3160, amnios-highscore 1601, jug-hiscore 3483, 0 wrong. Slide notes and notes with a one-tick pitch envelope are checked by stored byte or note units, not by period | WALK |
| infogrames | `third-party/nuade/players/infogrames/infogrames.c` lines 93 and 121, period table in `ig_module.c` | Note starts were right. The voice transpose command (extended command 0) was dropped; it is now in `playTranspose`. Notes from byte 96 up had no cell. The table is not a scale past index 95, so the transpose is measured between the two periods | tennis-intro, bob4e, ranx, 0 wrong for start tick, stored byte and period. Not covered by any song on hand: note byte 0, step commands from 0x8C | WALK |
| coreDesign | `third-party/nuade/players/coredesign/cd_driver.c` `track_tick`, `track_advance`, `pattern_step`; `cd_module.c` | The order list's instrument slots (0xC0-0xFD) were ignored, so the grid showed the slot number as the instrument. The order transpose was written into the cell; it is now in `playTranspose`. Reading ahead in the order list and the 255-tick wait of a late pattern end were missing. Raw period events (0x7E) had no cell; they now show and refuse a note edit | dynamite dux 317 notes, action fighter 1241, rick dangerous 273, 0 wrong for start tick, stored byte, period and instrument. Only the first music subsong is in the grid | WALK |
| pierreAdane | `third-party/nuade/players/pierreadane/pierreadane.c` | The song speed was shown as 6; the player starts at 3. A track entry whose rows run past the pattern end now carries into the next pattern, as in the player; no song on disk does this, so that rule rests on reading the player only | All 22 Ivanhoe and Pang songs: 12544 rows, 11431 notes, 0 wrong (pierreAdaneTickExactNuade.test.ts) | WALK |
| synthPack | `third-party/nuade/players/synthpack/sp_longs.c`, `sp_voice.c`, `sp_module.c` | Speed was 6, the player reads 4 from the pattern line. The loop restarted at position 0, the player at 2. The line's note and instrument shift and the sample set's note offset were not reported; they are now in `playTranspose` and `playInstrumentTranspose`. Volume 0 is a release for any note byte, not only 0xFF. A note-off typed on a sounding event kept its volume and so played. Position repeats and the start mark were ignored | centerbase soft, the only song on disk: 640 rows (order list and one loop), 392 events, 308 notes, 0 wrong (synthPackTickExactNuade.test.ts). The Words layout has no song on disk and stays without a grid walk | WALK |
| seanConran | `third-party/nuade/players/seanconran/seanconran.c`, read through `nw_scr_layout` | The octave was a guess (period table index plus 1); it now comes from the player's period table and its pitch bias. The four voices are walked together, with the player's shift counts and restart position. The transpose is in `playTranspose` | count duckula, the only song on disk (two identical files): 6880 ticks, 1476 notes, 1472 note offs, 0 wrong (seanConranTickExactNuade.test.ts) | WALK |
| maniacsOfNoise | `third-party/nuade/players/maniacsofnoise` | The sequence transpose was written into the cell; it is now in `playTranspose`. Release, rest and wait had no cell; they now show a note-off. An instrument's own volume was shown as a pattern volume. The length of a SlideNote was not shown. The fade was missing. The grid now ends where the player loops. Periods below C-0 were shown as C-0; they are now c_1 to b_1. Unrecognised files got invented instruments; they now open empty and read-only | 28 modules, all 5 replayer versions, grid plus one loop: 26 with 0 wrong; the two Flimbo's Quest files differed only at notes with period 0, which have no pitch and stay blank (the test now says so; those two were not rerun). One subsong of flimbo's quest.mon finds no loop in 30000 ticks, so its grid is cut there (maniacsOfNoiseTickExactNuade.test.ts, 6 songs in the repo) | WALK |
| paulSummers | `third-party/nuade/players/paulsummers/paulsummers.c` | The app opened the file with the UADE scan and never reached this parser. The tempo gate, the instrument number, volume, slides and rests were missing or wrong (section below), and only one tune was built | everton fc jingles, the only song on disk, all 6 tunes: 3408 notes, 2085 note-offs, 0 wrong for tick, stored byte, period, instrument, volume and slide state (paulSummersTickExactNuade.test.ts). Slides, long lengths and another timer are proven only on a synthetic module | WALK |

Live edit (liveEditHeard.test.ts): an edited note is heard for paulShields, infogrames, coreDesign, pierreAdane, synthPack and seanConran. A note on an empty row does not come back after export and reload for these six (`ADD_ON_EMPTY_ROW` 'fail', item EMPTY-ROW-NOTE-LOST). maniacsOfNoise passes both.

synthPack refuses, with a notice, to clear an event or to place one on an empty row: its note list has no room for either (synthPackEditRefusal.test.ts). `clearCell` in the tracker store did not ask the format for a refusal before 2026-12-22; it now does, for every format that has such a rule.

## Not started

scumm, tme, ashleyHogg (new family unconfirmed), krisHatlelid (voices not on one time axis), quartet (its tests not examined). Their labels are unchanged.

Many of these have one song on disk, so a proof on several songs needs more files first.

## Notes and edits that were lost (2026-12-22)

- Empty rows: a note on a row the module stores nothing on is refused in the grid with a notice (`emptyRowRefusal.ts`), for the formats marked 'fail' in `ADD_ON_EMPTY_ROW`. No note is inserted.
- paulSummers: an instrument plays a fixed span of notes. A note outside it has no stored byte. The grid took the edit and the next play lost it; the exporter now decides per cell (`exportedEditRefusal.ts`) and the grid shows a notice.
- dns.ptc: no data loss. Six tracks share four Paula voices, so an edit can change which track a voice plays.
- GlueMon 0xFE and Synthesis 0x7F are note-offs and survive a reload.
- Ron Klaren, FCBSI and LME: live edits use the byte positions of the module that is playing.

## paulSummers: what was wrong (all six points fixed 2026-12-22)

Player: `third-party/nuade/players/paulsummers/paulsummers.c`. Grid: `src/lib/import/formats/paulSummersGrid.ts`. Not yet compared tick by tick; the points below come from reading both.

Same in both: command grammar, call and loop stack, note length with its high byte, a second SlideSet in one read being skipped.

Different:

1. Tempo gate. `tempo_runs` skips one tick in (-tempo + 1). Songs 1 to 4 of everton fc have tempo byte 0xE7 (-25), so one tick in 26 is silent. The grid leaves this out (its header says so), so grid rows count played ticks, not 50 Hz ticks. The gate also skips the first tick when the counter starts at 0.
2. Instrument number. `instrument_number` counts through all range tables of the module; the grid uses the index inside the current table. Two tables would then share numbers. The song has 4 Instrument commands; how many different tables they name was not checked.
3. Volume (command 14) has no cell. The player starts every voice at volume 0, so the command is audible.
4. Slides (commands 8 and 9, `run_slide`) have no cell. In the streams subsong 1 reaches, command 9 (steps) occurs four times and command 8 (start a slide) never, so subsong 1 itself does not slide. The slide script behind a SlideSet is also not read.
5. Rest (command 0) has no note-off in the grid, although it stops the voice. 37 rests in the song.
6. A sample plays once: the player sets a silent repeat after the DMA start, except on voice 3 while the stack bit is set (`repeat_is_written`).

Before the fix only subsong 1 was built, with 192 ticks and 68 notes. The grid note minus the stored byte is 0, 2, -24 or -36, per range.

The two .snk files on disk are the same file, so the proof rests on one song with six tunes.

## markCooksey: written, not yet proven (2026-12-22)

Players: the new and the old Mark Cooksey player in `third-party/nuade/players`. Grid: `src/lib/import/formats/markCookseyGrid.ts`. The points below come from reading both; no test has run on the new grid, so the label stays RECONSTRUCTED.

Changed in the working tree:

1. The voice transpose was part of the grid note. The cell now holds the stored note and the transpose is in `playTranspose`.
2. Rests and stream ends have a note-off.
3. Volume and portamento commands have cells (effect ids 0x548 to 0x54a).
4. The grid runs to the joint loop of all voices, at most 60000 ticks. If a song reaches that cap its loop is not exact.
5. New-player modules open each of their tunes.
6. Invented instruments are gone. A variant that is not decoded is read-only with a notice.

Both players count note lengths in single ticks, so one row per tick is right for this format.

Test to pass: `markCookseyTickExactNuade.test.ts`, every tune of three songs (1, 12 and 5 tunes) plus one loop.

## seanConnolly: read, nothing changed (2026-12-22)

Player: `third-party/nuade/players/seanconnolly/sc_v2.c`. Differences found by reading:

1. A hold plays the note hold + 1 times, each a new start. The grid shows one note.
2. The first event is on player tick 3, not 0, and speed 0 means 256 ticks, not 1.
3. The transpose is inside the grid note.
4. A stream jump goes to a position; the grid stops there. Only tune 0 is built, as one pattern of up to 4096 rows.
5. The instrument count is guessed from a MOVE.W scan. It can be read from the tables.
6. Slides, arpeggio, fades, rests and stream ends have no cell.
7. The v3 Sequencer builds get an empty grid without a notice. No v3 song is on disk, so v3 can only be read-only.

One distinct song is on disk (surf ninjas), so any proof rests on one song.

## markCooksey: proven per tick (editable8, 2026-12-22)

`markCookseyTickExactNuade.test.ts`: 0 wrong ticks on grand national (1 tune), mighty bombjack (12 tunes, 1 silent) and overlander (5 tunes, old player), plus a synthetic module for commands the songs never use. The second loop round of overlander tune 0 is not compared: its joint loop is 6759744 ticks.

The "notes without a cell: 2 / 655" were overlander stream calls with transposes -24 and -14. They index before the period table, so the player plays its own code words as periods. These notes now have a cell and the flag `offTable`; the period is the word the player reads.

A note edit is heard live, the native export reloads with the same sound, and a note typed on an empty row is refused (ADD_ON_EMPTY_ROW 'fail').

## soundPlayer sjs.tune6: the test read the wrong bytes

The working tree did not cause this, and neither the player nor the exporter is at fault. The test gave UADE `readFileSync(companion).buffer`. Node keeps small reads in a shared pool, so `.buffer` was a 65600-byte pool with the 27792-byte sample file at an offset that depends on earlier reads (3680, 31496, 0 and 27808 in four reads). The test now copies the file's own bytes.

## seanConnolly: proven per tick (2026-12-22)

`src/lib/import/formats/__tests__/seanConnollyTickExactNuade.test.ts`: 0 wrong ticks on all 7 tunes of surf ninjas, two rounds of each loop, plus a synthetic tune run by the real player for every command (chunk, keep and restart instrument, wave transpose, arpeggio, slide, fade, a repeated slide, a repeated rest, pattern repeat, instrument offset, speed 0, jump). Compared per tick: note byte, note, period, instrument, sample address and bytes, start of a note against a rest, voice end, and every command value followed from the effect columns alone.

- Only one song is on disk, so the proof rests on it and on the synthetic tune. No v3 song is on disk; a v3 file opens read-only with a notice.
- Typed notes go below C-0 (tunes 2, 3 and 4), so the grid counts in pitches, not in stored note values, which skip 0.
- Effects are read-only, a note cannot be added or removed, and a note cannot cross C-0. All three limits are in `src/lib/export/SeanConnollyExporter.ts`, which writes note bytes only and subtracts stored note values. A removed note could be written as FC there.

The prototype below came first; the test replaces its figures as proof.


A prototype of the tick logic in `sc_v2.c` gave these tunes for surf ninjas. It has not been compared with the running player.

| Tune | Loop or end (ticks) | Notes | Note bytes | Transposes |
|---|---|---|---|---|
| 0 | loop 4 to 2180 | 743 | 43..72 | 0, 3, 7 |
| 1 | loop 4 to 9604 | 2841 | 43..81 | 0, 7 |
| 2 | loop 28 to 5404 | 815 | 34..81 | 0, 3 |
| 3 | loop 4 to 8452 | 2880 | 26..81 | 0, 2 |
| 4 | ends at 164 | 27 | 24..62 | 0, 3, 12 |
| 5 | ends at 100 | 28 | not recorded | not recorded |
| 6 | loop 4 to 452 | 69 | not recorded | not recorded |

Start values: speed 6, speed counter 4, length counter 1, voices run 3 to 0. Tick length 14187. Tunes = (streams - songs) / 16. When all voices end, the init runs and that same tick is tick 0.

Stream byte: FE end; FD n fade, then read again; Fx speed; Cx transpose, 8x repeat, 6x/7x instrument offset, each then read on; otherwise pattern = b & 7F. FF after a pattern jumps to the next byte and clears transpose, instrument offset and fade.
Pattern byte: FE start rate note (slide); FD n arpeggio; FC rest, the last note keeps sounding; FB hi lo chunk; FA/F9 retrigger; F8 n transpose of the wave sequence (not a fade); Cx instrument = (b & 3F) + offset; 8x length = b - 7F; 6x/7x hold = (b - 5D) & 3F; otherwise a note.
Chunk, F8, FA and F9 are never used by this song, so they need a synthetic module.

Design: copy the structure of `markCookseyGrid.ts`; one row per tick; transpose in `playTranspose`; a hold repeats the note as separate cells on one offset; a rest is a placement with note 0, so it can take a note and a removed note writes FC; stream end = note-off. Keep the exports `gcd`, `emptyCell` and `carrierRows`: `JasonBrookeGrid.ts` imports them. Free effect ids: 0x5b1 to 0x5bf. A v3 file stays read-only with a notice.

## markII: proven per tick (2026-12-22)

`src/lib/import/formats/__tests__/markIITickExactNuade.test.ts`: 0 wrong ticks of 29568 on astarrsonix, twice round (7392 steps, one tune), and 0 of 29568 on the same module with sequences made of every command (period up and down, hold, step slide up and down, voice swap, keep, fade in and out). Compared per tick: the note, period and channel of each column, and the sample, sample bytes, period, volume and restart of each Paula channel, all from the cells and the layout's transpose alone.

- One song is on disk. It is one of the five player versions; the other four have layouts in the parser but no song, so they are not proven.
- Note, instrument and volume can be edited, on empty steps too (a step always stores a note). A step shared by several song rows changes in all of them. Effects are read-only: `markIIEdits.ts`.
- A slide on a step with a period move counts from that step's note byte, not from the last note.

Players: `markii.c`, `mk2_module.c` (five version layouts). Two ticks per step. A song row is 8 bytes; column c has its cell at row + 2 * (3 - c): sequence byte, then flags (transpose & 1F, 80 = down, 40 = volume rise, 20 = volume fall). A step is 4 bytes: sample (bit 7 slide), note (bit 7 period slide), volume (& 7F, bit 7 swaps the voice with the column below), parameter (bit 7 up, bit 0 keeps DMA). The note is u8(note +/- transpose) into the period table; note 32 (hex) holds the last period in one version. Instrument record 8 bytes, count = (periods - instruments) / 8. Song: `mark-ii/astarrsonix.mk2`.

## mikeDavies: proven per tick (2026-12-22)

`src/lib/import/formats/__tests__/mikeDaviesTickExactNuade.test.ts`: 0 wrong ticks on all 5 tunes of strider (2688, 912, 264, 288 and 2944 ticks; the three that loop ran twice, tunes 2 and 3 stop), 0 on a synthetic tune with loops, a call inside a called track, a changed transpose and a rest, for each ending (restart, stop, track end). Compared on every tick: whether the voice reads a note, the stored word, note index, period, sample, sample length and volume.

- One song is on disk. Four more drivers (Strider II, Dynasty Wars, Die Hard II, Indiana Jones) are recognised by their period table and read the same way, but no song of them is on disk: not proven. The byte-track, three-pass and interpolating drivers are not recognised; they play without this grid.
- The old grid read tune 0 only, wrote an edit back through the first play of a repeated note only, and stopped a voice at a note 0, a nested call or a track end; the new one walks all voices together (`MikeDaviesGrid.ts`). One row is the greatest common divisor of the event times (3, 6 or 8 ticks in strider).
- Only notes can be edited. A track that is called several times changes at every play. Refused: a note on an empty row, a removed note, instrument, volume and effects, and a note where the driver's period table holds 0 (it has gaps) under any of the transposes that play it.
- A call inside a called track moves the main track on by 10 bytes a second time, as the player does.

## quartet PCM (qpa): proven per tick (2026-12-23)

`src/lib/import/formats/__tests__/quartetTickExactNuade.test.ts`: 0 wrong of 6665 ticks on qpa.DemoMusic (1674 notes, 2 glides). One song is on disk.

- A row stores one 2-byte word per voice (`src/lib/import/formats/quartetPcmGrid.ts`, layout `quartetPcm`). Editable in place: note, sample 1 to 16, volume 1 to 64, and a glide (3) on a row without a note. Refused with a notice: any other effect, a glide with a value or on a note, a sample or volume out of range, a note that has no period at that volume.
- Not refused, only not stored: an instrument or volume left on a row without a note. Rows added past the song end make the exported song longer.
- The player reads row r at tick (r + 1) * tempo, so the playhead may run one row early. Not checked on screen.
- Quartet PSG (sqt) and ST (qts, .4v) share the registry key `quartet`. Only UADE plays them; no per-tick test exists. The key therefore stays in RECONSTRUCTED_GRIDS. (2026-12-23: Quartet ST is now proven, see its section at the end, and the key moved to WALK_GRIDS. PSG still has note-on proof only.)

## ashleyHogg, old family: proven per tick (2026-12-23)

`src/lib/import/formats/__tests__/ashleyHoggTickExactNuade.test.ts`: 0 wrong of 380 ticks on nobby the aardvark (two rounds), and 0 wrong on five synthetic modules in the same driver: restart, restart at an entry, stop, fade, and a driver that plays only voice 4. The synthetic songs use speeds, repeats, releases, sustain, slide, kept instruments and transpositions. Compared per tick: whether a voice reads an event, the note byte, the instrument, and the period written on the next tick.

- One song is on disk, with two notes on voice 4. Everything else rests on the synthetic modules, which patch the code words the player uses to tell driver versions apart. No real four-voice song was tested.
- The loop of nobby is 190 ticks (3.8 s): the last wait plays before the restart. UADE reports the end of the song at the restart entry, about 2 s in.
- Editable: notes. Refused with a notice: removing a note, a note on an empty row, instrument, volume, effects, and a note outside the period table under any transposition that plays it. The file does store the instrument; the exporter writes notes only.
- Not shown in the grid: sustain, slide, a release directly before a note, and a held note that a new track transposition bends during a wait.
- The new family has no song on disk and still gets the placeholder grid.

## seanConnolly: notes can be added and removed (2026-12-23)

`SeanConnollyGrid.ts` (`applySeanConnollyGridEdits`), test `seanConnollyTickExactNuade.test.ts`. A note typed inside a sounding event cuts the event in two, a removed note becomes a rest or lengthens the event before it, and notes cross C-0. A pattern that grows moves to the file end and its pattern table entry is repointed; an unedited song exports byte for byte.

- Refused with a notice: a note between two units of the event's speed, the instrument of an existing note, v3 builds (read-only).
- The pattern is shared: every other play of it changes too, also in other tunes. A play under another speed, instrument or instrument offset shows the note only after a reload.
- A typed instrument can make the voices reach an earlier state again sooner. The grid then ends sooner; the rows it drops are the ones its loop plays.

## scumm: per-tick decode of the Quad driver (2026-12-23)

`src/lib/import/formats/SCUMMGrid.ts`, test `scummTickExactNuade.test.ts`: four event lists, one row per tick, compared on every tick of zaktitle for start, instrument, period and silence. The driver stops for good when the first list ends, so the song is one pass of that list (5120 ticks) and does not loop; the other lists start over.

- The app never used the parser for this song: `isSCUMMFormat` accepted only modules that start with a branch, so UADE scanned a grid. Every .scumm file now goes to the parser.
- Only the `Quad` driver has notes. The other four driver versions open without notes, with the reason, because no song of them is on disk.
- Editable: change, add and remove notes, move note offs. A grown list moves to the file end and its operands are repointed. Refused: volume, effects, an instrument that does not play on that voice yet, a note off on the row of a note.
- A changed note keeps the tuning of the period it replaces.

## tme: per-tick proof of the stored steps (2026-12-23)

`src/lib/import/formats/__tests__/tmeTickExactNuade.test.ts` compares position, row, period index, base period, instrument, note start, release and DMA on every tick of one pass and two positions. One song is on disk (`64 conversion.tme` is the same file).

- The parser already read the stored steps. Corrected: the speed (it was fixed at 6, the song says 3 ticks per row) and the number of subsongs (the end position was read as a count, so the name said 16).
- Refused with a notice: a note below C-1, a note that any position's transpose puts outside the three octaves of the period table, an instrument without a sample, and a note without an instrument on a voice that has none yet.
- Not checked for range: the target row of a portamento and the offsets of an arpeggio record that the user adds. The song on disk has no portamento, release or subsong; those branches rest on the player source only.

## psa: per-tick proof of the stored cells (2026-12-23)

`src/lib/import/formats/__tests__/psaTickExactNuade.test.ts` plays both songs on disk in the nuade player and compares the grid on every tick: `the punisher - title.psa` 8330 ticks, 972 notes; `test module.psa` 7291 ticks, 1947 notes, and subsong 1 with 1915 ticks, 495 notes; 0 wrong.

- Every row is a stored four-byte cell (`psaGrid.ts`), so changing, adding and removing notes, instruments and effects is written in place.
- Notes C-1 to C-4 only. Speeds of 32 and up and volume amounts above 15 have their own glyphs (S, U, D). F00 is accepted and reloads as F01.
- An arpeggio needs the row after it; the check looks only inside the pattern as opened.
- `src/engine/uade/encoders/PSAEncoder.ts` is the old codec. It is still registered, but the parser does not use it.

## jasonPage: per-tick proof of the stored notes (2026-12-23)

`src/lib/import/formats/__tests__/jasonPageTickExactNuade.test.ts` plays both songs on disk in the nuade player for one pass and 32 rows: `jpn.fire and ice-1` 4352 ticks, 1215 notes; `jpn.virocop-14` 1120 ticks, 392 notes; 0 wrong. Compared: speed, tick in the row, the module byte each voice reads its note from, note index and instrument.

- Bug found: the Graftgold replayer (Fire and Ice) has its own period table. The parser used Virocop's table for both, so Fire and Ice notes were named about 14 semitones too high. The keyboard now opens there at octave 2, not 3.
- The period on the first tick of a note confirms the table: Virocop always plays the table period; Fire and Ice plays it plus 1 or 2, or an octave away, by instrument. Only its percussion instrument 8 is elsewhere (plus 100).
- The track transpose is beside the cell (`playTranspose`), not in it.
- Editable: change a note, remove a note (its byte becomes a rest), type a note on a rest. The pattern length never changes, so notes can hardly be added: the two songs have 4 rows with a usable rest, all other empty rows are waits (ADD_ON_EMPTY_ROW 'fail').
- Refused with a reason: volume, effects, another instrument, a row inside a wait, a rest that is also played before the voice has an instrument, a rest or a removal at a slide note, and a note outside bytes 0 to 0x3F.
- Player rule the grid cannot show: a note whose instrument has a lower priority than the sound still playing is ignored. It does not occur in the two songs as stored, but a note typed on a rest can silence the next one this way.
- Not shown: slide (FE), hold volume (FC) and slide speed. No song on disk has them; the bytes are kept.

## desire: per-tick proof of the voice walk (2026-12-23)

`src/lib/import/formats/__tests__/desireTickExactNuade.test.ts` plays all 10 tunes of `batmanreturns.dsr` (the only Desire song on disk) in the nuade player and compares every tick; 0 wrong. The walk is in `src/lib/import/formats/desireGrid.ts`.

- The first tune (index 0) is silent: 12 rests. The grid therefore opens on tune 2 (`desireFirstAudible`), and a test that plays the module must ask the engine for tune 2 too.
- The voices of one tune can loop out of phase. The grid runs to the common multiple of the voice loops, at most 60000 ticks (20 minutes). Tune 4 (index 3) does not realign within that limit, so its loop point is approximate. Tunes 9 and 10 (index 8 and 9) are cut at 60000 ticks and were compared to tick 27000 only.
- A tune with a fade ends where the player's fade ends (index 1: tick 1949).
- Editable in place: the note, the instrument and the values of commands that the song already stores. A stored rest takes a note. A row inside a wait has no byte and is refused with a notice (ADD_ON_EMPTY_ROW 'some').
- Refused: adding or removing a command, and an instrument whose transpose differs from the old one.
- Not shown as effects: envelope (0x85), timing, transpose and loop commands. Their bytes are kept.
- `src/engine/uade/encoders/DesireEncoder.ts` is the old codec. It is still registered, but the parser does not use it.

## thomasHermann: per-tick proof of the position walk (2026-12-23)

`src/lib/import/formats/__tests__/thomasHermannTickExactNuade.test.ts` plays all five tunes of `thm.blueangel69` and `thm.nightdawn` in the nuade player: one pass plus two positions each, 31,686 ticks, 0 wrong. The walk is in `src/lib/import/formats/thomasHermannGrid.ts`.

- A position byte wraps: a tune that starts at 0xff goes on at 0. Every voice has its own pattern table and its own list of 256 transpositions; the transposition is `playTranspose`, never in the cell.
- The first player tick runs at time 0, so the state after tick n is sampled between n and n + 1 ticks.
- A note at a period of 0x82 or less starts nothing (`thm_note_build`); nightdawn does this 7 times. The cell shows the stored note.
- nightdawn has notes without an instrument. They play the empty record 0 at volume 0, whose type maps octaves to parts of a sample. The grid shows them with instrument 0. No real instrument in the two songs has that type.
- Every row is a stored three-byte cell, so notes can be added anywhere. Refused: volume, notes outside C-0 to G#3 (also after the transposition of any position that plays the row), an instrument without a note, instruments outside the module, S without a note, voices the song switches off, and notes for instruments with several octaves in one sample.

## paulRobotham: per-tick proof of the streams (2026-12-23)

`src/lib/import/formats/__tests__/paulRobothamTickExactNuade.test.ts` plays `dawnpatrol-sad.dat` (the only song on disk) for two passes in the nuade player and compares every tick; 0 wrong (198 notes, 144 ties, 306 effect values). The walk is in `src/lib/import/formats/paulRobothamGrid.ts`.

- Tempo belongs to the song, not to a voice: the streams are walked together, tick by tick. Grid row 0 is player tick 10.
- The song starts over when voice 1 reaches its end, before voices 3 and 4 are done. Their last command (fade start, bytes 1843 and 2038) is never read, so 154 of the 156 stored commands are shown.
- One tick can hold eight commands, so the grid has eight effect columns.
- The player asks for `<song>.SSD`; the song on disk comes with `mdtest.ssd`. The importer takes the only .ssd file when none has the song's name.
- Editable in place: notes, instruments and command values. A stored tie takes a note, and a removed note becomes a tie. An instrument command serves every note behind it, so those notes change together.
- Refused: note off, notes outside C#1 to B-5, adding, changing or removing a command, a new tempo or loop count (it would move the notes), vibrato and envelope tables the module does not have, and any row without a stored note or command.

## musicMaker (musicMaker, musicMaker4V, musicMaker8V): exact and editable (2026-12-23)

Source: `third-party/nuade/players/musicmaker/` (mm_event.c, mm_file.c). Oracle: `musicMakerTickExactNuade.test.ts`, player id `musicmaker`.

- Three-byte events; one grid row is 2 ticks. A quarter-tone note byte is shown with the N effect. All 18 commands have a glyph (`MM_FX`).
- 0 wrong ticks on easystyleofmsx (3728 ticks, 1396 notes), moveback (5756, 3322), house2 (11280, 5721), roetzmegoem (9744, 4270) and best of guitars (5136, 2315). Also 0 wrong on moveback and best of guitars with every command and four timed glides written in.
- Four voices: a note of an instrument slot without a sample is a rest in the player (106 notes in moveback). The grid still shows the stored note.
- The player finds the next chunk without IFF padding, so an odd-length song is padded inside its SDAT chunk. Before this, `best of guitars.sdata` could not be opened by the player, and a typed note could make an exported file it could not open.
- A pause at the end of a pattern lengthens the countdown of the last event, but not its glide.
- A typed note splits the event that covers the row. Rows of a pause or a glide are refused. A command's parameter can change; a command cannot be added, removed or replaced, except R (loop).
- Limits: a typed note without R01 plays its sample once. An event shared by several places changes everywhere it plays, while the other cells show the old value until reload. Volume goes to the nearest of 15 levels.
- Not measured: an edit while the song plays.

## tomyTracker: per-tick proof of the stored cells (2026-12-23)

`src/lib/import/formats/__tests__/tomyTrackerTickExactNuade.test.ts`: position, row, speed, note, period, Paula period, instrument, volume, slide target and vibrato position of all four voices equal the grid on every tick. inconvenient intro.sg: 9213 ticks, 4148 notes, 0 wrong. irrepressible intro.sg: 6150 ticks, 2170 notes, 0 wrong. A copy with typed cells of every effect also has 0 wrong.

- Defect fixed: the grid showed the format's own command numbers as if they were ProTracker effects (command 3 slides up, but showed as tone portamento). Now 1 and 2 show as 3xx, 3 as 1xx, 4 as 2xx, 5 as 4xx, 6 as 6xx, 7 as Axx, 8 as 0xx, 10 as Cxx, 11 as D00, 12 as E00/E01, 13 as Fxx (S from 0x20). Command 9 does nothing in the player and shows nothing.
- The restart position is read from offset 0x1BA, and all 31 instruments are listed (was 30).
- An edit is written over the stored bytes; fields that are not changed keep them.
- Refused with a reason: volume column, second effect, note off, notes outside C-1 to B-3, instruments without a sample, other effects, and an edit after which the player would refuse the whole song (first note of a voice without an instrument, arpeggio together with a row longer than 32 ticks).
- Limit: the whole-song check sees the module as opened plus the one cell, not other edits that are not exported yet.
- Commands 2, 8 and 12 occur in neither song. The typed-cells test covers 8 and 12. The filter command is read from the original player's code; nuade does nothing with it, so its sound is not measured.

## gluemon: per-tick proof of the stored notes (2026-12-23)

`src/lib/import/formats/__tests__/glueMonTickExactNuade.test.ts`: position, pattern, row, tick, note, period, volume and drum slide equal the grid on every tick. gnu-song.glue: 5377 ticks, 1270 notes, 0 wrong. memphis.glue: 2049 ticks, 531 notes, 193 drums, 0 wrong. Edited copies of both also have 0 wrong.

- The decoder was already right. New are the refusals: a cell is one byte, so volume and effects, a voice with another voice's instrument, an instrument without a note, and notes or instruments the drum lane does not have are refused with a reason.
- Defect fixed: the export router refused every GlueMon song with notes below C-0 (85 in gnu-song.glue, 115 in memphis.glue), although the writer stores them.

## jesperOlsen: stored cells against the real player (2026-12-23)

Test: `src/lib/import/formats/__tests__/jesperOlsenTickExactNuade.test.ts`. Oracle: nuade's C ports (`jo_c.c`, `jo_a.c`), voice state after every tick. Each song is compared as written and again after every row was edited.

- LollyPop (driver L): 2548 ticks, 902 notes, 0 wrong. Two more notes sit on the end tick and are not compared.
- Guldkornsexpressen (old form, A2, `jesperOlsenOldGrid.ts`): 14 playing subsongs, 17068 ticks, 3535 notes, 0 wrong. Subsong 14 plays nothing. This song had no grid before.
- Georg Glaxo (driver G): 5904 nuade ticks, 835 notes, 0 wrong, on nuade's row clock (tempo $22 added to a byte that starts at $ff, about 7.5 ticks a row). The module's own routine takes 3 ticks a row, so row order and notes are proven here, the ticks are not.
- The voice transpose left the cell (layout `playTranspose`). A cell the format cannot hold is refused with a reason; before, a removed note was dropped silently.
- An edit of a stored row shows at every place that plays it (layout hook `sharedCells`).
- Not covered: A1 and Format 1 (no song in the project), a tempo command inside a track, repeat count edits (refused, they would move rows), commands the songs do not store. A voice transpose edit changes the played pitch shown only after a reload.

## quartetSt (.4v, qts): stored records against the real player (2026-12-23)

Test: `src/lib/import/formats/__tests__/quartetStTickExactUade.test.ts`. nuade has no Quartet ST player, so the oracle is the Wanted Team replayer run by UADE, its Paula writes read on every tick. Compared: the period of all four voices on every tick and the sample length at the start of every sound. The expected values come from the grid cells alone. Each song is compared as written and again after every stored record the compared rows read was edited.

| Song (under `public/data/songs/quartet-st`) | Ticks | Starts and rests | Wrong |
|---|---|---|---|
| demo5.4v | 5120 | 330 | 0 |
| MIG.4v | 6000 | 268 | 0 |
| tfc-tune1.4v | 6000 | 446 | 0 |
| Spaz, Zonk.4v (50 Hz) | 6000 | 1903 | 0 |
| Spaz, What a bummer.4v (46 Hz) | 6000 | 2040 | 0 |
| Wrath of the demon, tune 1.4v | 5888 | 62 | 0 |
| Mr. Saigon, 06 Perfection.4v | 6000 | 310 | 0 |
| Echo, Triumphant.4v | 6000 | 323 | 0 |
| Budgie, Newone.4v | 6000 | 209 | 0 |
| Simon, tune 1.4v | 6000 | 517 | 0 |

The first three run in the test. The other seven ran once through the environment variable `QST_EXTRA`. The compare stops at 6000 ticks.

- One stored 12-byte record is one cell on the row where it starts. P is a note, S is a note reached by a slide (effects I and J: high and low byte of the signed slide speed), R is a note off. Rests and slide speeds were not in the grid before.
- An edit is written inside the record, so the timing never moves. A cleared note becomes a rest and shows as note off after a reload.
- The instrument belongs to the sample select record (V) in force. An instrument change changes every note under that record, and the grid shows it at all of them.
- Refused with a reason: a row where the voice holds, volume, other effects, a note without a pitch in the player, an instrument the sample set does not have, a slide on a rest. Note lengths are not editable.
- Loop stack: 'F' does not reset it, as in the player.
- Defect in the replayer, not fixed: `SetPer`, added in the Wanted Team version, overwrites D0 before lbC00DB44 compares it with the target frequency. A slide down therefore jumps to its target on the first tick, and a slide up runs past it until the next record. The 563 songs hold 21,169 slide records; how many sound wrong was not counted. The test models the replayer as it is. The fix belongs in `Quartet ST_v1.asm` (keep D0 in SetPer), then a rebuilt player binary.
- Limits: 2 songs (`Quartet Demo Tunes 06.4v`, `dem06.4v`) have a second record inside one row, which has no cell. Songs whose outer loop runs 99 times, or never closes, fill up to 200,000 rows (82 songs pass 200 patterns); that was so before.

## adplug / Creative Music File (CMF): choice (2026-12-23, edits21)

- Count: the registry's own `detectFormat` over the 46,992 files in `public/data/songs` sends 3425 songs to the key `adplug`
  (3421 of them in `ad-lib`). Every other key still in RECONSTRUCTED_GRIDS has far fewer (uade_cust 63, uade_synmod 16,
  midiLoriciel 14, the rest 7 or less; amiga_formats_catchall shows 354 by name only, mostly sndh and richard-joseph).
- `adplug` is about 60 file types. The largest one that stores notes is CMF: 469 files `.cmf`, of which 459 start with
  `CTMF` (453 version 1.1, 6 version 1.0). The other 10 start with `A.H.` and are another format.
- Player source: `wasm/chip-players/adplug-wasm/adplug-adplug-2.4/src/cmf.cpp`. It is also the player that runs in the app
  (`public/adplug/AdPlugPlayer.wasm`), so `adplug_tick_writes` gives its OPL writes per tick without a build.
- The key itself stays RECONSTRUCTED: one proven file type does not prove the other 60.

### CMF: result (2026-12-23, edits21)

- Decoder `cmfStream.ts` + `cmfGrid.ts`: one row is one player update, 64 rows per pattern, one column per OPL voice (9 melodic,
  or 6 plus the drums in percussion mode). The cell holds the note of the file; velocity, pitch bend and tuning are effects.
- Per-update match with the AdPlug WASM, as loaded, all 459 songs: 0 differences in 379,219 melodic notes and 102,359 drum hits.
- The same after one edit of each kind (1787 edits: note 459, clear 459, instrument 441, velocity 261, pitch 167): 0 differences.
  In 5 of them (4 pitch edits, 1 instrument edit) the re-loaded grid shows a note start elsewhere than the edited grid did;
  the sound still equals the re-loaded grid.
- Corpus runs used scratch scripts on the decoder. `cmfTickExactAdplug.test.ts` repeats them on 8 songs through the importer,
  the exporter and the session restore.
- Not stored by the format, so refused with the reason: a note in an empty cell, a moved note end, a volume column, an
  instrument number the file does not have.
- Limits: 320 notes in 19 songs start and end inside one update, so the grid cannot show them. The last update of a song wraps to
  its start and is not compared. An edit is heard on the next play, not while playing.

## adplug / LucasArts AdLib (.laa): done (2026-12-23, edits22)

- 284 songs: 257 of the newer type ('ADL', then a one-track MIDI file) and 27 of the older one (file size, 'AD', eight sounds).
  Player source: `adplug-adplug-2.4/src/mid.cpp`, the one that runs in the app.
- Grid: one row per player update, one column per OPL voice. The player hands out voices by age, and also a note off sent as
  velocity 0 ages them and can cut the oldest voice. Stored note 25 is the lowest the chip plays; a stored note sounds an octave
  below its MIDI number, so the grid shows stored - 12, checked against the frequency registers.
- Instruments are the distinct sounds the stream loads, nameless. An instrument edit copies the bytes of another sound of the same
  kind (message, record or program change) and reaches every note of that sound.
- Not stored, so refused with the reason: a note in an empty cell, a moved note end, a volume column, a General MIDI program where
  the song stores a sound of its own and the other way round.
- Limits: 175 notes start and are replaced on one voice within one update and have no cell. The last update is not compared. Pitch
  bend and controllers other than volume are in the files, but the player ignores them, so the grid does not show them. After an
  edit later notes can move to another voice. An edit is heard on the next play.

## adplug / HSC-Tracker (.hsc): done (2026-12-23, edits23)

- 236 songs. Player source: `adplug-adplug-2.4/src/hsc.cpp`, the one that runs in the app. The larger folders were not chosen: `.raw`
  (316) is a register dump without notes, `.a2m` (277) is packed in several versions, `.rol` (247) needs an external sound bank.
- Grid (`hscGrid.ts`): one grid pattern is one stored pattern, 64 rows by 9 voices, and the song positions are the stored order up to
  its first end or jump. Note byte 1 is C-0. Bytes 97 to 127 are a pause; the stored byte is kept until the note changes. A byte with
  bit 7 set selects the instrument of the voice. The effect byte is shown whole, also when the player ignores it.
- Per-update match of every OPL register write with the AdPlug WASM, as loaded: 236 of 236 songs. The same after one edit of each
  kind, through the exporter and a reload: note, note off, clear, new note, effect and new instrument row in 236 songs, changed
  instrument in the 102 songs that have an instrument row to change. A changed order and an added pattern are checked on one song.
- Unedited songs save byte-identical, all 236. A restored session shows the same grid.
- Not stored, so refused with the reason: a volume column, a second effect, an instrument on a row that holds a note or an effect,
  a note below C-0, more than 50 patterns or order positions.
- Two defects of the player were fixed in `hsc.cpp`, and the WASM was rebuilt. (1) The loader read half of the 50 patterns, so
  patterns 25 to 49 played uninitialised memory; `Beat/2.hsc` starts in pattern 49 and `Hannes Seifert/Out$pace/niterise.hsc` also
  uses them. (2) The frequency of a voice was not cleared before its first note, so a pause ahead of it wrote leftover memory (28 songs,
  key off, not heard). `public/dos/adlplay.exe` has the same player and was not rebuilt.
- Limits: an instrument parameter edit is not written to the file. A typed note sounds with the running instrument of its voice.
  An edit is heard on the next play.
