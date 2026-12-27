/**
 * Export Functions - Song/SFX/Instrument Export Utilities
 */

import { embeddedUserSoundFonts } from '@engine/fluidsynth/userSoundFonts';
import { saveAs } from 'file-saver';
import type { Pattern } from '@typedefs';
import type { InstrumentConfig, EffectConfig } from '@typedefs/instrument';
import type { ProjectMetadata } from '@typedefs/project';
import { APP_VERSION } from '@constants/version';
import type { AutomationCurve } from '@typedefs/automation';
import { useFormatStore } from '@stores/useFormatStore';
import { snapshotSong } from '@/lib/song/snapshotSong';
import type { DubBusSettings } from '@/types/dub';
import type { AutoDubPersonaId } from '@/stores/useDubStore';
import { compressProject, decompressProject } from '@/lib/projectCompression';
import { FILE_DATA_FIELDS } from '@engine/formatFileDataFields';
import { encodeMaxTrax, parseMaxTrax } from '@lib/import/formats/maxtrax/maxtraxFormat';
import { useSF2Store, sf2PayloadOf } from '@stores/useSF2Store';
import { useCheeseCutterStore, cheeseCutterPayloadOf } from '@stores/useCheeseCutterStore';
import { toTypedJson, fromTypedJson } from '@/lib/persistence/typedJson';
import { savedSongToJson } from '@/lib/song/savedSong';
import { CURRENT_SCHEMA, migrateStoredInstrument } from '@/lib/persistence/migrations';
import { idGenerator } from '@/utils/idGenerator';

// ── Binary FileData field names in useFormatStore ──
// Single source of truth lives in `src/engine/formatFileDataFields.ts` and is
// kept in sync with `TrackerSong` by a completeness ratchet test. Do NOT
// re-hardcode a list here — extend FILE_DATA_FIELDS instead.
const BINARY_FILE_DATA_FIELDS = FILE_DATA_FIELDS;

/**
 * Serialized shape of the two-file companion/sidecar collections that some
 * UADE formats need (Sonix .instr/.ss, TFMX mdat+smpl, Richard Joseph, Jason
 * Page). These are arrays/maps of buffers, not single buffers, so they are
 * serialized separately from FILE_DATA_FIELDS.
 */
export interface SerializedCompanionFiles {
  /** Sonix external instrument files, keyed by memfs-relative path. */
  sonixSidecarFiles?: Array<{ path: string; data: string }>;
  /** Generic two-file UADE companions, keyed by filename. */
  uadeCompanionFiles?: Array<{ name: string; data: string }>;
}

/** Encode an ArrayBuffer or Uint8Array to base64 */
function bufferToBase64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

/** Decode base64 to ArrayBuffer */
export function base64ToBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/**
 * Get the original module data for saving in .dbx files.
 * Prefers the already-encoded originalModuleData from format store,
 * falls back to encoding libopenmptFileData (ArrayBuffer) to base64.
 */
export function getOriginalModuleDataForExport(): { base64: string; format: string; sourceFile?: string } | null {
  const { originalModuleData, libopenmptFileData } = useFormatStore.getState();
  if (originalModuleData?.base64) return originalModuleData;
  if (libopenmptFileData) {
    const bytes = new Uint8Array(libopenmptFileData);
    // Detect format from magic bytes
    let format = 'UNKNOWN';
    if (bytes.length > 60) {
      const magic4 = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
      if (magic4 === 'IMPM') format = 'IT';
      else if (bytes[44] === 0x53 && bytes[45] === 0x43 && bytes[46] === 0x52 && bytes[47] === 0x4D) format = 'S3M';
      else {
        const xmSig = String.fromCharCode(...bytes.slice(0, 17));
        if (xmSig === 'Extended Module: ') format = 'XM';
        else if (bytes.length > 1083) {
          const modId = String.fromCharCode(bytes[1080], bytes[1081], bytes[1082], bytes[1083]);
          if (['M.K.', 'M!K!', 'FLT4', 'FLT8', '4CHN', '6CHN', '8CHN'].includes(modId)) format = 'MOD';
        }
      }
    }
    return { base64: bufferToBase64(libopenmptFileData), format };
  }
  return null;
}

