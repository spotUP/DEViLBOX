---
date: 2026-12-12
topic: ROM export gaps by format family
status: research
---

# ROM export gaps by format family

## What was counted, and from which structure

- **ROM routes**: read from the export dialog's gates in `src/hooks/dialogs/useExportDialog.ts` and each target's
  `*ExportAvailable` function: `gbRomExportAvailable`, `mdRomExportAvailable`, `smsRomExportAvailable`,
  `pceRomExportAvailable`, `c64PrgExportAvailable`, `nesRomExportAvailable` (src/lib/export/{gb,md,sms,pce,c64,nes}/*Export.ts),
  SNES via `FURNACE_SNES_CHIP_ID` (TAD, src/lib/export/tad), Neo Geo / Vectrex / ZX 128 via
  `furnaceAyScrambleExportAvailable` (FurnaceExporter.ts), ZX QuadTone via `QUADTONE_PLATFORM`.
  **Every one of them gates on `furnaceNative.chipIds`**, and every one rebuilds the song with `liveFurnaceModule()`.
  So a song has a ROM route if and only if it was loaded into the Furnace model and carries the right chip.
- **Which formats load into the Furnace model** (`parseFurnaceFile` / `convertFurnaceToDevilbox` callers):
  `.fur` (ModuleLoader.ts:300, AmigaFormatParsers.ts), `.dmf` DefleMask (ModuleLoader.ts:132),
  `.ned` NerdTracker 2 (ChipDumpParsers.ts, nedToFurWasm), `.nsf/.nsfe` (ChipDumpParsers.ts, nsfToFurWasm),
  `.ftm/.0cc/.dnm` FamiTracker by magic (AmigaFormatParsers.ts). No other importer produces `furnaceNative`.
- **Song counts**: `public/data/songs/files.json` (33,826 entries), grouped by the first directory under
  `/data/songs/` (one dir per format). Per-target check corpora: `test-data/{c64,gb,md,neogeo,nes,pce,sms,snes}-rom-check.json`
  (5, 13, 29, 8, 24, 11, 8, 25 songs).

## Formats with a ROM route

| Format dir | Songs | Route | Targets reached (per song, by chip) |
|---|---|---|---|
| nsf | 19,549 (13,038 .nsf, 1,682 .nsfe; 2,797 .dmc are DPCM samples, not songs) | nsfToFur | NES |
| nintendo-sound-format | 5,015 | nsfToFur | NES |
| deflemask | 1,810 | .dmf | MD, SMS, GB, PCE, NES, C64, Neo Geo (system per file) |
| furnace | 456 | .fur | per subdir: genesis 29 MD, snes 25 SNES, nes 22 NES, gameboy 13 GB, pce 10 PCE, sn7 11 SMS, c64 8 C64, ay8910/specs2 AY scramble (ZX/Vectrex/arcade); none for misc 51, multichip 43, esfm 39, virtualboy 33, arcade 31 (part), opl 20, msx 12, opz 12, x16 10, ay8930 8, a2600 6, wonderswan 6, amiga 5, lynx 5, opm 5, x68000 5, pc98 4, vic20 2, ymz280b 2 |
| nsfe | 331 | nsfToFur | NES |
| nerdtracker-2 | 54 | nedToFur | NES |
| famitracker | 2 | Furnace WASM | NES |

## Formats with no ROM route, by song count (top 40)

Chip family = the hardware the format's own replayer drives. "Target exists" = a ROM target for that chip
already exists, the gap is only the import path into the Furnace model (or a direct converter).

| Songs | Format dir | Chip family | Target exists? |
|---|---|---|---|
| 3,491 | ad-lib | OPL2/OPL3 FM (PC) | no (no OPL ROM target; MSX-Music/OPLL would be the nearest) |
| 748 | iff-smus | Amiga Paula (PCM) | no |
| 571 | quartet-st | Atari ST YM2149 (+ sample) | no (AY scramble targets ZX/Vectrex need the Furnace model) |
| 222 | sndh | Atari ST YM2149 | no (same) |
| 220 | sonix | Amiga Paula | no |
| 220 | suntronic | Amiga Paula | no |
| 79 | richard-joseph | Amiga Paula | no |
| 64 | tsm | Amiga Paula | no |
| 50 | behringer-td-3 | TB-303 pattern (not a chip song) | n/a |
| 46 / 41 | dave-lowe / dave-lowe-new | Amiga Paula | no |
| 43 | midi | General MIDI | n/a |
| 37 / 32 | special-fx-st / special-fx | Atari ST YM2149 / Amiga | no |
| 35 | sound-images | Amiga Paula | no |
| 32 | scott-johnston | C64 SID | **yes: C64 (GoatTracker PRG)** |
| 28 | aprosys | Amiga Paula | no |
| 27 | goat-tracker-ultra | C64 SID | **yes: C64** (GoatTracker is the C64 target's own driver; route = write .sng straight to `gt_export_prg`) |
| 25 / 18 | sonix-music-driver / sonix-scores2 | Amiga Paula | no |
| 24 | pierre-adane-packer | Amiga Paula | no |
| 18 | pokeynoise | Atari 8-bit POKEY | no |
| 16 | octamed-mmdc | Amiga Paula | no |
| 16 | syntracker | Amiga Paula | no |
| 15 | amigaklang | Amiga Paula | no |
| 14 | digital-sonix-and-chrome | Amiga Paula | no |
| 14 | maximum-effect | Amiga Paula | no |
| 12 | sid | C64 SID | **yes: C64** |
| 6 | quartet-psg | Atari ST YM2149 | no |
| 5 | pt3 | AY-3-8910 (ZX) | **yes: ZX 128 / Vectrex (pt3Song.ts exists)** |
| 3 / 3 / 1 / 1 / 1 | vgm / s98 / gym / gbs / hes / spc / kss | register logs and rips | MD/GB/PCE/SNES targets exist; rips are not editable song data (owner rule: native export = song data for a real driver, never stream capture) |

Everything else (about 170 dirs, 1 to 11 songs each) is an Amiga Paula or PC sample-tracker format with no
console chip; a ROM route for those would need a Paula-class target (no console in the target list mixes 4+
sample channels except SNES via TAD and Neo Geo ADPCM).

## Top 3 gaps (by songs reachable on an existing target)

1. **C64 SID formats -> C64 PRG**: goat-tracker-ultra 27 (direct: `.sng` into `gt_export_prg`, no conversion),
   scott-johnston 32, sid 12, sid-wizard 3, cheesecutter 1, sid-factory-2 1, ben-daglish-sid 1. Target exists.
2. **AY/YM formats -> ZX 128 / Vectrex**: quartet-st 571, sndh 222, special-fx-st 37, quartet-psg 6, pt3 5, ym 2,
   ay-* 3. Target exists (AY scramble + pt3Song), needs an import into the Furnace AY model or a direct PT3 writer.
3. **ad-lib (3,491) -> OPL**: largest single gap; no OPL console target exists. Nearest real driver: MSX (OPLL via
   MSX-Music) or PC-98 (OPN); a target decision for the owner, not a converter task.

Also: the `furnace/` corpus has 300+ songs on chips with no ROM target (ESFM, Virtual Boy, OPL, X16, WonderSwan,
Lynx, Atari 2600, OPM/X68000, PC-98). Those are new-target work, ordered by count: misc/multichip (mixed), esfm 39,
virtualboy 33, opl 20, msx 12, opz 12, x16 10.

## 2026-12-12 update: AY/YM real-driver findings (ROM-GAP-AY-YM)

- pt3 (5): now exported to ZX Spectrum 128 .tap from the Export dialog ("ZX Spectrum 128 (.tap)" tile). The tape holds S.V.Bulba's Vortex Tracker II PT3 player (public/zx/pt3player.bin) at 32768 and the PT3 module (grid edits written through Pt3Exporter / Pt3Edit WASM) at 49152 in bank 0x10. Code: src/lib/export/zx/zxPt3Export.ts. TurboSound (02TS footer, two AYs) and modules over 16 KB are refused. 1:1 effect measurement against a zxtune reference AY stream is NOT done (zxtune123 not installed; MAME spec128 smoke not run).
- Vectrex: pt3Song.ts has a PT3 cart builder, but the dialog wires Vectrex only for Furnace AY. Not wired for pt3 yet.
- Rule violation found: the existing zxTap route for Furnace AY songs (recordZxTap / zxTapCapture.ts) is a register-stream capture, not song data for a real driver.
- Likely bug: nativeExportRouter.ts pt3 route matches on song.pt3NoteOffsets, which liveTrackerSong() never carries, so the Native pt3 export likely never fires from the dialog. Unverified.
- sndh (222): the file embeds its own Atari ST 68000 replay code. The real-driver target is Atari ST (a .prg or disk image that calls the embedded init/play). A ZX or Vectrex target cannot run it.
- quartet-st (571), quartet-psg (6): need the Quartet ST driver; real target is Atari ST.
- special-fx-st (37): own ST driver; real target is Atari ST.
- ym (2): register dump, not song data. No real-driver export is possible; leave out.
- ay-* (3): .ay files embed Z80 player code already. A PT3 inside a .ay can reuse packPt3Tap.
- Conclusion: for the ST formats the honest real-driver target is an Atari ST export. Converting them to PT3 would be a lossy converter and is an owner decision.

## 2026-12-12 special-fx-st (37): driver located, .prg export not built

- Driver: the original 68000 replay IS inside each .doda/.jd file (code + data rip). UADE's
  third-party/uade-3.05/amigasrc/players/wanted_team/SpecialFX_ST/src/Special FX ST_v3.asm finds tables in it by
  opcode search (Find1..FindA: $E740, $4880D040, $08C70007, $41FA ...) and runs its OWN adapted copy of the replay
  (original YM block `lea -$7800,a0 / movep.w` commented out, replaced by SetEmu + Amiga YM emulation). It never
  calls the code in the file, so it gives no init/play/stop entry points.
- No SNDH rip of any Special FX title in public/data/songs/sndh (only an unrelated modmate/robocop3.snd).
- Blockers for a packRunnerPrg() route (Quartet PSG pattern):
  1. No common entry convention: header bra.w tables of 3/5/7/8 entries in ~22 files, none in ~15
     (e.g. voyager.doda: init ~$210, play ~$454, YM reset ~$332, derived by eye only).
  2. No relocation table. voyager.doda + wildwheels_ingame.jd use absolute longs based at 0 (lea $14, move.b d0,$6);
     ~16 files (batman, battlecommand, darkman, navyseals, addams, t2 ...) carry lea abs.l into the game's own memory
     (eagleplayer rebases these via its "Base"/$00110010 table search). Relocating needs a flow-following
     disassembly per file to find every absolute operand; a byte scan would also hit data.
  3. Timer A: ~27 files start/stop MFP Timer A ($FFFFFA19) and contain rte handlers; a few reference vector $134,
     most do not install it (the game did). Which handler goes on $134 must be found per variant.
- Grid: .doda files start with $0000, so SpecialFXParser (Amiga Special FX, BRA at 0) does not take them; ST songs
  load through UADE only, no editable grid, no writer. Export = verbatim file.
- Next slice (one opus RE agent): classify variants by the header table, map entry points per variant against the
  eagleplayer's Init/Play labels, and do the 21 PC-relative files (no abs.l lea) first; abs-based files after.

### 2026-12-12 result: .prg export built (src/lib/export/atari/specialFxStPrg.ts)

Hatari check `nice -n 19 npx tsx --tsconfig tsconfig.app.json tools/atari-st-prg-check.mts --special-fx-st`
(test-data/atari-st-special-fx-st-prg-check.json): 17 of 17 exported songs pass, 23 files refused.

| Files | Songs | Verdict | Reason |
|-------|-------|---------|--------|
| Keith Tinman/pushover *.doda (12) | 12 | PASS, 49.9 Hz, 33-103 tone values | PC-relative build; music-enable byte $01 set at pack |
| - unknown/wildwheels title.doda | 1 | PASS, 49.9 Hz | PC-relative build; enable byte $02 already $01 in file |
| - unknown/wildwheels jingles.doda | 4 | PASS, 49.9 Hz, 39-104 tone values | one-shot jingles, end before 6 s (check skip is 25 VBLs for this mode) |
| other 22 .doda | - | REFUSED | variables at fixed game addresses (abs.l), replay cannot run at another address |
| wildwheels_ingame.jd | - | not offered | not a .doda (Amiga build) |

- Silent-Pushover cause (objdump, pushover menu.doda): Play $62A `move.b $01(pc),d0; and.b $1A(pc),d0;
  move.b $03(pc),d1; and.b $1B(pc),d1; or.b d1,d0; beq.w rts` guards the YM loop at $640 (lea $FFFF8800). With
  $01 = 0, $53C also forces mixer reg 7 = $FF. Init's voices (at $2A) set bit 0 of $1A (`bset #0` at $484); no code
  writes $01/$03, the game does. Pushover headers are all zero, so the pack ORs bit 0 into the byte found by that
  sequence (findSpecialFxStMusicEnable). Wild Wheels: same sequence at $3E8 with $02/$03, both $01 in the file.
- Jingles: with skip 300 VBLs the check saw 0 tone / 0 volume values (212 writes, idle); with skip 1 the same songs
  gave 40-105 tone values and 1386-2684 writes, so they end inside the first 6 s.

## ROM-GAP-C64-SID part 2: .sid files as a C64 .prg (2026-12-12)

The export runs each tune's own embedded 6502 player. Nothing is converted. `src/lib/export/c64/psidPrg.ts` reads the PSID header (load/init/play, song count, start song, speed flag) and hands the payload to `buildC64Prg`. `buildC64Prg` now places the payload at its own load address. Its wrapper calls init with the subtune in A, then calls play from a CIA1 timer A IRQ. The wrapper also shows the c64 player screen (SONG n/m).

- VBI tunes: the timer is set to 50 Hz (PAL) or 60 Hz (NTSC) after init.
- CIA tunes: the KERNAL default latch is written before init, so a period that the init sets itself survives.
- Refused, with the file name and reason:
  - RSID (needs the real-machine start-up environment)
  - play = 0 (the tune installs its own interrupt)
  - PlaySID-specific flag
  - a second SID
  - a load range inside the start-up program
  - a payload plus screen past $D000
- Grid edits: only SID-Wizard edits are written back into the PSID (sidWizardFileData). Every other .sid exports the original file, and the export warns "Exported from the original .sid file; grid edits are not written into it."

VICE check: `nice -n 19 npx tsx tools/c64-sid-prg-check.ts` writes `test-data/c64-sid-prg-check.json`. The check runs x64sc headless with -warp and -limitcycles for 10 s of SID dump. Each tune must give steady play-rate write bursts and gate-ons. VBI tunes must also run at 50/60 Hz within 5%.

| File (public/data/songs/sid) | Mode | Measured play rate | Gate-ons / 10 s | Result |
|---|---|---|---|---|
| abaddon | VBI | 49.99 Hz | 180 | pass |
| bax-hc-dmc4 | CIA (own init) | 100.29 Hz | 157 | pass |
| cmp-dns | CIA (own init) | 99.24 Hz | 47 | pass |
| eco | VBI | 50.00 Hz | 28 | pass |
| galway-wizball (song 4) | CIA (own init) | 200.5 Hz | 2 | pass (low gate count; not checked by ear) |
| hubbard-commando | VBI | 50.00 Hz | 126 | pass |
| jch-awry | VBI | 49.99 Hz | 90 | pass |
| jch-coops | VBI | 50.00 Hz | 19 | pass |
| jch-tyne | VBI | 50.00 Hz | 76 | pass |
| lees-last-ninja (song 3) | VBI | 49.99 Hz | 21 | pass |
| proton | VBI | 50.00 Hz | 78 | pass |
| tel-cybernoid | VBI | 50.00 Hz | 44 | pass |

Result: 12 of 12 pass. All 12 are PSID v2.

`public/data/songs/scott-johnston` holds 62 files: 31 `sjs.*` Amiga Scott Johnston modules and 31 `smp.*` IFF 8SVX sample banks. I checked this twice, by head bytes and by `file`. None of these files is a C64 file, so none can export as a C64 .prg. The brief's count of 32 is wrong.
