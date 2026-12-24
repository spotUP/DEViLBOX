/**
 * Single source of truth: every `TrackerSong` field that carries raw binary
 * native-engine data and must survive a project save/reload (.dbx / IndexedDB).
 *
 * The persistence layer (`src/lib/export/exporters.ts`) base64-encodes exactly
 * these fields out of `useFormatStore` on save and decodes them back in on load.
 * Previously this list was a hand-maintained 30-entry allowlist in
 * `exporters.ts` that had drifted far behind the ~60 `*FileData` fields on
 * `TrackerSong`, so ~30 formats silently lost their engine bytes on save.
 *
 * Keep this list in sync with `TrackerSong` — the completeness ratchet test
 * `src/lib/export/__tests__/fileDataFieldsComplete.test.ts` fails when a new
 * `*FileData` / `*RawData` / `*SmplData` field is added to `TrackerSong` but not
 * mirrored here (with a small, documented exclusion set for fields that are not
 * carried in `useFormatStore`).
 *
 * SCOPE: only plain `ArrayBuffer` / `Uint8Array` buffers that `useFormatStore`
 * holds. Companion/sidecar collections (`sonixSidecarFiles`,
 * `uadeCompanionFiles`) are NOT here — they are serialized separately by the
 * companion-file path in `exporters.ts` because they are arrays/maps, not
 * single buffers.
 */

import type { TrackerSong } from './TrackerReplayer';

export const FILE_DATA_FIELDS = [
  // — WASM-engine module binaries (ArrayBuffer unless noted) —
  'hivelyFileData',
  'klysFileData',
  'musiclineFileData',        // Uint8Array in store
  'c64SidFileData',           // Uint8Array in store
  'goatTrackerData',          // Uint8Array in store
  'cheeseCutterFileData',
  'jamCrackerFileData',
  'futurePlayerFileData',
  'preTrackerFileData',
  'maFileData',
  'hippelFileData',
  'sonixFileData',
  'pxtoneFileData',
  'organyaFileData',
  'sawteethFileData',
  'eupFileData',
  'eupFmBankData',            // companion FMB voice bank for Eupmini
  'eupPcmBankData',           // companion PMB PCM bank for Eupmini
  'ixsFileData',
  'psycleFileData',
  'protrekkrFileData',
  'sc68FileData',
  'zxtuneFileData',
  'pumaTrackerFileData',
  'protracker4FileData',
  'steveTurnerFileData',
  'sidmon1WasmFileData',
  'artOfNoiseFileData',
  'cinter4FileData',
  'digitalSymphonyFileData',
  'digiBoosterProFileData',
  'cinter4RawData',           // companion raw-sample PCM buffer for Cinter4
  'fmplayerFileData',
  'qsfFileData',
  'gsfFileData',
  'startrekkerAMFileData',
  'startrekkerAMNtData',      // companion .nt synth data for Startrekker AM
  'soundMonFileData',
  'sonicArrangerFileData',
  'robHubbardFileData',
  'digMugFileData',
  'davidWhittakerFileData',
  'soundControlFileData',
  'deltaMusic1FileData',
  'deltaMusic2FileData',
  'soundFxFileData',
  'gmcFileData',
  'voodooFileData',
  'bdFileData',
  'sd2FileData',
  'ayFileData',
  'piyoPiyoFileData',
  'tfmFileData',
  'sndhFileData',             // Atari ST SNDH for PsgplayEngine
  'hippelStFileData',         // Jochen Hippel Atari ST playback image for HippelStEngine
  'furnaceFileData',          // module the Furnace loader opened (.fur .dmf .ftm): the native export saves edits over it
  'nedFileData',              // NerdTracker II .ned the song came from (NedExporter writes edits back)
  'nsfFileData',              // NSF/NSFe a converted Furnace song came from (fileSubsongs reopens another track)
  'gmeFileData',              // NSF/GBS/HES/KSS/SPC/VGM/GYM for GmeEngine (game-music-emu)
  's98FileData',              // S98 register log for S98Engine (ymfm)
  'stoneTrackerFileData',
  'stoneTrackerSampleData',   // companion SPS sample bank for StoneTracker
  'amigaHybridFileData',      // .hyb song for AmigaHybridEngine
  'nuadeFileData',            // module for NuadeEngine (nuade player named by nuadePlayerId)
  'eaglePlayerFileData',      // module for EaglePlayerEngine (eagleplayer on the Musashi host)
  'musicMakerFileData',       // MusicMaker V8 song + instruments (FORM/MMV8)
  'asapFileData',
  'mdxminiFileData',
  'mdxPdxData',               // companion PDX sample bank for mdxmini
  'pmdFileData',
  'fredReplayerFileData',
  'oktalyzerFileData',
  'inStereo1FileData',
  'inStereo2FileData',
  'futureComposerFileData',
  'quadraComposerFileData',
  'ronKlarenFileData',
  'actionamicsFileData',
  'monotoneFileData',
  'kdmFileData',
  'dtlFileData',
  'sidWizardFileData',
  'kdmBankData',               // companion waves.kwv for KDM
  'pieceFileData',
  't0astFileData',
  'voices8FileData',
  'jxsFileData',
  'beRoTrackerFileData',
  'axsFileData',
  'buzFileData',
  'activisionProFileData',
  'synthesisFileData',
  'dssFileData',
  'xmfFileData',               // Uint8Array; XMF exporter patches edited cells into it
  'radFileData',               // Uint8Array; AdPlug RAD exporter patches edited cells into it
  'zoundMonitorFileData',      // Uint8Array; ZoundMonitor exporter patches edited cells into it
  'soundFactoryFileData',
  'faceTheMusicFileData',
  'symphonieFileData',
  'v2mFileData',
  'td3FileData',              // TD-3 .seq the song came from (native export writes .seq)
  'midiFileData',             // .mid the song came from (native export writes .mid)
  'sunvoxFileData',           // .sunvox the song came from (native export returns it unedited)
  'uadeEditableFileData',
  'sunTronicSongFileData',    // SunTronic V1.3 native-engine module bytes
  'maxTraxFileData',
  'adplugFileData',
  'tfmxFileData',
  'tfmxSmplData',             // companion sample data for TFMX
  'libopenmptFileData',
] as const satisfies readonly (keyof TrackerSong)[];