/**
 * Collect all native engine binary data from the format store as base64.
 * Returns a map of { fieldName: base64String } for all non-null FileData fields.
 */
export function getNativeEngineDataForExport(): Record<string, string> | null {
  const store = useFormatStore.getState();
  const state = store as unknown as Record<string, unknown>;
  const result: Record<string, string> = {};
  for (const field of BINARY_FILE_DATA_FIELDS) {
    // MaxTrax: pattern/sample edits mutate the DECODED `maxTraxData` model, not
    // the pristine `maxTraxFileData` bytes. Re-encode the live model through the
    // same `encodeMaxTrax` the file-export router uses so saved projects carry
    // edits (single source of truth — no shadow serialization).
    if (field === 'maxTraxFileData' && store.maxTraxData) {
      result[field] = bufferToBase64(encodeMaxTrax(store.maxTraxData));
      continue;
    }
    const val = state[field];
    if (val && (val instanceof ArrayBuffer || val instanceof Uint8Array)) {
      result[field] = bufferToBase64(val as ArrayBuffer | Uint8Array);
    }
  }
  return Object.keys(result).length > 0 ? result : null;
}

/**
 * Whether the stores hold a native engine song (the same fields the save
 * serializes), without serializing it. getNativeEngineDataForExport encodes
 * every buffer as base64; asking "is there a song?" through it cost a full
 * encode per call and made a second reader of the save data.
 */
export function hasNativeEngineData(): boolean {
  const store = useFormatStore.getState();
  if (store.maxTraxData) return true;
  const state = store as unknown as Record<string, unknown>;
  return BINARY_FILE_DATA_FIELDS.some((field) => {
    const val = state[field];
    return !!val && (val instanceof ArrayBuffer || val instanceof Uint8Array);
  });
}

/**
 * Collect JSON-serializable native engine metadata for saving.
 */
export function getNativeEngineMetaForExport(): Record<string, unknown> | null {
  const state = useFormatStore.getState();
  const result: Record<string, unknown> = {};
  if (state.furnaceNative) result.furnaceNative = state.furnaceNative;
  // The song's module samples / wavetables: a sample chip (ES5506...) is silent without them.
  if (state.furnaceSamples) result.furnaceSamples = toTypedJson(state.furnaceSamples);
  if (state.furnaceWavetables) result.furnaceWavetables = state.furnaceWavetables;
  if (state.hivelyNative) result.hivelyNative = state.hivelyNative;
  if (state.klysNative) result.klysNative = state.klysNative;
  // The native models whose presence picks the editor: a save without them came back classic (U4.3).
  if (state.tfmxNative) result.tfmxNative = state.tfmxNative;
  if (state.sunTronicNative) result.sunTronicNative = state.sunTronicNative;
  // SID Factory 2 / CheeseCutter keep the song in their own store, edits included.
  if (state.editorMode === 'sidfactory2' && useSF2Store.getState().loaded) {
    result.sf2StoreData = toTypedJson(sf2PayloadOf(useSF2Store.getState()));
  }
  if (state.editorMode === 'cheesecutter' && useCheeseCutterStore.getState().loaded) {
    result.cheeseCutterStoreData = toTypedJson(cheeseCutterPayloadOf(useCheeseCutterStore.getState()));
  }
  if (state.hivelyMeta) result.hivelyMeta = state.hivelyMeta;
  if (state.furnaceSubsongs) result.furnaceSubsongs = state.furnaceSubsongs;
  if (state.furnaceActiveSubsong) result.furnaceActiveSubsong = state.furnaceActiveSubsong;
  if (state.channelTrackTables) result.channelTrackTables = state.channelTrackTables;
  if (state.channelTrackTransposes) result.channelTrackTransposes = state.channelTrackTransposes;
  if (state.channelSpeeds) result.channelSpeeds = state.channelSpeeds;
  if (state.channelGrooves) result.channelGrooves = state.channelGrooves;
  if (state.uadeEditableFileName) result.uadeEditableFileName = state.uadeEditableFileName;
  // The name the song was opened under: restoreFromStoredBytes pairs it with any engine's module bytes.
  if (state.sourceFileName) result.sourceFileName = state.sourceFileName;
  // ASAP chooses its player by extension: an RMT saved without its name came back as 'tune.sap'.
  if (state.asapFilename) result.asapFilename = state.asapFilename;
  // AdPlug picks its loader by extension: a D01/A2M/SCI saved without its name came back as 'song.d00', failed to load,
  // and the TS fallback looped pattern 0 (the grid stopped following playback).
  if (state.adplugFileName) result.adplugFileName = state.adplugFileName;
  if (state.adplugTicksPerRow) result.adplugTicksPerRow = state.adplugTicksPerRow;
  // The eagleplayer is chosen by id: the module bytes alone do not name it.
  if (state.nuadePlayerId) result.nuadePlayerId = state.nuadePlayerId;
  if (state.nuadeFileName) result.nuadeFileName = state.nuadeFileName;
  if (state.nuadeModuleFields) result.nuadeModuleFields = state.nuadeModuleFields;
  // The subsong the player was on (0 is a subsong: not a truthiness test); restoreFromStoredBytes puts it back.
  if (state.nuadeSubsong != null) result.nuadeSubsong = state.nuadeSubsong;
  if (state.eaglePlayerId) result.eaglePlayerId = state.eaglePlayerId;
  if (state.eaglePlayerFileName) result.eaglePlayerFileName = state.eaglePlayerFileName;
  if (state.eaglePlayerSubsong != null) result.eaglePlayerSubsong = state.eaglePlayerSubsong;
  // The tune the grid shows: restoreFromStoredBytes decodes that one again.
  if (state.fileSubsongs) result.fileSubsongs = state.fileSubsongs;
  if (state.uadeEditableSubsongs) {
    result.uadeEditableSubsongs = state.uadeEditableSubsongs;
    result.uadeEditableCurrentSubsong = state.uadeEditableCurrentSubsong;
  }
  if (state.editorMode !== 'classic') result.editorMode = state.editorMode;
  // The parser's song format (ASAP, MDX, PiyoPiyo...): engines gated on a
  // format list start from it. Without it a saved or crash-recovered MDX
  // came back voiced by Furnace synths through the TS tracker (2026-10-05).
  if (state.songFormat) result.format = state.songFormat;
  // A .dbx project holds any instrument type (no source-format lock); autosave and reload keep that.
  if (state.projectDocument) result.projectDocument = true;
  return Object.keys(result).length > 0 ? result : null;
}

