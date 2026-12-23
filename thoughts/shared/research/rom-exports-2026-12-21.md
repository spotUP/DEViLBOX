---
date: 2026-12-21
topic: ROM and native program exports, state per format family
tags: [export, rom, native-player, nes, gaps]
status: in-progress
supersedes: thoughts/shared/research/2026-12-12-rom-export-gaps.md (its "no route" list is out of date)
---

# ROM exports: what plays on the real machine today

Song counts: first number from `public/data/songs/files.json`, second from the files on disk in the same
folder. The second number includes sample and companion files, so it is larger for multi-file formats.
Check results are the stored files in `test-data/`, dated 4 to 17 December (disks: November).
They were tallied for this table, not run again on today's code.

## Routes that exist

| Family | Songs | Target, driver | Gate in the code | Stored check | Open |
|---|---|---|---|---|---|
| Furnace NES | 22 | .nes, FamiStudio | `nesRomExportAvailable`: any NES chip; the export needs a 2A03 | 25 of 25 | PCM-mode DPCM as 1-bit (12 songs), MMC5 PCM dropped, some expansion chips dropped |
| Furnace NES | 22 | .nsfe | same gate | none on the real driver | register capture until 2026-12-21, see "NSFe" |
| Furnace Genesis, SMS+FM | 29 | Mega Drive, MDSDRV | `mdsSystemsSupported` | 29 of 29 | hard reset, total-level clamp, macro release point |
| Furnace Neo Geo | arcade folder | Neo Geo, nullsound | chip id | 8 of 8 | - |
| Furnace Game Boy | 13 | .gb, hUGEDriver | chip ids include GB | 13 of 13 | second effect in a cell (8 songs), volume column beside an effect, E5, FF |
| Furnace SN76489 | 11 | SMS and Game Gear, Banjo | SN76489 only | 8 of 8 | E5, F1/F2, 0A, 0C, FF |
| Furnace PC Engine | 10 | HuSIC | HuC6280 only | 11 of 11 | wave synth not baked (4 songs), notes outside range (3), release (1) |
| Furnace SNES | 25 | SNES | chip id | 25 of 25 | vibrato depth, short slides dropped |
| Furnace C64 | 8 | .prg | exactly one 6581 or 8580 | 5 of 5 | - |
| Furnace AY | 10 | ZX tape through PT3, arcade AY | at least one AY instrument | with PT3 | see PT3 |
| PT3 | 5 | ZX tape, Vectrex | `isPt3`, no TurboSound, 16 KB | ZX 7 of 10, Vectrex 9 of 10 | see "Defects" |
| GoatTracker Ultra | 36 | C64 .prg | goattracker mode and one SID | ledger 346, 986 | - |
| SID files | 12 | C64 .prg with the file's own player | ledger 997 | 12 of 12 | - |
| SNDH | 215 | Atari ST | format data | 221 pass, 1 not applicable | - |
| AdLib .rad | 127 | DOS .com, MSX cartridge | `radFileData` | MSX 126, 1 too large | - |
| AdLib .a2m | 277 | DOS .exe | `isA2mTune`, 256 KB | not looked up | - |
| AdLib .hsc, .lds, .d00 | 236, 184, 141 | DOS .exe, AdPlug replayers in `public/dos/adlplay.exe` | `adlTuneExt`, file data present | 36 of 36 (12 per format, 3000 ticks) | D00 plays the first subsong only and is refused below 18.2 Hz; grid edits are not included (the dialog says so); .ld0 has no test song; not run on a DOS machine or in DOSBox |
| AdLib .cmf, .laa | 469, 284 | DOS .exe, same `adlplay.exe` | `adlTuneExt`, file data present | 40 of 40 (22 CMF, 18 LAA; 2000 to 4000 ticks) | songs with no tick rate are refused; grid edits are not included (the dialog says so); not run on a DOS machine or in DOSBox |
| AdLib .edl, .rol | 92 of 179, 247 | DOS .exe, `public/dos/adlplay2.exe` (bbmp's EdLib converter + AdPlug's D00 player; AdPlug's ROL player), a second program because one 64 KB code segment does not hold all players | `adlTuneExt`, file data present | 26 of 26 (14 EDL, 12 ROL; 4000 ticks), three of them also over 15,000 ticks; the restart at the end of a ROL song is covered by "misc - drumtest.rol" | the other 87 .edl files are not packed by EdLib and are refused (the app's player does not load them either); ROL instruments come from `public/dos/standard.bnk`, packed with the song; grid edits are not included (the dialog says so); not run on a DOS machine or in DOSBox |
| NSF, NSFe | 15,188 + 3,637, 331 | .nes cartridge (mapper 5), the file's own driver | `buildNsfCartridge` refuses by rule | 40 songs: 32 pass, 7 refused, 1 fails | see "NSF cartridge" |
| Amiga formats | 109 templates | bootable disk with the original player | `adfAvailableForLiveSong`: native export and a template in `public/amiga-adf/manifest.json` | 129 of 147 | 18 failed rows, most on scratch copies |

## Old gaps, closed or open

| Old gap | Songs (index / disk) | State | Reason |
|---|---|---|---|
| goat-tracker-ultra | 36 / 37 | closed | 4c6063088b |
| sid | 12 / 12 | closed | 02e36b8c4e |
| pt3 | 5 / 5 | closed, with defects | ZX and Vectrex routes |
| sndh | 215 / 222 | closed | Atari ST check |
| iff-smus, sonix | 731, 203 | done, 1 .smus song refused, see "rom13" | SonixMusicDriver disk for the Amiga 500, a larger one for the Amiga 1200 |
| suntronic | 193 / 410 | template exists | SUN-Tronic disk; same caveat |
| dave-lowe, sound-images, special-fx, quartet-psg, aprosys | 45, 33, 31, 4, 28 | template exists | same caveat |
| ad-lib | 3,488 / 3,517 | open for about 1,430 | .rad, .a2m, .hsc, .lds, .d00, .cmf, .laa, .edl and .rol have a route. Next by count: amd 143, sci 104, sa2 75. raw 316 are register recordings: excluded. imf (201 songs) has a route since rom15, by owner decision |
| richard-joseph, tsm, dave-lowe-new, scott-johnston | 76, 63, 41, 32 | templates built (rom5), see "rom12" for tsm and scott-johnston | Text from before rom5: no template was built yet. A 68k player exists for each in third-party/uade*/players (RichardJoseph, TSMPlayer, DaveLoweNew, ScottJohnston); build with third-party/amiga-adf/build_adf.py. The DaveLowe template takes `dl` songs only, not `.dln`. richard-joseph (.sng + .ins) and scott-johnston (.sjs + .smp) need the companion slot. scott-johnston .sid export refuses all 62 |
| quartet-st | 538 / 863 | closed | quartetPrg.ts; `test-data/atari-st-quartet-prg-check.json`: 557 songs, all pass |
| special-fx-st | 36 / 37 | done for the YM part, see "rom12" | all 36 .doda files export; sampled drums are not in the rips |
| nsf, nsfe, nintendo-sound-format as cartridge | 15,188, 331, 3,637 | closed, with refusals | 898858f89e, see "NSF cartridge" |
| vgm, s98, gym, gbs, hes, spc, kss, ym | - | not possible | rips and register logs: no song data for a driver |
| Furnace: ESFM, Virtual Boy, OPL, MSX, OPZ, X16, AY8930, 2600, WonderSwan, Lynx, OPM, X68000, PC-98, VIC-20, YMZ280B | 39, 33, 20, 12, 12, 10, 8, 6, 6, 5, 5, 5, 4, 2, 2 | open | each needs a new target: owner decision |

