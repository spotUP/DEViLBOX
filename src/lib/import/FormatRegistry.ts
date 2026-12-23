/**
 * FormatRegistry — Single source of truth for all supported music file formats.
 *
 * Every format DEViLBOX can load is defined here once. Consumers (ImportModuleDialog,
 * ModuleLoader, GlobalDragDropHandler, UnifiedFileLoader, parseModuleToSong) all
 * derive their format lists, extension sets, and detection logic from this registry.
 *
 * Adding a new format = adding one entry here. No other file needs format lists.
 */

import { isGoatTrackerSong } from './formats/GoatTrackerDetect';
import { isRichardJosephSong } from './formats/RichardJosephDetect';
import { isSunTronicV13Format } from './formats/SunTronicV13';
import { isBugMonSave } from './formats/SidMon1Detect';
import { isVoices8Format } from './formats/Voices8Detect';
import { isIffSmusHeader } from './formats/IffSmusDetect';
import { isZoundMonitorFormat } from './formats/ZoundMonitorDetect';
import { hasMonotoneSignature } from './formats/monotoneGrid';
import { isPieceFormat } from './formats/PieceParser';
import { isSpeedyA1Format } from './formats/SpeedyA1SystemParser';
import { isPaulRobothamFormat } from './formats/PaulRobothamParser';
import { FORMAT_REGISTRY, type FormatDefinition } from './formatRegistryData';
import { detectFormat } from './formatFilenameMatcher';
import { isFamiTrackerModule } from './formats/FamiTrackerDetect';

// The data and the filename matcher live in leaf modules the API server can
// reach without this file's app graph; they are re-exported so every existing
// importer keeps its import path.
export * from './formatRegistryData';
export { getFormatExtensions, isSupportedFormat, detectFormat } from './formatFilenameMatcher';

/** A file the registry names as a song in its own right (not the Amiga catch-all). */
export function isSongByName(name: string): boolean {
  const det = detectFormat(name.toLowerCase());
  return !!det && det.key !== 'amiga_formats_catchall';
}

/**
 * Content-magic fallback for files whose NAME reveals nothing (extensionless
 * Amiga rips like `newest_play`, `paradroid.final`). Reads only the header, so
 * it's cheap to run on the handful of files a name-based check rejected. Keep the
 * checks here unambiguous (strong magics only) so this never steals a drop from
 * another format. Currently: SunTronic V1.3 "Delirium" hunk executables,
 * SidMon 1.0 / BugMon editor song saves, IFF SMUS scores (FORM....SMUS),
 * 8 Voices songs (structure check, needs the first 0xD00 bytes), and with
 * `filename` an extensionless Zound Monitor song (modland AJ/AJSong/AJSong; its
 * DTP_Check2 tag is four bytes, so only a name with no extension may take it).
 */

/**
 * Ace Tracker (Atari Falcon, New Beat) module: 'AM01' at offset 0. The magic
 * beats any name rule: Modland's `Ace Tracker/Thomas/tiny.am` matched Sonix
 * TINY by its `tiny.` prefix and went to UADE (2026-12-09).
 */
export const isAceTrackerModule = (b: Uint8Array): boolean =>
  b.length >= 4 && b[0] === 0x41 && b[1] === 0x4d && b[2] === 0x30 && b[3] === 0x31;
export const ACE_TRACKER_NOT_PLAYABLE = 'Ace Tracker (Atari Falcon) modules are not playable yet';

export const isSnevenTrackerModule = (b: Uint8Array): boolean =>
  b.length >= 20 && String.fromCharCode(...b.subarray(0, 20)) === 'SnevenTracker Module';
export const SNEVEN_TRACKER_NOT_PLAYABLE = 'SnevenTracker modules are not playable yet';

export function isSupportedByHeader(bytes: Uint8Array, filename?: string): boolean {
  return isSunTronicV13Format(bytes) || isBugMonSave(bytes) || isIffSmusHeader(bytes) || isVoices8Format(bytes)
    || (filename !== undefined && isExtensionlessZoundMonitor(filename, bytes));
}

function isExtensionlessZoundMonitor(filename: string, bytes: Uint8Array): boolean {
  const base = filename.split('/').pop() ?? filename;
  return !base.includes('.') && isZoundMonitorFormat(bytes, base);
}

/**
 * Detection by name, corrected by content where one extension names two
 * formats. `detectFormat` answers from the name alone and is what the
 * registry declares; this is what the loader, the song index and the headless
 * sweep use when they hold the bytes, so all three agree (2026-10-05
 * broken-formats sweep: 16 GoatTracker songs were indexed as Zound Monitor
 * and rendered through UADE, Digital Tracker and Imago Orpheus modules went
 * to AdPlug, PiyoPiyo to PMD98).
 *
 * The rules are the collisions themselves, nothing else: a file whose name
 * resolves to a format that is not in this table keeps that answer.
 */