/**
 * Collect the companion/sidecar files (two-file UADE formats) from the format
 * store as base64. Returns null when the loaded song has no companions.
 */
export function getNativeCompanionFilesForExport(): SerializedCompanionFiles | null {
  const state = useFormatStore.getState();
  const result: SerializedCompanionFiles = {};

  if (state.sonixSidecarFiles && state.sonixSidecarFiles.length > 0) {
    result.sonixSidecarFiles = state.sonixSidecarFiles.map(({ path, data }) => ({
      path,
      data: bufferToBase64(data),
    }));
  }

  if (state.uadeCompanionFiles && state.uadeCompanionFiles.size > 0) {
    result.uadeCompanionFiles = Array.from(state.uadeCompanionFiles.entries()).map(
      ([name, data]) => ({ name, data: bufferToBase64(data) }),
    );
  }

  return result.sonixSidecarFiles || result.uadeCompanionFiles ? result : null;
}

/**
 * The editor-mode / native-engine fields of a saved song (.dbx, autosave,
 * revision): decodes the base64 binaries and companions and copies the JSON
 * metadata, into the song-like object applyEditorMode reads. Pure - the
 * caller (applySong) applies it.
 *
 * It used to apply them itself (restoreNativeEngineData) and returned early
 * when a project had no native data, so a project saved from a MOD, loaded
 * after an AHX, kept the AHX editor (2026-09-29).
 */
