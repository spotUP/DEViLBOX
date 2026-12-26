/**
 * The one input for module and MIDI export (plan 2026-10-07-one-load-save-
 * export-path, U3b).
 *
 * Every exporter here reads `liveTrackerSong()` - the song as the stores hold
 * it at call time, edits included - and nothing else: callers pass options
 * (format, name, channel limit, scope), never song data. The Export panels, the
 * FT2 Save, the OctaMED button, the Cinter export and the MCP tools all call
 * these, so they cannot disagree about what the song is. (Before, the panels
 * read store arrays, OctaMED hand-built a song from four stores, the MIDI
 * panel exported every pattern in storage order with automation while MCP
 * exported the order list without.) Native-format export has had its one
 * router (nativeExportRouter.exportNativeSong, live song when given null)
 * since before this unit.
 */
import { liveTrackerSong } from '@/lib/song/liveSong';
import { useAutomationStore } from '@/stores/useAutomationStore';
import { laneDropWarnings, modulationDropWarnings } from './AutomationBaker';
import { useProjectStore } from '@/stores/useProjectStore';
import { furnaceSettingsForExport } from './furnaceSongSettings';
import { exportFurnaceModule, type FurnaceModuleResult } from './FurnaceModuleExporter';
import { neoGeoExportLint, expandNeoGeoDrumKits } from './neogeo/neoGeoCompose';
import { isNeoGeoExtendedFm } from './neogeo/neoGeoChannelEffects';
import { exportFurnaceAyScramble, ayScrambleTempoWarning, type AyScrambleTarget, type FurnaceAyScrambleResult } from './FurnaceExporter';
import { exportWithOpenMPT, type OpenMPTExportOptions, type OpenMPTExportResult } from './OpenMPTExporter';
import type { ExportNativeOptions, NativeExportResult } from './nativeExportRouter';
import { exportPatternToMIDI, exportSongToMIDI } from './midiExport';
import type { MIDIExportOptions } from './midiTypes';
import type { TadBuildResult } from './tad/tadProjectBuilder';

/** MOD / XM / IT / S3M through OpenMPT, from the live song. */
export async function exportModuleFile(
  options: Pick<OpenMPTExportOptions, 'format'> & Partial<Omit<OpenMPTExportOptions, 'format'>>,
): Promise<OpenMPTExportResult> {
  const song = liveTrackerSong();
  const r = await exportWithOpenMPT(song.patterns, song.instruments, song.songPositions, {
    moduleName: song.name,
    initialBPM: song.initialBPM,
    initialSpeed: song.initialSpeed,
    songFormat: song.format,
    ...options,
  });
  return { ...r, warnings: [...r.warnings, ...modulationDropWarnings(song.instruments, options.format.toUpperCase())] };
}

/**
 * The song's own native format (the format it was loaded in, edits included),
 * from the stores. The one door to the native export router: callers pass
 * options, never a song. Null when nothing can be exported.
 */
export async function exportNativeFile(options: ExportNativeOptions = {}): Promise<NativeExportResult | null> {
  const { exportNativeSong } = await import('./nativeExportRouter');
  const r = await exportNativeSong(null, options);
  if (!r || r.filename.endsWith('.dbx')) return r; // the project file holds the automation lanes
  const label = r.filename.split('.').pop()?.toUpperCase() ?? 'this format';
  return { ...r, warnings: [...r.warnings, ...laneDropWarnings(useAutomationStore.getState().curves, label), ...modulationDropWarnings(liveTrackerSong().instruments, label)] };
}

/** A four-channel sample song as an Amiga Hybrid song (.hyb), from the live song. A loaded .hyb is saved by exportNativeFile. */
export async function exportHybridFile(): Promise<NativeExportResult> {
  const song = liveTrackerSong();
  const { exportSongAsHybrid } = await import('./AmigaHybridExporter');
  const r = await exportSongAsHybrid(song);
  return { ...r, warnings: [...r.warnings, ...modulationDropWarnings(song.instruments, 'HYB')] };
}

/**
 * Is there a Native export for the song the stores hold? Asked of the router's own exporter table: nothing is
 * serialized, so a dialog can ask on open and on every edit.
 */
