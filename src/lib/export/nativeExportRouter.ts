// src/lib/export/nativeExportRouter.ts
/**
 * nativeExportRouter — single source of truth for "export the loaded song to its
 * native format, with edits preserved".
 *
 * Historically this dispatch logic existed in THREE places that drifted apart:
 *   - `useExportDialog.handleExportNative` (UI, the most complete)
 *   - `writeHandlers.exportNative` (MCP, a stale copy missing ~16 branches AND the
 *     chip-RAM readback fallback — so MCP export of an edited chip-RAM format
 *     returned the UN-edited original bytes)
 *   - `FT2Toolbar` Cinter save special-case
 *
 * They now all funnel through {@link exportNativeSong}. The router owns:
 *   - the named-format branches (JamCracker, SMON, SynTracker magic-dispatch,
 *     plain-MOD bake, FC, SidMon2, PumaTracker, OctaMED, PreTracker, HVL/AHX,
 *     DIGI, OKT, KT, IS10, AdPlug, Symphonie, Cinter, …)
 *   - the SINGLE `layoutFormatId → {module, fn, ext}` dynamic-import map
 *   - the Cinter save-vs-export decision (via {@link ExportNativeOptions.cinterMode})
 *   - the chip-RAM readback fallback (captures live pattern edits)
 *   - the raw original-bytes fallback, LAST, and only when there is no chip-RAM layout
 *
 * Callers keep only their own concerns: the UI does the blob download + toasts,
 * MCP does base64 + optional server-side outputPath.
 */

import type { TrackerSong } from '@engine/TrackerReplayer';
import type { InstrumentConfig } from '@/types';
import '@lib/formats/EditableFormatRegistry.builtins';
import { getLayoutExporters, songFormatId, songLayoutFormatId, type LayoutExporterEntry } from '@lib/formats/EditableFormatRegistry';
import { lowOctaveExportRefusal } from '@/lib/tracker/noteValue';
import { getLoadedOrder, gridIsEdited, instrumentIsEdited } from '@/lib/song/gridBaseline';
import { storedChipGrid } from '@/lib/tracker/storedChipGrid';
import { isPt3 } from '@/engine/pt3/pt3EditWasm';
import { withOwnSampleFrames } from '@lib/import/formats/AmigaUtils';
import { FILE_DATA_FIELDS, heldModuleBytes, moduleHeldIn } from '@/engine/formatFileDataFields';
import { writableA2mVersion } from './A2mExporter';
import { ORDER_TABLES, orderTableId, writeOrder } from './orderTables';
import { furnaceModuleExportAvailable } from './FurnaceModuleExporter';
import { composedFurnaceChip, withFurnaceDefaults } from './furnaceChipSpec';
import { instrumentsLeftOutOfModule } from './moduleSampleInstruments';
import { isFamiTrackerModule } from '@lib/import/formats/FamiTrackerDetect';

/** `song.format` of the playback-only chip-dump families (census class 1, 2026-12-12 gap list). */
const CHIP_DUMP_FORMATS: ReadonlySet<string> = new Set(['SID', 'NSF', 'SPC', 'VGM', 'GYM', 'KSS', 'HES', 'GBS', 'ASAP', 'SNDH', 'ZXTune', 'S98', 'AY', 'MDX', 'PMD']);

export type { LayoutExporterEntry };

// ── Public types ─────────────────────────────────────────────────────────────

export interface NativeExportCompanion {
  /** Suggested filename for the companion (e.g. the Cinter `.raw` sample blob). */
  name: string;
  data: Uint8Array;
}

export interface NativeExportResult {
  data: Uint8Array;
  filename: string;
  warnings: string[];
  /** Extra files that must be written alongside the primary one (e.g. Cinter `.raw`). */
  companions?: NativeExportCompanion[];
}

export type CinterExportMode = 'export' | 'save';

export interface ExportNativeOptions {
  /**
   * Which Cinter output to produce when the loaded song is a Cinter MOD.
   * - `'export'` (default): the compact one-way crunched `.cinter4` (+ optional
   *   `.raw` companion) — used by the Export dialog and the MCP `export_native` tool.
   * - `'save'`: a re-loadable full `.mod` with the Cinter voices baked as PCM —
   *   used by the FT2 toolbar's format-aware Save.
   */
  cinterMode?: CinterExportMode;
}

// ── layoutFormatId → dedicated exporter (the single dispatch map) ──────────────

/**
 * Every format whose export is keyed purely on `uadePatternLayout.formatId`
 * (i.e. not on the coarse `song.format` tag). Sourced from the single
 * {@link EditableFormatRegistry} — the descriptors flagged `exporter.byLayout`.
 * Exported (unchanged shape) so the round-trip harness can assert each module
 * import resolves and its `fn` exists.
 */
export const LAYOUT_EXPORTERS: Record<string, LayoutExporterEntry> = getLayoutExporters();

// ── Internal working shape (data may still be a Blob until normalized) ─────────

type RawExportResult = {
  data: Blob | Uint8Array | ArrayBuffer;
  filename: string;
  warnings: string[];
  companions?: NativeExportCompanion[];
};

async function toUint8(data: Blob | Uint8Array | ArrayBuffer): Promise<Uint8Array> {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new Uint8Array(await data.arrayBuffer());
}

async function normalize(raw: RawExportResult): Promise<NativeExportResult> {
  const out: NativeExportResult = {
    data: await toUint8(raw.data),
    filename: raw.filename,
    warnings: raw.warnings,
  };
  if (raw.companions && raw.companions.length > 0) out.companions = raw.companions;
  return out;
}

// ── Public entry point ─────────────────────────────────────────────────────────

/**
 * Export `song` (or, when `null`, whatever the stores currently hold) to its
 * native format. Returns `null` when nothing can be exported — callers craft
 * their own "no song" / "no exporter" message.
 */
export async function exportNativeSong(
  song: TrackerSong | null,
  opts: ExportNativeOptions = {},
): Promise<NativeExportResult | null> {
  const cinterMode: CinterExportMode = opts.cinterMode ?? 'export';

  // FT2 toolbar Save: always the baked, re-loadable Cinter .mod, from live stores.
  if (cinterMode === 'save') {
    const raw = await exportCinterSaveFromStores();
    return raw ? normalize(raw) : null;
  }

  const resolved = await resolveNativeExportSong(song);
  if (!resolved) return null;
  if (resolved === 'cinter') {
    const raw = await exportCinterCrunchedFromStores();
    return raw ? normalize(raw) : null;
  }
  const resolvedSong = resolved;

  const raw = await dispatchNativeExport(resolvedSong);
  return raw ? normalize(raw) : null;
}

/**
 * The song an export works on: the replayer's `song`, or (null) the one the stores hold, with the module bytes the
 * exporters read put back under their names. `'cinter'` when no song exists but a Cinter MOD is loaded (its export
 * reads the stores directly). Builds the song; never serializes it. Shared by the export and the availability question.
 */
export async function resolveNativeExportSong(song: TrackerSong | null): Promise<TrackerSong | 'cinter' | null> {
  // No replayer song: a Cinter MOD is still a native Cinter export; otherwise try to
  // reconstruct a song from the format store (hively/klystrack/jamcracker) so callers
  // that never triggered playback still export.
  let resolvedSong = song;
  if (!resolvedSong) {
    if (await isCinterLoaded()) return 'cinter';
    resolvedSong = await reconstructSongFromFormatStore();
    if (!resolvedSong) return null;
  }

  // The replayer song can lack uadeEditableFileData when the format never loaded into a
  // player (e.g. MaxTrax: UADE can't play it, so the editable bytes live only in the store).
  // Backfill from the store so magic-dispatched exporters (SynTracker, MaxTrax) still fire.
  if (!resolvedSong.uadeEditableFileData) {
    const { useFormatStore } = await import('@stores/useFormatStore');
    const fmtData = useFormatStore.getState().uadeEditableFileData;
    if (fmtData) {
      resolvedSong = { ...resolvedSong, uadeEditableFileData: fmtData } as TrackerSong;
    }
  }
  // The stores' song drops libopenmptFileData; the PC-format exporters (MDL, 669, MTM, ...) patch the module from it.
  if (!resolvedSong.libopenmptFileData) {
    const { useFormatStore } = await import('@stores/useFormatStore');
    const fmtData = useFormatStore.getState().libopenmptFileData;
    if (fmtData) resolvedSong = { ...resolvedSong, libopenmptFileData: fmtData } as TrackerSong;
  }
  // A song played by nuade holds its module in nuadeFileData; the fields its own route kept it in (named by playOnNuade) are
  // what the format's exporter reads: Hippel CoSo on nuade had no hippelFileData and fell through to a from-scratch CoSo
  // writer (2489 bytes for a 24340-byte module, refused by nuade). Put the module back under those names.
  if (resolvedSong.nuadeFileData && resolvedSong.nuadeModuleFields?.length) {
    const restored: Record<string, unknown> = {};
    for (const field of resolvedSong.nuadeModuleFields) {
      if (!(resolvedSong as unknown as Record<string, unknown>)[field]) restored[field] = moduleHeldIn(resolvedSong, field);
    }
    if (restored.uadeEditableFileData && !resolvedSong.uadeEditableFileName) restored.uadeEditableFileName = resolvedSong.nuadeFileName;
    resolvedSong = { ...resolvedSong, ...restored } as TrackerSong;
  }
  // A song played by nuade or EaglePlayer holds its module in that engine's field, not in uadeEditableFileData, and the
  // exporters read the module from uadeEditableFileData (Rob Hubbard wrote a 2080-byte ProTracker fallback for a 24590-byte
  // module, which nuade then refused to open). The bytes are the same module: hand them over under the name exporters read.
  if (!resolvedSong.uadeEditableFileData && (resolvedSong.nuadeFileData || resolvedSong.eaglePlayerFileData)) {
    resolvedSong = {
      ...resolvedSong,
      uadeEditableFileData: (resolvedSong.nuadeFileData ?? resolvedSong.eaglePlayerFileData) as ArrayBuffer,
      uadeEditableFileName: resolvedSong.nuadeFileName ?? resolvedSong.eaglePlayerFileName,
    } as TrackerSong;
  }
  // MaxTrax is native-played (not UADE-routed), so its bytes live in maxTraxFileData.
  if (!resolvedSong.maxTraxFileData) {
    const { useFormatStore } = await import('@stores/useFormatStore');
    const fmtData = useFormatStore.getState().maxTraxFileData;
    if (fmtData) {
      resolvedSong = { ...resolvedSong, maxTraxFileData: fmtData } as TrackerSong;
    }
  }
  return resolvedSong;
}