## Defects in routes that exist

1. **NSFe was a register capture.** `recordNsfe` played the song live and stored the sound chip writes.
   The owner's rule: a native export is song data played by a real driver. See below.
2. ZX PT3: 3 of 10 stored checks fail: Drifting in Colour, Vectrex_Torture, remark_music. Vibrato phase drifts in 6 songs.
3. Vectrex: Second_Addition is 23,850 bytes, the bank holds 16,384.


## NSF cartridge: what is refused and why

`tools/nsf-cart-check.ts` runs the cartridge in Mesen2 and compares its sound writes with the file's own
player for up to 1500 ticks. It compares the start song only. Rows: `test-data/nsf-cart-check.json` (git-ignored).

- Refused: the driver switches memory banks while it plays; it uses the MMC5 memory registers; its PLAY does
  not return (Ishin No Arashi waits in a loop on `$4015`); the start song depends on memory that is not in the
  file (ryu and yuka: a pitch index past the table gives the pointer `$FF32`, outside the file).
- When only other songs depend on such memory, the export is made and names them in a warning
  (Rainbow Islands PAL SFX: 9 of 29 songs).
- One failure is open: `BotB 339 ui - cream with the cream.nsf`, 2 differing writes of 27,494. The driver writes
  back the `$4015` status it read, and a DPCM sample ends 224 CPU cycles apart (tick 873: `0b` against `1b`).
  Whether it can be heard was not tested.

## NSFe: song data instead of a register capture

- Cause: `recordNsfe` stored the register writes of live playback. It is removed. `buildNsfe` in `src/lib/export/nes/nsfe.ts` now wraps the PRG data of the FamiStudio ROM and points at two new entry points in `public/nes/famistudio/player.s`, `fs_nsfinit` and `fs_nsfplay`. All player images are rebuilt.
- Behaviour changes: one song per file ("all subsongs" is gone), no region choice (PAL follows the song), FDS songs refused, songs without a 2A03 refused as for the ROM.
- Reference used: Furnace.app is not installed on this Mac, so the direct Furnace comparison could not run. The check compares per-tick APU and expansion writes in Mesen2 against a ROM built from the previously committed player images, which had passed against Furnace.
- Closed (was open): the file had no `time` chunk. Mesen2 restarts Famitune1 after 7,207 ticks (120 s); with a 3,600 s `time` chunk in the check copy it plays through. Players with a default length will cut long songs. Writing the chunk needs a decision on the length of a looping song. DONE later on 2026-12-21: the owner chose two passes, and the writer now states that length in a `time` chunk. The finished export itself was not played in Mesen2 (only the check copy above was).
- Open: Mesen2 restarts Future_Re-ference at tick 10,213 of 10,688 even with that chunk. The writes there are the host's own reset ($4000-$4015 zeroed, then INIT). Silence detection near the end of the song is the likely cause, but this was not measured.
- Unproven: the N163 and FME-7 bank callbacks now also write `$5FFA-$5FFD`. That this is harmless on real mapper 19 and 69 boards is reasoning, not a measurement. No N163, MMC5, VRC7, 5B or PAL song was run as NSFe.
- Probably without a caller now, not checked twice, left in place: `orderPassLength.ts`, `withClockSel`, `NES_REGION_LABELS`, `NesRegionChoice`, `nesTempoWarning`.

Per-tick writes, NSFe (check copy with the `time` chunk) against the committed-image ROM; the rebuilt ROM differs in 0 ticks for all three:

| Song | Player | Ticks compared | Differing |
|---|---|---|---|
| Famitune1 | vrc6, flat 32 KB | 13,894 | 0 |
| Rise_against_the_ashes_to_the_new_dawn | vrc6w, banked | 28,383 | 0 |
| Future_Re-ference | fme7, banked, DPCM banks | 10,678 | 470, first at 10,213 (the host restart above) |

In Future_Re-ference each 8 KB DPCM bank n was mapped to 4 KB pages 2n and 2n+1.

## 2026-12-22, agent rom5 (updates rows PT3, Amiga formats, tsm / dave-lowe-new / scott-johnston / richard-joseph above)

Amiga disks: 112 templates, all rebuilt after the linker order fix in build_adf.py; staleness check OK. New: DaveLoweNew, RichardJoseph_Player, SunTronic-V1.3; SoundPlayer (scott-johnston) rebuilt.

`tools/adf-boot-check.py --paula-ref` compares every pointer, length, period and volume write of the disk with UADE (log from `tools/uade-audit/paula-log.ts`), first 18 s, 12 ms tolerance. DMACON is not compared. One song per disk:

| Disk | Writes | Differ |
|---|---|---|
| DaveLoweNew | 4,660 | 0 |
| SoundPlayer | 8,616 | 0 |
| RichardJoseph_Player | 7,380 | 0 |
| SunTronic-V1.3 | 11,476 | 0 |
| DaveLowe | 1,430 | 0 |
| Maximum_Effect | 3,320 | 0 |
| SIDMon1.0 (A1200) | 6,185 | 0 |
| Oktalyzer | 10,588 | 324 to 395 between runs |

- Oktalyzer: the length register of the two mixed channels (2 and 3) differs by one word. The template published before gives 324 too, so the rebuild is not the cause. Cause: see agent rom6 below.
- The other 104 rebuilt templates were not booted after the rebuild.
- The old envelope check failed DaveLoweNew because Paula holds the last sample value after a DMA stop and UADE returns to 0. The song itself was right.
- Too large for the disk slots: 4 dave-lowe-new songs (over 229,376 bytes), 5 richard-joseph .ins files, tsm instrument sets over 180,224 bytes.