export async function nativeExportAvailableForLiveSong(): Promise<boolean> {
  const { nativeExportAvailable } = await import('./nativeExportRouter');
  return nativeExportAvailable(null);
}

/** Does the live song's own file hold the whole song? False for note-exchange files (TD-3 .seq, MIDI): Save writes .dbx. */
export async function nativeFileHoldsLiveSong(): Promise<boolean> {
  const { nativeFileHoldsSong } = await import('./nativeExportRouter');
  return nativeFileHoldsSong(null);
}

/** Label of the live song's non-Amiga native format (for the dialog panel), or null. */
export async function nativeExporterLabelForLiveSong(): Promise<string | null> {
  const { nativeExporterLabel } = await import('./nativeExportRouter');
  return nativeExporterLabel(null);
}

export interface MidiFileOptions extends Partial<MIDIExportOptions> {
  scope: 'song' | 'pattern';
  /** scope 'pattern': default is the selected pattern. */
  patternIndex?: number;
  includeAutomation?: boolean;
}

export interface MidiFileResult {
  data: Uint8Array;
  scope: 'song' | 'pattern';
  /** Name of the exported pattern, or the song. */
  name: string;
  patternIndex?: number;
}

/** A Standard MIDI File of the live song (its order list) or of one pattern. */
export async function exportMidiFile(options: MidiFileOptions): Promise<MidiFileResult> {
  const song = liveTrackerSong();
  const { useTrackerStore } = await import('@/stores/useTrackerStore');
  const { useAutomationStore } = await import('@/stores/useAutomationStore');
  const timeSignature: [number, number] = [4, 4];
  const { scope, patternIndex, includeAutomation = true, ...midiOptions } = options;
  const curves = includeAutomation ? useAutomationStore.getState().curves : [];
  if (scope === 'song') {
    const sequence = song.songPositions.map((i) => song.patterns[i]?.id).filter(Boolean) as string[];
    return {
      data: exportSongToMIDI(song.patterns, sequence, song.initialBPM, timeSignature, curves, { ...midiOptions, includeAutomation }),
      scope, name: song.name,
    };
  }
  const idx = patternIndex ?? useTrackerStore.getState().currentPatternIndex;
  const pattern = song.patterns[idx];
  if (!pattern) throw new Error(`Pattern ${idx} not found`);
  return {
    data: exportPatternToMIDI(pattern, song.initialBPM, timeSignature, { ...midiOptions, includeAutomation }),
    scope, name: pattern.name || 'pattern', patternIndex: idx,
  };
}

/** Neo Geo (YM2610) song as a Furnace .fur module, from the live song. Throws when the song holds something the module cannot. */
export function exportFurnaceModuleFile(): FurnaceModuleResult {
  const song = liveTrackerSong();
  // An imported extended-FM module (0xa6) keeps its 17-channel layout on export.
  const extendedFm = isNeoGeoExtendedFm(song.furnaceNative?.chipIds);
  // furtool / nullsound play one sample per instrument: a drum kit goes out as one instrument per sample.
  const modSong = expandNeoGeoDrumKits({ ...song, extendedFm, ...furnaceSettingsForExport(useProjectStore.getState().metadata) });
  const r = exportFurnaceModule(modSong);
  return { ...r, warnings: [...r.warnings, ...neoGeoExportLint(modSong), ...laneDropWarnings(useAutomationStore.getState().curves, 'Furnace .fur'), ...modulationDropWarnings(song.instruments, 'Furnace .fur')] };
}

/** AY-3-8910 song as a Furnace .fur for the BossGame Scramble player, from the live song. Warnings include the tempo check. */
export function exportFurnaceAyScrambleFile(target: AyScrambleTarget = 'arcade'): FurnaceAyScrambleResult {
  const song = liveTrackerSong();
  const result = exportFurnaceAyScramble(song, target);
  const tempo = ayScrambleTempoWarning(song.initialBPM, target);
  const lanes = [...laneDropWarnings(useAutomationStore.getState().curves, 'Furnace .fur'), ...modulationDropWarnings(song.instruments, 'Furnace .fur')];
  return { ...result, warnings: [...result.warnings, ...(tempo ? [tempo] : []), ...lanes] };
}

export interface ZxBeeperTapResult { tap: Uint8Array; seconds: number; rows: number; warnings: string[] }

