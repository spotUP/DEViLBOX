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

## Not started

coreDesign (order-slot table not applied), pierreAdane, synthPack, seanConran, maniacsOfNoise and medley (unrecognised files keep a stub), paulSummers, markCooksey (placeholder for other variants), seanConnolly (v3 placeholder), markII, mikeDavies, scumm, tme, ashleyHogg (new family unconfirmed), krisHatlelid (voices not on one time axis), quartet (its tests not examined). Their labels are unchanged.

Many of these have one song on disk, so a proof on several songs needs more files first.