ZX PT3: in remark_music a release tail with a pitch macro lost its free sample slot. 5 cut tails before, 0 after; Vectrex_Torture, Drifting in Colour, AyMate and demoscenetypebeat keep the same size and losses. Drifting in Colour and Vectrex_Torture are at the PT3 limits (31 samples, 15 ornaments, 16 KB). The vibrato drift is the 64-frame sample limit. tools/zx-pt3-check.ts was not run: it needs Furnace.app, which is not installed.

AdLib CMF, LAA, EDL, ROL: committed earlier (fbc6e7cf5b, d3a2522f4a).

## 2026-12-22, agent rom6

Oktalyzer, cause of the differing length word: not a defect of the disk. The player writes the length of a mixed channel as a table value for the note, plus one word when INTREQR shows that Paula already fetched the previous buffer (player hunk 0 +$ED8, +$F06, sum at +$C54). It is a control loop that keeps the buffers in step with the 50 Hz timer, so which ticks get the extra word depends on the start phase. Measured: 1746 disk lengths and 2392 UADE lengths are all table value or table value + 1; the running sums never part by more than 2 words. No player or disk code changed. `tools/adf-boot-check.py` now allows for this disk only: one word per length, 3 words in the running sum. With that rule 0 of 10,588 writes differ; pointers, periods, volumes and all times are still compared exactly.

The check also timed its window by the wall clock, so on a busy Mac the disk log ended early (955 false differences in one run). It now waits on emulated time.

`tools/adf-boot-check.py --sweep N` checks the next N manifest disks against UADE and stores each verdict, tied to the disk's sha256.

## 2026-12-22, agent rom7 (no emulator started)

**Oktalyzer, cause confirmed from the disk's own log.** The disk log holds Paula's interrupt times for channel 3. For each of its 874 mixed buffers, "was the channel 3 interrupt pending when the player read INTREQR (150 colour clocks after its period write)" predicts the length: pending gives table value + 1 (357 of 359), not pending gives the table value (515 of 515). The other 2 fall on the edge of the read. The log has no interrupt times for channel 2; its lengths are also only table value or table value + 1. So the player asks the hardware each tick, and UADE and a real Paula answer at slightly different times. The original player does this; there is nothing to fix in the disk or player. The fault was in the check, which compared these lengths exactly.

**Disks that still need a boot check** (112 templates; 27 pass on their current image, 5 fail, 4 passed without a stored checksum, 76 not compared):

- Not compared since the rebuild (76): Fred, FutureComposer1.3, FutureComposer1.4, FuturePlayer, GMC, GlueMon, HowieDavies, ImagesMusicSystem, InStereo, InStereo2.0, Infogrames, JamCracker, JankoMrsicFlogel, JasonBrooke, JasonPage, JeroenTel, JesperOlsen, JochenHippel-7V, JochenHippel-CoSo, Jochen_Hippel_ST, KrisHatlelid, LegglessMusicEditor, MCMD, MED, MED-A1200, MMDC, MajorTom, ManiacsOfNoise, MarkII, Mark_Cooksey, MartinWalker, Medley, MikeDavies, Mugician, MultiMedia_Sound, MusicAssembler, PTK-Prowiz, PaulRobotham, PaulShields, PaulSummers, PeterVerswyvelen, PierreAdane, PreTracker, ProfessionalSoundArtists, Protracker4, PumaTracker, QuadraComposer, Quartet_PSG, RiffRaff, RobHubbard_ST, SCUMM, SIDMon2.0, SUN-Tronic, SeanConnolly, SonicArranger, SonixMusicDriver, Sound-FX, SoundControl, SoundFactory, SoundImages, SoundMaster, SoundMon2.0, SoundProgrammingLanguage, Special-FX, SpeedySystem, SteveBarrett, SynTracker, SynthPack, TCB_Tracker, TFMX-Pro, TheMusicalEnlightenment, TimFollin, TomyTracker, Tronic, VoodooSupremeSynthesizer, WallyBeben. JesperOlsen and PierreAdane failed the old check too.
- Passed over 18 s, but the row has no sha256, so `--sweep` takes them again: Maximum_Effect, RichardJoseph_Player, SoundPlayer, SunTronic-V1.3.
- Failed on the current image: BenDaglish, BenDaglish-SID, Desire, DynamicSynthesizer, ForgottenWorlds_Game.

Command, next 10 disks, one emulator at a time, each verdict stored as it comes in `test-data/adf-boot-check.json`; repeat until it prints "0 disks left":

    nice -n 19 /usr/bin/python3 tools/adf-boot-check.py --sweep 10 --purpose "devilbox: rom boot"

One disk again: add `--only <name>` with `--sweep 1`. Plain `python3` can lack numpy in a non-login shell; `/usr/bin/python3` has it. `--sweep` skips recorded failures unless `--failed` is given.

What is known about the five failures:

| Disk | Result, 12 s | Known |
|---|---|---|
| DynamicSynthesizer | silent, 5,463 of 5,469 differ | The song needs `smp.ptc`. The published disk neither contains it nor has a companion slot, so every exported dns song lacks its samples. A trial build with the file inside was made but not booted. Fix to try: rebuild with `--companion-slot-bytes` |
| Desire | silent, 4,624 of 4,640 differ | cause not traced |
| BenDaglish | sounds, 2,516 of 5,252 differ | first: AUD0VOL at 0.190 s, UADE 0, disk 63 |
| BenDaglish-SID | sounds, 1,235 of 3,899 differ | first: same value, 19 ms early (about one tick) |
| ForgottenWorlds_Game | sounds, 34 of 68 differ | first: AUD0LEN, UADE 1, disk 2655 |

**ZX PT3.** The exporter now cuts a PT3 row where EC, ED, FC or E7 acts inside a Furnace row, and splits slides over 4 semitones a row into several glissandos. If the module then does not fit, it falls back to fewer cuts. Agent rom6 ran `tools/zx-pt3-check.ts` (MAME against the headless Furnace build in third-party). Correction: only the remark_music row carries the input hash of the current pt3Song.ts. The other 9 rows come from an earlier state of the exporter or check, so their verdicts must be measured again (command: `nice -n 19 npx tsx tools/zx-pt3-check.ts`, starts MAME). Recorded rows:

