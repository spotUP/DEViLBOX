/**
 * parseModuleToSong - Shared module file → TrackerSong converter
 *
 * Used by both the main tracker view (App.tsx) and the DJ file browser.
 * Handles all supported formats: MOD, XM, IT, S3M, Furnace, DefleMask, MIDI,
 * HivelyTracker/AHX, Oktalyzer, OctaMED, DigiBooster, Future Composer, and
 * 130+ exotic Amiga formats via UADE catch-all.
 * Returns a self-contained TrackerSong ready for a TrackerReplayer.
 *
 * Format routing is delegated to focused parser modules in ./parsers/:
 *   - MidiToSong.ts       — MIDI → TrackerSong conversion
 *   - FurnaceToSong.ts    — Furnace / DefleMask → TrackerSong
 *   - PatternExtractor.ts — MOD/XM/IT/S3M via libopenmpt + fallback instruments
 *   - AmigaFormatParsers.ts — HVL, OKT, MED, FC, 100+ exotic Amiga/PC formats
 */

import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { UADEEngine, UADEMetadata } from '@/engine/uade/UADEEngine';
import { useSettingsStore, type FormatEnginePreferences } from '@/stores/useSettingsStore';
import { isAudioFile } from '@/lib/audioFileUtils';
import { FormatRefusedError } from './FormatRefusedError';
import { resolvedFormatEngines } from '@/engine/nuade/nuadeRouting';
import { applyNuadeChoice } from './parsers/withNuade';
import type { MIDIImportOptions } from './MIDIImporter';

// Re-export state accessors from PatternExtractor for backwards compatibility
export { getLastPatternHash, getLastLibOpenMPTMetadata } from './parsers/PatternExtractor';

/** Get current format engine preferences (non-reactive, snapshot read) */
function getFormatEngine(): FormatEnginePreferences {
  return useSettingsStore.getState().formatEngine;
}

interface ParseOptions {
  subsong?: number;
  preScannedMeta?: UADEMetadata;
  midiOptions?: MIDIImportOptions;
}

/**
 * Parse a tracker module file and return a TrackerSong.
 * Handles .fur, .dmf, .mod, .xm, .it, .s3m, .mid, .hvl, .ahx, .okt, .med,
 * .digi, .fc/.fc14 and many more exotic Amiga formats via UADE.
 *
 * Format engine preferences (Settings → Format Engine) control which parser
 * is used for formats supported by multiple engines (MOD, HVL, MED, FC, etc.).
 */