/**
 * Is there a Native export for this song (null: the one the stores hold)? Answered by the same table and the same
 * fallback preconditions the export dispatches with, without serializing anything. True also when the export would
 * refuse the song (a note the format cannot hold): the option stays and the refusal is shown when it is chosen.
 */
export async function nativeExportAvailable(song: TrackerSong | null): Promise<boolean> {
  const resolved = await resolveNativeExportSong(song);
  if (!resolved) return false;
  if (resolved === 'cinter') return true;
  if (selectNativeExporter(resolved)) return true;
  if (layoutPatchSource(resolved)) return true;
  if (resolved.uadeVariableLayout && resolved.uadeEditableFileData) return true;
  if (songLayoutFormatId(resolved)) return (await chipRamModuleSize(resolved)) > 0;
  return rawOriginalAvailable();
}

/**
 * Exporters whose file is a note exchange, not a song: a TD-3 .seq holds one 303 line and a MIDI file holds notes,
 * neither holds the instruments, effects or other channels. Save writes .dbx for these; the file stays an Export.
 */
const EXPORT_ONLY_EXPORTERS: ReadonlySet<string> = new Set(['td3', 'midi']);

/** Does the song's own file (null: the stores' song) hold the whole song, so Save may write it instead of .dbx? */
export async function nativeFileHoldsSong(song: TrackerSong | null): Promise<boolean> {
  const resolved = await resolveNativeExportSong(song);
  if (!resolved || resolved === 'cinter') return true;
  const id = selectNativeExporter(resolved)?.id;
  return !id || !EXPORT_ONLY_EXPORTERS.has(id);
}

/** Exporters whose output is not an Amiga module: the dialog names them instead of the Amiga text. */
const NATIVE_FORMAT_LABELS: Record<string, string> = {
  chipDumpFur: 'Furnace module (.fur), same chip',
  mdx: 'MDX (.mdx), X68000',
  strc: 'Compiled Sound Tracker (.strc), ZX Spectrum AY',
  pxtone: 'PxTone (.ptcop)',
  organya: 'Organya (.org)',
  piyoPiyo: 'PiyoPiyo (.pmd)',
  pmd: 'PMD (.m), PC-98',
  buz: 'Buzzic (.buz / .buz2)',
  t0ast: 'T0AST (.t0ast)',
  beRoTracker: 'BeRoTracker (.brt)',
  ned: 'NerdTracker II (.ned)',
  proTrekkr: 'ProTrekkr (.ptk)',
  dbx: 'DEViLBOX project (.dbx)',
};

/** Human label of the matched non-Amiga exporter for the song (live song when null), or null for the Amiga text. */
export async function nativeExporterLabel(song: TrackerSong | null): Promise<string | null> {
  const resolved = await resolveNativeExportSong(song);
  if (!resolved || resolved === 'cinter') return null;
  const id = selectNativeExporter(resolved)?.id;
  return id ? NATIVE_FORMAT_LABELS[id] ?? null : null;
}

// ── Cinter paths (operate on the live stores, not a replayer song) ─────────────

async function isCinterLoaded(): Promise<boolean> {
  const { useInstrumentStore } = await import('@stores');
  return useInstrumentStore.getState().instruments.some(
    (i) => (i.parameters as Record<string, unknown> | undefined)?.cinter === 1,
  );
}

/** Baked full re-loadable .mod (FT2 toolbar Save). Cinter voices kept as PCM. */
async function exportCinterSaveFromStores(): Promise<RawExportResult | null> {
  const { useTransportStore, useProjectStore } = await import('@stores');
  const { exportCinterModFile } = await import('./Cinter4ModSave');
  const { bpm, speed } = useTransportStore.getState();
  const moduleName = useProjectStore.getState().metadata?.name || 'song';
  const res = await exportCinterModFile({ stripCinter: false, moduleName, bpm, speed });
  return { data: res.data, filename: res.filename, warnings: [] };
}

/** Crunched one-way .cinter4 (+ .raw companion) — Export dialog / MCP. */
async function exportCinterCrunchedFromStores(): Promise<RawExportResult | null> {
  const { useTransportStore, useProjectStore } = await import('@stores');
  const { exportCinterCrunched } = await import('./Cinter4ModSave');
  const { getOriginalModuleDataForExport, base64ToBuffer } = await import('./exporters');
  const { bpm, speed } = useTransportStore.getState();
  const moduleName = useProjectStore.getState().metadata?.name || 'cinter';
  const omd = getOriginalModuleDataForExport();
  const originalModBytes = omd?.format === 'MOD' ? new Uint8Array(base64ToBuffer(omd.base64)) : undefined;
  const c = await exportCinterCrunched({ moduleName, bpm, speed, originalModBytes });
  const warnings = c.errors.length > 0
    ? [`${c.errors.length} unsupported-command warning(s) during Cinter crunch`]
    : [];
  const companions: NativeExportCompanion[] | undefined = c.rawSamples.length > 0
    ? [{ name: c.filename.replace(/\.cinter4$/, '.raw'), data: c.rawSamples }]
    : undefined;
  return { data: c.songdata, filename: c.filename, warnings, companions };
}

/**
 * When no replayer song exists but the format store holds a hively/klystrack/
 * jamcracker session, rebuild a minimal `TrackerSong` from the stores so the
 * dedicated serializers can run (parity with the former MCP-only reconstruction).
 */
/** The current song, live from the stores (the one builder encoders use). */
async function reconstructSongFromFormatStore(): Promise<TrackerSong | null> {
  const { liveTrackerSong } = await import('@/lib/song/liveSong');
  return liveTrackerSong();
}

// ── The dedicated-serializer dispatch (formerly duplicated in UI + MCP) ────────

function isSynTracker(song: TrackerSong): boolean {
  const d = song.uadeEditableFileData;
  if (!d || new Uint8Array(d).length < 16) return false;
  return String.fromCharCode(...new Uint8Array(d).slice(0, 16)) === 'SYNTRACKER-SONG:';
}

function isMaxTrax(song: TrackerSong): boolean {
  const d = song.maxTraxFileData;
  if (!d || new Uint8Array(d).length < 4) return false;
  const b = new Uint8Array(d);
  return b[0] === 0x4d && b[1] === 0x58 && b[2] === 0x54 && b[3] === 0x58; // 'MXTX'
}

/** One dedicated serializer: which songs it takes, and how it writes them. The ONE table both the export and
 *  the question "is there a Native export for this song?" read, so the two cannot drift. Order matters: first match wins. */
interface NativeExporterEntry {
  id: string;
  matches: (song: TrackerSong) => boolean;
  run: (song: TrackerSong, baseName: string) => Promise<RawExportResult | null>;
}

const songIds = (song: TrackerSong) => ({
  format: song.format as string,
  layoutFormatId: songLayoutFormatId(song),
  formatId: songFormatId(song),
});

/** The song holds the module it was loaded from in a field of its own (libopenmpt's copy excepted: those formats convert to MOD with a warning). */
const holdsOwnModule = (s: TrackerSong): boolean =>
  FILE_DATA_FIELDS.some((f) => f !== 'libopenmptFileData' && !!(s as unknown as Record<string, unknown>)[f]);

