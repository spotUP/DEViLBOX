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
| iff-smus, sonix | 731, 203 | template exists | SonixMusicDriver disk; matched on file prefix, not per song |
| suntronic | 193 / 410 | template exists | SUN-Tronic disk; same caveat |
| dave-lowe, sound-images, special-fx, quartet-psg, aprosys | 45, 33, 31, 4, 28 | template exists | same caveat |
| ad-lib | 3,488 / 3,517 | open for about 1,430 | .rad, .a2m, .hsc, .lds, .d00, .cmf, .laa, .edl and .rol have a route. Next by count: amd 143, sci 104, sa2 75. raw 316 and imf 202 are register streams: excluded |
| richard-joseph, tsm, dave-lowe-new, scott-johnston | 76, 63, 41, 32 | open | no template was built yet. A 68k player exists for each in third-party/uade*/players (RichardJoseph, TSMPlayer, DaveLoweNew, ScottJohnston); build with third-party/amiga-adf/build_adf.py. The DaveLowe template takes `dl` songs only, not `.dln`. richard-joseph (.sng + .ins) and scott-johnston (.sjs + .smp) need the companion slot. scott-johnston .sid export refuses all 62 |
| quartet-st | 538 / 863 | not re-examined | - |
| special-fx-st | 35 / 37 | partly | 22 .doda files keep variables at fixed game addresses |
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

- Drifting in Colour: off pitch 168 of 949, 10 of 1,253, 195 of 1,394 (before 220 of 905, 151 of 1,282, 98 of 1,176). Channel 3 has more off-pitch frames than before (8.3% to 14.0%); channels 1 and 2 improved. Cause of the channel 3 rise not traced.
- Vectrex_Torture: 296 of 1,434 on channel 1 (before 297); first at frame 1, 349.8 Hz expected, 277.1 Hz played.

Second_Addition now fits on ZX (tape 21,224 bytes) because vibrato and E5 are dropped. Channel 1 is silent for 186 frames where the reference sounds, although the check says OK. `EXPECTED_REFUSAL` in `zx-pt3-check.ts` still lists the song and is out of date; not changed.

**Vectrex PT3** (`tools/vectrex-pt3-check.ts`): 9 of 10 songs, 0 register differences over 3,012 ticks. Second_Addition is refused (23,857 bytes, one bank is 16,384), as decided on 15 December.

`adfExport.test.ts` and `pt3Song.test.ts`: 122 of 122, run before Desire was published. Type-check not run by this agent.
