/**
 * A saved song (autosave / crash recovery / revision SavedProject, or a .dbx
 * SongExport) turned into the song applySong applies.
 *
 * Both shapes were loaded by hand in four places (three in
 * useProjectPersistence, one in the file loader), each restoring a slightly
 * different subset: the .dbx path dropped the mixer and the hybrid
 * instruments, none of them set the editor mode unless the song had native
 * engine data (2026-09-29 audit). One parser, one apply.
 */
import { migrateModuleNoteNames } from '@/lib/persistence/migrations/moduleNoteNames';
import { migrateOktalyzerCells, migrateOktalyzerOrder } from '@/lib/persistence/migrations/oktalyzerCells';
import { migrateModuleCommands } from '@/lib/persistence/migrations/moduleCommands';
import { migratePtmVolumes } from '@/lib/persistence/migrations/ptmVolumes';
import { migrateRadSong } from '@/lib/persistence/migrations/radSong';
import { migrateSynthPackChannels } from '@/lib/persistence/migrations/synthPackChannels';
import { migrateTFMXVoiceNames } from '@/lib/persistence/migrations/tfmxVoiceNames';
import type { AutomationCurve } from '@typedefs/automation';
import type { EffectConfig, InstrumentConfig } from '@typedefs/instrument';
import type { Pattern } from '@/types';
import type { ProjectMetadata } from '@/types/project';
import type { MixerSnapshot } from '@stores/useMixerStore';
import type { DubBusSettings } from '@/types/dub';
import { needsMigration, migrateProject } from '@/lib/migration';
import { migrateAscEnvelopeLanes, migrateGridOctaveBias, migrateHivelyNoteNames, migrateKs0164ReleaseLanes, migrateNoteColumns, migrateStoredInstrument, migrateSunVoxModularInstruments, migrateVl1RangeLanes, migrateVl1TempoLanes, migrateVl1TuneLanes, migrateZynStagesLanes, migrateZsg2EnvelopeLanes } from '@/lib/persistence/migrations';
import { base64ToBuffer, decodeNativeEngineFields, type SerializedCompanionFiles } from '@/lib/export/exporters';
import { toTypedJson, fromTypedJson } from '@/lib/persistence/typedJson';
import { restoreEmbeddedUserSoundFonts } from '@engine/fluidsynth/userSoundFonts';
import type { TrackerFormat, TrackerSong } from '@/engine/TrackerReplayer';
import { decompressProject } from '@/lib/projectCompression';
import type { SongToApply, ProjectExtras } from './applySong';
import type { ModuleParse } from './restoreFromStoredBytes';
import { readPadSetup, type PadSetup } from '@/lib/automation/padLanes';
import type { GridBaseline } from './gridBaseline';
import type { LauncherScene } from '@/lib/launcher/clipLauncher';

/** The fields both saved shapes (SavedProject and SongExport) carry. */
export interface SavedSongFields {
  /** The project schema (persistence/migrations CURRENT_SCHEMA) the song was saved with; absent in .dbx files from before schema 32. */
  schemaVersion?: number;
  metadata: ProjectMetadata;
  bpm: number;
  speed?: number;
  patterns: Pattern[];
  instruments: InstrumentConfig[];
  /** Playback order by index (both shapes). */
  patternOrder?: number[];
  /** Older .dbx: playback order by pattern id. */
  sequence?: string[];
  /** SavedProject: the automation curves. */
  automation?: AutomationCurve[] | Record<string, unknown>;
  /** SongExport: the automation curves. */
  automationCurves?: AutomationCurve[];
  /** The effect pad's slots and Space; only in a song with pad lanes. */
  padSetup?: PadSetup;
  masterEffects?: EffectConfig[];
  /** The master chain's preset make-up gain, dB (absent: none). */
  masterGainCompensationDb?: number;
  grooveTemplateId?: string;
  trackerFormat?: string;
  linearPeriods?: boolean;
  replacedInstruments?: number[];
  originalModuleData?: { base64: string; format: string; sourceFile?: string };
  nativeEngineData?: Record<string, string>;
  nativeEngineMeta?: Record<string, unknown>;
  nativeCompanionFiles?: SerializedCompanionFiles;
  mixer?: MixerSnapshot;
  dubBus?: Partial<DubBusSettings>;
  autoDub?: { enabled: boolean; persona: string; intensity: number; moveBlacklist?: string[] };
  performanceJournal?: unknown;
  /** Clip launcher scenes (lib/launcher/clipLauncher.ts); absent: one scene per pattern. */
  launcherScenes?: LauncherScene[];
  /** Per-cell hashes of the grid as loaded (gridBaseline.ts); absent in older saves. */
  gridBaseline?: GridBaseline;
  /** Hashes of the further note columns beside gridBaseline (hashExtraNotes); absent in saves from before. */
  gridBaselineExtra?: GridBaseline;
  loadedOrder?: number[];
  /** The instruments hold edits the module bytes do not; absent in saves from before 2026-12-24. */
  instrumentsEdited?: boolean;
}