/** ZX Spectrum QuadTone tape from the song's pattern data (songToQuadToneFrames), the same route as exportZxBeeperTapFile. */
export async function exportZxQuadToneTapFile(title = 'devilbox', author = ''): Promise<{ tap: Uint8Array; seconds: number; records: number; warnings: string[] }> {
  const song = liveTrackerSong();
  const [{ songToQuadToneFrames, encodeQuadTone, quadToneSampleBits, QUADTONE_PLATFORM }, { fetchZxBeeperPlayer, buildZxBeeperTap }, { useFormatStore }] = await Promise.all([
    import('./zx/zxQuadToneData'),
    import('./zx/zxTap'),
    import('@stores'),
  ]);
  const fmt = useFormatStore.getState();
  const chipIndex = fmt.furnaceNative?.chipIds.indexOf(QUADTONE_PLATFORM) ?? -1;
  if (chipIndex < 0) throw new Error('This song has no ZX Spectrum QuadTone beeper chip.');
  const samples = song.furnaceSamples ?? fmt.furnaceSamples ?? [];
  const warnings: string[] = [];
  const chipFlags = fmt.furnaceNative?.chipFlags?.[chipIndex];
  const frames = songToQuadToneFrames({ ...song, furnaceSamples: samples }, chipFlags, warnings);
  if (!frames.length) throw new Error('The song has no notes.');
  const player = await fetchZxBeeperPlayer('quadtone');
  const data = encodeQuadTone({ chipFlags, frames, samples: samples.map(quadToneSampleBits) }, player.loadAddress + player.dataOffset);
  const tap = buildZxBeeperTap(player, data.drums, data.banks, title, author);
  return { tap, seconds: data.seconds, records: data.records, warnings: [...new Set([...warnings, ...data.warnings])] };
}

/** ZX Spectrum 128K beeper .tap from the live song's pattern data: 6 voices, 17xx sample drums, stream in the 128K banks. */
export async function exportZxBeeperTapFile(title = 'devilbox', author = ''): Promise<ZxBeeperTapResult> {
  const song = liveTrackerSong();
  const [{ songToBeeperRows, encodeBeeperMusic }, { fetchZxBeeperPlayer, buildZxBeeperTap }] = await Promise.all([
    import('./zx/zxBeeperData'),
    import('./zx/zxTap'),
  ]);
  const player = await fetchZxBeeperPlayer();
  const data = songToBeeperRows(song);
  const music = encodeBeeperMusic(data.rows, player.loadAddress + player.dataOffset, player.usableBanks.length);
  const warnings = [...data.warnings];
  if (music.truncated) warnings.push(`The song is longer than the 128K memory holds: it was cut after ${Math.floor(music.seconds)} s`);
  const tap = buildZxBeeperTap(player, data.drums, music.banks, title, author);
  return { tap, seconds: music.seconds, rows: data.rows.length, warnings };
}

/** SNES Furnace song(s) -> Terrific Audio Driver project zip, from the live song. Instrument index = Furnace instrument index. */
export async function exportTadProjectFile(): Promise<TadBuildResult> {
  const song = liveTrackerSong();
  if (!song.furnaceNative) throw new Error('No Furnace song loaded.');
  const [{ buildTadProject, tadInstrumentFromFurnace }, compiler] = await Promise.all([
    import('./tad/tadProjectBuilder'),
    import(/* @vite-ignore */ `${import.meta.env.BASE_URL}tad/tad-compiler.js`),
  ]);
  const base = import.meta.env.BASE_URL;
  const meta = useProjectStore.getState().metadata;
  return buildTadProject(
    [{
      title: song.name || 'song',
      native: song.furnaceNative,
      instruments: song.instruments.map((i) => tadInstrumentFromFurnace(i.name, i.furnace ?? {})),
      samples: song.furnaceSamples ?? [],
      wavetables: song.furnaceWavetables?.map((w, n) => ({ name: `wave${n}`, ...w })),
      author: meta.author === 'Unknown' ? '' : meta.author,
      comment: meta.description,
    }],
    compiler.default,
    (f) => `${base}tad/${f}`,
    async (f) => new Uint8Array(await (await fetch(`${base}tad/${f}`)).arrayBuffer()),
  );
}