const NATIVE_EXPORTERS: NativeExporterEntry[] = [
  // CheeseCutter reports format 'SID' (a chip-dump name); its own .ct with the editor's sequence edits patched in.
  { id: 'cheeseCutter', matches: (s) => !!(s.cheeseCutterStoreData || s.cheeseCutterFileData),
    run: async (s, baseName) => { const { exportCheeseCutter } = await import('./CheeseCutterExporter'); return exportCheeseCutter(s, baseName); } },
  // SID Factory II also reports format 'SID'; its own .sf2 PRG with the editor's edits written back.
  { id: 'sidFactory2', matches: (s) => !!s.sf2StoreData,
    run: async (s, baseName) => { const { exportSF2 } = await import('./SF2Exporter'); return exportSF2(s, baseName); } },
  // SID-Wizard also reports format 'SID'; its own .swm with the grid written back by the SID-Wizard wasm.
  { id: 'sidWizard', matches: (s) => !!s.sidWizardFileData,
    run: async (s, baseName) => { const { exportSidWizard } = await import('./SIDWizardExporter'); return exportSidWizard(s, baseName); } },
  // Quartet PCM (qpa.*) reports format 'MOD' for UADE; its song file with the grid written back. The PSG/ST variants carry a layout instead.
  { id: 'quartetPcm', matches: (s) => /^qpa\./i.test(s.uadeEditableFileName?.split('/').pop() ?? '') && !!s.uadeEditableFileData && !s.uadeVariableLayout && !s.uadePatternLayout,
    run: async (s) => { const { exportQuartetPcm } = await import('./QuartetPcmExporter'); return exportQuartetPcm(s); } },
  { id: 'ixalance', matches: (s) => songIds(s).format === 'IXS' && !!s.ixsFileData,
    run: async (s, baseName) => { const { exportAsIxalance } = await import('./IxalanceExporter'); return exportAsIxalance(s, baseName); } },
  // The Psycle parser reports format 'MOD' (the engine plays the bytes); the source bytes name it.
  { id: 'cpsycle', matches: (s) => !!s.psycleFileData,
    run: async (s, baseName) => { const { exportAsCpsycle } = await import('./CpsycleExporter'); return exportAsCpsycle(s, baseName); } },
  { id: 'eupmini', matches: (s) => !!s.eupFileData,
    run: async (s, baseName) => { const { exportAsEup } = await import('./EupminiExporter'); return exportAsEup(s, baseName); } },
  { id: 'jamcracker', matches: (s) => songIds(s).format === 'JamCracker',
    run: async (s) => { const { exportAsJamCracker } = await import('./JamCrackerExporter'); return exportAsJamCracker(s); } },
  // The parser reports format 'MOD' (so UADE routes it); the layout names the format.
  { id: 'soundMon', matches: (s) => songIds(s).format === 'SMON' || songIds(s).layoutFormatId === 'soundMon',
    run: async (s) => { const { exportAsSoundMon } = await import('./SoundMonExporter'); return exportAsSoundMon(s); } },
  // SynTracker keeps format 'MOD' for UADE routing; dispatch on its magic so it doesn't fall through to the MOD exporter.
  // exportSynTrackerFile writes the edited cells back into a copy of the original module (byte-exact for unedited).
  { id: 'synTracker', matches: isSynTracker,
    run: async (s, baseName) => { const { exportSynTrackerFile } = await import('./SynTrackerExporter'); const warnings: string[] = []; return { data: exportSynTrackerFile(s, warnings), filename: `${baseName}.synmod`, warnings }; } },
  // MaxTrax keeps format 'MOD'; dispatch on the MXTX magic. Use the live edited MaxTraxData from the store when present
  // (preserves edits); fall back to re-parsing the original bytes only when no edited model exists.
  { id: 'maxTrax', matches: isMaxTrax,
    run: async (s, baseName) => {
      const { encodeMaxTrax, parseMaxTrax } = await import('@lib/import/formats/maxtrax/maxtraxFormat');
      const { useFormatStore } = await import('@stores/useFormatStore');
      const { applyMaxTraxGridEdits } = await import('@lib/import/formats/MaxTraxParser');
      const original = parseMaxTrax(new Uint8Array(s.maxTraxFileData!));
      // The tracker grid's note edits land in the score here; the MaxTrax view's edits are already in the live model.
      const { data, warnings } = applyMaxTraxGridEdits(useFormatStore.getState().maxTraxData ?? original, original, s.patterns);
      return { data: encodeMaxTrax(data), filename: `${baseName}.mxtx`, warnings };
    } },
  // StarTrekker AM keeps format 'MOD'; its .mod with the synth bank as the .nt companion.
  { id: 'startrekkerAM', matches: (s) => songIds(s).formatId === 'startrekkerAM',
    run: async (s) => {
      const { exportStartrekkerAM } = await import('./StartrekkerAMExporter');
      const r = await exportStartrekkerAM(s);
      return { data: new Uint8Array(await r.modData.arrayBuffer()), filename: r.modFilename, warnings: r.warnings,
        companions: [{ name: r.ntFilename, data: new Uint8Array(await r.ntData.arrayBuffer()) }] };
    } },
  // Fred Editor keeps format 'MOD'; its module (with the grid's edits) is the export.
  { id: 'fredEditor', matches: (s) => songIds(s).formatId === 'fredEditor',
    run: async (s) => { const { exportFredEditor } = await import('./FredEditorExporter'); return exportFredEditor(s); } },
  // JayTrax: its module (with the grid's edits) is the export.
  { id: 'jxs', matches: (s) => songIds(s).format === 'JXS' && !!s.jxsFileData,
    run: async (s) => { const { exportJxs } = await import('./JxsExporter'); return exportJxs(s); } },
  // Drum Traker: format 'XM' on the sample engine; its own .dtl with the grid written back.
  { id: 'dtl', matches: (s) => !!s.dtlFileData,
    run: async (s) => { const { exportDtl } = await import('./DtlExporter'); return exportDtl(s); } },
  // KDM: its module (with the grid's edits) is the export.
  { id: 'kdm', matches: (s) => songIds(s).format === 'KDM' && !!s.kdmFileData,
    run: async (s) => { const { exportKdm } = await import('./KdmExporter'); return exportKdm(s); } },
  // Buzzic 1/2: its song file (with the grid's edits) is the export.
  { id: 'buz', matches: (s) => songIds(s).format === 'BUZ' && !!s.buzFileData,
    run: async (s) => { const { exportBuz } = await import('./BuzExporter'); return exportBuz(s); } },
  // T0AST: its song file (with the grid's edits and order list) is the export.
  { id: 't0ast', matches: (s) => songIds(s).format === 'T0AST' && !!s.t0astFileData,
    run: async (s) => { const { exportT0ast } = await import('./T0astExporter'); return exportT0ast(s); } },
  // ProTracker 3 (format 'ZXTune', so before chipDumpFur): its module (with the grid's edits) is the export. Matched on
  // the module bytes: the live song (liveTrackerSong) carries zxtuneFileData but not the import-time pt3NoteOffsets.
  { id: 'pt3', matches: (s) => !!s.zxtuneFileData && isPt3(new Uint8Array(s.zxtuneFileData)),
    run: async (s) => { const { exportPt3 } = await import('./Pt3Exporter'); return exportPt3(s); } },
  // ZXAY STRC, compiled Sound Tracker (format 'AY', so before chipDumpFur): its file with the grid's edits is the export.
  { id: 'strc', matches: (s) => storedChipGrid(s) === 'strc',
    run: async (s) => { const { exportStrc } = await import('./StrcExporter'); return exportStrc(s); } },
  // BeRoTracker: its song file (with the grid's edits and order list) is the export.
  { id: 'beRoTracker', matches: (s) => songIds(s).format === 'BeRoTracker' && !!s.beRoTrackerFileData,
    run: async (s) => { const { exportBeRoTracker } = await import('./BeRoTrackerExporter'); return exportBeRoTracker(s); } },
  // ProTrekkr / NoiseTrekker: the song saved by ProTrekkr's own Save_Ptk, with the grid's edits.
  { id: 'proTrekkr', matches: (s) => !!s.protrekkrFileData,
    run: async (s, baseName) => { const { exportProTrekkr } = await import('./ProTrekkrExporter'); return exportProTrekkr(s, baseName); } },
  // P/ECE music driver: its song file (edits written in as made) is the export.
  { id: 'piece', matches: (s) => songIds(s).format === 'PIECE' && !!s.pieceFileData,
    run: async (s) => { const { exportPiece } = await import('./PieceExporter'); return exportPiece(s); } },
  // 8 Voices: its song file (edits written in as made) is the export.
  { id: 'voices8', matches: (s) => songIds(s).format === '8 Voices' && !!s.voices8FileData,
    run: async (s) => { const { exportVoices8 } = await import('./Voices8Exporter'); return exportVoices8(s); } },
  // Art of Noise: its module (with the grid's edits) is the export.
  { id: 'artOfNoise', matches: (s) => songIds(s).format === 'AON' && !!s.artOfNoiseFileData,
    run: async (s) => { const { exportArtOfNoise } = await import('./ArtOfNoiseExporter'); return exportArtOfNoise(s); } },
  // Organya: its module (with the grid's edits) is the export.
  { id: 'organya', matches: (s) => songIds(s).format === 'Organya' && !!s.organyaFileData,
    run: async (s) => { const { exportOrganya } = await import('./OrganyaExporter'); return exportOrganya(s); } },
  // GoatTracker Ultra: the engine's song saved by the worklet (gsong.c savesong); with no
  // engine yet the song is still the one loaded, so its source bytes are the export.
  { id: 'goatTracker', matches: (s) => !!s.goatTrackerData,
    run: async (s, baseName) => {
      const { useGTUltraStore } = await import('@/stores/useGTUltraStore');
      const engine = useGTUltraStore.getState().engine;
      if (engine) {
        const { engineSng, sid3ExportWarnings } = await import('./c64/c64Export');
        return { data: await engineSng(engine), filename: `${baseName}.sng`, warnings: sid3ExportWarnings() };
      }
      return { data: new Uint8Array(s.goatTrackerData!.slice(0)), filename: `${baseName}.sng`, warnings: [] };
    } },
  // V2M: an unedited song is its source bytes; an edited grid or instrument is written into the source file.
  { id: 'v2m', matches: (s) => !!s.v2mFileData,
    run: async (s, baseName) => {
      if (!gridIsEdited(s.patterns) && !instrumentIsEdited()) return { data: new Uint8Array(s.v2mFileData!.slice(0)), filename: `${baseName}.v2m`, warnings: [] };
      const { exportV2M } = await import('./V2MExporter');
      return { ...exportV2M(s.patterns, s.songPositions, s.instruments, s.v2mFileData!), filename: `${baseName}.v2m` };
    } },
  // TD-3 .seq: an unedited song is its source bytes; an edited grid is written as one .seq record per pattern
  // in its source slot (the loader's TD3_FILE_BASE_OCTAVE). shortcut: TS writer, the WASM-importer rule gap is in the ledger.
  { id: 'td3', matches: (s) => !!s.td3FileData,
    run: async (s, baseName) => {
      const { exportTD3PatternToSeq, td3SidecarDbi } = await import('./TD3PatternExporter');
      const { useProjectStore } = await import('@/stores/useProjectStore');
      const { author, description } = useProjectStore.getState().metadata;
      // X.dbi beside X.seq carries the 303 sound, BPM and song info; the .seq bytes stay what the hardware reads.
      const dbi = td3SidecarDbi(s.patterns.flatMap((p) => p.channels[0]?.rows ?? []), s.instruments, baseName,
        { title: s.name, author, description, bpm: s.initialBPM });
      const companions = dbi ? [dbi] : undefined;
      if (!gridIsEdited(s.patterns)) return { data: new Uint8Array(s.td3FileData!.slice(0)), filename: `${baseName}.seq`, warnings: [], companions };
      const { trackerPatternToTD3Steps } = await import('@/midi/sysex/TD3PatternTranslator');
      // Each pattern goes back into the source slot it was read from (Pattern.td3Slot); the import skips empty
      // slots, so the source bytes of every slot no pattern claims are kept. Patterns without a source slot
      // (added after import, or a second copy of one) go after the source records.
      const src = new Uint8Array(s.td3FileData!);
      const srcCount = src.length >= 146 ? Math.floor((src.length - 32) / 114) : 0;
      const used = new Set<number>();
      const claimed = s.patterns.map((p) => {
        const k = p.td3Slot;
        if (k === undefined || k < 0 || k >= srcCount || used.has(k)) return -1;
        used.add(k);
        return k;
      });
      let next = srcCount;
      const slots = claimed.map((k) => { if (k >= 0) return k; while (used.has(next)) next++; used.add(next); return next; });
      const warnings: string[] = [];
      const { parseTD3File, TD3_FILE_BASE_OCTAVE } = await import('@/lib/import/TD3PatternLoader');
      const srcPatterns = srcCount > 0 ? (await parseTD3File(src.slice().buffer)).patterns : [];
      const files = s.patterns.map((p, i) => {
        const rows = p.channels[0]?.rows ?? [];
        const from = claimed[i] >= 0 ? srcPatterns.find((sp) => sp.index === claimed[i]) : undefined;
        const { steps, warnings: w } = trackerPatternToTD3Steps(rows, TD3_FILE_BASE_OCTAVE);
        warnings.push(...w.map((m) => `Pattern ${i + 1}: ${m}`));
        const base = from ? new Uint8Array([...src.subarray(0, 32), ...src.subarray(32 + claimed[i] * 114, 32 + (claimed[i] + 1) * 114)]) : undefined;
        return exportTD3PatternToSeq({ group: 0, pattern: slots[i], steps, triplet: from?.triplet ?? false, activeSteps: Math.min(16, p.length) }, base);
      });
      if (files.length === 0) throw new Error('TD-3: the song has no patterns to export.');
      // One 32-byte file header, then one 114-byte record per slot (TD3PatternLoader reads them in sequence).
      const total = Math.max(srcCount, ...slots.map((k) => k + 1));
      const data = new Uint8Array(32 + total * 114);
      if (srcCount > 0) data.set(src.subarray(0, 32 + srcCount * 114), 0);
      else data.set(files[0].subarray(0, 32), 0);
      files.forEach((f, i) => data.set(f.subarray(32, 146), 32 + slots[i] * 114));
      return { data, filename: `${baseName}.seq`, warnings, companions };
    } },
  // MIDI: an unedited song is its source bytes; an edited grid goes through the MIDI writer.
  { id: 'midi', matches: (s) => !!s.midiFileData,
    run: async (s, baseName) => {
      if (!gridIsEdited(s.patterns)) return { data: new Uint8Array(s.midiFileData!.slice(0)), filename: `${baseName}.mid`, warnings: [] };
      const { exportSongToMIDI } = await import('./midiExport');
      const order = s.songPositions.map((i) => s.patterns[i]?.id).filter((id): id is string => !!id);
      return { data: exportSongToMIDI(s.patterns, order, s.initialBPM, [4, 4], []), filename: `${baseName}.mid`, warnings: [] };
    } },
  // SunVox: an unedited song is its source bytes. No grid-to-.sunvox writer exists: an edited song is refused,
  // never written as another format.
  { id: 'sunvox', matches: (s) => !!s.sunvoxFileData,
    run: async (s, baseName) => {
      if (gridIsEdited(s.patterns)) throw new Error('SunVox: the grid was edited and there is no writer from the grid to .sunvox yet, so the edited song cannot be exported in its own format.');
      return { data: new Uint8Array(s.sunvoxFileData!.slice(0)), filename: `${baseName}.sunvox`, warnings: [] };
    } },
  // PxTone: the song's event list (with the grid's edits) written by the pxtone library.
  { id: 'pxtone', matches: (s) => songIds(s).format === 'PxTone' && !!s.pxtoneFileData && !!s.pxtoneEvents,
    run: async (s) => { const { exportPxtone } = await import('./PxtoneExporter'); return exportPxtone(s); } },
  // PiyoPiyo: its module (with the grid's edits) is the export.
  { id: 'piyoPiyo', matches: (s) => songIds(s).format === 'PiyoPiyo' && !!s.piyoPiyoFileData,
    run: async (s) => { const { exportPiyoPiyo } = await import('./PiyoPiyoExporter'); return exportPiyoPiyo(s); } },
  // PMD: its module (with the grid's edits) is the export.
  { id: 'pmd', matches: (s) => songIds(s).layoutFormatId === 'pmd' && !!s.pmdFileData,
    run: async (s) => { const { exportPmd } = await import('./PMDExporter'); return exportPmd(s); } },
  // MONOTONE: its module (with the grid's edits) is the export.
  { id: 'monotone', matches: (s) => songIds(s).format === 'MON' && !!s.monotoneFileData,
    run: async (s) => { const { exportMonotone } = await import('./MonotoneExporter'); return exportMonotone(s); } },
  // ANSI music: channel 0 written as one BASIC PLAY block (no original bytes needed).
  { id: 'ansiMusic', matches: (s) => songIds(s).format === 'AnsiMusic',
    run: async (s) => { const { exportAnsiMusic } = await import('./AnsiMusicExporter'); return exportAnsiMusic(s); } },
  // Sawteeth: the parser sets no chip-RAM layout, so LAYOUT_EXPORTERS (keyed by layout id) never reached it.
  { id: 'sawteeth', matches: (s) => songIds(s).format === 'SAW',
    run: async (s) => { const { exportSawteeth } = await import('./SawteethExporter'); return exportSawteeth(s); } },
  { id: 'actionamics', matches: (s) => songIds(s).formatId === 'actionamics',
    run: async (s) => { const { exportActionamics } = await import('./ActionamicsExporter'); return exportActionamics(s); } },
  { id: 'activisionPro', matches: (s) => songIds(s).formatId === 'activisionPro',
    run: async (s) => { const { exportActivisionPro } = await import('./ActivisionProExporter'); return exportActivisionPro(s); } },
  // MIDI Loriciel plays on the EaglePlayer and sets no layout: dispatch on the player id its module carries.
  { id: 'midiLoriciel', matches: (s) => s.eaglePlayerId === 'MIDILoriciel' && !!(s.eaglePlayerFileData ?? s.uadeEditableFileData),
    run: async (s) => { const { exportMIDILoriciel } = await import('./MIDILoricielExporter'); return exportMIDILoriciel(s); } },
  { id: 'musicMaker', matches: (s) => s.format === 'MusicMaker' && !!s.musicMakerFileData,
    run: async (s) => { const { exportMusicMaker } = await import('./MusicMakerExporter'); return exportMusicMaker(s); } },
  { id: 'tfmMusicMaker', matches: (s) => !!s.tfmFileData,
    run: async (s) => { const { exportTfmMusicMaker } = await import('./TfmMusicMakerExporter'); return exportTfmMusicMaker(s); } },
  // Digital Sound Studio keeps format 'MOD' (no chip-RAM layout: its samples are native Sampler instruments); the grid's edits are the export.
  { id: 'dss', matches: (s) => !!s.dssFileData,
    run: async (s) => {
      const { exportDssEdited } = await import('./DSSExporter');
      const out = await exportDssEdited(s);
      return { data: out.data, filename: out.filename, warnings: out.warnings };
    } },
  // NerdTracker II (a Furnace song, so before fur): the grid's edits written back into the .ned it came from.
  { id: 'ned', matches: (s) => !!s.nedFileData && !!s.furnaceNative,
    run: async (s) => { const { exportNed } = await import('./NedExporter'); return exportNed(s); } },
  // Furnace (also tagged 'XM' by its parser, so it goes before xm): the Neo Geo module writer, when the song holds Neo Geo voices.
  { id: 'fur', matches: (s) => !!s.furnaceNative && furnaceModuleExportAvailable(s.instruments),
    run: async (s) => {
      const { exportFurnaceModule } = await import('./FurnaceModuleExporter');
      const { furnaceSettingsForExport } = await import('./furnaceSongSettings');
      const { useProjectStore } = await import('@/stores/useProjectStore');
      const { FurnaceDispatchPlatform } = await import('@/engine/furnace-dispatch/platforms');
      const extendedFm = s.furnaceNative?.chipIds.includes(FurnaceDispatchPlatform.YM2610_EXT) ?? false;
      const { neoGeoExportLint, expandNeoGeoDrumKits } = await import('./neogeo/neoGeoCompose');
      // furtool / nullsound play one sample per instrument: a drum kit goes out as one instrument per sample.
      const modSong = expandNeoGeoDrumKits({ ...s, extendedFm, ...furnaceSettingsForExport(useProjectStore.getState().metadata) });
      const r = exportFurnaceModule(modSong);
      return { data: r.bytes, filename: `${(s.name || 'untitled').replace(/[^a-zA-Z0-9_-]/g, '_')}.fur`, warnings: [...r.warnings, ...neoGeoExportLint(modSong)] };
    } },
  // MDX (owner 2026-12-15, so before chipDumpFur): the loaded .mdx with each edited note byte rewritten in place; unedited = source bytes.
  { id: 'mdx', matches: (s) => songIds(s).format === 'MDX' && s.uadePatternLayout?.formatId === 'mdx',
    run: async (s, baseName) => {
      // The stores' song can drop the engine file data; the format store keeps the loaded bytes (as the dtm route).
      const source = s.mdxminiFileData ?? (await import('@stores/useFormatStore')).useFormatStore.getState().mdxminiFileData;
      if (!source) return null;
      const { patchModuleByLayout } = await import('./layoutPatch');
      const { rebuildMDXChannels } = await import('@lib/import/formats/MDXParser');
      const patched = patchModuleByLayout(source, s.uadePatternLayout!, s.patterns);
      // Structural edits (new notes, deletes, note-offs) re-emit their track's stream; in-place pitch edits are already in.
      const rebuilt = rebuildMDXChannels(new Uint8Array(source), patched.bytes, s.patterns);
      const unsaved = patched.unplaced.filter((u) => !rebuilt.rebuilt.includes(u.channel));
      const warnings = [
        ...(unsaved.length > 0 ? [`${unsaved.length} edit(s) on rows with no MDX note byte were not saved`] : []),
        ...rebuilt.refused.map((r) => `Channel ${r.channel + 1} edits not saved: ${r.reason}`),
        ...(rebuilt.droppedOffs.length > 0 ? [`${rebuilt.droppedOffs.length} note-off(s) with no sounding note before them were not saved (MDX has no stand-alone key-off)`] : []),
      ];
      return { data: rebuilt.bytes, filename: `${baseName}.mdx`, warnings };
    } },
  // Chip dumps (register streams, driver images) stay read-only: owner 2026-12-12, their edits go out as a .fur for the
  // same chip, when the loaded grid sits on one chip the module writer holds (composedFurnaceChip). Others fall through.
  { id: 'chipDumpFur', matches: (s) => CHIP_DUMP_FORMATS.has(s.format) && !s.furnaceNative && !!composedFurnaceChip(s.instruments),
    run: async (s, baseName) => {
      const { exportFurnaceModule } = await import('./FurnaceModuleExporter');
      const { furnaceSettingsForExport } = await import('./furnaceSongSettings');
      const { useProjectStore } = await import('@/stores/useProjectStore');
      const chip = composedFurnaceChip(s.instruments)!;
      const r = exportFurnaceModule({ ...s, instruments: [...withFurnaceDefaults(s.instruments)], chip, ...furnaceSettingsForExport(useProjectStore.getState().metadata) });
      return { data: r.bytes, filename: `${baseName}.fur`, warnings: [`${s.format} files stay read-only: your edits are saved as a Furnace module for the ${chip.name}.`, ...r.warnings] };
    } },
  // Every song the Furnace loader opened (.fur, DefleMask .dmf, FamiTracker .ftm .0cc .dnm) goes out through Furnace's own
  // writer with the grid, order and instrument edits: .fur as .fur, .dmf as .dmf (saveDMF), FamiTracker as .fur (Furnace
  // has no FamiTracker writer).
  { id: 'furnaceFile', matches: (s) => !!s.furnaceNative && !!s.furnaceFileData,
    run: async (s, baseName) => {
      const { saveEditedFurFileWasm, saveFurFileWasm, loadFurFileWasm, saveDmfFileWasm } = await import('@lib/import/wasm/FurnaceFileOps');
      const source = s.furnaceFileData!;
      const { instrumentsFromLoaded, isDMFFile } = await import('@lib/import/parsers/FurnaceToSong');
      const { furnaceIns2 } = await import('./furnaceInstrumentFiles');
      // An instrument goes back only when its INS2 differs from the as-loaded one's: an unedited instrument stays
      // Furnace's own conversion, untouched by the editor's INS2 encoder.
      const ins2Of = (i: InstrumentConfig) => (i.furnace?.furnaceIndex !== undefined ? furnaceIns2(i.name, i.furnace) : undefined);
      const loaded = new Map((await instrumentsFromLoaded(await loadFurFileWasm(source.slice(0))))
        .map((i) => [i.furnace?.furnaceIndex, ins2Of(i)]));
      const unedited = new Uint8Array(await saveFurFileWasm()); // the loaded song saved untouched
      const instruments = s.instruments.flatMap((i) => {
        const now = ins2Of(i);
        const was = loaded.get(i.furnace?.furnaceIndex);
        return now && was && (now.length !== was.length || now.some((b, k) => b !== was[k])) ? [{ index: i.furnace!.furnaceIndex!, ins2: now }] : [];
      });
      const fur = new Uint8Array(await saveEditedFurFileWasm(source.slice(0), s.furnaceNative!, instruments));
      const famiTracker = isFamiTrackerModule(source);
      const dmf = isDMFFile(source);
      // No edit changed what Furnace writes: an unedited .fur/.dmf is the file it came from (another Furnace version's
      // writer, compression level or DefleMask file version would differ byte-wise from this one's).
      if (!famiTracker && fur.length === unedited.length && fur.every((b, k) => b === unedited[k])) {
        return { data: new Uint8Array(source.slice(0)), filename: `${baseName}.${dmf ? 'dmf' : 'fur'}`, warnings: [] };
      }
      // The edited song is still loaded in the engine: DefleMask's own format when saveDMF can hold it, else the .fur.
      if (dmf) {
        try {
          const { bytes, warnings } = await saveDmfFileWasm();
          return { data: new Uint8Array(bytes), filename: `${baseName}.dmf`, warnings };
        } catch (e) {
          return { data: fur, filename: `${baseName}.fur`, warnings: [`${(e as Error).message}: your song is saved as a Furnace module (.fur), which Furnace and DEViLBOX open.`] };
        }
      }
      return { data: fur, filename: `${baseName}.fur`, warnings: famiTracker ? ['FamiTracker modules have no writer yet: your song is saved as a Furnace module (.fur), which Furnace and DEViLBOX open.'] : [] };
    } },
  // A Furnace song without Neo Geo voices has no module writer: say so rather than hand back the unedited original.
  { id: 'furNoWriter', matches: (s) => !!s.furnaceNative,
    run: async (s, baseName) => {
      const own = s.uadeEditableFileData && { data: new Uint8Array(s.uadeEditableFileData), filename: `${baseName}.fur`, warnings: [] as string[] };
      const raw = own || await rawOriginalBytes(baseName);
      return raw && { ...raw, warnings: ['Furnace export is only available for Neo Geo songs: this is the original file, your edits are not included.'] };
    } },
  // Digital Tracker cells are fixed-size, so the loaded module patched in place is byte-exact; DTMExporter rebuilds the file (lossy) and only serves a song with no source bytes.
  { id: 'dtm', matches: (s) => songIds(s).layoutFormatId === 'dtm_204' || songIds(s).layoutFormatId === 'dtm_pt',
    run: async (s, baseName) => {
      // The stores' song drops libopenmptFileData; the format store keeps the loaded bytes.
      const source = s.libopenmptFileData ?? (await import('@stores/useFormatStore')).useFormatStore.getState().libopenmptFileData;
      if (source) {
        const { patchModuleByLayout } = await import('./layoutPatch');
        const patched = patchModuleByLayout(source, s.uadePatternLayout!, s.patterns);
        const warnings = patched.unplaced.length > 0 ? [`${patched.unplaced.length} note(s) on rows the module has no place for were not saved`] : [];
        return { data: patched.bytes, filename: `${baseName}.dtm`, warnings };
      }
      const { exportDTM } = await import('./DTMExporter'); return exportDTM(s);
    } },
  // The OpenMPT-parsed PC trackers carry no layout; the general OpenMPT writer is their export.
  // New PSM (MASI) reports format 'S3M'; without this entry the OpenMPT writer converts it. PSM16 stays on OpenMPT.
  { id: 'gdmNative', matches: (s) => s.patterns?.[0]?.importMetadata?.sourceFormat === 'GDM' && !!s.libopenmptFileData,
    run: async (s, baseName) => { const { exportGDM } = await import('./GDMExporter'); return exportGDM(s, baseName); } },
  { id: 'rtmNative', matches: (s) => s.patterns?.[0]?.importMetadata?.sourceFormat === 'RTM' && !!s.libopenmptFileData,
    run: async (s, baseName) => { const { exportRTM } = await import('./RTMExporter'); return exportRTM(s, baseName); } },
  { id: 'xrnsNative', matches: (s) => s.patterns?.[0]?.importMetadata?.sourceFormat === 'XRNS' && !!s.libopenmptFileData,
    run: async (s, baseName) => { const { exportXRNS } = await import('./XRNSExporter'); return exportXRNS(s, baseName); } },
  { id: 'psmNative', matches: (s) => ['PSM', 'PSM (Sinaria)'].includes(s.patterns?.[0]?.importMetadata?.sourceFormat ?? '') && !!s.libopenmptFileData,
    run: async (s, baseName) => { const { exportPSM } = await import('./PSMExporter'); return exportPSM(s, baseName); } },
  // The DSMI AMF parser reports format 'XM' with no layout; without this entry the OpenMPT writer converts it.
  { id: 'amfDsmi', matches: (s) => s.patterns?.[0]?.importMetadata?.sourceFormat === 'AMF_DSMI' && !!s.libopenmptFileData,
    run: async (s, baseName) => { const { exportAMF } = await import('./AMFExporter'); return exportAMF(s, baseName); } },
  // A new song (no module it was loaded from) with an instrument the tracker modules cannot hold: its own file is the project.
  { id: 'dbx', matches: (s) => ['XM', 'IT', 'S3M', 'MOD'].includes(songIds(s).format) && !songIds(s).formatId && !s.furnaceNative
      && !s.patterns?.[0]?.importMetadata?.sourceFormat && !s.libopenmptFileData && !holdsOwnModule(s)
      && instrumentsLeftOutOfModule(s.instruments ?? []).length > 0,
    run: async () => { const { songDbxBytes } = await import('./exporters'); const { bytes, filename } = songDbxBytes(); return { data: bytes, filename, warnings: [] }; } },
  { id: 'openMpt', matches: (s) => ['XM', 'IT', 'S3M'].includes(songIds(s).format) && !s.furnaceNative
      && (!songIds(s).layoutFormatId || songIds(s).layoutFormatId === songIds(s).format.toLowerCase()),
    run: async (s, baseName) => {
      const format = songIds(s).format.toLowerCase() as 'xm' | 'it' | 's3m';
      // The soundlib module that holds the loaded song is its document (as LibopenmptEngine plays it): unedited = the
      // loaded bytes, edited = that module saved. Rebuilding from the stores would drop instruments and header fields.
      const source = s.libopenmptFileData ?? (await import('@stores/useFormatStore')).useFormatStore.getState().libopenmptFileData;
      const bridge = await import('@engine/libopenmpt/OpenMPTEditBridge');
      if (source && bridge.ownsSongData(source) && bridge.getFormat() === format) {
        await bridge.syncSongStructure(s);
        await bridge.syncInstrumentNames(s.instruments);
        const edited = bridge.hasEdits() || bridge.isDirty();
        const data = edited ? await bridge.serialize() : source;
        const { droppedRowsWarnings } = await import('./moduleSampleInstruments');
        // soundlib loads Velvet Studio and others too and saves them as one of these three; its effect conversion drops values.
        const converted = edited && !isModuleOf(format, source)
          ? [`The song was not loaded from ${format.toUpperCase()}: with the edit it was saved as ${format.toUpperCase()}, and some effects can be lost.`] : [];
        if (data) return { data, filename: `${baseName}.${format}`, warnings: [...converted, ...droppedRowsWarnings(s.patterns, format)] };
      }
      const { exportWithOpenMPT } = await import('./OpenMPTExporter');
      return exportWithOpenMPT(s.patterns, s.instruments, s.songPositions, { format, moduleName: s.name, initialBPM: s.initialBPM, initialSpeed: s.initialSpeed, songFormat: s.format });
    } },
  // MODParser tags its layout 'mod'; any other layout or carrier on a 'MOD' song names a different format. A layout-less 'MOD'
  // song holding the module it was loaded from (UADE-routed, or a WASM engine's own field: sc68, Special FX ...) is that format,
  // not a ProTracker module: it falls through to the original-bytes path below, never to a converted MOD written as its export.
  { id: 'mod', matches: (s) => songIds(s).format === 'MOD' && (songIds(s).formatId === 'mod' || (!songIds(s).formatId && !holdsOwnModule(s))),
    run: async (s) => {
      const { exportSongToMOD } = await import('./modExport');
      const modResult = await exportSongToMOD(s, { bakeSynths: true });
      // MODParser tags layout 'mod'; a layout-less 'MOD' song was parsed from another format (amf, a driver-based Amiga format):
      // the ProTracker writer converts it, which is not that format's own file.
      const converted = songIds(s).layoutFormatId ? [] : ['This song was not loaded from a ProTracker module: it was converted to a ProTracker MOD, not saved in its original format.'];
      return { data: modResult.blob, filename: modResult.filename, warnings: [...converted, ...modResult.warnings] };
    } },
  { id: 'fc', matches: (s) => songIds(s).format === 'FC',
    run: async (s, baseName) => { const { exportFC } = await import('./FCExporter'); return { data: exportFC(s), filename: `${baseName}.fc`, warnings: [] }; } },
  { id: 'sidMon2', matches: (s) => { const i = songIds(s); return i.format === 'SIDMON2' || i.format === 'SidMon2' || i.layoutFormatId === 'sidMon2'; },
    run: async (s, baseName) => { const { exportSidMon2File } = await import('./SidMon2Exporter'); return { data: await exportSidMon2File(s), filename: `${baseName}.sd2`, warnings: [] }; } },
  // PumaTrackerParser keeps format 'MOD'; its variable layout id names the format.
  { id: 'pumaTracker', matches: (s) => songIds(s).format === 'PumaTracker' || songIds(s).layoutFormatId === 'pumaTracker',
    run: async (s, baseName) => { const { exportPumaTrackerFile } = await import('./PumaTrackerExporter'); return { data: exportPumaTrackerFile(s), filename: `${baseName}.puma`, warnings: [] }; } },
  { id: 'med', matches: (s) => songIds(s).format === 'MED' || songIds(s).layoutFormatId === 'med_mmd0' || songIds(s).layoutFormatId === 'med_mmd1' || songIds(s).layoutFormatId === 'mmdc',
    run: async (s, baseName) => { const { exportMED } = await import('./MEDExporter'); const warnings: string[] = []; return { data: exportMED(s, warnings), filename: `${baseName}.${songIds(s).layoutFormatId === 'mmdc' ? 'mmdc' : 'mmd0'}`, warnings }; } },
  { id: 'preTracker', matches: (s) => songIds(s).format === 'PreTracker',
    run: async (s, baseName) => { const { exportAsPreTracker } = await import('./PreTrackerExporter'); return exportAsPreTracker(baseName, s.patterns, s.preTrackerFileData); } },
  { id: 'hively', matches: (s) => { const i = songIds(s); return i.format === 'HVL' || i.format === 'AHX' || i.layoutFormatId === 'hivelyHVL' || i.layoutFormatId === 'hivelyAHX'; },
    run: async (s) => {
      const { exportAsHively } = await import('./HivelyExporter');
      const { useFormatStore } = await import('@stores/useFormatStore');
      const i = songIds(s);
      const hvlFmt = (i.format === 'AHX' || i.layoutFormatId === 'hivelyAHX') ? 'ahx' : 'hvl';
      return exportAsHively(s, { format: hvlFmt, nativeOverride: useFormatStore.getState().hivelyNative });
    } },
  { id: 'digiBooster', matches: (s) => songIds(s).format === 'DIGI' || songIds(s).layoutFormatId === 'digiBooster',
    run: async (s, baseName) => { const { exportDigiBooster, isDigiBooster1Song } = await import('./DigiBoosterExporter'); const warnings: string[] = []; return { data: exportDigiBooster(s, warnings), filename: `${baseName}.${isDigiBooster1Song(s) ? 'digi' : 'dbm'}`, warnings }; } },
  { id: 'oktalyzer', matches: (s) => songIds(s).format === 'OKT' || songIds(s).layoutFormatId === 'oktalyzer',
    run: async (s, baseName) => { const { exportOktalyzer } = await import('./OktalyzerExporter'); return { data: exportOktalyzer(s), filename: `${baseName}.okt`, warnings: [] }; } },
  { id: 'klystrack', matches: (s) => songIds(s).format === 'KT' || songIds(s).layoutFormatId === 'klystrack',
    run: async (s) => { const { exportAsKlystrack } = await import('./KlysExporter'); return exportAsKlystrack(s); } },
  { id: 'inStereo1', matches: (s) => songIds(s).format === 'IS10' || songIds(s).layoutFormatId === 'inStereo1',
    run: async (s) => { const { exportInStereo1 } = await import('./InStereo1Exporter'); return exportInStereo1(s); } },
  // An Adlib Tracker II file of a version with an editable grid is written back as its own .a2m, not converted to RAD.
  { id: 'a2m', matches: (s) => songIds(s).format === 'AdPlug' && writableA2mVersion(s.adplugFileData) > 0,
    run: async (s) => { const { exportA2m } = await import('./A2mExporter'); return exportA2m(s); } },
  // A song with a layout (Creative Music File, HSC-Tracker, AMUSIC, ...) is written back by it (CmfExporter), not converted to RAD.
  { id: 'adPlug', matches: (s) => songIds(s).format === 'AdPlug' && !LAYOUT_EXPORTERS[songIds(s).formatId],
    run: async (s) => {
      // Unedited, the loaded file is the song: .adl/.cff/... have no writer of their own, and their captured grids rarely fit RAD v1.
      // A .rad has its own writer, which also sees order, speed and instrument edits.
      if (s.adplugFileData && !s.radFileData && !gridIsEdited(s.patterns)) return { data: new Uint8Array(s.adplugFileData.slice(0)), filename: s.adplugFileName ?? 'song.bin', warnings: [] };
      const { exportAdPlug } = await import('./AdPlugExporter'); return exportAdPlug(s, 'rad');
    } },
  // The module as loaded with the grid's edits patched in - the same bytes the TFMX decoder plays. Byte-exact where nothing was
  // edited, and it keeps the samples the from-scratch CoSo serializer cannot rebuild. CoSo goes through hippelCoSoModule, which
  // lays the module out again from the grid when an edit has no room in place (a block shared by several steps or voices).
  // Hippel 7V is the registered Tfmx7vExporter (the layoutExporter branch below).
  { id: 'hippel', matches: (s) => !!s.hippelFileData && songIds(s).layoutFormatId === 'hippelCoSo',
    run: async (s, baseName) => {
      const { hippelCoSoModule } = await import('./HippelCoSoExporter');
      const module = hippelCoSoModule(s);
      return module ? { data: module.bytes, filename: `${baseName}.hipc`, warnings: module.warnings } : null;
    } },
  { id: 'symphoniePro', matches: (s) => songIds(s).layoutFormatId === 'symphoniePro' || !!s.symphonieFileData,
    run: async (s, baseName) => { const { exportSymphonieProFile } = await import('./SymphonieProExporter'); return { data: exportSymphonieProFile(s), filename: `${baseName}.symmod`, warnings: [] }; } },
  // Every format flagged `exporter.byLayout` in the EditableFormatRegistry.
  { id: 'layoutExporter', matches: (s) => !!LAYOUT_EXPORTERS[songIds(s).formatId],
    run: async (s, baseName) => {
      const entry = LAYOUT_EXPORTERS[songIds(s).formatId];
      const mod = await import(/* @vite-ignore */ `./${entry.module}`);
      const exportFn = mod[entry.fn] as (song: TrackerSong) => unknown;
      return normalizeLayoutOutput(await exportFn(s), baseName, entry.ext);
    } },
];