export async function parseModuleToSong(file: File, requestedSubsong?: number, preScannedMeta?: UADEMetadata, midiOptions?: ParseOptions['midiOptions'], companionFiles?: Map<string, ArrayBuffer>, uadeEngine?: UADEEngine): Promise<TrackerSong> {
  // Amiga prefix name ("mod.Electro Lisa_col"): UADE's catch-all takes it before the native MOD parser,
  // so a real ProTracker file named that way lost its PSKc colours. Name it by extension when the MOD parser accepts it.
  const prefixed = /^(.*\/)?mod\.(.+)$/i.exec(file.name);
  if (prefixed) {
    const { isMODFormat } = await import('./formats/MODParser');
    if (isMODFormat(await file.arrayBuffer())) file = new File([file], `${prefixed[1] ?? ''}${prefixed[2]}.mod`);
  }
  const filename = file.name.toLowerCase();
  // Absent: the format picks (a command-stream file opens on its first tune that sounds); UADE counts from 0.
  const subsong = requestedSubsong ?? 0;
  let buffer = await file.arrayBuffer();
  // A DEViLBOX song on a DJ deck (the tracker opens its own through openSong).
  if (/\.(dbx|dbox)$/.test(filename)) {
    const { savedSongAsTrackerSong } = await import('@/lib/song/savedSong');
    return savedSongAsTrackerSong(buffer, file.name, (f, tune, meta, midi, companions) => parseModuleToSong(f, tune, meta, midi, companions, uadeEngine));
  }
  const explicitPrefs = getFormatEngine();
  // The routes read plain native/uade values for every key; the table's keys resolve through the one resolver.
  const prefs = resolvedFormatEngines(explicitPrefs);

  // ── Gzip auto-detection ────────────────────────────────────────────────────
  // Many Amiga archives are gzip-compressed (magic bytes 0x1f 0x8b).
  // Transparently inflate before format routing (VGZ too: the router reads
  // the VGM header to choose game-music-emu or VGMParser).
  const header = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  if (header[0] === 0x1f && header[1] === 0x8b) {
    const pako = await import('pako');
    const inflated = pako.ungzip(new Uint8Array(buffer));
    buffer = inflated.buffer as ArrayBuffer;
    console.log(`[parseModuleToSong] Gzip detected, inflated ${file.size} → ${buffer.byteLength} bytes`);
  }

  // ── Regular Audio ─────────────────────────────────────────────────────────
  // If it's a regular audio file (MP3, WAV, etc.), it shouldn't be here.
  // The DJ UI should handle it via DeckAudioPlayer directly.
  if (isAudioFile(file.name)) {
    throw new Error(`Cannot parse ${file.name} as a tracker module: it is a regular audio file.`);
  }

  // ── MIDI ──────────────────────────────────────────────────────────────────
  if (filename.endsWith('.mid') || filename.endsWith('.midi')) {
    const { parseMIDIFile } = await import('./parsers/MidiToSong');
    return parseMIDIFile(file, midiOptions);
  }

  // ── Format-specific routing ────────────────────────────────────────────────
  // Covers HVL/AHX, DMF/X-Tracker, Furnace, OKT, MED, FC, UADE formats,
  // S3M, IT, XM, MOD native parsers, and UADE catch-all.

  // AdPlug OPL formats — try TS parser for editable pattern import
  const { detectFormatFromContent, isAceTrackerModule, ACE_TRACKER_NOT_PLAYABLE, isSnevenTrackerModule, SNEVEN_TRACKER_NOT_PLAYABLE, noPlayerNotice } = await import('./FormatRegistry');
  // The DJ deck parse (openDeckSong) skips prepareModuleImport: without this, tryRouteFormat
  // takes tiny.am by its `tiny.` prefix to Sonix/UADE.
  if (isAceTrackerModule(new Uint8Array(buffer))) throw new FormatRefusedError(ACE_TRACKER_NOT_PLAYABLE);
  if (isSnevenTrackerModule(new Uint8Array(buffer))) throw new FormatRefusedError(SNEVEN_TRACKER_NOT_PLAYABLE);
  const notice = noPlayerNotice(file.name, new Uint8Array(buffer));
  if (notice) throw new FormatRefusedError(notice);
  const fmt = detectFormatFromContent(filename, new Uint8Array(buffer));
  if (fmt?.nativeParser?.parseFn === 'parseAdPlugFile') {
    try {
      const { parseAdPlugFile } = await import('./formats/AdPlugParser');
      const result = parseAdPlugFile(buffer, file.name);
      if (result) return result;
    } catch { /* fall through to WASM extraction */ }
  }

  // AdPlug WASM extraction — for CmodPlayer-based formats (A2M, AMD, CFF, etc.)
  // Try extracting editable patterns from the WASM module before falling back to streaming
  const { isAdPlugWasmFormat } = await import('./adplugFormats');
  if (isAdPlugWasmFormat(filename) && (fmt?.key ?? 'adplug') === 'adplug') {
    try {
      const { extractAdPlugPatterns } = await import('./formats/AdPlugWasmExtractor');
      const extracted = await extractAdPlugPatterns(buffer, file.name, [...companionFiles ?? []].filter(([name]) => /\.(003|ins)$|(^|\/)insts\.dat$/i.test(name)).map(([name, data]) => ({ name, data })));
      if (extracted) return extracted;
    } catch (err) {
      console.warn('[parseModuleToSong] AdPlug WASM extraction failed:', err);
    }
  }

  const { tryRouteFormat } = await import('./parsers/AmigaFormatParsers');
  const routed = await tryRouteFormat(buffer, filename, file.name, prefs, subsong, preScannedMeta, companionFiles, uadeEngine, requestedSubsong);
  if (routed) {
    // Keyboard preview plays the Sampler's PCM; fill it where the parser left the samples to libopenmpt.
    const { attachOpenMPTSamples, adoptOpenMPTModule } = await import('./wasm/OpenMPTConverter');
    await attachOpenMPTSamples(routed, !!uadeEngine);
    // After attach: it resets the bridge when it loads the module. Only the tracker song adopts:
    // a DJ deck parse (the only caller passing uadeEngine) must not take over the shared soundlib.
    if (!uadeEngine) await adoptOpenMPTModule(routed);
  }
  if (routed) return await applyNuadeChoice(routed, { registryKey: fmt?.key, buffer, fileName: file.name, companions: companionFiles, prefs: explicitPrefs });

  // ── Final fallback: libopenmpt + UADE ──────────────────────────────────────
  // MOD files can be routed to UADE for authentic Amiga playback
  if ((filename.endsWith('.mod') || filename.endsWith('.m15')) && prefs.mod === 'uade') {
    const { parseUADEFile } = await import('@lib/import/formats/UADEParser');
    return await parseUADEFile(buffer, file.name, prefs.uade ?? 'enhanced', subsong, preScannedMeta, companionFiles, uadeEngine);
  }

  const { parseTrackerModule } = await import('./parsers/PatternExtractor');
  try {
    return await parseTrackerModule(buffer, file.name);
  } catch {
    // `.mus` belongs to UFO (UADE, by its FORM/DDAT/BODY/CHAN bytes) and Karl Morton
    // (SONG/SMPL chunks, libopenmpt); both were routed above. A `.mus` that is neither
    // (boogie.mus, comic.mus, doink.mus: a 128-byte header then status/note/velocity/delta
    // events) has no player anywhere - UADE's only `.mus` player is UFO, and it answered
    // "module check failed" and left a stray WantedTeam.bin. Refuse it by name instead.
    if (filename.endsWith('.mus')) {
      throw new Error(`${file.name}: no player for this .mus - it is not a UFO (MicroProse) or Karl Morton module, and libopenmpt and UADE have no other .mus player`);
    }
    // If libopenmpt fails, try UADE as last resort
    const { parseUADEFile } = await import('@lib/import/formats/UADEParser');
    // For .mod files without a standard MOD signature at offset 1080 (M.K., FLT4,
    // etc.), use the mod_comp prefix so UADE's PTK-Prowiz replayer can content-detect
    // the packed format (Startrekker Packer, SKYT, etc.)
    let uadeFileName = file.name;
    if (filename.endsWith('.mod') && buffer.byteLength > 1084) {
      const sig = new Uint8Array(buffer, 1080, 4);
      const sigStr = String.fromCharCode(sig[0], sig[1], sig[2], sig[3]);
      const validMODSigs = ['M.K.', 'M!K!', 'FLT4', 'FLT8', '4CHN', '6CHN', '8CHN', 'OCTA',
        '2CHN', 'CD81', 'TDZ1', 'TDZ2', 'TDZ3', '5CHN', '7CHN', '9CHN', '10CH', '11CH',
        '12CH', '13CH', '14CH', '15CH', '16CH', '18CH', '20CH', '22CH', '24CH', '26CH',
        '28CH', '30CH', '32CH'];
      if (!validMODSigs.some(s => sigStr.startsWith(s.slice(0, 4)))) {
        const baseName = file.name.replace(/\.mod$/i, '');
        uadeFileName = `mod_comp.${baseName}`;
        console.log(`[parseModuleToSong] No MOD signature at 1080, trying UADE as packed MOD: ${uadeFileName}`);
      }
    }
    return await parseUADEFile(buffer, uadeFileName, prefs.uade ?? 'enhanced', subsong, preScannedMeta, companionFiles, uadeEngine);
  }
}