/** Legacy .dbx automation: { [patternId]: { [channel]: { [param]: curve } } }. */
function flattenNestedAutomation(nested: Record<string, unknown>): AutomationCurve[] {
  const curves: AutomationCurve[] = [];
  for (const channels of Object.values(nested)) {
    for (const params of Object.values(channels as Record<number, Record<string, AutomationCurve>>)) {
      curves.push(...Object.values(params));
    }
  }
  return curves;
}

/**
 * The JSON text of a saved song (.dbx body). Instruments carry ArrayBuffers
 * (SunVox patchData) that JSON turns into `{}`; every .dbx writer goes through
 * here so they are tagged. savedSongToApply is the matching reader.
 */
export function savedSongToJson(song: object): string {
  const instruments = (song as { instruments?: unknown }).instruments;
  const tagged = Array.isArray(instruments) ? { ...song, instruments: toTypedJson(instruments) } : song;
  return JSON.stringify(tagged);
}

/** The song a saved project or .dbx describes. Migrates old pattern/instrument formats in place. */
export function savedSongToApply(data: SavedSongFields): SongToApply {
  // Before the instruments are built, so their FluidSynth finds its imported fonts
  restoreEmbeddedUserSoundFonts((data as { userSoundFonts?: Record<string, string> }).userSoundFonts);
  let { patterns } = data;
  // Tagged buffers back to ArrayBuffers; untagged (old .dbx) and structured-clone data pass through.
  let instruments = fromTypedJson<SavedSongFields['instruments']>(data.instruments);
  // Song files do not pass migrateSavedProject: these and the automation curves below are their numbered steps. A converted project is stamped, so it is skipped.
  instruments = instruments.map((inst) => migrateStoredInstrument(inst, data.schemaVersion));
  if (needsMigration(patterns, instruments)) {
    const migrated = migrateProject(patterns, instruments);
    patterns = migrated.patterns;
    instruments = migrated.instruments;
  }
  // Further note columns are a list now (schema 27); before the octave step, which reads them.
  migrateNoteColumns(patterns as unknown as Parameters<typeof migrateNoteColumns>[0]);
  // Hippel / Future Player grids saved an octave (or two) above the pitch they play: back to the played pitch.
  migrateGridOctaveBias(
    patterns as unknown as Array<{ channels: Array<{ rows: Array<Record<string, unknown>> }> }>,
    instruments as unknown as Array<{ metadata?: Record<string, unknown> }>,
  );
  const engine = decodeNativeEngineFields(data.nativeEngineData, data.nativeEngineMeta, data.linearPeriods, data.nativeCompanionFiles) as SongToApply['engine'];
  // AHX / HVL grids saved with the file's note bytes: HivelyTracker's names.
  migrateHivelyNoteNames(patterns, engine.hivelyNative, data.gridBaseline);
  // DBM / PTM / TCB / Face The Music / Delta Music 2 / Sound Control grids saved under other names than the note the module plays.
  migrateModuleNoteNames(patterns, instruments as InstrumentConfig[], engine, data.gridBaseline);
  // Oktalyzer grids saved with the file's sample numbers and a wrong command table.
  migrateOktalyzerCells(patterns, instruments as InstrumentConfig[], (engine as { oktalyzerFileData?: ArrayBuffer }).oktalyzerFileData, data.gridBaseline);
  // SynthPack grids saved with channels 3 and 4 in the file's column order.
  migrateSynthPackChannels(patterns, engine, data.gridBaseline, data.gridBaselineExtra);
  // TFMX columns saved as "Track N" are "Voice N" (schema 42).
  if ((data.schemaVersion ?? 0) < 42) migrateTFMXVoiceNames(patterns);
  // PTM grids saved with the file's volumes where the volume column counts from 0x10.
  migratePtmVolumes(patterns, engine, data.gridBaseline);
  // KDM instrument numbers, S3M / IT Sxy and long speeds, MED 8 / E / FFF.
  migrateModuleCommands(patterns, engine, data.gridBaseline);
  // RAD 1 instruments saved with modulator and carrier exchanged, RAD 2 songs saved without their notes.
  const rad = migrateRadSong(patterns, instruments as InstrumentConfig[], engine);
  if (rad) ({ patterns, instruments } = rad);
  // SunVoxModular instruments are SunVoxSynth graphs now (schema 26).
  migrateSunVoxModularInstruments(instruments);
  instruments = instruments.map(withSampleBytes);

  // Tag the first pattern with its source format so the replayer gets it.
  if (data.trackerFormat && patterns.length > 0 && !patterns[0].importMetadata?.sourceFormat) {
    patterns[0].importMetadata = {
      ...patterns[0].importMetadata,
      sourceFormat: data.trackerFormat,
    } as Pattern['importMetadata'];
  }

  let order = rad?.song?.songPositions ?? data.patternOrder ?? [];
  if (order.length === 0 && Array.isArray(data.sequence)) {
    const indexById = new Map(patterns.map((p, i) => [p.id, i]));
    order = data.sequence.map((id) => indexById.get(id)).filter((i): i is number => i !== undefined);
  }
  order = migrateOktalyzerOrder(order, (engine as { oktalyzerFileData?: ArrayBuffer }).oktalyzerFileData);

  const storedCurves = Array.isArray(data.automationCurves) && data.automationCurves.length > 0 ? data.automationCurves
    : Array.isArray(data.automation) ? data.automation
    : data.automation && typeof data.automation === 'object' ? flattenNestedAutomation(data.automation)
    : undefined;
  const curves = (data.schemaVersion ?? 0) < 34 ? migrateKs0164ReleaseLanes(storedCurves) : storedCurves;
  const tempoCurves = (data.schemaVersion ?? 0) < 35 ? migrateVl1TempoLanes(curves) : curves;
  const zsg2Curves = (data.schemaVersion ?? 0) < 36 ? migrateZsg2EnvelopeLanes(tempoCurves) : tempoCurves;
  const ascCurves = (data.schemaVersion ?? 0) < 37 ? migrateAscEnvelopeLanes(zsg2Curves) : zsg2Curves;

  const stagesCurves = (data.schemaVersion ?? 0) < 38 ? migrateZynStagesLanes(ascCurves) : ascCurves;
  const rangeCurves = (data.schemaVersion ?? 0) < 40 ? migrateVl1RangeLanes(stagesCurves) : stagesCurves;

  const extras: ProjectExtras = {
    automation: (data.schemaVersion ?? 0) < 41 ? migrateVl1TuneLanes(rangeCurves) : rangeCurves,
    padSetup: readPadSetup(data.padSetup) ?? undefined,
    masterEffects: data.masterEffects,
    masterGainCompensationDb: data.masterGainCompensationDb,
    grooveTemplateId: data.grooveTemplateId,
    linearPeriods: data.linearPeriods,
    replacedInstruments: data.replacedInstruments,
    mixer: data.mixer,
    dubBus: data.dubBus,
    autoDub: data.autoDub,
    performanceJournal: data.performanceJournal,
    launcherScenes: data.launcherScenes,
  };

  return {
    instruments,
    patterns,
    order,
    bpm: rad?.song?.initialBPM ?? data.bpm,
    speed: rad?.song?.initialSpeed ?? data.speed ?? 6,
    metadata: data.metadata,
    originalModuleData: data.originalModuleData?.base64 ? (data.originalModuleData as SongToApply['originalModuleData']) : null,
    engine,
    extras,
    gridBaseline: rad?.song ? null : data.gridBaseline ?? null,
    gridBaselineExtra: rad?.song ? null : data.gridBaselineExtra ?? null,
    loadedOrder: rad?.song ? undefined : data.loadedOrder,
    instrumentsEdited: data.instrumentsEdited,
  };
}