- Pass: AY-3-8910_Jam, AyMate, Flat Wave Society, cardboardmywater, demoscenetypebeat, remark_music (was failing), vibe_zone. Second_Addition is refused as decided (23,857 bytes).
- Fail: Drifting in Colour (220 of 905, 151 of 1,282 and 98 of 1,176 frames off pitch) and Vectrex_Torture (297 of 1,434 on channel A). Both drop pitch macros and vibrato at the PT3 limits; Drifting in Colour also has no room for the row cuts (EC 268, ED 80 still dropped).
- The vibrato drift is still there in the songs that report it: a PT3 sample holds 64 frames.
- The Vectrex export uses the same function. `tools/vectrex-pt3-check.ts` was not run after this change.
- Test change: pt3Song.test.ts expected step -8 for 01 10 followed by 02 10. With the look-ahead the exporter writes -10. Its own score gives 3 frames out of tune (over 30 cents) in the two rows for -8, -9 and -10 alike, and the refit only acts on fewer. The test now expects -10 there, and a new line covers a case where the refit does act (01 28: -12 leaves 3 frames, -13 leaves 2). The model score is no emulator measurement.

## 2026-12-22, agent rom8 (Amiga disks, ZX and Vectrex PT3)

**The five failing Amiga disks now pass**: 12 s against UADE's Paula writes, 0 differences, on the images in `public/amiga-adf`. `tools/amiga-adf-staleness.py`: 112 of 112 up to date.

| Disk | Cause | Fix |
|---|---|---|
| Desire (3,127 writes) | Subsong 1 of batmanreturns.dsr is silent and never ends; the disk stayed on it | `UADE_SKIP_SILENT` in `uade_glue.s`: no audio DMA for 100 VBLs after a subsong starts means go to the next one. `build_adf.py` sets it for Desire only |
| DynamicSynthesizer (1,598) | No companion slot, `smp.ptc` missing | Rebuilt with a companion slot |
| ForgottenWorlds_Game (1,249) | Bad reference: UADE itself is silent on `intro.fw`, the disk plays it. Why they differ is not known | Proven with `theend.fw` instead |
| BenDaglish (3,070) | The disk was right. A 68000 `CLR.W` reads before it writes, so a stray volume value appears 4 clocks before each 0; UADE does not model it | `adf-boot-check.py` drops a volume write followed by 0 on the same channel within 6 clocks |
| BenDaglish-SID (2,001) | The disk was right. Its interrupts repeat the held volume; only the number of repeats differs | Volume is compared by value changes. Wrong, late and missing volumes still fail (`tools/test_adf_boot_check.py`) |

The volume rule is looser than before: a change in the number of repeated, equal volume writes is no longer reported on any disk.

`tools/adf-rebuild-all.py` could no longer rebuild Maximum_Effect, because sample files added on 19 December also matched the size rule. It now prefers `SMP.set`. The rebuilt image is byte-identical to the published one.

**Sweep**: 25 of the 76 not-compared disks compared, 21 pass, 4 fail. Now 53 of 112 pass on their current image, 4 fail, 55 have no comparison on it (51 never compared, plus Maximum_Effect, RichardJoseph_Player, SoundPlayer and SunTronic-V1.3).

| Failing disk | Measured; no cause traced |
|---|---|
| JasonBrooke | Emulated machine stops before PLAY, in both runs (emulator log ends at frames 155 and 145, last crumb 00C003BC) |
| Jochen_Hippel_ST | `timed out`, one run; log not read |
| JesperOlsen | Reaches PLAY, then no audio DMA and silence; 4,628 of 4,630 writes differ. UADE sounds from 0.139 s, so it is not the Desire case |
| KrisHatlelid | Sounds; 135 of 1,072 differ, first AUD3PER at 0.996 s: UADE 427, disk 124 at 0.956 s |

Next: the sweep command in section rom7. Failures again: add `--failed --only <name>`.

**ZX PT3** (`tools/zx-pt3-check.ts`, all rows current). Pass: AY-3-8910_Jam, AyMate, Flat Wave Society, cardboardmywater, demoscenetypebeat, vibe_zone, remark_music, Second_Addition. Fail:

- Drifting in Colour: off pitch 168 of 949, 10 of 1,253, 195 of 1,394 (before 220 of 905, 151 of 1,282, 98 of 1,176). Channel 3 has more off-pitch frames than before (8.3% to 14.0%); channels 1 and 2 improved. Cause of the channel 3 rise not traced. (Corrected in section rom9: the two rows were measured at different player rates; the exporter did not get worse on channel 3.)
- Vectrex_Torture: 296 of 1,434 on channel 1 (before 297); first at frame 1, 349.8 Hz expected, 277.1 Hz played.

Second_Addition now fits on ZX (tape 21,224 bytes) because vibrato and E5 are dropped. Channel 1 is silent for 186 frames where the reference sounds, although the check says OK. `EXPECTED_REFUSAL` in `zx-pt3-check.ts` still lists the song and is out of date; not changed.

**Vectrex PT3** (`tools/vectrex-pt3-check.ts`): 9 of 10 songs, 0 register differences over 3,012 ticks. Second_Addition is refused (23,857 bytes, one bank is 16,384), as decided on 15 December.

`adfExport.test.ts` and `pt3Song.test.ts`: 122 of 122, run before Desire was published. Type-check not run by this agent.

## rom9 (2026-12-22, uncommitted)

**The four failing Amiga disks pass**, 12 s of Paula writes against UADE, `tools/adf-boot-check.py`:

| Disk | Before | After | Cause |
|---|---|---|---|
| JesperOlsen | 4,628 of 4,630 differ, silent | 0 of 3,789 | The song needs `WantedTeam.bin`; the disk had no companion slot. Rebuilt with one (16,384 bytes) and published, only its manifest entry changed |
| KrisHatlelid | 135 of 1,072 | 0 of 1,028 | Check fault. The note-off pair (volume 0, period 124) is written once or twice, depending on which interrupt comes first |
| JasonBrooke | stopped before PLAY | 0 of 3,215 | Not reproduced. The emulator stopped answering its control socket; why is not known |
| Jochen_Hippel_ST | timed out | 0 of 6,035 | Not reproduced; the log of the failing run was not found |

JesperOlsen: the write count is lower than before because repeated equal periods are no longer counted. Two more songs were checked on the scratch copy of the same image: Georg Glaxo (0 of 6,109) and guldkornsexpressen (0 of 279). The second starts with a branch (bytes 60 00) and carries its own replay code, so `patchAdfSlot` in `adfExport.ts` gives it an empty companion; other songs still need `WantedTeam.bin`. The export was not run in the app.

Changes to the check, both of which make it looser:

- Periods are compared by value changes, as volumes already were. A changed number of repeated, equal period writes is no longer reported on any disk.
- PreTracker is ticked by the vertical blank. The disk runs 313 lines per frame (20.032 ms), UADE 312 (19.97 ms). The check stretches UADE's times by 313/312 for the disks in `VBLANK_TICKED`, which holds PreTracker only. Before 2,684 of 4,210 differ, after 0 of 4,202.