export type FileDataField = (typeof FILE_DATA_FIELDS)[number];

/** What holds a module: a song, or the format store beside the grid. */
export interface ModuleHolder {
  nuadeFileData?: ArrayBuffer | null;
  nuadeModuleFields?: readonly string[] | null;
}

/**
 * The module a format's own field holds, also when the song plays on nuade. playOnNuade moves the module out of the
 * format's field (hippelFileData, uadeEditableFileData ...) into nuadeFileData and names the fields it came from in
 * nuadeModuleFields; whoever reads the format's module (its exporter, its cell spans) gets it back from there.
 */
export function moduleHeldIn(holder: ModuleHolder, field: string): ArrayBuffer | null {
  const own = (holder as Record<string, unknown>)[field];
  if (own instanceof ArrayBuffer) return own;
  return holder.nuadeFileData && holder.nuadeModuleFields?.includes(field) ? holder.nuadeFileData : null;
}

/**
 * The bytes of the module the loaded song was opened from: the first FILE_DATA_FIELDS entry that holds any. Each format's
 * module field sits before its companion banks in the list, so the module wins over a companion. Returns the stored
 * buffer or view itself (no copy), so a store selector over it stays referentially stable.
 */
export function heldModuleBytes(holder: object): ArrayBuffer | Uint8Array | null {
  const rec = holder as Record<string, unknown>;
  for (const field of FILE_DATA_FIELDS) {
    const v = rec[field];
    if (v instanceof ArrayBuffer && v.byteLength > 0) return v;
    if (v instanceof Uint8Array && v.byteLength > 0) return v;
  }
  return null;
}