/**
 * The format the loaded song was opened as: by content when its bytes are held
 * (a Richard Joseph .sng is not Zound Monitor, the name-only answer), else by name.
 * The project tab's format badge and the editor theme both read it.
 */
export function loadedFormat(fileName: string | null | undefined, bytes: ArrayBuffer | Uint8Array | null): FormatDefinition | null {
  if (!fileName) return null;
  return bytes ? detectFormatFromContent(fileName, bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)) : detectFormat(fileName);
}

/** Ultima 6 music: the LZW pseudo-header AdPlug's u6m.cpp accepts. */
function isUltima6Music(bytes: Uint8Array): boolean {
  if (bytes.length < 6) return false;
  const decompressed = bytes[0] + (bytes[1] << 8);
  return bytes[2] === 0 && bytes[3] === 0 && bytes[4] + ((bytes[5] & 1) << 8) === 0x100 && decompressed > bytes.length - 4;
}

export function detectFormatFromContent(filename: string, bytes: Uint8Array): FormatDefinition | null {
  const byName = detectFormat(filename);
  const lower = filename.toLowerCase();
  const ext = lower.slice(lower.lastIndexOf('.') + 1);
  const ascii = (at: number, text: string): boolean => {
    if (bytes.length < at + text.length) return false;
    for (let i = 0; i < text.length; i++) if (bytes[at + i] !== text.charCodeAt(i)) return false;
    return true;
  };
  const byKey = (key: string): FormatDefinition | null => FORMAT_REGISTRY.find((f) => f.key === key) ?? null;

  // shortcut: no Ace Tracker entry yet, so no format claims an AM01 file; return byKey('aceTracker') once the WASM replayer lands (thoughts/shared/plans/2026-12-09_ace-tracker-support.md)
  if (isAceTrackerModule(bytes)) return null;

  // A 7-Zip archive is no song whatever its name starts with (UFO.7z); nothing here unpacks one.
  if (ascii(0, '7z\xbc\xaf\x27\x1c')) return null;

  if (!byName && isExtensionlessZoundMonitor(filename, bytes)) return byKey('zoundMonitor');

  // An AdPlug extension beats a name prefix (sonic.a2m, digi.rad, ss.adlib): a
  // format that won only by prefix in the name pass never owns that extension.
  const adplug = byKey('adplug');
  if (byName && adplug && byName !== adplug && adplug.extRegex?.test(lower) && !byName.extRegex?.test(lower)) return adplug;

  // FamiTracker / Dn-FamiTracker by magic under any name; Face the Music ('FTMN') stays the name-only answer for .ftm.
  if (isFamiTrackerModule(bytes)) return byKey('famitracker');

  // Saves whose name says nothing: only their bytes name them.
  if (!byName) {
    if (isIffSmusHeader(bytes)) return byKey('iffSmus');
    if (isBugMonSave(bytes)) return byKey('sidmon1');
    if (isVoices8Format(bytes)) return byKey('voices8');
  }

  switch (ext) {
    case 'seq':
    case 'sqs':
      // Atari sequencers use .seq too: only the TD-3 magic names one.
      if (ascii(0, '\x23\x98\x54\x76')) return byKey('td3');
      break;
    case 'm':
      // Ultima 6 music (AdPlug u6m): the pseudo-header u6m.cpp checks; PMD98 is the name-only answer.
      if (isUltima6Music(bytes)) return adplug;
      break;
    case 'mus':
      // AdLib Visual Composer MUS: major 1, minor 0, tune id 0 (mus.cpp); Karl Morton is the name-only answer.
      if (bytes.length > 6 && bytes[0] === 1 && bytes[1] === 0 && bytes[2] === 0 && bytes[3] === 0 && bytes[4] === 0 && bytes[5] === 0) return adplug;
      // Nick Jones' PC driver with its music data behind it (First Samurai; nick_jones.cpp): the first three entry points.
      if (ascii(0, 'g\x03\0\0\xeb\x03\0\0#\x04\0\0')) return adplug;
      break;
    case 'nsf':
      // a hot.* prefix (anders0land) beats the .nsf extension in the name pass: the NESM header settles it
      if (ascii(0, 'NESM\x1a')) return byKey('nsf');
      break;
    case 'sng':
      // THE .sng rule (U4.5), the only one: every opener (drop, file browser,
      // jukebox, MCP, restore), the song index and the sweep reach it here.
      // Three formats use .sng. GoatTracker carries its GTS!..GTS5 magic,
      // Richard Joseph 'RJP' + 'SMOD'; what is left is Zound Monitor, the only
      // other claimant (the registry's name-only answer for every .sng, which
      // is why a name alone must never classify one).
      if (isGoatTrackerSong(bytes)) return byKey('goatTracker');
      if (isRichardJosephSong(bytes)) return byKey('richardJoseph');
      // AdPlug's SNGPlay ('ObsM') and Faust Music Creator ('FMC!').
      if (ascii(0, 'ObsM') || ascii(0, 'FMC!')) return adplug;
      break;
    case 'dtm':
      // Digital Tracker (Atari Falcon, libopenmpt) starts 'D.T.'; AdPlug's DTM
      // (DeFy Adlib Tracker) starts 'DeFy DTM '.
      if (ascii(0, 'D.T.')) return byKey('dtm');
      break;
    case 'imf':
      // Imago Orpheus carries 'IM10' at offset 60; id Software IMF has no magic.
      if (ascii(60, 'IM10')) return byKey('imagoOrpheus');
      break;
    case 'snd':
      // Atari ST SNDH carries 'SNDH' at offset 12 (or is ICE!-packed); the
      // Amiga formats that share `.snd` have neither. Every SNDH collection
      // names its files `.snd`, and all of them went to UADE (2026-10-05).
      if (ascii(12, 'SNDH') || ascii(0, 'ICE!')) return byKey('sndh');
      break;
    case 'mon':
      // MONOTONE (PC speaker tracker) starts with the Pascal string "MONOTONE";
      // Maniacs of Noise has no magic and is the name-only answer for .mon.
      if (hasMonotoneSignature(bytes)) return byKey('monotone');
      break;
    case 'mod':
    case 'cba': // a Chuck Biscuits module starts 'CBA'; a ChipTracker module named .cba carries KRIS
      // ChipTracker (KRIS) modules circulate named .mod; they carry 'KRIS' at
      // offset 952 where a ProTracker module has sample headers, and the MOD
      // parser rejects them.
      if (ascii(952, 'KRIS')) return byKey('kris');
      break;
    case 'ems':
      // EMS 1.24 and EMS v6 share .ems; v6 carries the tag 'E.M.S. V6' at offset 0.
      if (ascii(0, 'E.M.S. V6')) return byKey('emsv6');
      break;
    case 'dat':
      // .dat is a name any program uses (Ken's AdLib Music ships an insts.dat instrument bank): only a file
      // that passes the Paul Robotham player's own check is a song. 'SAdT' is Surprise! AdLib Tracker (AdPlug sa2).
      if (ascii(0, 'SAdT')) return adplug;
      if (byName?.key === 'paulRobotham' && !isPaulRobothamFormat(bytes)) return null;
      break;
    case 'fmt':
      // libopenmpt reads Davey W Taylor's FM Tracker, whose files open with this magic and version (Load_fmt.cpp).
      // Morten Stenshorne's FMTRK editor shares the extension and no engine here reads it.
      if (!ascii(0, 'FMTracker\x01\x01')) return null;
      break;
    case 'dsm':
      // DSIK ('RIFF....DSMF' or 'DSMF') and Dynamic Studio ('DSm\x1a'); assembler listings share the extension.
      if (byName?.key === 'dsm' && !ascii(8, 'DSMF') && !ascii(0, 'DSMF') && !ascii(0, 'DSm\x1a')) return null;
      break;
    case 'sas':
      // Speedy A1 System passes its player's own check; any other .sas is Sonic Arranger (the loader asks in the same order).
      return byKey(isSpeedyA1Format(bytes) ? 'sonicArrangerSas' : 'sonicArranger');
    case 'pmd':
      // Studio Pixel PiyoPiyo starts 'PMD'; PC-98 PMD98 files start with a version byte.
      if (ascii(0, 'PMD')) return byKey('piyoPiyo');
      // P/ECE music driver: byte 0 = 0, part count, every header pointer inside the file (before PC-98 PMD).
      if (isPieceFormat(bytes)) return byKey('piece');
      break;
    default:
      break;
  }
  // Future Composer BSI carries "FUCO" whatever the name says (fc.* prefix, .fc extension).
  if (byName?.key === 'fc' && ascii(0, 'FUCO')) return byKey('fcBsi');
  // .mso and mso.* carry the MSOB marker: the medley entry, whose own .ml extension belongs to MusicLine by name.
  if (byName?.key === 'uade_mso' && ascii(0, 'MSOB')) return byKey('medley');
  return byName;
}

/**
 * Get all formats that are playable by libopenmpt in the ImportModuleDialog preview.
 */
export function getLibopenmptPlayableKeys(): Set<string> {
  return new Set(
    FORMAT_REGISTRY
      .filter(f => f.libopenmptPlayable)
      .map(f => f.key)
  );
}

/**
 * Get all format keys that are native-only (no UADE/libopenmpt toggle).
 */
export function getNativeOnlyKeys(): Set<string> {
  return new Set(
    FORMAT_REGISTRY
      .filter(f => f.nativeOnly)
      .map(f => f.key)
  );
}

