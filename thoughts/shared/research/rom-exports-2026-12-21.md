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
| ad-lib | 3,488 / 3,517 | small formats open | .rad, .a2m, .hsc, .lds, .d00, .cmf, .laa, .edl, .rol, .amd, .sa2, .sci, .ksm, .xad, .s3m and .imf have a route (rom10, rom11, rom15). raw 316 are register recordings: excluded. adl, pis, mtr, plx, m, agd, sdb, fmk, sqx and dtm (151 songs) are written but not compiled, see section agent rom18 |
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

## Agent rom18, 2026-12-23: 151 more AdLib songs as MS-DOS programs (written, not compiled)

A sixth compile of `a2mplay.cpp` (`-DMORE`, output `adlplay5.exe`) takes ten more formats: adl 43, pis 28, mtr 19, plx 15, m 12, agd 9, sdb 9, fmk 7, sqx 6, dtm 3. The song file goes on the disk unchanged and AdPlug's own player plays it. A Westwood `.adl` file holds several tunes, so one byte after the song names the tune that is open in the app. Coktel Vision `.adl` files are another format and are refused by name (none in the corpus).

No measurement exists yet: the compile job waited in the build queue. The steps to finish are in the ledger row ROM18-DOS-PLAYER5.

## rom17 (2026-12-23, uncommitted)

Tools: `tools/nsfe-rom-check.ts` (NSFe against cartridge per tick, whole track, `--only`, `--failed`) and `src/lib/export/__tests__/nesExpansionLockstep.test.ts` (cartridge expansion channels against the Furnace dispatch register stream; the reference is for checking only). `NES_LOCKSTEP_FULL=<json>` writes whole-song traces, `NES_LOCKSTEP_ONLY=<part of the name>` picks songs. `nesMesenHarness.ts` now turns off Mesen2's silence detection, which restarted Future_Re-ference at tick 10,213. `tools/nes-famistudio-check.ts` falls back to the headless Furnace build when Furnace.app is absent (that path was not run).

Causes found, fixed in `famistudioSong.ts`:

- N163: with `lenCompensate=true` Furnace scales the frequency by wave length / 32 (`n163.cpp:271`). The engine has one note table for every length, so a 16-sample wave played an octave high. The note is now moved by 12 x log2(length / 32); a length that is not a power of two goes to the nearest semitone and is listed as a loss.
- VRC7: `opll.cpp toFreq` starts a block at F-number 343 and cuts off; the stock engine table rounds. All nine value pairs noted from the trace (2912/2928, 6176/6208, 5200/5216, 3888/3904, 4368/4384, 5824/5856, 8736/8768, 10400/10432, 12352/12416) follow from this. The table is rewritten in the ROM, for the song's tuning too.
- VRC6 saw volume (0-63, engine 0-15) was not in the loss list; it is now.

Measured on the old source, not traced: MMC5 one_sided_love (+1 period on whole notes from frame 7741, 460 and 2,300 frames), VRC6 smashtv (pulse period +-1 in 4,124 frames, volume +-1 in 752, saw volume 7,579), VRC6 PAL oby1_ingame (channel 1 one to two frames late from about frame 2305, channel 0 silent from frame 9624 while Furnace holds volume 4, saw about 15 cents off), N163 volume slide passage at frames 16803-16823. The VRC7 differences near 300 cents are the arp steps above B-8 that the loss list names.

## rom19 (2026-12-23, uncommitted)

- N163 (`famistudioSong.ts`): E5xx fine pitch and 04xy vibrato now play; a note with 03xx keeps the vibrato phase, as in Furnace. Lockstep test over 64 s: 0 wrong frames on all 8 channels. Whole song: channel 6 wrong in 752 of 7,790 frames, first at 4103 (02xx / 03xx are not converted on N163). The lockstep harness now captures one second more of reference than it compares; it ended 3 frames early.
- Period +-1 on VRC6 and MMC5: Furnace builds a rounded lowest-octave table and shifts it (`pitchTable.cpp` init/get); `noteTablePeriod` rounds the exact period. Computed for whole notes at A-440, register values: 1077 against 1076, 1141 against 1140, 508 against 507, 226 against 225. The 1077 case matches the smashtv trace; the interpolated values (549/550, 296/297) were not computed. Not fixed: the same table drives the 2A03 channels.
- VRC6 pulse is 12 bits, `retuneNoteTable` caps the shared table at 2047: about 2,900 frames of smashtv play too high.
- DOS: `adlplay5.exe` (57,717 bytes) and `adlplay6.exe` (Westwood adl, 22,459). `packDosAdl` zero fills the extension to 4 bytes. verify.sh 3000 ticks: 150 of 151 equal, except `leave the brain.mtr`.
- DOSBox-X, 20 s, one song each: adl, pis, mtr, plx, m, sdb, sqx, dtm equal in OPL2 mode; fmk and agd write 105h = 1 (OPL3) and are equal with `oplmode=opl3`. `dosbox-check.py` is fixed to opl2, so it reports a false FAIL for those two.

## rom20dos (2026-12-23, uncommitted): the DOS programs silence the AdLib card when a key ends them

