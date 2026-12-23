---
date: 2026-12-23
topic: Every song reported from the jukebox with wrong patterns, sync or an empty grid, and its state today
tags: [jukebox, grids, sync, importers, nuade, uade]
status: fixes written, test run queued
---

# Jukebox reports: state on 2026-12-23

All songs are below `/Users/spot/Code/DEViLBOX/public/data/songs/`. "Proof" names the test that compares the grid with the format's
own player. "Probe" is a one-time UADE comparison of 2026-12-23, not a permanent test. Reports come from
`jukebox-report-triage-2026-12-19.md`.

## Fixed in the code today, tests pending

Written on 2026-12-23. Test results: see the ledger row JUKEBOX-HARD-WRONG-PATTERNS-SYNC (run by jukesync).

**Jeroen Tel, `jeroen-tel/insects_in_space.jt` (wrong patterns).** The importer did not decode an entry byte for byte as the
player's `read_note` does. A pause that ends a track was dropped, the target of a slide was taken for the note and the real note
for the next entry, the arpeggio number was shown as a volume, and stored note 0 was left out. With the player's rules all four
voices of a song are equally long (2604 rows in insects_in_space, 1536 in stormlord title); before, they were not. The cell now
holds the stored note, the track list's transpose is `playTranspose`, and the song goes back to its real restart row
(stormlord title restarted at 0 in the grid). Test: `jeroenTelTickExactNuade.test.ts`.

**MCMD, `mcmd/- unknown/endless piracy crack intro.mcmd` (wrong patterns).** The note and instrument transposes of a track row
were not shown to the rest of the app, and the grid went back to position 0 and not to the song's loop row. After the last track row the player does not play the loop row
either: it takes one track entry from its own code (`mcmd.c` `k_song_end_row`: pattern 2F, transposes 8 and 41), which ends at the
first end mark (1, 23 or 24 rows in the local songs), and goes on at the row after the loop row. That entry is now the last
grid position, "Song end". Not covered: a track row pattern that ends early at an end mark is still shown at full length; no local song has one. Test:
`mcmdTickExactNuade.test.ts`.

**Playhead ahead of the sound, shared by eight formats.** A player that runs some ticks before it reads its first row has that
number in `uadePlayerFirstTick`. The UADE follow used it; the follow of the nuade engine did not, so the playhead ran ahead of the
sound on every row (Jeroen Tel: by one whole row). `songTickGrid` now passes it on. Formats: Jeroen Tel, Major Tom, Steve Barrett,
Paul Robotham, Desire, Thomas Hermann, Fred Gray. FCBSI (newtek.bsi) reads its first row on tick 0 (`fcbsi_start`), so nothing changes there. Test: `leadInTicksFollow.test.ts`.

## Fixed or proven after the report

| Report | Fault | Song | Reported | Proof | Commit (newest) |
|---|---|---|---|---|---|
| infogrames | wrong | infogrames/advantage tennis-intro.dum | 2026-12-18 | infogramesTickExactNuade | acac518c01 (2026-12-21) |
| mugician | wrong | digital-mugician-2/cockwise.mug | 2026-10-06 | digitalMugicianWasmGridMatchesPlayer | 113d39f293 (2026-11-25) |
| maniacs of noise | wrong | maniacs-of-noise/gyroscope.mon | 2026-12-18 | maniacsOfNoiseTickExactNuade | 4d2a837b38 (2026-12-22) |
| mark cooksey | wrong | mark-cooksey/grand_national-title.mc | 2026-12-18 | markCookseyTickExactNuade | 85b03cce98 (2026-12-22) |
| mark ii | wrong | mark-ii/astarrsonix.mk2 | 2026-12-18 | markIITickExactNuade | b200fb4e9b (2026-12-22) |
| medley | wrong | medley/combat.mso | 2026-12-18 | medleyTickExactNuade | aac337070f (2026-12-22) |
| kris hatlelid | wrong | kris-hatlelid/fiendish freddys - songs.kh | 2026-12-18 | krisHatlelidTickExactNuade | b200fb4e9b (2026-12-22) |
| paul shields | wrong | paul-shields/airball-gameover.ps | 2026-12-18 | paulShieldsTickExactNuade | a9f6f79f9f, be245e5621 (2026-12-21) |
| maximum effect | empty | maximum-effect/MAX.DinosaurDetective complete | 2026-12-18 | maximumEffectTickExactNuade, 162 notes | ce96be0320 (2026-12-19) |
| music maker | sync | music-maker-4v/easystyleofmsx.mm4 | 2026-12-18 | musicMakerTickExactNuade | 3ef8f58d2f, d2f25ffc78 (2026-12-23) |
| future composer bsi | empty | future-composer-bsi/newtek.bsi | 2026-10-08 | filled from the player's walk | fcf97d52d9 (2026-12-12) |
| paul robotham | empty | paul-robotham/dawnpatrol-sad.dat | 2026-10-06 | paulRobothamTickExactNuade | ac79a5ece8 (2026-12-23) |
| pmd | empty | pmd/ah01.m | 2026-12-18 | pmdTickExact, 0 wrong of 8180 ticks | df3ac403f3 (2026-12-23) |
| sidmon 2 | sync | sidmon-2/bruno_time.sid2 | 2026-10-06 | sidMon2GridShowsTypedNote, nativeReplayerPlayheadFollowsGridRow | a11f0c675f (2026-12-03) |
| sawteeth | wrong, missing | sawteeth/okolaNUKE.st | 2026-10-06 | sawteethGridTiming, sawteethGridShowsTypedNote, sawteethChannelLoops | 203028046a (2026-12-02) |
| sid factory 2 | sync | sid-factory-2/Driver 11 Test - Filter.sf2 | 2026-10-08 | sf2CcGridProjection | f8d57312dd, 3ebf82d392 (2026-12-13) |
| klystrack | wrong, sync | klystrack/Ocean Loader III.kt | 2026-10-06 | klystrackGridProjection, klystrackReportsOnePosition, klystrackFollowsTheEngine | 7ac1d52fe4, 5588cc26d2, 9c7a6e880e (2026-12-14) |
| suntronic (4 reports) | wrong | suntronic/Lightforce, suntronic/Bass-test.src | 2026-10-08 | sunTronicTickExactUade; probe 192 of 192 notes of Bass-test | 25b31a2150 (2026-12-23) |