export function decodeNativeEngineFields(
  nativeEngineData: Record<string, string> | undefined,
  nativeEngineMeta: Record<string, unknown> | undefined,
  linearPeriods?: boolean,
  companionFiles?: SerializedCompanionFiles | undefined,
): Record<string, unknown> {
  const songObj: Record<string, unknown> = { linearPeriods: linearPeriods ?? false };

  // Decode binary fields
  if (nativeEngineData) {
    for (const [field, b64] of Object.entries(nativeEngineData)) {
      const buf = base64ToBuffer(b64);
      // c64SidFileData, goatTrackerData, musiclineFileData are Uint8Array in the store
      if (field === 'c64SidFileData' || field === 'goatTrackerData' || field === 'musiclineFileData') {
        songObj[field] = new Uint8Array(buf);
      } else {
        songObj[field] = buf;
      }
    }
  }

  // MaxTrax: restore supplies only the `maxTraxFileData` bytes. The decoded
  // `maxTraxData` model drives the editor-mode dispatch (applyEditorMode keys
  // on it) and the grid/engine, so re-parse the bytes back into it here —
  // mirroring the file-export router's fallback. Without this a restored
  // MaxTrax project falls through to `classic` mode with an empty grid.
  if (songObj.maxTraxFileData && !songObj.maxTraxData) {
    songObj.maxTraxData = parseMaxTrax(songObj.maxTraxFileData as ArrayBuffer);
  }

  // Decode companion/sidecar files (applyEditorMode mirrors these into the store)
  if (companionFiles) {
    if (companionFiles.sonixSidecarFiles) {
      songObj.sonixSidecarFiles = companionFiles.sonixSidecarFiles.map(({ path, data }) => ({
        path,
        data: base64ToBuffer(data),
      }));
    }
    if (companionFiles.uadeCompanionFiles) {
      const map = new Map<string, ArrayBuffer>();
      for (const { name, data } of companionFiles.uadeCompanionFiles) {
        map.set(name, base64ToBuffer(data));
      }
      songObj.uadeCompanionFiles = map;
    }
  }
  // SunTronic native: its PCM list is the companion map the song was opened with (AmigaFormatParsers builds it from the
  // same files, songBranches saves them as uadeCompanionFiles); not saved on its own, so derived back here.
  if (songObj.sunTronicSongFileData && songObj.uadeCompanionFiles instanceof Map && !songObj.sunTronicCompanionPcm) {
    songObj.sunTronicCompanionPcm = Array.from(songObj.uadeCompanionFiles.entries()).map(([name, data]) => ({ name, data }));
  }

  // Copy JSON-serializable metadata
  if (nativeEngineMeta) {
    for (const [key, val] of Object.entries(nativeEngineMeta)) {
      if (key === 'sf2StoreData' || key === 'cheeseCutterStoreData' || key === 'furnaceSamples') songObj[key] = fromTypedJson(val);
      else if (key !== 'editorMode') songObj[key] = val;
    }
  }
  return songObj;
}

// Export Format Types
export interface SongExport {
  format: 'devilbox-song';
  version: string;
  metadata: ProjectMetadata;
  bpm: number;
  instruments: InstrumentConfig[];
  patterns: Pattern[];
  sequence: string[]; // Pattern IDs in playback order
  patternOrder?: number[]; // Actual playback order (may have repeats)
  automation?: Record<string, unknown>; // Legacy nested format or array of curves
  automationCurves?: AutomationCurve[]; // New: flat array of all automation curves
  masterEffects?: EffectConfig[]; // Global effects chain
  masterGainCompensationDb?: number; // The chain's preset make-up gain, dB
  grooveTemplateId?: string; // Groove/swing template ID
  speed?: number; // Ticks per row (default 6)
  trackerFormat?: string; // 'MOD' | 'XM' | 'IT' | 'S3M' | etc.
  linearPeriods?: boolean; // XM linear frequency mode
  restartPosition?: number; // Song loop point
  originalModuleData?: { base64: string; format: string; sourceFile?: string }; // Original module for libopenmpt playback
  nativeEngineData?: Record<string, string>; // Base64-encoded binary FileData for native WASM engines
  nativeEngineMeta?: Record<string, unknown>; // JSON-serializable native engine metadata
  nativeCompanionFiles?: SerializedCompanionFiles; // Two-file companions (Sonix .instr/.ss, TFMX smpl, …)
  replacedInstruments?: number[]; // Instrument IDs replaced with synths for hybrid playback
  userSoundFonts?: Record<string, string>; // Base64 bytes of imported SoundFonts by SHA-256 (instruments keep only the hash)

  /** Mixer state — channel volumes, pans, mutes, solos, dub sends, send buses.
   *  Partial so older .dbx files without mixer state still load cleanly. */
  mixer?: import('@stores/useMixerStore').MixerSnapshot;