/** Whether `source` carries the signature of an XM, IT or S3M module. */
export function isModuleOf(format: 'xm' | 'it' | 's3m', source: ArrayBuffer | Uint8Array): boolean {
  const [at, tag] = ({ xm: [0, 'Extended Module: '], it: [0, 'IMPM'], s3m: [44, 'SCRM'] } as const)[format];
  return String.fromCharCode(...new Uint8Array(source).subarray(at, at + tag.length)) === tag;
}

/** The dedicated serializer a song takes, or null. Pure: it never serializes. */
export function selectNativeExporter(song: TrackerSong): { id: string } | null {
  return NATIVE_EXPORTERS.find((e) => e.matches(song)) ?? null;
}

/** The module a layout-only format is patched from (the fallback below), or null when it has no such layout. */
function layoutPatchSource(song: TrackerSong): ArrayBuffer | Uint8Array | null {
  const layoutFormatId = songLayoutFormatId(song);
  if (!layoutFormatId || !song.uadePatternLayout?.encodeCell || song.uadePatternLayout.writeCell) return null;
  return (song.uadeEditableFileData ?? song.eaglePlayerFileData ?? song.nuadeFileData ?? null) as ArrayBuffer | Uint8Array | null;
}

/** Size of the module the live UADE chip RAM holds for this song; 0 when no engine runs or the size is unknown. */
async function chipRamModuleSize(song: TrackerSong): Promise<number> {
  const { UADEEngine } = await import('@engine/uade/UADEEngine');
  if (!UADEEngine.hasInstance()) return 0;
  const { useFormatStore } = await import('@stores/useFormatStore');
  const moduleSize = useFormatStore.getState().uadeEditableFileData?.byteLength ?? 0;
  if (moduleSize > 0) return moduleSize;
  return (song.instruments || []).find((i) => i.uadeChipRam)?.uadeChipRam?.moduleSize ?? 0;
}

