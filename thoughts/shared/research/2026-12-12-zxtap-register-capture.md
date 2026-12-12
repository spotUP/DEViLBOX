---
date: 2026-12-12
topic: ZX Spectrum 128 tape export used AY register capture
status: changed (capture route no longer reachable)
---

# ZX Spectrum 128 tape: register capture vs real driver

House rule: a native export is song data for a real driver, never a playback / register-stream capture.

## Callers of the capture route (verified twice)

1. Grep: `recordZxTap` / `zxTapCapture` has one product caller, `handleExportZxTap` in
   `src/hooks/dialogs/useExportDialog.ts` (dynamic import). No bridge/MCP, tool or other export path imports it.
   `buildZxTap` / `fetchZxPlayer` (zxTap.ts) are called only by zxTapCapture.ts and tests
   (zxTap.test.ts, zxScreen.test.ts). `moduleExportService.ts` imports zxTap.ts only for the beeper tapes.
2. Dispatch structure: the tile exists when `validExportOptions.ts` adds `'zxTap'`:
   `add(i.furnaceAyAvailable.zx128 || i.zxPt3, 'zxTap')`.
   - `zxPt3` = `zxPt3TapAvailable(zxtuneFileData)`: a loaded .pt3 module -> already the real-driver path
     (`exportZxPt3Tap` -> `packPt3Tap`, Bulba's PT3 player).
   - `furnaceAyAvailable.zx128` = `furnaceAyScrambleExportAvailable(instruments, 'zx128')` = any instrument with
     `synthType === 'FurnaceAY'` and a furnace config. Before this change every such song (not .pt3) went to
     `recordZxTap`.

## Source formats that reached the capture

`FurnaceAY` instruments are made by (grep of `'FurnaceAY'` assignments in importers):

| Source | Where | Real-driver path |
|--------|-------|------------------|
| Furnace .fur / DefleMask .dmf with AY-3-8910 / AY8930 | FurnaceSongParser.ts (DIV_INS_AY / AY8930) | yes: furnaceToPt3 -> PT3 player |
| VGM with an AY-3-8910 | VGMParser.ts (`AY PSG`) | yes (grid notes derived from the register log) |
| PMD (SSG part) | PMDParser.ts | yes (grid) |
| Quartet (ST / PSG) | QuartetParser.ts | yes (grid) |
| Any song with an AY instrument created from a preset | furnacePresets.ts, uadeInstrumentPresets.ts | yes (grid) |

ZXTune formats other than .pt3 (.pt2, .stc, .ay, .vtx, ...) use `ZxtuneSynth` / `AyletSynth` instruments, so they
never opened the tile: no ZX module format reached the capture.

The real-driver path for all of them already existed: `furnaceToPt3` (`src/lib/export/zx/pt3Song.ts`), the grid
written as a ProTracker 3 module for S.V.Bulba's PT3 player. The Vectrex cartridge already uses it
(`exportFurnaceAyScrambleFile('vectrex')` -> `parseFurnaceSong` -> `furnaceToPt3`).

## Change made

- `exportZxFurnaceAyTap` in `src/lib/export/zx/zxPt3Export.ts`: `exportFurnaceAyScrambleFile('zx128')` ->
  `parseFurnaceSong` -> `furnaceToPt3` -> `packPt3Tap` (same player and same refusals as a .pt3: TurboSound, module
  over 16 KB). Lossy conversion items are shown as warnings.
- `handleExportZxTap` calls it instead of `recordZxTap`; one subsong per tape (warning when the song has more).
- Dialog text no longer says the song is recorded.
- No refusal branch was needed: every format that opens the tile has the PT3 route. Songs the PT3 route cannot
  hold are refused by `packPt3Tap` / `furnaceToPt3` with a named reason (shown by `notify.error`).
- Test: `src/lib/export/__tests__/zxPt3TapExportWiring.test.ts` (hook no longer reaches the capture; a converted
  Furnace AY song packs as PT3 song data).

## Left for the owner

- `src/lib/export/zx/zxTapCapture.ts` is now unreachable from the product. `zxTap.ts` `buildZxTap` / `fetchZxPlayer`
  and the register-stream player (`public/zx/player.asm/.bin/.json`) are used only by it and by tests. Not deleted
  (reserved components); removal is the owner's call.
- Fidelity: the last `tools/zx-pt3-check.ts` verdicts (`test-data/zx-pt3-check.json`, 2026-11-19) pass 3 of 10 AY
  songs (pitch drift on AyMate, Drifting in Colour, Flat Wave Society, Vectrex_Torture, remark_music, vibe_zone;
  Second_Addition over 16 KB). pt3Song.ts's header said it would replace the capture once that check passes. The
  route is now the shipped one regardless (house rule); closing those gaps is open work in furnaceToPt3, shared with
  the Vectrex cartridge.
- Multi-subsong songs: the capture recorded every subsong onto one tape; the PT3 player plays one.