An emulator that stops answering is now `ERROR`, not `FAIL`, and is tried once more. PreTracker did this on 3 of 6 boots, with a machine load of 24 measured afterwards; the link with the load is not proven.

**Sweep**: 30 disks in three runs. 28 passed at once, PreTracker after the change above, and Protracker4 was not compared because its song `pt4x_40.mod` is not in `public/data/songs`. Now 86 of 112 disks pass on their current image, 0 known failures, 26 have no comparison: Protracker4, SeanConnolly, SonicArranger, SonixMusicDriver, Sound-FX, SoundControl, SoundFactory, SoundImages, SoundMaster, SoundMon2.0, SoundPlayer, SoundProgrammingLanguage, Special-FX, SpeedySystem, SteveBarrett, SunTronic-V1.3, SynTracker, SynthPack, TCB_Tracker, TFMX-Pro, TheMusicalEnlightenment, TimFollin, TomyTracker, Tronic, VoodooSupremeSynthesizer, WallyBeben.

**ZX PT3, Drifting in Colour**: the rise from 98 of 1,176 to 195 of 1,394 on channel 3 is not an exporter regression. Commit 00f4ebfcf7 (15 December) moved 60 Hz songs from a 50 Hz to a 60 Hz player, and the old row was measured at 50 Hz. Off-pitch frames per channel:

| Exporter | Player | Channel 1 | Channel 2 | Channel 3 |
|---|---|---|---|---|
| 15 December | 50 Hz | 218 of 905 | 151 of 1,282 | 98 of 1,176 |
| 15 December | 60 Hz | 148 of 949 | 13 of 1,253 | 195 of 1,394 |
| Before rom8 (6fd9892792) | 60 Hz | 148 of 949 | 13 of 1,253 | 195 of 1,394 |
| Now | 60 Hz | 168 of 949 | 10 of 1,253 | 195 of 1,394 |

The module has no row cuts at all: it only fits without them (split 0). The song still fails. On channel 3 vibrato and slides are dropped at the PT3 limits (31 samples, 16 KB), so the pitch stays flat. rom8 did cost 20 frames on channel 1, through the rule in `glissando` that fits a slide to the first frame of the next row: the search then keeps more release tails (277 cut to 200) but drops more pitch macros (27 to 53) and shares more noise samples (18 to 103). Not changed: weighting those losses to suit this one song would be a fitted value.

**ZX PT3, Second_Addition**: `zx-pt3-check.ts` now fails a channel that is silent for more than 5% of the frames where the reference sounds (`SILENT_FAIL_SHARE`), and `EXPECTED_REFUSAL` is empty. The committed exporter fails that check. Cause: a note at volume 0 was put on a one-frame silent sample or released, so a later volume rise without a new note stayed silent. `pt3Song.ts` now starts such a note on silent frames of its own sample's length and loop, and swaps the real sample back at the rise. Channel 1 silent frames 186 to 0 (sounding in both 364 to 550), module 15,862 to 15,863 bytes. With no free sample slot the note is still released, and the export lists it as a loss.

All 10 songs run again with the new check and exporter: 8 pass; Drifting in Colour and Vectrex_Torture (296 of 1,434 on channel 1, unchanged) fail. The Vectrex export uses the same `pt3Song.ts`; its check was not run again.

Tests: `pt3Song.test.ts` and `adfExport.test.ts` 126 of 126, `tools/test_adf_boot_check.py` 9 of 9. Type-check not run.

## rom10 (2026-12-23, uncommitted)

**Disks**: 112 of 112 pass on their current image (before 86, with 26 not compared). Of the 26, 22 passed as they were (Sound-FX on its second boot). Four needed work:

- **Voodoo Supreme Synthesizer: the disk was wrong.** On an A500 one player tick took 3 frames (319 times) or 4 (9 times), so songs played at about a third of their speed. The disk is now built for the A1200, where each tick takes one frame: 0 of 4,201 writes differ (before 4,198 of 4,210). The export dialog reads the machine from the manifest and names the Amiga 1200.
- **TimFollin: the check was wrong.** 0 of 953 writes differed, but the song ends at 11.86 s and the check wanted audio DMA after that.
- **SoundImages: UADE is the odd one out.** The player writes the sample loop in the audio interrupt that follows a sample start. UADE left out 7 of 62 such writes in 12 s; the disk wrote all of them. Why UADE misses the interrupt is not traced.
- **Protracker4: the reference was wrong.** UADE plays `pt4x_40.mod` with a player that does not know samples 32 to 40, so it leaves those notes out. The sweep now puts Virgill-mothership.mod on a scratch copy of the disk (`UADE_SONG`). The shipped disk's own song was checked by reading its pattern rows against the disk's log, not against a second player.

Changes that make `tools/adf-boot-check.py` looser, and why the difference cannot be heard:

| Rule | Disks | Why |
|---|---|---|
| `song_ended`: no audio DMA needed | any disk with 0 differing writes whose four volumes end at 0 in UADE | the recorded output is constant after the end |
| `VBLANK_TICKED`: UADE times stretched by 313/312 | Voodoo added | PAL frame length; values and order are still compared |
| `LOOP_REPEATS`: equal repeats of sample address and length ignored, also a leading 0 | Protracker4 | writing the same value again changes nothing; the 0 comes before the first note |
| `LOST_LOOPS`: a loop write UADE lacks may be extra on the disk | SoundImages | allowed only when the next note starts before the sample reaches its loop; otherwise it still fails |

A capture that gets less than its emulated time in four times that wall time is now `ERROR` and is tried again; it was compared as if complete (SoundImages, 789 of 1,087, at a machine load above 20).

**DOS AdLib**: `public/dos/adlplay3.exe` (65,606 bytes, source `tools/dos-rad-player/a2mplay.cpp` with `-DTRACKERS`) plays 13 more file types: amd, xms, sa2, sat, dfm, cff, mad, bam, mkj, jbm, xsm, mtk, dmo. That is 391 more songs of the corpus. The song file itself goes into the program; nothing is captured. All 391, and 21 songs of the older types on the rebuilt `adlplay.exe` and `adlplay2.exe`, match native AdPlug over 3,000 ticks. This ran in the CPU harness (`verify/verify.sh`), not in DOSBox.

Not added: `raw`, `rac` and SNGPlay `.sng` are register captures. `imf` (202 songs) is a stream of register writes as its own format: allowed by the owner on 2026-12-23, done in rom15. `sci` (104), `ksm` (41) and AdLib Tracker `.sng` need a second file with the instruments. `xad` (9) and `s3m` with AdLib instruments (35) are not done.