- Confirmed in the source and by running the old programs: `a2mplay.exe` and `adlplay.exe` to `adlplay6.exe` made no silencing write after the key. `radplay.com` did (RADPlayer `Stop()`), but left the card in OPL3 mode.
- Fix: `silenceChip()` at the end of `runUntilKey` (`tools/dos-rad-player/dosglue.h`): levels 3Fh and release FFh first, then key-off and rhythm bits, waveforms, 08h and 01h to 0. The second bank, 104h and 105h only if the song switched the card to OPL3 mode (`usesOpl3`, now seen in `oplWrite` for every program; the screen's chip name follows it). `radplay.cpp` no longer calls `Stop()`.
- `verify.sh` now also fails a run that is not silent after the key (`dosharness.py` prints `exit silent` or `exit rings <registers>`).
- Proof, 1500 ticks: 72 songs equal to AdPlug and silent after the key, `leave the brain.mtr` differs from AdPlug as before (rom19). Old program against new on one song per format plus that one (38 songs): the same writes and timer periods while the song plays. DOSBox-X, circus - 01.cmf, headless: 2299 of 2299 changes equal, after the key all 9 keys off, BDh 0, levels 3Fh.
- Code and data in bytes, old to new (limit 61,440): a2mplay 52,621 to 52,821; adlplay 53,695 to 53,895; 2: 44,623 to 44,823; 3: 53,046 to 53,246; 4: 33,464 to 33,656; 5: 58,041 to 58,153; 6: 22,742 to 22,862. File sizes unchanged, except radplay.com 19,139 to 19,432.
- Not checked: a real card, the sound itself.

## rom20nes (2026-12-23, uncommitted): NES expansion chips, slides and periods

- N163 slides: the driver steps N163 pitch in units of 4 x channels table steps (32 on 8 channels) and its 0x50 slide has no fraction there. 01xx, 02xx, 03xx, E1xx and E2xx now go out as relative pitch envelopes that follow Furnace's 1/128-semitone curve. A slide under another pitch effect falls back to a constant step and is named in the loss list.
- VRC6 pulse: the hardware and the driver's register writes have 12 bits. The cause was the note table shared with the 2A03, capped at 2047. `famistudio_ca65.s` now has a second table for VRC6 pulses and 5B tones (same fault there); `retuneNoteTable` fills it to 4095 and also retunes the VRC6 saw table, which had stayed at A-440. Nothing is lost up to 4095, where Furnace clamps too, so no loss entry is needed. All players in `public/nes/famistudio` were rebuilt; only the vrc6, vrc6-pal, vrc6w, vrc6w-pal and s5b images changed, the others only in their JSON source hash.
- Period +-1, proven in `third-party/furnace-master/src/engine/pitchTable.cpp`: 13 rounded periods of one octave, higher octaves by `>> octave` plus the carry bit, linear interpolation inside a semitone, then `freq--` in nes / mmc5 / vrc6. New `furnaceTablePeriod` does the same and feeds the ROM table and every pitch calculation. Whole notes that change on the 2A03 at A-440 (register value): 1613, 1356, 1208, 1140, 1076, 507 and 225, each one higher than before.
- Two Furnace versions differ here: the old test comments cite release 0.6.8.3, which rounds the exact period (`calcFreq`). The vendored source is dev258 and uses the table; the app's engine and the `-vgmout` reference binary (`third-party/furnace-master/build-headless`, contains `PitchTable`) are built from it. The export now follows dev258, so against 0.6.8.3 those notes are one period off.
- oby1_ingame, from the song data only, not yet confirmed by a trace: pulse 1's first difference (frame 2305) is the frame after order 6 row 0, note 5/2 with E570 and instrument 26 (arp macro 0, 12, 0). Pulse 0 at the end: the song is 9,600 frames long with loopModality 0, so Furnace resets the chip at the loop. `DivPlatformVRC6::reset()` calls `vrc6.reset()`, which is no logged register write, so the harness keeps the old volume. The "Furnace holds volume 4" from frame 9624 is therefore probably an error of the harness reference, not of the ROM.
- Measured after the change: MMC5 one_sided_love, whole song (10,517 frames), 0 pitch differences on both channels (were 460 and 2,300). 2A03 recheck so far: Byte-Sized Bop, Famitune1, Fur_Nes and Future_Re-ference equal; the others were still running.
- FDS keeps its own exact table (`fdsPitchOffset`); not checked against `pitchTable.cpp`.

## rom21nes (2026-12-23, uncommitted): the reference changed, not only the converter

**Read first.** The committed converter passed every song of `tools/nes-famistudio-check.ts` with 0 bad frames, turtle_byte, carve, Rise, nes_feature_test, infinity and The East included. The committed tool could only call `/Applications/Furnace.app`, which the comments name as release 0.6.8.3. That app is no longer on this Mac, and the tool (uncommitted change) now falls back to `third-party/furnace-master/build-headless/build/furnace`, which is dev258. The old verdicts are in the session scratchpad, `rom20check-before.json`; the song sizes there are byte-equal to what the committed converter gives now (turtle_byte 14136, carve 7784, Rise 21762, nes_feature_test 2028). So the failures of the committed converter come from the new reference. All results below are against dev258, and none was checked against 0.6.8.3.

Open decision: which Furnace the export follows. The app's own engine is dev258. If it is 0.6.8.3, the dev258 period table, the 14 moved expectations and the slide change below must go back.

- Table periods: 434 cells (E5 per row, tuning 440 and 445 NTSC, 436 PAL) from dev258 register writes: 0 differ from `furnaceTablePeriod`, 154 differ from exact rounding. The 14 moved expectations are right for dev258.
- turtle_byte, 155 bad frames to 0: a 01xx/02xx before the first note of a channel does not reach that note in dev258. `heldSlide` now needs a played note.
- Size bounds in famistudioNoteBelowC0, famistudioFineUnderArp and famistudioPitchClampEnvelope: with the right notes the stream is longer, so byte bounds prove nothing. Replaced by tests that decode the stream; the last file is deleted. Each of the four faults put back fails its own test.
- 26 songs against dev258: 20 of 25 plain songs pass; the 26th entry, `Famitune1 nsfe`, is an old tool error (the missing Furnace.app). Failing:
  - Rise, DPCM 955 frames (first 8448, order 22 row 0) and carve, DPCM 284 (first 6552, order 32 row 0): PCM mode. dev258 streams $4011, the driver plays 1-bit DPCM and has no writes timed inside a frame. These songs passed with the old reference; why was not traced.
  - nes_feature_test, DPCM 2 frames (first 16, order 1 row 0): a note without a sample, rate 0 against 12, silent in both.
  - infinity: pulse 1 2784, pulse 2 1003, FDS 2116. Duty and volume differ from order 2 row 1 (frame 314). Committed converter: 3039, 2184, triangle 264, FDS 2116.
  - The East: noise 720 (volume, first frame 1562, order 4 row 8), FDS 158 (period 1 off, first frame 814). Committed converter: also pulse 56 and 56, triangle 629.
  - FDS period 1 off fits the FDS table still using exact rounding; not proven. The duty and volume differences were not traced.
- N163 lockstep test: carve channel 6, frames 4103-4111 (02FF to the lowest pitch) are at most half a pitch step of the driver (16 x channels register units) from Furnace, so they are its nearest values. The test now accepts half a step; 0 frames of the whole song are beyond it on all 8 channels.
- Whole-song expansion numbers (rom20full.json, now deleted), per channel:
  - one_sided_love MMC5, 10,517 frames: 0 everywhere.
  - carve N163, 16,827 frames: note on/off 1 on channels 1-4 (frame 13624); pitch as above.
  - Byte-Sized Bop VRC7, 9,615 frames: pitch 104 on channels 1-4 (first 3279), note on/off 0/0/2/6. Not traced.
  - smashtv VRC6, 10,817 frames: pitch 0; volume 748 on pulse 1 (first frame 5) and 7,577 on the saw. Not traced; the saw has 16 volume steps against 64.
  - oby1_ingame VRC6, 11,501 frames, lag -2 (on/off, pitch, wrong, volume, tone): 1900/1001/0/1179/1444, 15/3155/1898/2972/3619, 12/6061/5131/7965/0. Not traced.

## rom22 (2026-12-23, uncommitted): ZX Spectrum PT3, Vectrex, AdLib plan

**ZX Spectrum PT3** (`src/lib/export/zx/pt3Song.ts`, against `tools/zx-pt3-check.ts`: 1,500 frames in MAME, reference is the headless Furnace dev258 build in third-party). 8 of 10 songs pass, 2 fail; no song got worse. Three converter faults, all heard in Vectrex_Torture channel 1 (off-pitch frames 296 -> 59 -> 34 of 1,434):
1. Songs older than format 237 with linearPitch 1 were converted with the partial pitch model of Furnace 0.6.8.3. dev258 (`fur.cpp` 2453-2457), which the app and the reference use, loads them as full linear pitch. This follows the owner's choice of dev258 for the NES export (ROM-NES-REFERENCE); played in Furnace 0.6.8.3 such a song sounds different from the export.
2. An EC, FC or E7 cut ended the running 00 arpeggio. In Furnace the key stays on after a timed cut, so the arpeggio runs on (`playback.cpp` 2558-2600).
3. A note without its own 03 during a running 03, E1 or E2 started at its own pitch. In Furnace it only moves the target (`playback.cpp` 1680-1697).

Still failing:
- Vectrex_Torture: pitch is now inside the limit (34 of 1,434, 2.4%). It fails on the envelope period: 21 of 112 frames on channel 1 and 34 of 607 on channel 2. The periods are 22 to 54, so one register step is 30 to 78 cents, and the check allows 35. 12 of those frames already hold the nearest register. In order 6 the reference is one step above the auto-envelope formula of `ay.cpp` 644-648; the cause was not found. The check was not loosened.
- Drifting in Colour: unchanged (168, 10 and 195 frames off pitch, envelope 193 of 1,180). The tape is near the 16 KB module limit, so the converter drops 53 pitch macro and 33 vibrato notes and the EC/ED cuts. A larger module needs a second memory bank (owner decision of 15 December: one bank).

**Vibrato phase drift is a limit of the PT3 format player.** `public/zx/pt3player.asm` (SamClc2) multiplies the sample position by 4 in an 8-bit register, so a sample holds at most 64 frames. A vibrato cycle that starts after the attack, or at an odd rate, needs more. The converter picks the loop point with the least pitch error. AY-3-8910_Jam, AyMate, Flat Wave Society, Second_Addition and vibe_zone pass with it; Drifting in Colour fails for other reasons. Removing it needs a player with 16-bit sample positions, on both machines, and modules that other PT3 players cannot play.

**Vectrex** (`tools/vectrex-pt3-check.ts`): all 10 songs, 0 register differences over 3,012 ticks against the Z80 player on the same module. It does not compare with Furnace; the ZX check does that. No Vectrex defect is open.

**AY8930 songs** (`--dir ay8930`): no valid result. The check does not read VGM command 0x94 (6 songs stop there) or the AY8930 extended registers (2 songs compare as nonsense). These rows were not kept.

**MAME settings.** `cfg/` in the project root (ignored by git, from 17-19 November) was rewritten by every MAME check. The three PT3 check tools now pass `-cfg_directory` and `-nvram_directory` with their own temporary folder; checked: a run leaves `cfg/` untouched.

**AdLib, plan only.** dtl (15) is the largest family without an MS-DOS export, but it is mainly not AdLib: 8 of its 16 channels are Sound Blaster samples from DB.LIB (`DtlParser.ts`), and the app itself plays its FM channels muted. It needs a sample player first. The largest true AdLib group is fmf (11) and ftf (8), 19 songs with one replayer, `wasm/chip-players/adplug-wasm/bbmp/adlib/ppf_cr.cpp` (372 lines). Steps:
1. Add `ppf_cr.cpp` to a new `adlplay7.exe` in `tools/dos-rad-player/build.sh`; the others stay unchanged. It needs `std::vector`, `std::to_string` and the `Copl` writer; the shim has vector, the info/facts and log parts can be left out.
2. Add fmf and ftf to `a2mplay.cpp` and `src/lib/export/dos/dosRadExport.ts`; the song file goes on the disk unchanged.
3. `verify.sh 3000` on all 19 songs against the native bbmp replayer, then one DOSBox-X run per format. sig (4), lem (3) and d01 (1 of 3 plays) use the same pattern next.

## rom23 (2026-12-23, uncommitted): Pixel Painters and AdLib-only S3M to MS-DOS

26 more AdLib songs: fmf 11, ftf 8, as3m 7. The song file goes on the disk unchanged.

- fmf and ftf: `build.sh` cuts the replayer out of `bbmp/adlib/ppf_cr.cpp` and compiles it into a new program, `public/dos/adlplay7.exe`. The exporter refuses files with the same layout checks as the replayer.
- as3m is a normal S3M file, so it plays in `adlplay4.exe`, which did not change.
- Per-tick check against native AdPlug (`verify.sh`): 26 of 26 songs, 0 writes differ, silent after the key. fmf and ftf ran for the whole song and the restart, as3m for 6,000 ticks.
- DOSBox-X, 20 seconds, one song per type: electranoid - sb main.fmf 859 of 859 register changes, xatax - pellet.ftf 997 of 997, peloponnesos.as3m 598 of 598. ftf uses OPL3, so run `dosbox-check.py` with `OPLMODE=opl3`.
- The other programs rebuild byte for byte, except `adlplay.exe` and `adlplay3.exe`. Both contain `hsc.cpp`, which another task changed at the same time (it now loads all 50 patterns, not 25). The rom20dos builds of these two were kept. Build and verify them again after that change lands.

Not done: sig 4, lem 3, d01 and fmt 2 (`verify/ref-adl.cpp` already links their native players), dtl (needs a sample player).

## rom24nes (2026-12-23, uncommitted): the five NES songs that failed against Furnace dev258

23 of 25 songs pass (20 before). The two that still fail differ in one frame each, on the last tick of the capture.

| Song | Bad frames before | Cause | Now |
|---|---|---|---|
| nes_feature_test | DPCM rate 12, expected 0 | converter still used the legacy sample mode of Furnace 0.6.8.3; dev258 removed it and pitches the sample by the note | pass |
| infinity | duty, volume, FDS pitch | LFO and ADSR macros of songs before version 245 ran on the 0.6.8.3 state machine; the FDS note table used exact rounding | pass |
| The East | FDS vibrato 1262, expected 1261 | same FDS table: dev258 rounds one octave, shifts it and interpolates (pitchTable.cpp) | pass |
| Rise_against_the_ashes_to_the_new_dawn | 955 | last DPCM byte (Furnace pads with 0xaa); then dev258's conversion of legacy samples was missing | 1 |
| carve_your_own_path | 284 | same two causes | 1 |

**Legacy samples.** Furnace dev258 converts songs before version 239 on load (`fur.cpp` 2467, `legacySample.cpp` `convertLegacySampleMode`). A DPCM note that comes before the first sample instrument plays sample `12 * bank + note % 12` at the sample's own rate. `convertLegacySamples` in `famistudioSong.ts` does the same. Not covered: song version 239 and later needs nothing; instruments of other sample chips are not counted as users of a sample.

**The one frame left (Rise frame 25200, carve frame 13624).** Both songs load with `loopModality` 0 (`fur.cpp` 669), so Furnace restarts with a chip reset at the song loop (`playback.cpp` 2266, `playSub(true)`), and `DivPlatformNES::reset` writes `$4015 = $1F` (`nes.cpp` 905). The VGM ends with `$4015 = $00, $1F` on that tick, which the check reads as a DPCM start. Nothing in the song asks for a note there: neither pattern has a DPCM note on that row. The FamiStudio driver has no chip reset at a song loop (`third-party/famistudio/famistudio_ca65.s` 5993, `@opcode_loop`, only sets the channel's data pointer), so the ROM cannot write it. Read from the source, not measured by ear: Furnace's own player clears the APU before that write, so the length is 0 there. The check was not changed (making it ignore the reset write is an open decision), so the two songs stay FAIL in `test-data/nes-famistudio-check.json`. The check prints "Furnace PCM mode" as the reason for them; that text is wrong for this frame.

**Loop reset written in the ROM (2026-12-24, owner: "Write it in the ROM too").** Order on the loop tick in Furnace (loopModality 0/1 only): `$4015 = $00` (`softReset`), `$4015 = $1F`, `$4001`, `$4005`, `$4000`, `$4004`, `$4008`, `$400C`, then the loop row's own writes. The converter puts the op `$60 $1F` on the DPCM channel where the song loops (`CHIP_RESET` in `famistudioSong.ts`); the driver (`@nes_chip_reset`) writes `$4015 = $00`, clears `$4010`, `$4012` and `$4013`, writes `$4015 = $1F`, and rewrites `$4003/$4007/$400F` in the same update because `$4015 = 0` clears the length counters. The three DMC clears are not in the VGM: Furnace clears the DMC inside `apu_turn_on()`. Without them the real chip plays the song's last sample again at the loop. The check clears the DMC of the reference at `$4015 = $00` for the same reason. carve also needed its loop row corrected: Furnace writes no `$4015 = $0F` for a note off in PCM mode (`dpcmMode=false`), and the reset puts that mode back, so the converter leaves out a note off that has nothing to stop there. Verdicts in `test-data/nes-famistudio-check.json`: carve and Rise from 1 bad frame to 0. Not reproduced: the five sweep and volume writes of the reset; the driver sets those registers from its own state.

## rom25 (2026-12-23, uncommitted): PT3 losses, and .adlib, Faust and Sound Images to MS-DOS

### PT3 (ZX Spectrum and Vectrex)

Loss kinds before, in songs of 10: effect 03 6; vibrato cycle over 64 frames 6 (Vectrex 7); FF 4; release tail 4 and note range 4 (both false reports); vibrato or E5 dropped 3; envelope macro 7 2, 8 1, 6 2; vibrato or E5 change without a note 2; auto-envelope with arpeggio 2; pitch macro dropped 2; E0 2; F9, 20, tick-rate change, noise changes, macro over 64 frames 1 each, and the capacity losses of Drifting in Colour.

- Now played: 03 while the macros run on (C_SMPOS, C_ORPOS), vibrato or E5 change without a note, F8/F9, FF, E0, 20. Samples past 64 frames are put back in step.
- Portamento fix: a slide's pre-carry put a glissando on a row where C_PORTM still ran, which stopped it. demoscenetypebeat channel C stayed about a semitone flat: 112 frames off pitch before, 2 after.
- New warning: notes that share the nearest bent sample because PT3 has 31 are up to 35 cents off. This was silent before.
- Stays, because the player cannot do it: envelope ratio, shape or period macros that change in a note (the envelope is set once per row; AyMate needs offsets near -30, a sample reaches -16..15), auto-envelope with a cycling arpeggio, tick-rate change with arps, and the limits of 31 samples, 15 ornaments and 16 KB.
- No loss reported: cardboardmywater, demoscenetypebeat, remark_music, vibe_zone.
- Not explained and not reported: remark_music channel B, 46 of 1,493 frames off pitch, mostly 37 to 44 cents on very high notes, plus single frames at slide edges. Cause not proven.
- Over 9,000 frames against Furnace, 7 of 10 pass. Second_Addition, Vectrex_Torture and Drifting in Colour fail on pitch, as before.
- Pending on the final code: the vitest run (rom25h) and the Vectrex against Z80 check for 8 of 10 songs (rom25last). Before the portamento fix that check gave 0 differences for all 10 songs.

### AdLib to MS-DOS

- .adlib plays in `adlplay2.exe` (IMF at 700 Hz with a title header), Faust Music Creator .sng and Sound Images .sig in `adlplay7.exe`. The song file is appended unchanged.
- `verify.sh`, 3,000 ticks, against native AdPlug or bbmp: .adlib 38 of 39, Faust 7 of 7, .sig 4 of 4 and also with subsongs 1 and 2; 0 writes differ, silent after the key. `loader.adlib` is refused, as in AdPlug. Not run in DOSBox.
- .adlib is a register-write format, exported under the owner's exception for IMF/WLF.
- Left: dtl 15 (needs a sample player), fmt 3, lem 3, d01 3 (done 2026-12-24, below), vib 1, cal 1, Nick Jones mus 1, snm 1, AdLib Tracker sng 1 (needs a second file).

### EdLib songs with samples (.d01) to MS-DOS, 2026-12-24

- `public/dos/adlplay8.exe` (`-DADL -DD01SB`): bbmp's `d01_cr.cpp`, the replayer of the app, with the song and its `.s01` appended. Its tenth track plays Sound Blaster samples through `tools/dos-rad-player/sbdsp.h`: 8-bit single-cycle DMA (DSP 40h, 14h), the song's own time constant, card settings from the BLASTER variable (A220 I5 D1 without one). Without a card the music plays and the scroller says that the samples are missing.
- All three local songs play samples. `verify.sh` against the app's own player, whole song past its loop, 0 lines differ (AdLib writes, timer divisors, sample start tick, offset, length, time constant, checksum of the bytes the DMA chip reads):

| Song | Loops at tick | Ticks compared | Log lines | Sample starts |
|---|---|---|---|---|
| crooner | 3,872 | 12,001 | 298,820 | 291 |
| gorgeous | 3,077 | 12,001 | 339,914 | 433 |
| the alibi | 13,067 | 15,001 | 724,750 | 1,141 |

- The card in that check is an emulation written for `dosharness.py`. A silent DOSBox-X run started the program, but its log gave no card lines, so no independent proof of the sample driver exists yet.

### FM Tracker, Vibrants, Shadowlands, Nick Jones and AdLib Tracker to MS-DOS, 2026-12-24 (rom28)

- `public/dos/adlplay9.exe` (`-DADL -DFMT_VIB`) plays five more formats with the code the app plays them with: bbmp's `fmt_cr.cpp`, `vib_cr.cpp` and `cal_cr.cpp`, the `Driver` class of `nick_jones.cpp`, and AdPlug's `adtrack.cpp`. `build.sh` cuts them out; the song file is appended unchanged. The other programs in `public/dos` are byte for byte the same (SHA-1 before and after).
- `.cal` and `.mus` hold several tunes: the number of the open one follows the song. An AdLib Tracker `.sng` needs its `.ins` (468 bytes); the export names it when it was not opened together with the song.
- The Vibrants replayer ends a song when its 64 KB image comes round, by a hash of all of it on each tick. That is too slow for a 386, so here each changed byte updates the hash. The restart tick is the same as in the app.
- `verify.sh`, every register write, timer divisor and tick against the app's own players, 0 lines differ, silent after the key:

| Song | Restarts at tick | Ticks compared | Writes |
|---|---|---|---|
| conquest of paradise .fmt | 77,082 | 80,001 | 53,126 |
| lassie come home .fmt | 126,780 | 130,001 | 49,894 |
| copper .vib | 7,150 | 22,001 | 2,538,255 |
| shadowlands .cal | 18,048 | 20,001 | 15,862 |
| first samurai .mus, tunes 0 to 3 | 1,203 / 319 / 447 / 11,519 | 12,001 each | 6,542 / 338 / 286 / 29,205 |
| song1 .sng (AdLib Tracker) | not measured | 20,001 | 113,536 |

- Not run in DOSBox or on a real PC. The check counts writes per tick, not how long a tick takes on a slow machine.
- `public/data/songs/fm-tracker/fm dance.fmt` is another format with the same extension (Davey W Taylor's FM Tracker, magic `FMTracker`). libopenmpt plays it, AdPlug does not, so there is no MS-DOS export.
- `.snm` (SnevenTracker, 1 song): not possible now. The app has no player for it, so there is nothing to use or to compare with.
- `.dtl` (Drum Traker, 15 songs): left out. The app plays its 8 digital channels as samples from `db.lib`, not as register writes, and its FM half is muted because no engine for SBFMDRV exists. A program needs an 8-channel Sound Blaster mixer and would still miss the FM notes.

### PT3 pitch of Second_Addition and Vectrex_Torture (rom28, read only, no code changed)

Measured with `tools/zx-pt3-check.ts --frames 9000 --bad`; both songs still [FAIL].

**Second_Addition, channel 1: 626 of 1,815 frames off pitch.**
- Measured: from frame 1729 the first two bad frames of each note of instrument 4 are 67 and 43 cents low. Instrument 11 between them is within the limit.
- In the song: instrument 4 has an arpeggio macro 11, 8, 5, 2, 0, -3, -5, -8, -10. Channel 1 has E5 00 (fine pitch) since order 7, row 0, and nothing resets it before these notes.
- Calculated from the dump, which rounds to whole Hz: Furnace is about 36 cents low on every arpeggio step. The PT3 is about 38 period units low on every step (about 105, 79, 64, 54 cents).
- Likely cause, not proven: the fine pitch goes into the PT3 as one fixed period offset for the whole arpeggio. A fixed offset is too large on the high steps. To prove it: print the tone offsets that `buildPt3` bakes for instrument 4.

**Second_Addition, channel 3: 870 of 8,664 frames, 850 of them in one run (6230 to 7080).**
- Measured: Furnace rises steadily; the PT3 rises too, but at about a third of the speed at the start (frames 6222 to 6236: 312 to 321 Hz against 310 to 313 Hz). The gap grows to about 800 cents.
- In the song: the only slides on this channel from order 30 on are 01 01 at order 31, row 0 and 03 01 at order 31, row 1 (D-4 to D-6). Order 31 then goes to speed 31 at row 28 and has no new slide.
- Likely cause, not proven: this long, slow portamento is fitted with too small a PT3 step. The frame numbers do not line up exactly with the song ticks (6230 against 6468), so the match rests on the shape of the slide.
- The other 20 bad frames (157 to 191) were not looked into.

**Vectrex_Torture: 5.6 % and 5.1 % bad frames on channels 1 and 2, limit 5 %.**
- The exporter itself reports 10 dropped pitch macros, 16 dropped vibrato or E5 notes and 61 notes on the nearest of the 31 samples. That fits the PT3 limits, but no bad frame was traced to a loss.

## 2026-12-24, rom29: Second_Addition and Vectrex_Torture traced; VRC6 saw volumes

**PT3, causes (all in `src/lib/export/zx/pt3Song.ts`, traced per frame):**
- A fine pitch or vibrato offset was computed on the period of the row's note. The player adds it to the period of the arpeggio step (frame 1729, step +8: 152 Hz wanted, 146 Hz played). The offset is now baked per arpeggio step.
- The long 03 on Second_Addition channel 3 used one constant period step, fitted on its first row: 779 cents behind at frame 7080. When a running portamento is more than 30 cents out it is replaced by glissandos per row, from the pitch reached.
- The hardware envelope shape kept the first value of a macro that settles on another one (8, then 10). It now takes the settled value.
- A slow 02 on Vectrex_Torture channel B kept a running glissando up to 30 cents off. A last build with a 10 cent limit is used when it fits and shares no more samples.

**9,000 frames, wrong frames before and after:** Second_Addition pitch 626 / 870 to 0 / 20 (channels 1 and 3), envelope 1,542 to 70: passes. Vectrex_Torture pitch 120 / 110 to 134 / 4, envelope 187 to 219, noise 0 to 24: still fails. Its samples exceed the limit of 31, and arpeggio-correct offsets make them more distinct, so channel A and the noise got slightly worse.

**VRC6 saw:** the driver scaled a 4-bit volume by 4, so the saw had 16 volume steps against Furnace's 64. `$55` in `third-party/famistudio/famistudio_ca65.s` now sets a 6-bit channel volume and the driver plays floor(volume * macro / 63), as vrc6.cpp does. The converter sends raw 0-63 macros in an instrument copy for the saw. All players were rebuilt; only the four VRC6 files changed.
Not traced: smashtv pulse 1 volume (748 frames), oby1_ingame VRC6 differences, Byte-Sized Bop VRC7 pitch (104 frames), carve_your_own_path N163 within half a driver step.

## 2026-12-24, rom30: NES expansion chips, whole songs against Furnace dev258

Method: `src/lib/export/__tests__/nesExpansionLockstep.test.ts` with `NES_LOCKSTEP_FULL=<json>`; wrong frames per console frame, on/off, pitch, volume, tone.

**The red smashtv saw test (`[68, 2424, 0]`): the export was right, the reference was wrong.** On a second play in the same engine, `furnace_seq_load_song` sends NOTE_OFF to every channel of the previous song, after `FurnaceDispatchEngine.startWithCoordinator` had already reset the chips. The first tick of the new play then lost its notes and the comparison lined up one frame off. The reset now comes after the song upload. The app had the same fault on every second play.

**Causes in the converter (`src/lib/export/nes/famistudioSong.ts`):**
- VRC7: 01/02/03/E1/E2/E5 were not sent at all (Byte-Sized Bop, order 5 row 116).
- An EDxx longer than its row played at the next row, up to 6 frames early (Byte-Sized Bop order 8 row 96). It now moves to the last empty row before it is due, as Furnace does with delayBehavior 2.
- VRC6 saw: fine pitch and slides were dropped (oby1_ingame E588: 5,142 frames; 0290 at frame 2221). The saw now takes the path of the pulses with period divider 14.
- At a loop to the song start Furnace resets the chips (loopModality 0 and 1); the ROM kept a held note ringing. A stop is now written on that row. Limit: a loop to a later row is not covered.
- VRC6 and MMC5 volume commands write the raw volume; after an ended volume macro nothing scales it again (vrc6.cpp, mmc5.cpp DIV_CMD_VOLUME). The driver kept scaling it by the last macro value (oby1_ingame saw, order 5 row 51: 17 for 33, 72 frames). Only without the song flag volMacroLinger: with it the ended macro stays on and keeps scaling (macroInt.cpp doMacro). A first version ignored the flag and broke one_sided_love (4,740 / 5,176 volume frames); that song now has its own test.
- The VRC6 reference model of the test now clears its registers on the reset write to $F000, as the chip code does.

**N163 slides (carve_your_own_path):** already right; 0 pitch frames of 16,827.
**smashtv pulse 1 volume, 748 frames:** 0 before this round's edits reached that path. Most likely importer commit 5893ab9e00 (ADSR macro kind); not proven.

**Remaining limits:** 24 oby1_ingame saw notes lie under the driver's lowest note (period 3664 or 3651, Furnace 4095; 144 frames, at most 199 cents). Byte-Sized Bop: 16 / 6 / 10 / 26 slide frames on VRC7 channels 1-4 are one driver step (8 F-number units, at most 10 cents) off. carve_your_own_path: one on/off frame on channels 1-4 at 13624. A volume above the last value of an ended macro cannot be reached and is listed as lossy.

## rom31 (2026-12-24): ZX and Vectrex PT3, Vectrex_Torture and Drifting in Colour

Tool: `tools/zx-pt3-check.ts` (ZX tap in MAME against Furnace). Converter: `src/lib/export/zx/pt3Song.ts`, shared by the ZX and the Vectrex PT3 export.

**Fault 1, envelope (fixed):** Furnace writes the auto-envelope period (`(tone * den / num) >> 4`, ay.cpp) at every tone change, so it follows the arpeggio. PT3 sets the envelope once per row, but its sample step has a signed envelope offset (b0 bits 1-5 with noise masked; `public/zx/pt3player.asm` CH_ENV, about line 1073). The converter baked only the vibrato in that offset and left the arpeggio out. It now bakes both, measured from the arpeggio step nearest the middle period.
**Fault 2, choice of samples (fixed):** the search for the 31 samples weighed only wrong tone frames. It now also weighs frames in which a heard envelope is more than 35 cents off.

Vectrex_Torture, 9,000 frames, before and after: channel A pitch 134 to 127, envelope 219 to 158, noise 24 to 16 frames.

**What is left in Vectrex_Torture:**
- Channel A pitch: vibrato and pitch macros need one sample per note and wave phase; the 31 samples are used up. The converter counts them: 10 notes without a pitch macro, 10 without a vibrato, 62 that share a sample at most 35 cents off. Frames 534-560 are a portamento under a held vibrato, up to 75 cents. Read from the frame dump, not proven note by note.
- Envelope: the same 31 samples; the offset is limited to -16..15; a slide moves the period once per row only.
- Noise: the noise period is part of the sample; 14 notes share the nearest one.

**Drifting in Colour in PT3 (unchanged: channel pitch 168/10/195, envelope 147, noise 113 of 1,500 frames):** two limits, both counted by the converter.
- 16 KB bank (ZX, 15,985 bytes): the row cuts EC (268) and ED (80) do not fit and are dropped. In the 32 KB Vectrex cartridge (21,504 bytes) they fit.
- 31 samples and 15 ornaments, ZX / Vectrex: release tails 505 / 104 cut, vibratos 32 / 33 and pitch macros 27 / 53 dropped, noise period shared by 20 / 108 notes, 10 ornaments past 15. 114 / 158 notes change the envelope shape within the note; PT3 sets it once per row.

**Route:** the ZX export plays every Furnace AY song with linear pitch by our own Z80 player (`packFurnaceAyTap`); both songs have 0 wrong ticks there (`test-data/zx-fur-check.json`). PT3 on the ZX is left for songs with period pitch. The Vectrex has only the PT3 player; the export dialog shows the list of dropped items as warnings.

## rom32 (2026-12-24): PT3 envelope range under an arpeggio

- ay.cpp for C-3 with arpeggio 0/4/7 and auto-envelope 1/2: periods 106/84/71, at the PT3 clock 105/83/70. The converter wrote the row at 83 with offsets +15/0/-13, so it played 98/83/70: +22 was cut at +15. Not rounding.
- The offset is 5 bits signed (-16..15), and the accumulate bit cannot help: no accumulator value reaches all three steps of a 3-frame cycle spanning 35.
- Fault: the row's period was always one of the steps. F-3 (79/62/53, span 26) fits from 65 but not from 62. `autoArp` now picks the middle when a step does not reach; `AutoEnv.off` carries the distance to the bake and to later envelope commands.
- Left in Vectrex_Torture (153 envelope frames of 9,000): every note with other offsets than wanted plays a shared or dropped sample; 31 samples and 15 ornaments are all in use. Frames 973-983: 26xx slide, 1.18 PT3 periods per 2 frames at the ZX clock, whole numbers only in PT3.

## rom33 (2026-12-24, uncommitted): NES low saw notes, and AdLib formats without an MS-DOS program

**Table.** "Famitune1 nsfe" passes now: the old failure was a missing Furnace.app; the tool falls back to `third-party/furnace-master/build-headless`.

**Low saw notes (oby1_ingame, 24 notes, 144 frames).** The note table starts at C-1; Furnace goes on to the 12-bit limit 4095. The converter clamped the note to C-1 and did not correct the pitch. It now sends one wide relative pitch step (`$01`, already in the driver) from C-1 to Furnace's period. Also applies to VRC6 pulses and 5B tones; on 11-bit chips both periods are 2047 and nothing is sent. Not covered: such a note under an arpeggio, slide, vibrato or pitch macro (listed as lossy). Test runs were still queued when this was written, see row ROM20-NES-EXPANSION.

**AdLib formats the app opens (AdPlug list in `formatRegistryData.ts`) that `adlTuneExt` in `dosRadExport.ts` does not accept.** Song counts are files in `public/data/songs`.

| Format | Songs | Reason |
|---|---|---|
| raw, rac, dro | 319, 0, 2 | recordings of register writes, refused on purpose |
| sng (SNGPlay, ObsM) | 2 | recording of register writes, refused on purpose |
| dtl | 15 | half its channels are Sound Blaster samples; needs a sample player |
| fmt (Davey W Taylor's FM Tracker) | 1 | plays in libopenmpt, AdPlug has no player for it |
| mus, mdy (AdLib MIDI), mdi | 0 (the three karl-morton .mus files are not AdLib) | needs mus.cpp / mdi.cpp in a DOS program, and an instrument bank for mus; only Nick Jones .mus is built in |
| rix, mkf | 0 | rix.cpp not built in, no song to test |
| sop | 0 | sop.cpp not built in, no song to test |
| hsp | 0 | packed HSC, unpacker not built in, no song to test |
| bmf | 0 | the player is inside `adlplay4.exe` for XAD files, but the .bmf name is not accepted; no song to test |
| got, msc | 0 | got.cpp is based on the IMF player, msc.cpp not read for its data type; no song to test |

## rom34 (2026-12-24, uncommitted): the "left" list of rom25 checked against the code, and what .dtl needs

The list was old. `adlTuneExt` in `dosRadExport.ts` accepts fmt, lem, d01, vib, cal, mus and sng, all landed in 68a3114fa0 (lem), 0680fb944b (d01) and 23c3ef941d (the other five). No code was written in rom34. Two of the list stay out:

- `.snm` (1 song): SnevenTracker. The app refuses it by name (`SNEVEN_TRACKER_NOT_PLAYABLE`), so there is no replay code to put on DOS and no reference to check against. It needs a player in the app first.
- `.dtl` (15 songs): below. The third `.fmt` (`fm dance.fmt`) is another format, not in AdPlug.

Recheck on the programs now in `public/dos`, `verify.sh` 3,000 ticks, 0 lines differ from the app's players, silent after the key:

| Songs | Log lines compared |
|---|---|
| xmas lemmings m1 / m2 / m3 .lem | 2,060 / 1,353 / 2,211 |
| conquest of paradise / lassie come home .fmt | 1,903 / 1,716 |
| copper .vib | 347,081 |
| shadowlands .cal | 1,828 |
| crooner / gorgeous / the alibi .d01 | 73,188 / 84,337 / 144,830 |
| song1 .sng | 27,226 |
| first samurai .mus, tunes 0 to 3 | 1,675 / 338 / 286 / 6,937 |

### .dtl: what a sample player would need (no code written)

Counted from the 15 song files and `db.lib`. "Sample bytes" are the sounds the song really hits, cut at the longest step (adjustrate 0). Length is for adjustrate 6.

| Song | Measures | Sample hits | Sounds used | Most at once | FM notes | FM channels used | Sample bytes | Seconds |
|---|---|---|---|---|---|---|---|---|
| basic snare beat | 4 | 42 | 5 | 2 | 48 | 1 | 12,074 | 8.6 |
| bass beat | 7 | 31 | 5 | 1 | 36 | 1 | 9,130 | 8.4 |
| cymbol time | 7 | 159 | 8 | 4 | 0 | 0 | 18,502 | 13.4 |
| first shot | 17 | 48 | 7 | 2 | 300 | 4 | 12,782 | 20.3 |
| guitar rock | 12 | 105 | 8 | 3 | 168 | 2 | 17,220 | 20.1 |
| hit the keyboard | 2 | 2 | 1 | 1 | 12 | 1 | 3,320 | 6.7 |
| i'm gonna git ya | 9 | 46 | 4 | 2 | 191 | 6 | 9,296 | 17.2 |
| my car won't crank | 9 | 86 | 6 | 2 | 48 | 1 | 11,952 | 12.9 |
| phart song | 7 | 79 | 5 | 2 | 12 | 1 | 11,410 | 13.4 |
| rap-a-long | 7 | 90 | 8 | 2 | 0 | 0 | 23,030 | 20.1 |
| rock man rock! | 7 | 133 | 8 | 3 | 0 | 0 | 21,248 | 16.7 |
| slow progression | 13 | 166 | 7 | 3 | 0 | 0 | 15,106 | 21.8 |
| steel drum beat | 3 | 12 | 3 | 1 | 16 | 1 | 6,474 | 5.0 |
| the ahhh song | 7 | 124 | 8 | 2 | 0 | 0 | 19,304 | 15.1 |
| the bell song | 11 | 17 | 2 | 1 | 147 | 5 | 3,984 | 15.8 |

- **Which songs use samples:** all 15 (1,140 hits). Five have no FM notes, so a sample player alone would play them whole: cymbol time, rap-a-long, rock man rock!, slow progression, the ahhh song. The other ten also need the FM half (978 notes).
- **Size:** at most 23,030 sample bytes and a 4,561 byte song. Only the sounds used go on the disk, not `db.lib` (193,346 bytes). `adlplay8.exe` already carries 53,542 sample bytes for `the alibi.d01`, so it fits.
- **Load:** no timer. DB.EXE paces the song by the Sound Blaster block interrupt: 166 bytes at 11,111 Hz, 66.9 interrupts a second. Each needs 166 output bytes, each the average of the tracks hit on the step (up to 4 in these songs, 8 possible). Estimate, not measured: about 1 million cycles a second with 4 tracks, about 4 % of a 25 MHz 386.
- **Missing in `sbdsp.h`:** it starts one sample and leaves the card interrupt masked. This needs an interrupt handler, two DMA buffers and the mixer (average; a result of 0 or less holds the previous byte; a hit is cut at the end of its step).
- **FM half:** needs the 128 instruments of `FM.IBK` (not in the project) and the note, level and voice rules of SBFMDRV, read from its code. Nothing of it exists here.
- **Reference:** the app cannot be one, its tracker mixer adds the tracks and DB.EXE averages them. A check needs the mix bytes of DB.EXE itself.
- **Tempo:** DB.EXE takes 0 to 10 blocks off each step after measuring the CPU. The app fixes that at 6 (`DTL_ADJUSTRATE`); the export would have to use the same.

## rom35 (2026-12-24): the four open NES expansion points checked against the code of today

All four were already fixed in 845a9d1fcb, 90e1ad8c14 and 3fef64ea2f; rom35 changed no converter code. Whole songs, traces of 14:32 made after the last converter edit (14:08), analysed again without the test's pitch tolerance:

| Point | Before | Now | Fix |
|---|---|---|---|
| smashtv VRC6 pulse 1, periods over 2047 | about 2,900 frames too high | 3,065 of 3,065 such frames have Furnace's period, 0 of 10,300 differ | own 12-bit note table (rom20nes); no loss entry needed |
| carve_your_own_path N163 channel 6 | 752 of 7,790 frames over 3 cents | still 752 over 3 cents, see below | slides are converted; the rest is the driver's pitch step |
| oby1_ingame pulses | 1 to 2 frames late; "silent from frame 9624" | 0 on/off, pitch, volume and tone frames of 11,501, saw included | rom30 |
| period off by one, smashtv and one_sided_love | 4,124; 460 and 2,300 frames | 0 | `furnaceTablePeriod`, Furnace's rounded table |

- oby1_ingame: Furnace resets the chip at the loop (frame 9601) without logging it, so the reference held volume 4; the ROM was right to be silent, and a stop is now written on that row. The cause of the late frames was never traced by itself; they are gone.
- **carve_your_own_path, correction to rom20nes and rom30:** "0 wrong frames" there means within half a pitch step of the driver (one step = 128 register units on the 8-channel player), a tolerance added to the test in rom20nes. It does not mean equal. Of the 752 frames, 572 are 3 to 4 cents off, 142 are 5.2 cents off (from frame 9257, 176 Hz) and 38 are slides at the bottom of the range, up to 1,965 cents apart (36 of them at about 0.5 Hz to 16 Hz, below hearing, two at 22 Hz). The error is up to 82.7 units, so "at most half a step" is also not exact: 342 frames pass half a step, all of them within 3 cents, because `n163PitchOffset` measures from the driver's note table. The loss list does not name the pitch step.
- `tools/nes-rom-check.ts` holds only synthetic captures and never reads the note table. The 2A03 check that does is `tools/nes-famistudio-check.ts`: all 26 rows of `test-data/nes-famistudio-check.json` pass with the rounded table (21 songs rerun at 14:27).

### rom35: the engine kept the previous song's clock and tuning

Famitune1 and Rise_against_the_ashes_to_the_new_dawn were added to the whole-song report. In that run they
followed oby1_ingame (PAL, A-4 = 436 Hz) and differed from the reference: pitch frames 13,821 / 13,795 / 13,821
(Famitune1) and 15,241 / 15,425 / 24,314 (Rise). The ROM values are the A-440 NTSC notes; the reference was off by
about 436/440 (Rise) and 436/440 with the PAL clock (Famitune1).

Read in the code: `applySongDispatchSettings` sent chip flags only when non-empty, and the tuning only when defined;
the parser stores 440 Hz as undefined; a chip both songs use is kept from song to song. So the app itself also played
such a song off key after a tuned or PAL one. The engine now always sends both, defaults included. Test:
`src/engine/furnace-dispatch/__tests__/songAfterTunedPalSongKeepsItsPitch.test.ts`. NOT YET RUN when this was
written, on old or new code; see ledger row ROM35-VRC6-SIBLINGS.

Unexplained: Famitune1 volume frames 511 / 222 / 1,047 (56 Hz song, the check assumes 60 Hz ticks); Rise on/off
2,438 / 2,335 / 825 and volume 44 / 31 / 2,005. Same kind of leak, not changed: a song without compat flags keeps the
previous song's.

### rom36: settings that leak, Rise, the N163 step, NSFe rest

Tests were queued, not run, when this was written (ledger row ROM36). Measured results are marked.

- **Leak between songs.** Tick rate, tempo, arp length, speeds, mix volumes, chip flags and tuning are always sent. Compat
  flags were sent only when present; a song without them now resets the chips to Furnace's defaults. Still sent only when
  present: module samples and wavetables (an empty list returns early). That is audible only if the next song refers to
  a sample or wave it does not have. Not changed.
- **Rise, frames 14961 to 15533, converter.** 0A04 is repeated without 0A00. A second slide at a volume limit was dropped;
  Furnace keeps the slide and the clamped volume. Fixed in `famistudioSong.ts`.
- **Rise from frame 25200, app.** The ROM was right. The last rows set speed 1 (0901, 0F01) and the song has loopModality 0.
  `DivEngine::reset` reloads speeds, virtual tempo and tick rate at the loop; `FurnaceSequencer.cpp` did not. It now keeps
  the values the host set and restores them. This changes every song with loopModality 0 or 1 that changes speed or tempo.
- **loopModality 2, converter.** Such a song runs on at its last speed, and the loop pass did not. It has its own row lengths now.
- **Measured, old against new converter over public/data/songs/furnace/nes:** only Rise changes (21,285 to 21,281 bytes);
  blanketcritter is refused by both (first chip is not a 2A03).
- **Left in Rise:** pulse 2 pitch 87 against 88 (frames 4731 to 4788, 44 frames) and 341 against 345 (18399 to 18413).
  The second is in the loss list as a slide over 2 semitones. The first is not explained.
- **N163.** The driver plays the nearest pitch step. The loss list names it when a note is more than 3 cents off.

### Measured after rom35 and rom36 (furnaceland)

- Clock and tuning: `songAfterTunedPalSongKeepsItsPitch.test.ts` fails on the old source and passes on the new one.
  Pitch frames fell to 685 / 557 / 153 (Famitune1) and 152 / 235 / 2,168 (Rise).
- Rise after rom36: on/off 48 / 0 / 0, pitch 0 / 58 / 0, volume 0 / 0 / 0.
- Open: Rise pulse 1, frames 27073 to 27120. One note is missing in the ROM in the loop pass; the same note sounds in the
  first pass (frame 1873). Open: the rest in Famitune1. Neither is explained.
- A note cut of 0 ticks (EC00) does nothing in Furnace, so a test for a pause needs EC01.

### rom37: samples and wavetables of the previous song, and .dtl

- **Leak, cause by reading.** `uploadModuleSamplesToPlatform` / `uploadModuleWavetablesToPlatform` returned early on an
  empty list, and `startWithCoordinator` skipped the sample upload for one. The lists in the WASM (`g_samples`,
  `g_wavetables` in `furnace-wasm/common/DivEngineStub.cpp`, plus `song.sample` / `song.wave` per chip) only grew.
  A shorter list also left the tail of the longer one in place.
- **Fix.** `furnace_dispatch_set_sample` / `_set_wavetable` with no data end the list at that index, on every chip.
  The engine sends that when the previous song's list was longer, and renders the chip's sample memory again.
  Blank entries from TypeScript alone were not enough: the chips test `sample < sampleLen`, so a NES in DPCM mode
  would still write 4010 to 4013 and 4015 for a sample that is not there.
- **Not measured when this was written:** whether a song in `public/data/songs/furnace` changes. The probe compares every
  register write of the first 6 s, alone and after a song with samples (ledger row ROM37-SAMPLE-LEAK).
- **.dtl, nothing built.** The required proof is a per-tick match against the real player. `db.exe` is not in the project
  (only `db.lib` is), and the scratch copy used for the 2026-12-12 disassembly is gone. The rules from that disassembly
  are written down in `2026-12-12-drum-traker-dtl-format.md`; a port of them checked only against `dtl-wasm`, which
  comes from the same notes, would prove nothing about the real player. .dtl keeps showing no MS-DOS export.

## rom38 (2026-12-24): the missing Rise note and the pitch rest

State when written: code changed, no queued test or trace had run yet. "Expected" below is read from code, not measured.

- **Rise, one pulse 1 note missing in the loop pass (frames 27073 to 27120).** The song fades VRC6 pulse 1 out with 0A02 in
  order 55 row 32 and jumps to order 0 with loopModality 0, a chip reset that gives the channel full volume again. The converter
  marks both "nothing sent yet" and "left to a slide" as `lastVol = -1`, so it saw no difference at the loop and sent no volume.
  The first note after the loop (order 4 row 56) has no volume column and stayed at 0 until order 5.
  Fix in `src/lib/export/nes/famistudioSong.ts`: `loopVolOps` sends the first pass's volume, and its running slide, before the loop
  pass. A song too large for the loop pass gets the same before its jump. Converter output: Rise 21,281 to 21,285 bytes.
- **Siblings changed by the same fix** (18 other files in public/data/songs/furnace/nes give the same bytes):
  carve_your_own_path N163 channels 1 to 4 (volume 15 back), nes_feature_test pulse 2 (15 back), going_up_a_step_at_time pulse 2
  (volume 1 with its 0Axy slide up running at the loop target). No harness compares the loop pass of the last two:
  `tools/nes-famistudio-check.ts` stops at the song end.
- **Famitune1 (56 Hz), 685 / 557 / 153 pitch frames.** Probable cause: the comparison, not the ROM. The capture stamps the first
  tick 128 samples in (FurnaceDispatch.worklet.js:1493), and the test rounded halves up. Ticks 5, 6 and 7 of every 14
  (frames 5.36, 6.43, 7.5 plus 0.17) then landed one frame late against the player, which puts a half on the earlier frame
  (`tickAtFrame`). Instrument 0 has the arpeggio 0,12,12, so such a frame reads an octave off. The test now counts frames
  from the first tick. Expected: most frames gone; 8 slides shorter than a semitone (in the loss list) may stay.
- **Rise pulse 2, 87 against 88 (frames 4731 to 4788).** Order 12: 0108 on row 12 (frame 4680), stopped by 01 without a value on
  row 20 (frame 4728), then held to row 30 (frame 4788). The held period after the slide stop differs by one. Side and cause open: the
  trace has to show whether one side runs one slide tick more.
- **Rise pulse 2, 341 against 345 (frames 18399 to 18413).** Driver limit: a slide over 2 semitones, FamiStudio slides evenly in
  period, Furnace evenly in pitch. It is in the export's loss list.
- Read the traces with `python3 /private/tmp/claude-501/s/230174831930/scratchpad/rom38/an.py <json>`.

## rom40 (2026-12-24): Famitune1, Rise pulse 2, oby1

- **Famitune1.** Frame 9 was the check (56 Hz ticks put one frame late, corrected in rom38). `nesExpansionLockstep.test.ts` now also counts
  `offTick`: ROM frames that equal no song tick within one tick of their time. Before the fix: 19 / 47 / 20 of 13,822 frames.
- **Converter fault.** Order 4 row 12, VRC6 pulse 2: 0312 to D#4 after 0106 had come within half a semitone of it. The converter rounded
  the reached pitch to D#4, saw no distance to slide and sent a plain note, which restarted the volume macro. Furnace sends no note-on
  while a porta runs (playback.cpp, "change the portamento target"). Fixed as `portaHeld` in `famistudioSong.ts`.
- **Rise pulse 2, frames 14393 to 14420.** No difference: the channel is silent on both sides, and from 14420 the periods are equal.
  The export's warning is a prediction by the converter (`lateOvr`), not a driver limit.
- **oby1_ingame.** 11,501 frames, no difference on the three VRC6 channels.
- **Open: Famitune1 after the loop.** From frame 13,166 the envelopes run up to about one song tick (18 ms) early or late. The loop pass is
  not dropped (16,308 bytes, no entry in the loss list), so its start phases are the next thing to trace.
- **Small limit.** Triangle, order 13 row 12 (frames 5426 and 12009): the 03 has 88 of 128 units left at 72 per tick, so Furnace needs two
  ticks; the ROM plays the target at once. It is in the loss list.
- Status: the tests and the whole-song trace of the fix were still queued when this was written (ledger row ROM40).

## rom41 (2026-12-24): the four older expansion differences

Whole songs, Furnace's dispatch against the ROM in Mesen2, expansion channels only.

- **one_sided_love (MMC5, 10,517 frames) and smashtv (VRC6, 10,817 frames):** no frame differs in on/off, pitch, volume or tone. Fixed by earlier work.
- **carve_your_own_path (N163, 16,827 frames):** the volume slide at 16803-16823 is right. One other frame was wrong on channels 1-4: 13623, the last
  frame before the song repeats, rang on. Order 65 row 63 has EC02; the converter dropped every note cut on the last row of a pass because
  it compared the cut with the next row, and there is none. `nextFrame` in `famistudioSong.ts` now uses the frame where the song repeats. After: 0.
  Channel 6 keeps 752 frames over 3 cents (driver pitch step, in the loss list). The other 20 convertible songs keep the same bytes.
- **Famitune1 (56 Hz), corrects "Open: Famitune1 after the loop" above.** The loop pass is right: frames 0-13,165 have 0 differences. One pass is
  6,144 ticks = 6,582.86 frames, so frame 13,166 starts the third pass, which needs a third sub-frame phase. The ROM replays the second pass's
  bytes. The phase returns after 7 passes and the music area has 76 bytes left. Engine limit: `famistudio_update` steps the envelopes once per
  console frame (`famistudio_ca65.s`, `@update_envelopes`, line 4224); the tempo gates only the rows. 126 / 120 / 146 frames remain. This
  was not in the loss list; it is now ("... one song tick early or late when the song repeats").
- **Open, read from the code only:** the compatibility flag `oneTickCut` (Furnace adds a one-tick gap before each note) is not read by the
  converter and not reported. No song in public/data/songs/furnace/nes sets it. A cut that runs past the last row of a pass is still dropped.
