/**
 * ChipDumpParsers — Chip-dump format dispatchers
 *
 * These are native-only formats with no UADE fallback — they each have
 * dedicated parsers that handle the chip register dump playback.
 *
 * Supported: VGM, YM, NSF, SAP, AY, KSS, HES, GBS, SPC, GYM, MDX, PiyoPiyo, TFM, PMD, S98, QSF
 *
 * Console game music (NSF/NSFE, GBS, HES, KSS, SPC, GYM, and VGM for the
 * chips game-music-emu emulates) plays on GmeEngine: GameMusicParser reads
 * the header and the song opens in the scope view.
 */

import type { TrackerSong } from '@/engine/TrackerReplayer';

/**
 * Try to parse a chip-dump format. Returns TrackerSong or null if not matched.
 */
export async function tryChipDumpParse(
  buffer: ArrayBuffer,
  filename: string,
  originalFileName: string,
  subsong = 0,
  companionFiles?: Map<string, ArrayBuffer>,
): Promise<TrackerSong | null> {

  // ── VGM/VGZ — Video Game Music register logs ─────────────────────────────
  // parseModuleToSong has already inflated a VGZ. SN76489 / YM2413 / YM2612
  // logs (Master System, Game Gear, Mega Drive) play on game-music-emu; logs
  // for other chips (YM2151, OPL, ...) keep VGMParser's Furnace rebuild.
  if (/\.(vgm|vgz)$/.test(filename)) {
    const { isGmeVgm, parseGameMusicFile } = await import('@lib/import/formats/GameMusicParser');
    if (isGmeVgm(buffer)) return parseGameMusicFile(buffer, originalFileName, subsong);
    const { parseVGMFile } = await import('@lib/import/formats/VGMParser');
    return parseVGMFile(buffer, originalFileName);
  }

  // ── NerdTracker II (.ned): editable Furnace NES song ─────────────────────
  // The wasm converter (furnace-fileops-wasm/src/nedToFur.cpp) maps patterns, orders and instruments
  // directly; the normal .fur load path opens the result.
  if (/\.ned$/.test(filename)) {
    const [{ nedToFurWasm }, { parseFurnaceFile }] = await Promise.all([
      import('@lib/import/wasm/FurnaceFileOps'), import('./FurnaceToSong'),
    ]);
    const song = await parseFurnaceFile(await nedToFurWasm(new Uint8Array(buffer)), originalFileName, 0);
    return { ...song, nedFileData: buffer.slice(0) }; // NedExporter writes edits back into it
  }

  // ── NSF/NSFe: editable Furnace song ──────────────────────────────────────
  // The wasm converter (furnace-fileops-wasm/src/nsfToFur.cpp) turns the track into a Furnace song and the
  // normal .fur load path opens it. One track per open: the subsong control converts another on a switch
  // (lib/import/fileSubsongs, format 'nsf'). Fallback rule: when the converter rejects the file (load
  // error, no PLAY frames, more than 256 instruments) it plays read-only on game-music-emu below.
  if (/\.nsfe?$/.test(filename)) {
    try {
      const [{ nsfToFurWasm, NSF_DEFAULT_FRAMES }, { parseFurnaceFile }, subs] = await Promise.all([
        import('@lib/import/wasm/FurnaceFileOps'), import('./FurnaceToSong'), import('@lib/import/fileSubsongs'),
      ]);
      const tune = await subs.chooseFileSubsong(subs.fileSubsongFormatByKey('nsf')!, buffer, originalFileName, subsong);
      const fur = await nsfToFurWasm(new Uint8Array(buffer), tune.current, NSF_DEFAULT_FRAMES);
      const song = await parseFurnaceFile(fur, originalFileName, 0);
      return { ...song, nsfFileData: buffer.slice(0), ...subs.fileSubsongsField(tune) };
    } catch (e) {
      console.warn(`[ChipDumpParsers] ${originalFileName}: NSF conversion failed, opening on game-music-emu:`, e);
    }
  }

  // ── Console game music on game-music-emu: NSF/NSFE, GBS, HES, KSS, SPC, GYM ──
  if (/\.(nsfe?|gbs|hes|kss|spc|gym)$/.test(filename)) {
    const { gameMusicType, parseGameMusicFile } = await import('@lib/import/formats/GameMusicParser');
    if (gameMusicType(buffer, filename)) return parseGameMusicFile(buffer, originalFileName, subsong);
  }

  // ── YM — Atari ST AY/YM2149 register dumps (YM2-YM6, LHA-packed or raw) ──
  // Played by the ZXTune engine's YM player (zxtune-wasm, ayumi YM2149).
  if (/\.ym$/.test(filename)) {
    const { parseZxtuneFile } = await import('@lib/import/formats/ZxtuneParser');
    return parseZxtuneFile(originalFileName, buffer);
  }

  // ── SAP — Atari 8-bit POKEY (via ASAP WASM engine) ────────────────────────
  if (/\.sap$/.test(filename)) {
    const { parseSAPFile } = await import('@lib/import/formats/SAPParser');
    return parseSAPFile(buffer, originalFileName);
  }

  // ── ASAP non-SAP formats — CMC, RMT, TMC, DLT, MPT etc. ────────────────
  if (/\.(cmc|cm3|cmr|cms|dmc|dlt|mpt|mpd|rmt|tmc|tm8|tm2|fc)$/.test(filename)) {
    const { parseAsapFile } = await import('@lib/import/formats/AsapParser');
    return parseAsapFile(buffer, originalFileName);
  }

  // ── AY — ZX Spectrum AY (ZXAY EMUL) ───────────────────────────────────────
  // `.emul` and `.amad` too: the corpus names these files after the ZXAY SUBTYPE instead
  // of the container, and `ay-emul/spring.emul` begins with the bytes
  // `ZXAYEMUL`. Playback is aylet in wasm (AyletEngine); the parser draws the
  // grid and carries the file as `ayFileData`.
  //
  // NOTE: this extension test duplicates the one in FORMAT_REGISTRY, which is
  // why registering `.emul` there was not enough on its own. Every branch in
  // this file re-decides what the registry already knows; deriving them from
  // the registry is the fix, and it is bigger than this change.
  if (/\.(ay|emul|amad)$/.test(filename)) {
    const { parseAYFile } = await import('@lib/import/formats/AYParser');
    return parseAYFile(buffer, originalFileName);
  }

  // ── AY STRC — same container, host-side replayer payload ────────────────
  // No available player implements it; the parser throws the reason
  // (thoughts/shared/research/2026-10-04_ay-strc-amad.md). `.amad` (Amadeus,
  // FXM data) is an AY payload the aylet wasm plays, routed above.
  if (/\.strc$/.test(filename)) {
    const { parseAYStructuredFile } = await import('@lib/import/formats/AYParser');
    return parseAYStructuredFile(buffer, originalFileName);
  }

  // ── MDX — Sharp X68000 (YM2151 + ADPCM) ─────────────────────────────────
  if (/\.mdx$/.test(filename)) {
    const { parseMDXFile, mdxPdxFilename } = await import('@lib/import/formats/MDXParser');
    // The PDX the header names, when it came along (case-insensitive: X68000 names are upper case, disks vary).
    const pdxName = mdxPdxFilename(buffer).toLowerCase();
    const pdx = pdxName ? [...(companionFiles ?? [])].find(([key]) => key.toLowerCase().split('/').pop() === pdxName)?.[1] : undefined;
    if (!pdx) return parseMDXFile(buffer);
    const { decodePdxTones } = await import('@lib/import/formats/MDXPdxWasm');
    return parseMDXFile(buffer, await decodePdxTones(new Uint8Array(pdx)), pdx);
  }

  // ── ANSI music — BASIC PLAY strings in .ANS art files (PC speaker) ───────
  // Opens only when the file holds a music block that plays a note. Plain ANSI
  // art has no player anywhere (the registry marks .ans nativeOnly), so it is
  // refused here instead of falling through to libopenmpt and UADE, which can
  // only fail on it. `.mus` stays with Karl Morton / UFO (customDispatch).
  if (/\.ans$/.test(filename)) {
    const { isAnsiMusicFormat, parseAnsiMusicFile } = await import('@lib/import/formats/AnsiMusicParser');
    if (isAnsiMusicFormat(buffer)) return parseAnsiMusicFile(buffer, originalFileName, subsong);
    throw new Error(`${originalFileName}: ANSI art without a music block - nothing to play`);
  }

  // ── PiyoPiyo — Studio Pixel .pmd ('PMD' magic), before PC-98 PMD claims the extension ──
  if (/\.pmd$/.test(filename)) {
    const { isPiyoPiyoFormat, parsePiyoPiyoFile } = await import('@lib/import/formats/PiyoPiyoParser');
    if (isPiyoPiyoFormat(new Uint8Array(buffer))) return parsePiyoPiyoFile(buffer, originalFileName);
  }

  // ── P/ECE music driver — Aquaplus .pmd (header pointer check), before PC-98 PMD claims the extension ──
  if (/\.pmd$/.test(filename)) {
    const { isPieceFormat, parsePieceFile } = await import('@lib/import/formats/PieceParser');
    const bytes = new Uint8Array(buffer);
    if (isPieceFormat(bytes)) {
      const song = await parsePieceFile(bytes, originalFileName);
      if (song) return song;
    }
  }

  // ── AXS — IFF FORM/AXSF (magic check), AxsEngine plays the file ──
  if (/\.axs$/.test(filename)) {
    const { isAxsFormat, parseAxsFile } = await import('@lib/import/formats/AxsParser');
    const bytes = new Uint8Array(buffer);
    if (isAxsFormat(bytes)) {
      const song = await parseAxsFile(bytes, originalFileName);
      if (song) return song;
    }
  }

  // ── T0AST — The 0ok Amazing Synth Tracker .t0ast (signature check), T0astEngine plays the file ──
  if (/\.t0ast$/.test(filename)) {
    const { isT0astFormat, parseT0astFile } = await import('@lib/import/formats/T0astParser');
    const bytes = new Uint8Array(buffer);
    if (isT0astFormat(bytes)) {
      const song = await parseT0astFile(bytes, originalFileName);
      if (song) return song;
    }
    throw new Error(`T0AST file did not decode: ${originalFileName}`);
  }

  // ── BeRoTracker — .brt ('BRTF' signature check), BeRoTrackerEngine plays the file ──
  if (/\.brt$/.test(filename)) {
    const { isBeRoTrackerFormat, isBeRoTrackerZip, parseBeRoTrackerFile } = await import('@lib/import/formats/BeRoTrackerParser');
    const bytes = new Uint8Array(buffer);
    if (isBeRoTrackerZip(bytes)) throw new Error(`BeRoTracker song in the newer ZIP form is not supported: ${originalFileName}`);
    if (isBeRoTrackerFormat(bytes)) {
      const song = await parseBeRoTrackerFile(bytes, originalFileName);
      if (song) return song;
    }
    throw new Error(`BeRoTracker file did not decode: ${originalFileName}`);
  }

  // ── TFM Music Maker — ZX Spectrum TurboFM .tfe (2x YM2203), TFMEngine plays the file ──
  if (/\.tfe$/.test(filename)) {
    const { parseTfmMusicMakerFile } = await import('@lib/import/formats/TFMMusicMakerParser');
    return parseTfmMusicMakerFile(buffer, originalFileName);
  }

  // ── PMD — PC-98 Professional Music Driver (YM2608) ───────────────────────
  if (/\.(m|m2|mz|pmd)$/.test(filename)) {
    const { parsePMDFile } = await import('@lib/import/formats/PMDParser');
    return parsePMDFile(buffer);
  }

  // ── FMP (PLAY6) — PC-98 FMP music driver (YM2608 OPNA) ─────────────────
  if (/\.(opi|ovi|ozi)$/.test(filename)) {
    const { parseFmplayerFile } = await import('@lib/import/formats/FmplayerParser');
    return parseFmplayerFile(buffer, filename);
  }

  // ── S98 — Japanese computer FM register logs, replayed on ymfm (S98Engine) ──
  if (/\.s98$/.test(filename)) {
    const { parseS98File } = await import('@lib/import/formats/S98Parser');
    return parseS98File(buffer, originalFileName);
  }

  // ── QSF — Capcom QSound (CPS1/CPS2 arcade) ───────────────────────────────
  if (/\.(qsf|miniqsf)$/.test(filename)) {
    const { isQsfFormat, parseQsfFile } = await import('@lib/import/formats/QsfParser');
    if (isQsfFormat(filename, buffer)) {
      return parseQsfFile(buffer, filename);
    }
  }

  return null;
}