**Vectrex PT3**, rerun because `pt3Song.ts` changed: 9 of 10 songs have 0 differences over 3,012 ticks. Second_Addition is still refused, 23,858 bytes against 16,384 (before 23,857).

Tests: `tools/test_adf_boot_check.py` 13 of 13, `dosRadExport.test.ts` and `adfExport.test.ts` pass, 112 templates up to date. Type-check not run.

## rom11 (2026-12-23, uncommitted)

**Vectrex PT3: the 16,384-byte refusal was not a cartridge limit.** `pt3Song.ts` applied the size of one ZX Spectrum 128 bank (`MODULE_CAP`) to every target. A plain Vectrex cartridge holds 32,768 bytes and the player takes 3,336, so 29,432 are free. No packing was needed. `furnaceToPt3` now takes the room as a parameter; the ZX tape keeps one bank and still refuses Second_Addition (owner decision of 15 December).

| Song | Player + module before | Now | Register differences against the Z80 player |
|---|---|---|---|
| Second_Addition | refused (module 23,858 bytes) | 28,783 bytes | 0 over 12,012 ticks |
| Drifting in Colour | 19,224 bytes | 25,240 bytes | 0 over 3,012 ticks |
| the other 8 | unchanged | unchanged | 0 over 3,012 ticks |

The Second_Addition module is now 25,447 bytes; the 23,858 of the refusal was already a build with parts left out to save room. The check compares the 6809 player with the Z80 player on the same module. It does not compare with Furnace. The conversion to PT3 still reports 9 kinds of loss for Second_Addition (envelope macros that change within a note, vibrato phase, effect 03, notes outside the PT3 range); these are PT3 limits, not size.

Drifting in Colour gains: release tails cut 469 to 68, EC and ED effects (348) no longer lost. It pays for them with sample slots: noise periods shared with a neighbour 17 to 108, pitch macros dropped 24 to 53.

A module over 16 KB does not fit the ZX bank, so the check's reference loads it at 0x9400, below the bank, and patches the address in the player (`zxReference` in `tools/vectrex-pt3-check.ts`). This is for the check only.

**SoundImages: why UADE misses loop writes.** The driver turns the audio DMA on, then clears the pending audio interrupts three instructions later, then enables them (`move.w 14(a5),$96(a6)` ... `move.w d0,$9C(a6)`, `move.w 16(a5),$9A(a6)`). UADE raises the interrupt of a sample start at the next line start (`audio_handler` state 1 in `third-party/uade-3.05/src/audio.c`). When a line starts between the two writes, the driver clears that interrupt and the loop is never written.

Proof: a scratch copy of `future basketball main.tw` with the clear moved before the DMA start. Starts without a loop write in 12 s: 7 of 62 before, 0 of 62 after. The same change adds writes to 5 of the 8 other songs measured (3 registers per recovered loop), and none to the remaining 3.

The gap is in the driver, so a real Amiga could hit it as well. Which starts are lost depends on where in the line the player runs. The disk in the emulator lost none in 12 s; real hardware was not measured. UADE is not changed, and `LOST_LOOPS` stays.

**AdLib DOS programs: Sierra (sci), Ken Silverman (ksm), XAD and Scream Tracker 3 (s3m) with AdLib instruments.** The program carries the song file and, where the format needs one, the instrument file, and runs AdPlug's player for the format on a real AdLib card. It is not a register capture. SCI plays in `adlplay.exe`; ksm, xad and s3m play in the new `adlplay4.exe` (65,606 bytes).

- SCI needs `<first three letters>patch.003`. The import now carries it with the song. Without it the export stops with a message that names the file.
- KSM needs `insts.dat`, which is in `public/dos`.

Checked with `tools/dos-rad-player/verify/verify.sh` over 3,000 ticks, every OPL write against native AdPlug:

| Format | Files | Equal | Refused by name |
|---|---|---|---|
| sci | 104 | 104 | 0 |
| ksm | 41 | 41 | 0 |
| xad | 9 | 9 | 0 |
| s3m | 35 | 27 | 8 |
| 8 older types | 40 | 40 | 0 |

The 8 refused s3m files: 3 by Manwe also play samples. 4 by Bisqwit mark their AdLib instruments `SCRS` instead of `SCRI`, and AdPlug loads none of them. "(opl2) casements" has 0x0A where the header needs 0x1A, and its own text says "do not use AdPlug".

The check first reported the 4 Bisqwit files as equal, because both sides had written nothing. `verify.sh` now fails a song when the reference writes nothing, and `assertS3m` in `dosRadExport.ts` refuses those files. No other song in the run had an empty log.

Not run in DOSBox or on a real PC.

## rom12 (2026-12-23, uncommitted)

**1. SoundImages: closed, the driver is left as it is.** The order that loses starts in UADE (audio DMA on, clear the pending audio interrupts, then enable them) is code of the original game driver. It is inside each song file: the sequence is in 35 of 35 `.tw` files in `public/data/songs/sound-images`, and in neither `third-party/uade-3.05/players/SoundImages` nor the empty disk template `public/amiga-adf/SoundImages.adf`. The offset of the DMA word differs per rip (12, 14, 6 or 10 from a5). Changing it would change the original song's player. The disk loses 0 loop writes in 12 s in the emulator.

**2. special-fx-st: the 22 refused `.doda` songs.** The route knew only the position-independent build of the driver. 21 of the refused rips use absolute addresses inside the game's memory, and Lost Patrol addresses its variables from a6. `specialFxStPrg.ts` now finds the entries of all three builds. The program carries a normal GEMDOS relocation table for the absolute ones (`packRunnerPrg(..., relocs)` in `sndhPrg.ts`), so the module is not moved to a game address at run time.

- Proof: `tools/special-fx-st-check/check.mts` runs the original rip at its game address and the exported program side by side, and compares every YM write per tick. 122 of 122 songs in 36 of 36 files are equal over 6,000 ticks each (5,452,301 writes). Results: `test-data/special-fx-st-tick-check.json`.
- `battlecommand.doda` cannot run on a 68000 as ripped: 13 entries of its command jump table are 2 bytes short. `specialFxStCommandTableRepair` corrects them. For this one file the comparison is against the repaired rip, not the raw one.
- Six songs make stray reads through a null pointer. The original does the same, with the same count.
- Limit: the games start sampled drums with Timer A. The sample data is not in any of the rips, so the program plays the YM part only.

- Hatari: all 122 songs of all 36 files boot, call the driver at 50 Hz and write changing notes and volumes until the end of the check. Results: `test-data/atari-st-special-fx-st-prg-check.json`. Not run on a real ST.