  /** Dub bus tuning — character preset (Tubby/Scientist/…), echo/spring/
   *  tape-sat params, HPF, EQ, stereo width. Without this block a saved
   *  .dbx would reload with DEFAULT_DUB_BUS and lose every sound-design
   *  tweak the user made. Partial so older .dbx files missing newer fields
   *  still load — loader spreads over DEFAULT_DUB_BUS. */
  dubBus?: Partial<DubBusSettings>;

  /** Auto Dub state — enabled flag, persona, intensity, per-session
   *  move blacklist. Written on export, restored on import so a saved
   *  performance keeps its autonomous-performer context. */
  autoDub?: {
    enabled: boolean;
    persona: AutoDubPersonaId;
    intensity: number;
    moveBlacklist: string[];
  };
}

export interface SFXExport {
  format: 'devilbox-sfx';
  version: string;
  /** See InstrumentExport. */
  schemaVersion?: number;
  name: string;
  instrument: InstrumentConfig;
  pattern: Pattern;
  bpm: number;
}

/** What a TD-3 .seq cannot hold about its song; travels in the X.dbi beside it. */
export interface DbiSongInfo {
  title?: string;
  author?: string;
  description?: string;
  bpm?: number;
}

export interface InstrumentExport {
  format: 'devilbox-instrument';
  version: string;
  /** The project schema the instrument was saved with; absent in files from before schema 32. */
  schemaVersion?: number;
  instrument: InstrumentConfig;
  song?: DbiSongInfo;
}

export interface ExportOptions {
  includeAutomation?: boolean;
  prettify?: boolean;
}

/**
 * Download the current song as a .dbx - the snapshot every save uses
 * (snapshotSong), in the 'devilbox-song' envelope. Its two callers assembled
 * the song by hand, one without the groove (2026-09-29 audit).
 */
export function exportSong(): void {
  // Saved as .dbx: the song is a DEViLBOX project now, before the snapshot so the file carries it.
  useFormatStore.getState().setProjectDocument(true);
  const { bytes, filename } = songDbxBytes();
  saveAs(new Blob([bytes as BlobPart], { type: 'application/octet-stream' }), filename);
}

/** The .dbx bytes and file name of the current song; exportSong downloads them, Share uploads them. */
export function songDbxBytes(): { bytes: Uint8Array; filename: string } {
  const song = snapshotSong();
  const songData: SongExport = {
    format: 'devilbox-song',
    version: APP_VERSION,
    ...song,
    // Pattern ids in order, for readers from before patternOrder existed.
    sequence: (song.patternOrder ?? []).map((i) => song.patterns[i]?.id).filter((id): id is string => !!id),
    userSoundFonts: embeddedUserSoundFonts(song.instruments.flatMap((i) => [i.fluidsynth?.userSoundFont?.hash, i.sfizz?.userSfz?.hash].filter((h): h is string => !!h))),
  } as SongExport;

  const json = savedSongToJson(songData);
  return { bytes: new Uint8Array(compressProject(json)), filename: `${sanitizeFilename(song.metadata.name)}.dbx` };
}

/**
 * Export single pattern as SFX (one-shot sound effect)
 */
export function exportSFX(
  name: string,
  instrument: InstrumentConfig,
  pattern: Pattern,
  bpm: number,
  options: ExportOptions = {}
): void {
  const sfxData: SFXExport = {
    format: 'devilbox-sfx',
    version: APP_VERSION,
    schemaVersion: CURRENT_SCHEMA,
    name,
    instrument,
    pattern,
    bpm,
  };

  const json = options.prettify
    ? JSON.stringify(sfxData, null, 2)
    : JSON.stringify(sfxData);

  const blob = new Blob([json], { type: 'application/json' });
  const filename = `${sanitizeFilename(name)}.sfx.json`;

  saveAs(blob, filename);
}

/** The .dbi file text for one instrument: the one writer every .dbi (instrument export, TD-3 sidecar) uses. */
export function instrumentToDbiJson(instrument: InstrumentConfig, prettify = false, song?: DbiSongInfo): string {
  const instrumentData: InstrumentExport = { format: 'devilbox-instrument', version: APP_VERSION, schemaVersion: CURRENT_SCHEMA, instrument, ...(song && { song }) };
  return prettify ? JSON.stringify(instrumentData, null, 2) : JSON.stringify(instrumentData);
}