/** True when the format store holds the original module bytes (the last fallback). */
async function rawOriginalAvailable(): Promise<boolean> {
  const { useFormatStore } = await import('@stores/useFormatStore');
  const fmt = useFormatStore.getState();
  return !!(fmt.uadeEditableFileData || fmt.libopenmptFileData);
}

async function dispatchNativeExport(song: TrackerSong): Promise<RawExportResult | null> {
  const { format, layoutFormatId } = songIds(song);
  const baseName = (song.name || 'untitled').replace(/[^a-zA-Z0-9_-]/g, '_');

  // The octave below C-0 (noteValue.ts) is held only by the writers that name notes by the pitch their player
  // plays: Hippel (TFMX/7V and CoSo, patched in place; an unplayable note comes back in `refused`) and Future
  // Player, Custom Made, Major Tom, Infogrames, Tronic and Steve Barrett (patched in place through the module's period table), and PumaTracker
  // (pumaGridToNote looks the note up in the player's period table, which reaches two octaves below C-0), and
  // SunTronic (noteToSunPitch does the same in its PERIODS table, which names the whole octave below C-0), and
  // Ron Klaren (ronKlarenNoteIndex writes the period index, three octaves of which lie below period 856), and
  // Fred Gray (storeNote takes the shift between the stored byte and the note it plays), and
  // SynTracker (synTrackerNoteByte looks the note up in the player's period table, which holds that whole octave), and
  // GlueMon (glueMonNoteToByte writes the index into the player's period table, which starts at C-1, and refuses a lower note by cell), and
  // Jesper Olsen (joEdit and joOldEdit write that same kind of index; the table reaches four octaves below), and
  // Delta Music 2 (noteToDm2Byte finds the note's index in the player's period table for the cell's instrument; a sample's byte 13 is the note c_1), and
  // Voodoo Supreme (voodooByteFor looks the note up in the player's period table), and
  // Maniacs of Noise (applyManiacsOfNoiseGridEdits finds the byte whose period names the note, and refuses a note without one).
  // The Furnace file writer saves Furnace's own notes (furnaceNative), which start five octaves below C-0.
  // The project file (.dbx) stores the grid as it is. Every other native writer would drop such a note or write it an octave off: refuse the song instead.
  const exporter = NATIVE_EXPORTERS.find((e) => e.matches(song));
  const holdsLowOctave = exporter?.id === 'dbx' || exporter?.id === 'furnaceFile' || (!!song.hippelFileData && (layoutFormatId === 'hippelCoSo' || layoutFormatId === 'tfmx7v'))
    || layoutFormatId === 'futurePlayer' || layoutFormatId === 'customMade' || layoutFormatId === 'majortom' || layoutFormatId === 'infogrames' || layoutFormatId === 'lme' || layoutFormatId === 'silmarils' || layoutFormatId === 'robHubbardST' || layoutFormatId === 'jankoMrsicFlogel' || layoutFormatId === 'tronic' || layoutFormatId === 'steveBarrett' || layoutFormatId === 'dariusZendeh' || layoutFormatId === 'pumaTracker' || layoutFormatId === 'sunTronic' || layoutFormatId === 'ronKlaren' || layoutFormatId === 'synTracker' || layoutFormatId === 'fredGray' || layoutFormatId === 'glueMon' || layoutFormatId === 'jesperOlsen' || layoutFormatId === 'deltaMusic2' || layoutFormatId === 'uade_vss' || layoutFormatId === 'maniacsOfNoise';
  if (!holdsLowOctave) {
    const refusal = lowOctaveExportRefusal(song.patterns ?? [], layoutFormatId || format || 'This format');
    if (refusal) throw new Error(refusal);
  }

  // The native writers read a sample's WAV frames as its bytes: give them the sample's own frames.
  let result: RawExportResult | null = exporter ? await exporter.run(withOwnSampleFrames(song), baseName) : null;

  // A format with a fixed cell layout and no exporter of its own (Dave Lowe, Sound Player ...): the module the song was loaded from with
  // each edited cell's bytes written where the layout puts it - the file Stop and Play would load, and the one a reload reads.
  if (!result) {
    const source = layoutPatchSource(song);
    if (source) {
      const { patchModuleByLayout } = await import('./layoutPatch');
      const patched = patchModuleByLayout(source, song.uadePatternLayout!, song.patterns);
      const ext = (song.uadeEditableFileName ?? '').split('.').pop() || 'bin';
      result = {
        data: patched.bytes,
        filename: `${baseName}.${ext}`,
        warnings: patched.unplaced.length > 0
          ? [`${patched.unplaced.length} note(s) typed on rows the module has no place for were not saved (pattern:channel:row ${patched.unplaced.slice(0, 8).map((u) => `${u.pattern}:${u.channel}:${u.row}`).join(', ')})`]
          : [],
      };
    }
  }

  // A format of variable-length packed blocks and no exporter of its own (Sonix): the loaded module with each edited voice stream
  // re-encoded over its slot (the same writer the next play uses). A stream that outgrows its slot is refused and reported.
  if (!result && song.uadeVariableLayout && song.uadeEditableFileData) {
    const { patchModuleByVariableLayout } = await import('./layoutPatch');
    const patched = patchModuleByVariableLayout(song.uadeEditableFileData, song.uadeVariableLayout, song.patterns);
    const ext = (song.uadeEditableFileName ?? '').split('.').pop() || 'bin';
    result = {
      data: patched.bytes,
      filename: `${baseName}.${ext}`,
      warnings: [...patched.refused.map((r) => `pattern ${r.pattern} voice ${r.channel + 1}: the edited stream (${r.encoded} bytes) does not fit its ${r.slot}-byte slot; not saved`),
        ...patched.unwritten.map((u) => `pattern ${u.pattern} voice ${u.channel + 1}: the format cannot store this pattern as edited; the edits are not saved`)],
    };
  }

  // Chip-RAM readback — captures live pattern edits for any running UADE format.
  // Only when a chip-RAM layout exists AND UADE is live; NEVER return raw bytes here.
  if (!result && layoutFormatId) {
    result = await readbackFromChipRam(song, baseName);
  }

  // Raw original bytes — LAST, and only when there is no editable chip-RAM layout
  // (so an edited layout format can never silently export its un-edited original).
  if (!result && !layoutFormatId) {
    result = await rawOriginalBytes(baseName);
    // No writer exists for this format (amf, psm, ...): the original comes back, so say that the edits are not in it.
    if (result && gridIsEdited(song.patterns)) result.warnings.push('This format has no export writer: this is the original file, your edits are not included.');
  }

  // The writers above patch the cells of the loaded module and leave its order list: put an edited order in it.
  const orderTable = orderTableId(layoutFormatId, song);
  if (result && ORDER_TABLES[orderTable]) {
    const loaded = heldModuleBytes(song);
    if (loaded) {
      const { useFormatStore } = await import('@stores/useFormatStore');
      const { bytes, refused } = writeOrder(await toUint8(result.data), new Uint8Array(loaded as ArrayBuffer), orderTable, song,
        song.fileSubsongs?.current ?? useFormatStore.getState().uadeEditableCurrentSubsong);
      result = { ...result, data: bytes, warnings: refused ? [...result.warnings, refused] : result.warnings };
    }
  } else if (result && heldModuleBytes(song)) {
    // No table: when the writer gives the same file for the loaded order, the edited order is not in it.
    const order = getLoadedOrder();
    if (order && order.join() !== song.songPositions.join()) {
      const plain = await exporter?.run(withOwnSampleFrames({ ...song, songPositions: [...order] }), baseName).catch(() => null);
      const [was, now] = plain ? [await toUint8(plain.data), await toUint8(result.data)] : [];
      const same = !!was && !!now && was.length === now.length && was.every((v, i) => v === now[i]);
      if (!exporter || same) result = { ...result, warnings: [...result.warnings, 'The edited song order is not in the file, it has the loaded order: this format has no writer for it.'] };
    }
  }

  // A writer of only the module half (TFMX mdat, rjp/jpn/qpa ... + smp): the companions the song was opened with go
  // along, named after the written module, or a share / save reopens it without its samples.
  if (result && !result.companions?.length && song.uadeCompanionFiles?.size) {
    const { companionNameFor } = await import('@lib/import/companionResolver');
    result.companions = [...song.uadeCompanionFiles].map(([name, data]) => ({ name: companionNameFor(name, result!.filename), data: new Uint8Array(data.slice(0)) }));
  }

  return result;
}