**3. `recordZxTap` is dead.** `src/lib/export/zx/zxTapCapture.ts` recorded the AY registers for songs that were not PT3. Commit 69ab9e9445 (2026-12-12) replaced it with `exportZxFurnaceAyTap`, which writes song data for the real PT3 player. `zxPt3TapExportWiring.test.ts` asserts that the export dialog does not use it. It is a register capture, so it is not wired again. The file is left in place.

**4. tsm and scott-johnston already have a disk** (built by rom5). Paula writes against UADE, from `test-data/adf-boot-check.json` on the current images:

| Format | Songs that build a disk | Disk song checked | Writes in 12 s | Differ |
|---|---|---|---|---|
| scott-johnston | 31 of 31 | one | 5,669 | 0 |
| tsm | 60 of 64 | cust.ballblazer | 3,053 | 0 |

(Superseded by "rom13": paranoimia, paranoimia 2 and strange now build.) The 4 tsm entries without a disk: paranoimia and paranoimia 2 are refused because `isSunTronicV13Format` does not recognise them, the instruments of strange are 244,160 bytes (the disk has room for 180,224), and `pseudo oops.cus` lies outside a song folder.

**Every exported SunTronic V1.3 disk played the same song until this fix.** A V1.3 module is its own player. The template held the stock song ballblazer twice: as the player and in the module slot. The export replaces the slot only, but the disk ran the player copy. The stock disk matched UADE, so the check of the stock image could not show it. `uade_glue.s` now runs the module slot when the player is `custom` (`UADE_CUSTOM`, set by `build_adf.py`), and the second copy is gone.

Paula writes of patched disks against UADE, new template (old template in brackets):

| Song | Writes | Differ |
|---|---|---|
| paradroid, exported with its 6 instrument files | 1,646 in 6 s | 0 (not run) |
| paranoimia 2 | 1,031 in 6 s | 0 (1,015) |
| pseudo oops | 1,526 in 6 s | 0 (1,512) |
| neuromancer (another custom module) | 904 in 6 s | 0 (898) |
| paranoimia | 1,590 in 6 s | 4 (1,574) |
| ballblazer, the stock image | 3,053 in 12 s | 0 |

The 4 in paranoimia are periods of channel 3 at volume 0, before the first note of that channel, so they are silent. Where the values come from: see "rom13".

All 112 templates were rebuilt. Only `SunTronic-V1.3.adf` changed; the other 111 are byte-identical and only their source hashes in the manifest are new. The other custom modules (neuromancer, bards tale, skyfox2) were not offered as a disk here; "rom13" adds them.

## rom13 (2026-12-23, uncommitted)

**1. Channel filter lanes were baked as chip commands (real bug, fixed).** `AutomationBaker.ts` matched any lane name containing "filter". A `mixer.filter*` lane (0 = full high pass, 0.5 = off, 1 = full low pass) became a chip cutoff command. It is now left out and named in the dropped-lane warning. Resonance lanes become Z80 to Z8F, and envelope, type and Q lanes are no longer baked as cutoff. 4 new tests; all 4 fail on the old code.

**2. SunTronic V1.3 disks.** The rule at fault was in `adfTemplateFor`, not in `isSunTronicV13Format`: paranoimia is not a SunTronic V1.3 song, but another DeliTracker custom module (first tag `DTP_CustomPlayer`). The disk runs any such module, so the export now asks for that tag. This also adds neuromancer, skyfox2 and bards tale. Two more refusals went away:

- 60 V1.3 songs (43 in suntronic, 17 in tsm) use synth sounds only and were refused for having no sample files. A song that names files but has none is still refused.
- A folder that holds the instruments of many songs (137 files for `suntronic/my-one.src`) exceeded the file table. Only the files the song names go on the disk. Checked over 280 V1.3 songs: no file is dropped whose name occurs in the module.

strange hits one limit: its 11 instrument files are 244,160 bytes and the slot is 180,224. The Amiga 500 image does not link with a slot of 249,856 bytes (the chip memory pool shrinks by the slot). It goes on the new `SunTronic-V1.3-A1200.adf` (slot 262,144 bytes, module slot 81,920). `buildAdf` takes the `-A1200` template only when the song does not fit the normal one.

**3. The 4 writes of paranoimia.** Its channel structure starts with a null instrument pointer. Until the first note of channel 3 (0.153 s) the player reads pitch and speed through it, from the 68000 vectors at address 0, which differ between UADE and an Amiga. The writes are AUD3PER at volume 0. Original player behaviour, silent, nothing to fix.

**4. Largest open gap: iff-smus.** Chosen because 203 of the 748 .smus files did not fit the Sonix disk (about 199 have more than 131,072 bytes of instruments), and it needs no owner decision and no download. `SonixMusicDriver-A1200.adf` has a companion slot of 393,216 bytes, a module slot of 45,056 and 127 files. One song is still refused: Rhapsody, 514,124 bytes. The player copies its instruments into chip memory, and a first build with a 524,288 byte slot stopped with "AllocMem past end of pool" (808,624 bytes) and was silent. 24 songs have an instrument file missing from the collection. By size every other song fits; three were booted.

Paula writes against UADE, 6 s each:

| Song | Disk | Writes | Differ |
|---|---|---|---|
| strange | SunTronic A1200 | 188 | 0 |
| skyfox2 | SunTronic A1200 | 401 | 0 |
| bards tale | SunTronic A1200 | 912 | 0 |
| my-one (only the instruments it names) | SunTronic | 2,737 | 0 |
| shades | SunTronic | 3,710 | 0 |
| aliens (synth sounds only) | SunTronic | 3,150 | 28 |
| Chunkbet (final image) | Sonix A1200 | 766 | 0 |
| war (524,288 byte build) | Sonix A1200 | 60 | 0 |
| Pokie (524,288 byte build) | Sonix A1200 | 134 | 0 |

The 28 in aliens are periods, nearly all of 10,000 to 65,000, on notes that fade from volume 10 to 0. They look like reads past the pitch table, so they depend on memory contents; that is inferred, not proven.

The table in "rom12" and the gap list above are corrected where they changed. No real Amiga was used.

## rom14 (2026-12-23, uncommitted)

Machine checks of exports that had waited for an owner test. No real hardware and no export dialog was used.