## Proof older than the report: still open

The owner reported these songs after the test below already passed, so the test does not explain the report. The parser's grid
matches the player; what is left is the running app (the engine that plays by default, its playhead, or the picture), which
these tests do not cover.

| Report | Fault | Song | Reported | Proof | Commit (newest) |
|---|---|---|---|---|---|
| music assembler | wrong, sync | music-assembler/baseheads.ma | 2026-12-18 | musicAssemblerWalkMatchesPlayer, musicAssemblerPlayheadFollowsGrid | 190e554a0d (2026-10-07) |
| ben daglish | wrong, empty | ben-daglish/mickey_mouse.bd | 2026-12-18 | benDaglishGridMatchesPlayer | b314392db6 (2026-10-07) |
| ben daglish sid | sync | ben-daglish-sid/terramex.bds | 2026-12-18 | benDaglishSIDGridMatchesUade | 4ee747ba0a (2026-12-10) |
| hippel st | sync | hippel-st/astaroth.sog | 2026-12-18 | jochenHippelSTGridMatchesPlayer | 9efb0cb7a9 (2026-10-06) |
| images music system | sync | images-music-system/chip5.ims | 2026-12-18 | uadePlayerTickGridFollows | 8efeb2dac0 (2026-12-10) |
| multimedia sound | wrong | multimedia-sound/bottle popper.mms | 2026-12-18 | uadePlayerTickGridFollows; probe 602 of 606 notes | 8efeb2dac0 (2026-12-10) |
| instereo | wrong | instereo!/fantasi8.is | 2026-12-18 | instereoPlayheadFollowsGrid | 0b24f18788 (2026-10-07) |
| musicline | sync | musicline-editor/drax.ml, musicline-editor/harmonic disorder.ml | 2026-12-18 | probe: 118 of 118 note starts of drax on their row | 402dc1cce8, faa19dfb43, f5df167eb7 (2026-12-17) |
| berotracker | sync | berotracker/wonderful-dream-landscapes.brt | 2026-12-18 | beRoTrackerGridMatchesPlayer | 5c38bd0423 (2026-11-25) |

Loaded with notes when tested on 2026-12-19: Mondschein.eup, jug-hiscore.ps, evilevilsong.fur, andes.ixs, pas 2 jade.symmod.

## Changed since the report, but no per-tick proof

These may be right. Nothing measured says so, so they stay open.

| Report | Fault | Song | What is missing |
|---|---|---|---|
| mdx | wrong | mdx/1943kaia.mdx | follows MDXmini since 3e35698fbe, 47b22f8afb; no per-tick test of the grid |
| kdm | wrong | ken-silverman-kdm/flysong.kdm | kdm.test.ts has no player comparison |
| oktalyzer | wrong, sync | oktalyzer/45.okta | UADE does not play it here; compare with the nuade player |
| octamed mmd0 | sync | octamed-mmd0/med.sadman | notes proven (medMmd0OctavePaula); sync unmeasured, UADE does not play it |
| protracker iff | sync | protracker-iff/rew_vibr.ptm | 06fac99adf changed note names; sync unmeasured |
| S3M AdLib | wrong | ad-lib/Screamtracker 3 AdLib/Barbatruc/authentic adlib attempt.s3m | no test names it |
| furnace | wrong, wrong, sync | furnace/opl/Air_Combat_Over_the_Vast_Mountain.fur, furnace/pc98/Blue_Nebula.fur, furnace/wonderswan/Bullet_Hell.fur | b6da4dcbd7 touched the format; these songs are unmeasured |
| midi | sync | midi/303-pattern_3.mid | unmeasured |

## Not a fault, or not measurable

- organya/cave_story_-_42_-_xxxx.org: truly empty, 16 tracks with 0 events.
- kss (gradius 2.kss): a Z80 program with no pattern data. No grid by design.
- Not on this disk: electricity.rk (the format is decoded since fd1e35e250, f590a64c14, 3d9e7af0fa), civilization - alexander.mmd0,
  Fantasy Zone - Prome.OPI, chipzik.psy, church organ.dss, mfp.crystaldragon ingame, Final Fantasy - Opening.pmd.