/**
 * Export single instrument for sharing
 */
export function exportInstrument(
  instrument: InstrumentConfig,
  options: ExportOptions = {}
): void {
  const blob = new Blob([instrumentToDbiJson(instrument, options.prettify)], { type: 'application/json' });
  const filename = `${sanitizeFilename(instrument.name)}.dbi`;

  saveAs(blob, filename);
}

/**
 * Import Song from file (supports both DVBZ compressed and raw JSON)
 */
export async function importSong(file: File): Promise<SongExport | null> {
  try {
    const buffer = await file.arrayBuffer();
    const text = decompressProject(buffer);
    const data = JSON.parse(text) as SongExport;

    if (data.format !== 'devilbox-song') {
      throw new Error('Invalid song format');
    }
    return data;
  } catch (error) {
    console.error('Failed to import song:', error);
    return null;
  }
}

/**
 * Import SFX from JSON
 */
export async function importSFX(file: File): Promise<SFXExport | null> {
  try {
    const text = await file.text();
    const data = JSON.parse(text) as SFXExport;

    if (data.format !== 'devilbox-sfx') {
      throw new Error('Invalid SFX format');
    }

    // Never the saved pattern id: the pattern it was saved from can still be in the song, and undo and a shared session find a pattern by id.
    return {
      ...data,
      pattern: { ...data.pattern, id: idGenerator.generate('pattern') },
      instrument: migrateStoredInstrument(data.instrument, data.schemaVersion),
    };
  } catch (error) {
    console.error('Failed to import SFX:', error);
    return null;
  }
}

/**
 * Import Instrument from JSON
 */
export async function importInstrument(file: File): Promise<InstrumentExport | null> {
  try {
    const text = await file.text();
    const data = JSON.parse(text) as InstrumentExport;

    if (data.format !== 'devilbox-instrument') {
      throw new Error('Invalid instrument format');
    }

    return { ...data, instrument: migrateStoredInstrument(data.instrument, data.schemaVersion) };
  } catch (error) {
    console.error('Failed to import instrument:', error);
    return null;
  }
}

/** The song block of a .dbi with every unusable value dropped; empty when the file has none. */
export function dbiSongInfo(dbi: InstrumentExport | null | undefined): DbiSongInfo {
  const raw = (dbi?.song ?? {}) as Record<keyof DbiSongInfo, unknown>;
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);
  return {
    title: text(raw.title), author: text(raw.author), description: text(raw.description),
    bpm: typeof raw.bpm === 'number' && Number.isFinite(raw.bpm) && raw.bpm > 0 ? raw.bpm : undefined,
  };
}

/**
 * Detect file format from content
 */
export async function detectFileFormat(file: File): Promise<'song' | 'sfx' | 'instrument' | 'unknown'> {
  try {
    const text = await file.text();
    const data = JSON.parse(text);

    if (data.format === 'devilbox-song') return 'song';
    if (data.format === 'devilbox-sfx') return 'sfx';
    if (data.format === 'devilbox-instrument') return 'instrument';

    return 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Sanitize filename for safe file system usage
 */
function sanitizeFilename(name: string): string {
  return name
    .replace(/[^a-z0-9_-]/gi, '_')
    .replace(/_{2,}/g, '_')
    .toLowerCase();
}

/**
 * Validate exported data structure
 */
export function validateSongExport(data: any): data is SongExport { // eslint-disable-line @typescript-eslint/no-explicit-any
  return (
    data &&
    data.format === 'devilbox-song' &&
    data.version === APP_VERSION &&
    Array.isArray(data.instruments) &&
    Array.isArray(data.patterns) &&
    Array.isArray(data.sequence)
  );
}

export function validateSFXExport(data: any): data is SFXExport { // eslint-disable-line @typescript-eslint/no-explicit-any
  return (
    data &&
    data.format === 'devilbox-sfx' &&
    data.version === APP_VERSION &&
    data.instrument &&
    data.pattern
  );
}

export function validateInstrumentExport(data: any): data is InstrumentExport { // eslint-disable-line @typescript-eslint/no-explicit-any
  return (
    data &&
    data.format === 'devilbox-instrument' &&
    data.version === APP_VERSION &&
    data.instrument
  );
}