/** A .dbx as a DJ deck reads it (pattern view, tempo, length); the tracker's stores stay as they are. */
export async function savedSongAsTrackerSong(bytes: ArrayBuffer, filename: string, parse: ModuleParse): Promise<TrackerSong> {
  let data: SavedSongFields;
  try { data = JSON.parse(decompressProject(bytes)); } catch { throw new Error(`${filename} is not a DEViLBOX song`); }
  if (!Array.isArray(data?.patterns) || data.patterns.length === 0 || !Array.isArray(data.instruments)) throw new Error(`${filename} is not a DEViLBOX song`);
  const { patterns, instruments, order, bpm, speed, metadata, engine } = await reopenSavedSong(data, parse);
  const imported = patterns[0].importMetadata;
  const songPositions = order.length > 0 ? order : patterns.map((_, i) => i);
  return {
    ...(engine as Partial<TrackerSong>),
    name: metadata?.name || filename.replace(/\.[^.]+$/, ''),
    author: metadata?.author,
    format: (imported?.sourceFormat ?? engine.format ?? 'XM') as TrackerFormat,
    patterns, instruments, songPositions,
    songLength: songPositions.length,
    restartPosition: imported?.modData?.restartPosition ?? 0,
    numChannels: patterns[0].channels.length,
    initialSpeed: speed,
    initialBPM: bpm,
    renderOnly: true,
  };
}