**1. AdLib MS-DOS programs.** New tool `tools/dos-rad-player/verify/dosbox-check.py`: packs the song, runs it in DOSBox-X 2026.12.01 without picture or sound, captures the OPL writes and compares them with native AdPlug (`ref-adl`, same source as the app's WASM). First 40 s of each song:

| Song | Register changes | Equal, in order | Timing |
|---|---|---|---|
| polly.sa2 | 8,835 | 8,835 | within 2 ms |
| monster.amd | 6,137 | 6,137 | within 11 ms |
| kq1 dance.sci + kq1patch.003 | 5,325 | 5,325 | late: 92 ms at 10 s, 199 at 20 s, 303 at 32 s, 380 at 40 s |

The Sierra program plays about 0.95 percent slow. NOT FIXED. Likely cause, not proven: `nextPeriod()` in `tools/dos-rad-player/dosglue.h` calls `setPit()` after `playerTick()`, and writing the control word restarts the timer count, so the time of the interrupt and the OPL writes is lost at each change of the divisor. The DRO capture omits writes that change nothing, so those are not compared. The `.sci` alone: `exportDosCom` refuses it and names `kq1patch.003` (new test in dosRadExport.test.ts, 15 of 15).

**2. Second_Addition.fur.** Song length by its own flow (speeds, one pattern break, stop at order 46 row 63): 10,921 ticks at 60 Hz, 182 s, about 9,101 player ticks at 50 Hz. Vectrex cartridge against the Z80 player in MAME: 12,012 ticks, 0 register differences, so past the end. ZX Spectrum against the Furnace reference, 1,500 frames: channel 1 enters at frame 6 at volume 1, then 2 at frame 12, 3 at 18, 4 at 24, 8 at 50, 12 at 75, 15 by 100, the same as Furnace; no frame is silent where Furnace sounds. Channel 3: 17 of 1,164 frames differ in pitch, 38 of 1,089 in envelope.

**3. lollypop-subgame 01.jo + WantedTeam.bin.** Disk boots on an emulated Amiga 500; 0 of 3,789 Paula writes in 12 s differ from UADE.

**4. aliens: cause proven, original player behaviour, nothing to fix.** 57 of 6,283 writes in 12 s differ (28 of 3,150 was the shorter run). All 57 are AUD1PER. The player (module hunk 1, 0x66a to 0x6c8) subtracts the arpeggio from the high byte of the pitch as a byte without a bounds check, then reads the period table at 0x14bc and interpolates to the next word. A result of -2 or -1 becomes index 254 or 255. The table has 84 words before the first relocated pointer (0x1564), so those indexes read a pointer (0x16b8) whose value depends on where the module was loaded. The disk loads it 0x9000 bytes lower than UADE (sample pointers). Test: relocate hunk 1 for both addresses and look for one index and fraction that gives both values. With UADE base 0x261c0 all 57 pairs are reproduced exactly, 52 of them only by index 254 or 255 (the other 5 fit 173 or 253 at the same fraction, also past the table). That base also puts the first sample buffer at the player's own channel structure (fp + 2734 + 58). The section rom13 sentence "inferred, not proven" is superseded.

## rom15 (2026-12-23, uncommitted)

**1. MS-DOS programs that change their timer rate ran at the wrong speed: fixed.** Cause proven by before and after runs in DOSBox-X: `nextPeriod()` in `tools/dos-rad-player/dosglue.h` restarted the timer after the player tick, so the time of the interrupt and of the OPL writes was added at every rate change. The fix keeps a song clock on PIT channel 2 (speaker off): the period after a rate change is started shorter by the time already used. An interrupt of the old period that was still waiting is not counted as a tick.

Every format that changes its rate during a song had the fault. Drift after about 40 s against native AdPlug, all register changes equal and in order both times:

| Song | Changes | Before | After |
|---|---|---|---|
| kq1 dance.sci | 5,325 | 380 ms | 1 ms |
| monkey island 2 - ville de la booty2.laa | 21,147 | -237 ms | -2 ms |
| kisall5.cmf | 1,946 | 286 ms | 0 ms |
| global alternative trance.dmo | 6,811 | -563 ms | 3 ms |
| demo4.jbm | 1,402 | 257 ms | -8 ms |
| video - mist.rol | 651 | 87 ms | -6 ms |
| (opl2) rance 4.1 - bird.s3m | 6,959 | 598 ms | -1 ms |
| toccata.mad | 1,126 | 393 ms | 0 ms |
| neo intro tune in fm.xms | 5,651 | 188 ms | 1 ms |
| monster.amd | 6,137 | 11 ms | 2 ms |
| polly.sa2 (constant rate) | 8,835 | 2 ms | -5 ms |

Timer survey of up to 12 songs per format: amd, cmf, dmo, imf, jbm, laa, mad, mtk, rol, s3m, sci, xad, xms and xsm change the rate; bam, cff, d00, dfm, edl, hsc, ksm, lds, mkj, sa2 and sat do not. mtk, xad and xsm were not run in DOSBox.

The extra code pushed `a2mplay.exe` and `adlplay3.exe` into their 4 KB stack, so `build.sh` now compiles both groups with `-Oz` (7 KB smaller for a2mplay) and `a2mplay.cpp` has the two 64-bit shift helpers that `-Oz` calls.

**2. IMF songs export as an MS-DOS program.** Owner decision 2026-12-23, an exception to "never a register stream": IMF is the file the original games stored and played. The file goes on the disk unchanged, played by AdPlug's `imf.cpp` in `adlplay2.exe`. Rate from the same source: `.imf` 560 Hz, `.wlf` 700 Hz (the app has no AdPlug database, which could say otherwise per song). raw, rac, dro and SNGPlay `.sng` stay refused. 201 of the 202 corpus files pass; `astaris.imf` is an Imago Orpheus module and is refused by name.

| Song | Changes | Equal, in order | Drift |
|---|---|---|---|
| Cosmo mdevo.imf (560 Hz) | 4,043 | 4,043 | 1 ms |
| Duke Nukem 2 hesbacka.imf (560 Hz) | 4,473 | 4,473 | 9 ms |
| Bio Menace whodol.imf (560 Hz, with length word) | 2,569 | 2,569 | 1 ms |
| Bio Menace antspant.imf under a .wlf name (700 Hz) | 4,617 | 4,617 | 1 ms |

The corpus has no real `.wlf` file, so 700 Hz was checked with a renamed copy.

Tests: `dosRadExport.test.ts` 16 of 16 (IMF through the real `exportDosCom`, file unchanged), `exportDialogNativeOption.test.tsx` 12 of 12 (an IMF song opened by the app's loader shows "MS-DOS AdLib Program (.exe)" in the real dialog). `radplay.com` and `a2mplay.exe` have new code too: two .a2m songs and rip8.rad give the same OPL writes as the old programs for 60 s and more. No automatic test guards the timer; `dosbox-check.py` is the check. No real hardware.
