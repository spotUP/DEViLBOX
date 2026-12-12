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