/** snapshotSong saves a sample as its data URL only; the module exporters read the bytes, so put them back. */
function withSampleBytes(inst: InstrumentConfig): InstrumentConfig {
  const bytesOf = <T extends { audioBuffer?: ArrayBuffer; url?: string }>(sample: T): T => {
    const wav = !sample.audioBuffer && /^data:[^,]*;base64,(.+)$/s.exec(sample.url ?? '');
    return wav ? { ...sample, audioBuffer: base64ToBuffer(wav[1]) } : sample;
  };
  const sample = inst.sample && bytesOf(inst.sample);
  return sample === inst.sample ? inst : { ...inst, sample };
}

/**
 * A saved project as it is opened: the stored module bytes are decoded again by today's decoder and the edits come from the
 * save (restoreFromStoredBytes says when it keeps the saved song). JSON holds no functions, so without this step the
 * song has no cell layout and cannot be exported to its own format. Every opener of a saved song goes through here.
 * `parse`: for a reader beside the open song (a DJ deck, the share review), which must not decode on the tracker's engines.
 */
export async function reopenSavedSong(data: SavedSongFields, parse?: ModuleParse): Promise<SongToApply> {
  const { restoreFromStoredBytes } = await import('./restoreFromStoredBytes');
  const restored = await restoreFromStoredBytes(savedSongToApply(data), data.gridBaseline, parse, data.gridBaselineExtra);
  console.log(`[restore] ${restored.redecoded ? 're-decoded from the stored module bytes' : `kept as saved (${restored.reason})`}`);
  return {
    ...restored.song, gridBaseline: restored.baseline, gridBaselineExtra: restored.baselineExtra,
    instrumentsEdited: data.instrumentsEdited, restoredEditsPending: restored.redecoded,
  };
}
