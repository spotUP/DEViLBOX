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

Live edit (liveEditHeard.test.ts): an edited note is heard for paulShields, infogrames, coreDesign, pierreAdane, synthPack and seanConran. A note on an empty row does not come back after export and reload for these six (`ADD_ON_EMPTY_ROW` 'fail', item EMPTY-ROW-NOTE-LOST). maniacsOfNoise passes both.

synthPack refuses, with a notice, to clear an event or to place one on an empty row: its note list has no room for either (synthPackEditRefusal.test.ts). `clearCell` in the tracker store did not ask the format for a refusal before 2026-12-22; it now does, for every format that has such a rule.

## Not started

medley (unrecognised files keep a stub), paulSummers, markCooksey (placeholder for other variants), seanConnolly (v3 placeholder), markII, mikeDavies, scumm, tme, ashleyHogg (new family unconfirmed), krisHatlelid (voices not on one time axis), quartet (its tests not examined). Their labels are unchanged.

Many of these have one song on disk, so a proof on several songs needs more files first.