function normalizeLayoutOutput(raw: unknown, baseName: string, ext?: string): RawExportResult | null {
  if (raw instanceof Uint8Array || raw instanceof ArrayBuffer) {
    return { data: raw, filename: `${baseName}.${ext ?? 'bin'}`, warnings: [] };
  }
  if (raw && typeof raw === 'object' && 'data' in raw) {
    const r = raw as {
      data: Blob | Uint8Array | ArrayBuffer;
      filename: string;
      warnings?: string[];
      companions?: NativeExportCompanion[];
    };
    const out: RawExportResult = { data: r.data, filename: r.filename, warnings: r.warnings ?? [] };
    if (r.companions && r.companions.length > 0) out.companions = r.companions;
    return out;
  }
  return null;
}

async function readbackFromChipRam(song: TrackerSong, baseName: string): Promise<RawExportResult | null> {
  try {
    const { UADEChipEditor } = await import('@engine/uade/UADEChipEditor');
    const { UADEEngine } = await import('@engine/uade/UADEEngine');
    if (!UADEEngine.hasInstance()) return null;
    const chipEditor = new UADEChipEditor(UADEEngine.getInstance());
    const { useFormatStore } = await import('@stores/useFormatStore');
    const fmtFileName = useFormatStore.getState().uadeEditableFileName;
    const moduleSize = await chipRamModuleSize(song);
    if (moduleSize <= 0) return null;
    const bytes = await chipEditor.readEditedModule(moduleSize);
    const ext = (fmtFileName || song.name || '').split('.').pop() || 'bin';
    return {
      data: new Uint8Array(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength),
      filename: `${baseName}.${ext}`,
      warnings: ['Exported via chip RAM readback — edits to pattern data are included'],
    };
  } catch {
    // UADE engine not running / readback unavailable — fall through.
    return null;
  }
}

async function rawOriginalBytes(baseName: string): Promise<RawExportResult | null> {
  const { useFormatStore } = await import('@stores/useFormatStore');
  const fmt = useFormatStore.getState();
  const rawData = fmt.uadeEditableFileData || fmt.libopenmptFileData;
  if (!rawData) return null;
  const ext = (fmt.uadeEditableFileName || '').split('.').pop() || 'bin';
  return { data: new Uint8Array(rawData), filename: `${baseName}.${ext}`, warnings: [] };
}
