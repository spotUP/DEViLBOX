/**
 * Format Store - Format-specific state & methods.
 *
 * Holds editor mode, native format data (Furnace, Hively, Klystrack, etc.),
 * metadata (SongDB, SID), and the applyEditorMode transition logic.
 *
 * Extracted from useTrackerStore to keep pattern-editing concerns separate
 * from format/import concerns.
 */

import { create } from 'zustand';
import { registerFormatStore } from './storeAccess';
import { immer } from 'zustand/middleware/immer';
import type {
  EditorMode,
  FurnaceNativeData,
  HivelyNativeData,
  HivelyNativeStep,
  KlysNativeData,
  KlysNativeInstrument,
  FurnaceSubsongPlayback,
  FurnaceModuleSample,
  FurnaceModuleWavetable,
} from '@typedefs';
import type { TFMXNativeData } from '@/types/tfmxNative';
import type { SunTronicNativeData } from '@/lib/import/formats/sunNativeData';
import type { SF2LoadPayload } from './useSF2Store';
import type { MaxTraxData, MaxTraxScore } from '@/lib/import/formats/maxtrax/maxtraxFormat';
import { locateMaxTraxSampleInTailRaw } from '@/lib/import/formats/maxtrax/maxtraxFormat';
import { useSF2Store } from './useSF2Store';
import { subsongStartField, normalizeSubsongs, type NativeSubsongs } from '@/lib/tracker/nativeSubsongs';
import { useCheeseCutterStore } from './useCheeseCutterStore';
import { useEditorStore } from './useEditorStore';
import { useUIStore } from './useUIStore';
import { useThemeStore } from './useThemeStore';
import { fileThemeKeys, furChipThemeKeys, headerThemeKeys, orderThemeKeys } from './formatTheme';
import { lockFormatId } from '../lib/formats/EditableFormatRegistry';
import { loadedFormat } from '../lib/import/FormatRegistry';
import { heldModuleBytes } from '../engine/formatFileDataFields';
import { applySunNoteEdit, reprojectSunGrid } from '../lib/import/formats/sunReproject';
import { getTrackerStoreRef, getInstrumentStoreRef } from './storeAccess';
import { useHistoryStore, type NativeOrderChange } from './useHistoryStore';
import type { useInstrumentStore as _InstrumentStoreType } from './useInstrumentStore';
import type { Pattern } from '@/types/tracker';
import type { InstrumentConfig } from '@/types/instrument';
import { applyWavesampleIdMap, planUnusedWavesampleRemoval, planEqualWavesampleMerge, type WavesampleCleanupPlan } from '@/engine/musicline/wavesampleCleanup';
import { musicLineInstrumentBytes } from '@/lib/export/MusicLineExporter';
import { editorModeOfSong } from '@/lib/formats/editorModeOfSong';
import { writeSnesChipFlags, type SnesChipFlags } from '@/lib/furnace/snesDsp';
import { chipKeysFor } from '@engine/furnace-dispatch/chipKey';
import { applyEditorCellEdit, type SeqCellWrite } from '@lib/import/furnaceEditorCells';
import type { TrackerCell } from '@/types/tracker';
import { useSongLoadStore } from './useSongLoadStore';
import { notify } from './useNotificationStore';
// Type-only — erased at build time, no runtime cycle. Mirrors useCursorStore.ts
// pattern so getState() can be cast without `any`.
import type { useTrackerStore as _TrackerStoreType } from './useTrackerStore';

/** A plain deep copy of a klystrack instrument (the store hands out immer drafts). */
function cloneKlysInstrument(i: KlysNativeInstrument): KlysNativeInstrument {
  return { ...i, adsr: { ...i.adsr }, fm: { ...i.fm, adsr: { ...i.fm.adsr } }, program: [...i.program] };
}

/** Undo entry for a single Hively track step edit */
export interface HivelyTrackStepUndoEntry {
  trackIndex: number;
  stepIndex: number;
  before: HivelyNativeStep;
  after: HivelyNativeStep;
  description: string;
  timestamp: number;
}

/** Undo entry for one klystrack instrument edit: the whole instrument before and after (a program is 32 words). */
export interface KlysInstrumentUndoEntry {
  index: number;
  before: KlysNativeInstrument;
  after: KlysNativeInstrument;
}

export interface FormatStore {
  editorMode: EditorMode;
  furnaceNative: FurnaceNativeData | null;
  /** The Furnace song's module samples and wavetables: part of the song, the engine plays them from it. */
  furnaceSamples: FurnaceModuleSample[] | null;
  furnaceWavetables: FurnaceModuleWavetable[] | null;
  hivelyNative: HivelyNativeData | null;
  hivelyFileData: ArrayBuffer | null;
  klysNative: KlysNativeData | null;
  sunTronicNative: SunTronicNativeData | null;
  klysFileData: ArrayBuffer | null;
  musiclineFileData: Uint8Array | null;
  c64SidFileData: Uint8Array | null;
  c64MemPatches: Array<{ addr: number; data: Uint8Array }> | null;
  goatTrackerData: Uint8Array | null;
  cheeseCutterFileData: ArrayBuffer | null;
  jamCrackerFileData: ArrayBuffer | null;
  futurePlayerFileData: ArrayBuffer | null;
  preTrackerFileData: ArrayBuffer | null;
  maFileData: ArrayBuffer | null;
  hippelFileData: ArrayBuffer | null;
  sonixFileData: ArrayBuffer | null;
  sonixSidecarFiles: Array<{ path: string; data: ArrayBuffer }> | null;
  pxtoneFileData: ArrayBuffer | null;
  /** The PxTone event list the grid shows (edits included): the export and live edits read it from here. */
  pxtoneEvents: Int32Array | null;
  organyaFileData: ArrayBuffer | null;
  eupFileData: ArrayBuffer | null;
  eupFmBankData: ArrayBuffer | null;
  eupPcmBankData: ArrayBuffer | null;
  ixsFileData: ArrayBuffer | null;
  psycleFileData: ArrayBuffer | null;
  protrekkrFileData: ArrayBuffer | null;
  /** ProTrekkr song-field edits ('midi.program:3' -> value) over protrekkrFileData; the exporter writes them (protrekkrFieldEdits.ts). */
  protrekkrFieldEdits: Record<string, number>;
  sc68FileData: ArrayBuffer | null;
  zxtuneFileData: ArrayBuffer | null;
  pumaTrackerFileData: ArrayBuffer | null;
  protracker4FileData: ArrayBuffer | null;
  steveTurnerFileData: ArrayBuffer | null;
  sidmon1WasmFileData: ArrayBuffer | null;
  artOfNoiseFileData: ArrayBuffer | null;
  cinter4FileData: ArrayBuffer | null;
  digitalSymphonyFileData: Uint8Array | null;
  digiBoosterProFileData: Uint8Array | null;
  cinter4RawData: ArrayBuffer | null;
  fmplayerFileData: ArrayBuffer | null;
  qsfFileData: ArrayBuffer | null;
  gsfFileData: ArrayBuffer | null;
  startrekkerAMFileData: ArrayBuffer | null;
  startrekkerAMNtData: ArrayBuffer | null;
  soundMonFileData: ArrayBuffer | null;
  sonicArrangerFileData: ArrayBuffer | null;
  robHubbardFileData: ArrayBuffer | null;
  digMugFileData: ArrayBuffer | null;
  davidWhittakerFileData: ArrayBuffer | null;
  soundControlFileData: ArrayBuffer | null;
  deltaMusic1FileData: ArrayBuffer | null;
  deltaMusic2FileData: ArrayBuffer | null;
  soundFxFileData: ArrayBuffer | null;
  gmcFileData: ArrayBuffer | null;
  voodooFileData: ArrayBuffer | null;
  fredReplayerFileData: ArrayBuffer | null;
  oktalyzerFileData: ArrayBuffer | null;
  inStereo1FileData: ArrayBuffer | null;
  futureComposerFileData: ArrayBuffer | null;
  inStereo2FileData: ArrayBuffer | null;
  quadraComposerFileData: ArrayBuffer | null;  bdFileData: ArrayBuffer | null;
  ronKlarenFileData: ArrayBuffer | null;
  actionamicsFileData: ArrayBuffer | null;
  monotoneFileData: ArrayBuffer | null;
  kdmFileData: ArrayBuffer | null;
  dtlFileData: ArrayBuffer | null;
  sidWizardFileData: ArrayBuffer | null;
  kdmBankData: ArrayBuffer | null;
  pieceFileData: ArrayBuffer | null;
  t0astFileData: ArrayBuffer | null;
  voices8FileData: ArrayBuffer | null;
  jxsFileData: ArrayBuffer | null;
  beRoTrackerFileData: ArrayBuffer | null;
  axsFileData: ArrayBuffer | null;
  buzFileData: ArrayBuffer | null;
  activisionProFileData: ArrayBuffer | null;
  activisionProSubsongCount: number;
  activisionProCurrentSubsong: number;
  synthesisFileData: ArrayBuffer | null;
  dssFileData: ArrayBuffer | null;
  xmfFileData: Uint8Array | null;
  radFileData: Uint8Array | null;
  zoundMonitorFileData: Uint8Array | null;
  soundFactoryFileData: ArrayBuffer | null;
  faceTheMusicFileData: ArrayBuffer | null;  sd2FileData: ArrayBuffer | null;
  ayFileData: ArrayBuffer | null;
  piyoPiyoFileData: ArrayBuffer | null;
  tfmFileData: ArrayBuffer | null;
  sndhFileData: ArrayBuffer | null;
  /** Jochen Hippel Atari ST playback image for HippelStEngine */
  hippelStFileData: ArrayBuffer | null;
  /** SNDH subtune PsgplayEngine starts (1-based), with sndhFileData */
  sndhSubtune: number | null;
  /** NSF/NSFE, GBS, HES, KSS, SPC, VGM/VGZ or GYM file for GmeEngine (game-music-emu) */
  gmeFileData: ArrayBuffer | null;
  /** NSF/NSFe a converted Furnace song came from: a subsong switch converts another track (lib/import/fileSubsongs) */
  nsfFileData: ArrayBuffer | null;
  nedFileData: ArrayBuffer | null;
  /** Module the Furnace loader opened (.fur .dmf .ftm), saved over by the native export */
  furnaceFileData: ArrayBuffer | null;
  /** Track GmeEngine starts (0-based), with gmeFileData */
  gmeTrack: number | null;
  /** Song AsapEngine starts (0-based), with asapFileData; null = the file's default */
  asapSong: number | null;
  /**
   * Subsongs of the whole-song engine playing (game-music-emu, ASAP, PSG
   * play), from the engine's own load report: the scope view's subsong
   * control and the auto-advance at a subsong's end read it.
   */
  nativeSubsongs: NativeSubsongs | null;
  /** The subsongs of a command-stream file the parser built the grid from (lib/import/fileSubsongs); null for one tune. */
  fileSubsongs: { count: number; current: number; fileName: string; engineFirst?: number } | null;
  /** Subsongs of an order-list song (MOD / XM / S3M / IT): the start position of each (lib/tracker/orderWalk orderSubsongStarts), set by applySong; null for one. */
  orderSubsongs: { starts: number[]; current: number } | null;
  /** GoatTracker subtunes in use (GTUltraEngine usedSongs) and the one shown, played and edited (GTUltraEngine.song); null below two. */
  goatTrackerSubsongs: { count: number; current: number } | null;
  /** SID Factory II songs (useSF2Store songCount / currentSong, mirrored here for the shared subsong control); null below two. */
  sf2Subsongs: { count: number; current: number } | null;
  /** The MaxTrax score shown and edited (0-based); the shared subsong control switches it. */
  maxTraxScore: number;
  /** S98 register log for S98Engine (ymfm) */
  s98FileData: ArrayBuffer | null;
  stoneTrackerFileData: ArrayBuffer | null;
  amigaHybridFileData: ArrayBuffer | null;
  musicMakerFileData: ArrayBuffer | null;
  stoneTrackerSampleData: ArrayBuffer | null;
  /** Module + player id for NuadeEngine (nuadeFormats.ts) */
  nuadeFileData: ArrayBuffer | null;
  nuadePlayerId: string | null;
  nuadeFileName: string | null;
  /** Subsong NuadeEngine starts (0-based; nativeSubsongs start field) */
  nuadeSubsong: number | null;
  /** The own-route fields that held the module (TrackerSong.nuadeModuleFields) */
  nuadeModuleFields: string[] | null;
  /** Module + eagleplayer for EaglePlayerEngine (eaglePlayerFormats.ts) */
  eaglePlayerFileData: ArrayBuffer | null;
  eaglePlayerId: string | null;
  /** The module's file name, which the eagleplayer opens it by. */
  eaglePlayerFileName: string | null;
  /** Subsong EaglePlayerEngine starts (0-based; nativeSubsongs start field) */
  eaglePlayerSubsong: number | null;
  /** Runner tick of row 0 and ticks per pass, when the parser measured them (TrackerSong.eaglePlayerTickGrid) */
  eaglePlayerTickGrid: { firstTick: number; passTicks: number } | null;
  /** Whole-file data for the ASAP, mdxmini and pmdmini engines: absent from the store until 2026-10-05, so the live song never carried them and their engines never started from a store rebuild. */
  asapFileData: ArrayBuffer | null;
  mdxminiFileData: ArrayBuffer | null;
  mdxPdxData: ArrayBuffer | null;
  pmdFileData: ArrayBuffer | null;
  symphonieFileData: ArrayBuffer | null;
  sawteethFileData: ArrayBuffer | null;
  v2mFileData: ArrayBuffer | null;
  td3FileData: ArrayBuffer | null;
  midiFileData: ArrayBuffer | null;
  sunvoxFileData: ArrayBuffer | null;
  uadeEditableFileData: ArrayBuffer | null;
  uadeEditableFileName: string | null;
  /** Why the song has no decoded grid (TrackerSong.gridUnmatchedReason); the scope view prints it. */
  gridUnmatchedReason: string | null;
  /** SunTronic V1.3 native-engine module bytes (attached when engine pref =
   *  'native'). Drives SunTronicSongEngine directly — see NativeEngineRouting. */
  sunTronicSongFileData: ArrayBuffer | null;
  /** SunTronic companion PCM sidecars (instr/*.x), per sampled slot. */
  sunTronicCompanionPcm: Array<{ name: string; data: ArrayBuffer | Uint8Array }> | null;
  /** MaxTrax (MXTX) raw bytes — kept for byte-exact export only. NOT UADE-routed:
   *  MaxTrax plays natively via Sampler instruments (UADE returns ret=-1 for it). */
  maxTraxFileData: ArrayBuffer | null;
  maxTraxFileName: string | null;
  /** Song's Sampler instruments are driven by the TS scheduler (no WASM replayer). */
  nativeSamplePlayback: boolean;
  /** Parsed MaxTrax event model — single source of truth for editing. Null when no MaxTrax song loaded. */
  maxTraxData: MaxTraxData | null;
  /** Incremented on every mutateMaxTraxScore call so subscribers re-render. */
  maxTraxRev: number;
  adplugFileData: ArrayBuffer | null;
  adplugFileName: string | null;
  /** ASAP picks its player from the file's extension (SAP, RMT, CMC, TMC...), so the name travels with asapFileData. */
  asapFilename: string | null;
  adplugTicksPerRow: number | null;
  uadeCompanionFiles: Map<string, ArrayBuffer> | null;
  uadePatternLayout: import('@/engine/uade/UADEPatternEncoder').UADEPatternLayout | null;
  uadeVariableLayout: import('@/engine/uade/UADEPatternEncoder').UADEVariablePatternLayout | null;
  tfmxFileData: ArrayBuffer | null;
  tfmxSmplData: ArrayBuffer | null;
  tfmxTimingTable: { patternIndex: number; row: number; cumulativeJiffies: number }[] | null;
  tfmxNative: TFMXNativeData | null;
  tfmxSelectedPattern: number;
  /** `orders`: a parser decoded each subsong's song order (the grid switches with it, UADE is pinned to it); `start`: the subsong loaded. */
  uadeEditableSubsongs: { count: number; speeds: number[]; orders?: number[][]; start?: number; first?: number } | null;
  uadeEditableCurrentSubsong: number;
  /** The clock the parser/scan measured for the grid (TrackerSong.uadeFirstTick / uadePlayerTickGrid): the playhead follow and the row preview map UADE's tick counts through it. */
  uadeFirstTick: number | null;
  /** TrackerSong.uadeLoopRows: the rows the scan grid repeats past its end. */
  uadeLoopRows: number | null;
  /** TrackerSong.playedPositions: the order the player's own loops play the positions in. */
  playedPositions: number[] | null;
  /** The order list playedPositions was decoded for: with any other order it names the wrong positions (liveSong.ts). */
  playedPositionsOrder: number[] | null;
  uadePlayerTickGrid: boolean;
  uadePassTicks: number | null;
  /** TrackerSong.uadePlayerFirstTick: player ticks before row 0. */
  uadePlayerFirstTick: number | null;
  /** David Whittaker: the row clock the parser walked (TrackerSong.davidWhittakerClock); the engine maps its played ticks onto the grid with it (position reports, Play Pattern seek and loop). */
  davidWhittakerClock: { speedChanges: { tick: number; speed: number }[]; passTicks: number } | null;
  libopenmptFileData: ArrayBuffer | null;
  /** The transport BPM as the song was applied (TrackerSong.libopenmptStartBpm). */
  libopenmptStartBpm: number | null;
  hivelyMeta: { stereoMode: number; mixGain: number; speedMultiplier: number; version: number } | null;
  furnaceSubsongs: FurnaceSubsongPlayback[] | null;
  furnaceActiveSubsong: number;
  channelTrackTables: number[][] | null;
  /** Read-only position lists of the loaded song (Future Composer, Fred Editor, Music Assembler); null: none. */
  positionTable: import('@/types/tracker').PositionTable | null;
  /** MusicLine position transposes, same shape as channelTrackTables; every table action keeps them aligned. */
  channelTrackTransposes: number[][] | null;
  channelSpeeds: number[] | null;
  channelGrooves: number[] | null;
  musiclineMetadata: { title: string; author: string; date: string; duration: string; infoText: string[] } | null;
  /** MusicLine keyboard input mode: 'mono' (single channel) or 'poly' (rotate across channels) */
  musiclineKeyboardMode: 'mono' | 'poly';
  originalModuleData: { base64: string; format: 'MOD' | 'XM' | 'IT' | 'S3M' | 'UNKNOWN'; sourceFile?: string } | null;
  /** Rating key (`modland:<path>` / `hvsc:<path>`) of the loaded song, null for a local file or new song. */
  songSourceKey: string | null;
  /** File name the loaded song was opened under (openSong). Saved with the project so a restore can re-decode the stored module bytes of any engine. */
  sourceFileName: string | null;
  /** The loader's editor-card key (TrackerSong.themeKey): first theme key. */
  sourceThemeKey: string | null;
  songDBInfo: { authors: string[]; publishers: string[]; album: string; year: string; format: string; duration_ms: number } | null;
  /**
   * The parser's `TrackerSong.format` for the loaded song ('ASAP', 'PiyoPiyo',
   * 'AY', ...). The live song is rebuilt from the stores and read its format
   * from the first pattern's importMetadata.sourceFormat, which most
   * chip-dump parsers never set, so every engine gated on a format list
   * (`formats: ['ASAP']`) stayed off and the TS scheduler voiced the grid in
   * silence (2026-10-05 broken-formats sweep). Recorded once at apply time.
   */
  songFormat: string | null;
  /** patterns[0].importMetadata.sourceFormat of the loaded song (songCapabilities: container vs real format). */
  songSourceFormat: string | null;
  /** EditableFormatRegistry formatId of the loaded song; null = generic project (no instrument lock). */
  activeFormatId: string | null;
  /** The song is a DEViLBOX project (.dbx opened or saved): it holds any instrument type, whatever format it came from. */
  projectDocument: boolean;
  sidMetadata: { format: string; version: number; title: string; author: string; copyright: string; chipModel: '6581' | '8580' | 'Unknown'; clockSpeed: 'PAL' | 'NTSC' | 'Unknown'; subsongs: number; defaultSubsong: number; currentSubsong: number; secondSID: boolean; thirdSID: boolean } | null;

  // Hively track step undo/redo
  hivelyUndoStack: HivelyTrackStepUndoEntry[];
  hivelyRedoStack: HivelyTrackStepUndoEntry[];

  // Klystrack instrument edit undo/redo (src/components/klystrack/klysInstrumentEdit.ts is the only caller)
  klysInstrumentUndoStack: KlysInstrumentUndoEntry[];
  klysInstrumentRedoStack: KlysInstrumentUndoEntry[];

  setEditorMode: (mode: EditorMode) => void;
  setFurnaceNative: (data: FurnaceNativeData | null) => void;
  setFurnaceOrderEntry: (channel: number, position: number, patternIndex: number) => void;
  /** One editor cell edit into furnaceNative (what Play uploads) and into the loaded WASM sequencer. */
  applyFurnaceCellEdit: (songPositions: readonly number[], editorPattern: number, ch: number, row: number, cell: Partial<TrackerCell>) => void;
  /** Change SNES echo and mixing settings of one chip of the Furnace song; a running chip follows. */
  /** Replace module sample `index` (sample editor edit): the store, the running Furnace engine and the song the .fur save writes. */
  setFurnaceModuleSample: (index: number, sample: FurnaceModuleSample) => void;
  setSnesChipFlags: (chipIndex: number, updates: Partial<SnesChipFlags>) => void;
  /** Insert a new order row (copy of current) after the given position */
  insertFurnaceOrderRow: (position: number) => void;
  /** Delete the order row at the given position */
  deleteFurnaceOrderRow: (position: number) => void;
  /** Undo and redo of the two above: put a row of the order matrix (a value per channel) back at `position`, or take it out (null). */
  restoreFurnaceOrderRow: (position: number, values: number[] | null) => void;
  setHivelyNative: (data: HivelyNativeData | null) => void;
  /** Update a single track or transpose value in the Hively position matrix */
  setHivelyPositionCell: (pos: number, ch: number, field: 'track' | 'transpose', value: number) => void;
  /** Update a single blockIndex or transpose value in the SunTronic position matrix */
  setSunTronicPositionCell: (pos: number, ch: number, field: 'blockIndex' | 'transpose', value: number) => void;
  /** Write an edited display note back to the pool and re-project the display grid */
  applySunTronicGridNote: (blockIndex: number, rowInBlock: number, voice: number, displayNote: number, position: number) => void;
  /** Insert a new position (copy of current, or blank) at the given index */
  insertHivelyPosition: (pos: number) => void;
  /** Delete a position */
  deleteHivelyPosition: (pos: number) => void;
  /** Update a single step in a Hively track with undo support */
  setHivelyTrackStep: (trackIndex: number, stepIndex: number, update: Partial<HivelyNativeStep>) => void;
  /** Undo the last Hively track step edit */
  undoHivelyTrackStep: () => void;
  /** Redo the last undone Hively track step edit */
  redoHivelyTrackStep: () => void;
  /** Check if Hively undo is available */
  canUndoHively: () => boolean;
  /** Check if Hively redo is available */
  canRedoHively: () => boolean;
  /** Insert an empty row at rowIndex in a Hively track, shifting rows down. Last row is lost. */
  insertHivelyTrackRow: (trackIndex: number, rowIndex: number) => void;
  /** Delete the row at rowIndex in a Hively track, shifting rows up. An empty row is added at the bottom. */
  deleteHivelyTrackRow: (trackIndex: number, rowIndex: number) => void;
  /** Set native TFMX data */
  setTFMXNative: (data: TFMXNativeData | null) => void;
  /** Set the selected pattern index for the TFMX pattern editor pane */
  setTFMXSelectedPattern: (idx: number) => void;
  /** Update a voice assignment in the TFMX trackstep matrix */
  setTFMXTrackstepVoice: (stepIdx: number, voiceIdx: number, patNum: number, transpose: number) => void;
  /** Decode the TFMX grid again from tfmxFileData: rows are pattern ticks, so an edit that changes how long a command holds moves every later row */
  reprojectTFMXGrid: () => Promise<void>;
  /** Insert a new trackstep (copy of current) at the given index */
  insertTFMXTrackstep: (idx: number) => void;
  /** Delete the trackstep at the given index */
  deleteTFMXTrackstep: (idx: number) => void;
  /** Update a pattern command in the TFMX pattern pool */
  setTFMXPatternCommand: (patIdx: number, rowIdx: number, field: 'note' | 'macro' | 'wait' | 'detune', value: number) => void;
  /** Update a single byte (0-3) in a TFMX macro command and patch tfmxFileData */
  setTFMXMacroByte: (macroIdx: number, stepIdx: number, byteIdx: 0 | 1 | 2 | 3, value: number) => void;
  /** Replace an entire TFMX macro command (all 4 bytes) and patch tfmxFileData */
  setTFMXMacroCommand: (macroIdx: number, stepIdx: number, b0: number, b1: number, b2: number, b3: number) => void;
  /** Insert a NOP command at the given step in a TFMX macro (within capacity). Returns true on success. */
  insertTFMXMacroStep: (macroIdx: number, stepIdx: number) => boolean;
  /** Delete the command at the given step, shifting subsequent commands up. */
  deleteTFMXMacroStep: (macroIdx: number, stepIdx: number) => boolean;
  /** Duplicate the command at the given step (insert + copy). */
  duplicateTFMXMacroStep: (macroIdx: number, stepIdx: number) => boolean;
  /** Update a Klystrack sequence entry field (pattern or noteOffset) */
  setKlysSequenceEntry: (channel: number, position: number, field: 'pattern' | 'noteOffset', value: number) => void;
  /** Set one field of a klystrack pattern step (note, instrument, ctrl, volume, command). */
  setKlysPatternStep: (patternIdx: number, stepIdx: number, field: 'note' | 'instrument' | 'ctrl' | 'volume' | 'command', value: number) => void;
  /** Merge a patch into one klystrack instrument and push an undo entry (no-op when nothing changes). */
  setKlysInstrument: (index: number, patch: Partial<KlysNativeInstrument>) => void;
  /** Restore the instrument before the last edit; returns the entry, or null when there is nothing to undo. */
  undoKlysInstrument: () => KlysInstrumentUndoEntry | null;
  /** Re-apply the last undone instrument edit; returns the entry, or null. */
  redoKlysInstrument: () => KlysInstrumentUndoEntry | null;
  /** Insert a new Klystrack sequence entry (copy of current or blank) at the given position */
  insertKlysSequenceEntry: (position: number) => void;
  /** Delete the Klystrack sequence entry at the given position across all channels */
  deleteKlysSequenceEntry: (position: number) => void;
  /** Update a single pattern index in the MusicLine per-channel track table */
  setMusicLineTrackEntry: (channel: number, position: number, patternIndex: number) => void;
  /** Set a MusicLine position's play-time transpose in semitones (the file holds -16..15; a command has none) */
  setMusicLineTrackTranspose: (channel: number, position: number, semitones: number) => void;
  /** Clear a MusicLine track entry to empty (pattern 0, no command) */
  clearMusicLineTrackEntry: (channel: number, position: number) => void;
  /** Insert an empty entry at position for a single channel, shifting entries down. Last entry is lost. */
  insertMusicLineTrackEntry: (channel: number, position: number) => void;
  /** Remove the entry at position for a single channel, shifting entries up. An empty entry (0) is added at the bottom. */
  deleteMusicLineTrackEntry: (channel: number, position: number) => void;
  /** Insert an empty entry at position for ALL channels, shifting entries down. Last entry per channel is lost. */
  insertMusicLineTrackEntryAllChannels: (position: number) => void;
  /** Remove the entry at position for ALL channels, shifting entries up. An empty entry (0) is added at the bottom of each. */
  deleteMusicLineTrackEntryAllChannels: (position: number) => void;
  /** Remove patterns not referenced by any channel track table. Returns count of removed patterns. */
  removeUnusedMusicLineParts: () => number;
  /** Remove instruments no cell references and renumber the rest; returns how many went (F35). */
  removeUnusedMusicLineWavesamples: () => number;
  /** Merge instruments whose exported INST and PCM bytes are equal; returns how many went (F35). */
  mergeEqualMusicLineWavesamples: () => number;
  /** Toggle MusicLine keyboard mode between mono and poly */
  toggleMusicLineKeyboardMode: () => void;
  /** Update MusicLine metadata field */
  setMusicLineMetadataField: (field: string, value: string) => void;
  setSongDBInfo: (info: FormatStore['songDBInfo']) => void;
  setSidMetadata: (info: FormatStore['sidMetadata']) => void;
  /** Clear the outgoing song's header info (SID header, SongDB lookup) at unload. */
  setSongSourceKey: (key: string | null) => void;
  setSourceFileName: (name: string | null) => void;
  setProjectDocument: (on: boolean) => void;
  clearSongInfo: () => void;
  setOriginalModuleData: (data: FormatStore['originalModuleData']) => void;
  setMaxTraxData: (data: MaxTraxData | null) => void;
  mutateMaxTraxScore: (scoreIndex: number, fn: (score: MaxTraxScore) => void) => void;
  mutateMaxTraxSample: (sampleIndex: number, mutation: MaxTraxSampleMutation) => void;
  applyEditorMode: (song: { format?: string; sourceFormat?: string; projectDocument?: boolean; linearPeriods?: boolean; furnaceNative?: FurnaceNativeData; furnaceSamples?: FurnaceModuleSample[]; furnaceWavetables?: FurnaceModuleWavetable[]; hivelyNative?: HivelyNativeData; hivelyFileData?: ArrayBuffer; klysNative?: KlysNativeData; klysFileData?: ArrayBuffer; musiclineFileData?: Uint8Array; c64SidFileData?: Uint8Array; jamCrackerFileData?: ArrayBuffer; futurePlayerFileData?: ArrayBuffer; preTrackerFileData?: ArrayBuffer; maFileData?: ArrayBuffer; hippelFileData?: ArrayBuffer; sonixFileData?: ArrayBuffer; sonixSidecarFiles?: Array<{ path: string; data: ArrayBuffer }>; pxtoneFileData?: ArrayBuffer; pxtoneEvents?: Int32Array; organyaFileData?: ArrayBuffer; eupFileData?: ArrayBuffer; eupFmBankData?: ArrayBuffer; eupPcmBankData?: ArrayBuffer; ixsFileData?: ArrayBuffer; psycleFileData?: ArrayBuffer; protrekkrFileData?: ArrayBuffer; sc68FileData?: ArrayBuffer; sndhFileData?: ArrayBuffer; hippelStFileData?: ArrayBuffer; gmeFileData?: ArrayBuffer; s98FileData?: ArrayBuffer; asapFileData?: ArrayBuffer; ayFileData?: ArrayBuffer; qsfFileData?: ArrayBuffer; gsfFileData?: ArrayBuffer; zxtuneFileData?: ArrayBuffer; gridEstimated?: boolean; gridUnmatchedReason?: string; playedPositions?: number[]; uadePlayerFirstTick?: number; pumaTrackerFileData?: ArrayBuffer; protracker4FileData?: ArrayBuffer; steveTurnerFileData?: ArrayBuffer; sidmon1WasmFileData?: ArrayBuffer; artOfNoiseFileData?: ArrayBuffer; cinter4FileData?: ArrayBuffer; bdFileData?: ArrayBuffer; sd2FileData?: ArrayBuffer; symphonieFileData?: ArrayBuffer; sawteethFileData?: ArrayBuffer; soundMonFileData?: ArrayBuffer; sonicArrangerFileData?: ArrayBuffer; robHubbardFileData?: ArrayBuffer; digMugFileData?: ArrayBuffer; davidWhittakerFileData?: ArrayBuffer; uadeEditableFileData?: ArrayBuffer; uadeEditableFileName?: string; themeKey?: string; sunTronicSongFileData?: ArrayBuffer; sunTronicCompanionPcm?: Array<{ name: string; data: ArrayBuffer | Uint8Array }>; sunTronicNative?: SunTronicNativeData; maxTraxFileData?: ArrayBuffer; maxTraxFileName?: string; nativeSamplePlayback?: boolean; adplugFileData?: ArrayBuffer; radFileData?: Uint8Array; adplugFileName?: string; adplugTicksPerRow?: number; libopenmptFileData?: ArrayBuffer; hivelyMeta?: { stereoMode: number; mixGain: number; speedMultiplier: number; version: number }; furnaceSubsongs?: FurnaceSubsongPlayback[]; furnaceActiveSubsong?: number; channelTrackTables?: number[][]; channelTrackTransposes?: number[][]; channelSpeeds?: number[]; channelGrooves?: number[]; musiclineMetadata?: { title: string; author: string; date: string; duration: string; infoText: string[] }; goatTrackerData?: Uint8Array; td3FileData?: ArrayBuffer; midiFileData?: ArrayBuffer; sunvoxFileData?: ArrayBuffer; tfmxNative?: TFMXNativeData; sf2StoreData?: SF2LoadPayload; cheeseCutterStoreData?: import('@/stores/useCheeseCutterStore').CheeseCutterLoadPayload }) => void;
  setFurnaceActiveSubsong: (index: number) => void;
  setActivisionProSubsongs: (count: number) => void;
  /** The engine reports the subsong it plays; the start field follows, so play after stop resumes it. */
  reportNativeSubsongs: (subsongs: NativeSubsongs) => void;
  setActivisionProCurrentSubsong: (index: number) => void;
  reset: () => void;
}

/**
 * Restructure a TFMX macro by inserting, deleting, or duplicating a 4-byte
 * command at `stepIdx`. Operates within the macro's in-file capacity:
 * the bytes between this macro's offset and the next macro's offset (or
 * end of file for the last macro). Returns false if there's no room.
 *
 * Mutates state.tfmxNative.macros[macroIdx].commands AND state.tfmxFileData
 * in place; the existing reloadModule() path will pick up the new bytes.
 */
function restructureTFMXMacro(
  state: any,
  macroIdx: number,
  stepIdx: number,
  op: 'insert' | 'delete' | 'duplicate',
): boolean {
  if (!state.tfmxNative || !state.tfmxFileData) return false;
  const macros = state.tfmxNative.macros as Array<{
    index: number; fileOffset: number; length: number;
    commands: Array<{
      step: number; raw: number; fileOffset: number;
      byte0: number; byte1: number; byte2: number; byte3: number;
      opcode: number; flags: number;
    }>;
  }>;
  const macro = macros[macroIdx];
  if (!macro) return false;
  if (stepIdx < 0 || stepIdx >= macro.commands.length) return false;

  // Compute capacity = bytes available from macro start until next macro
  // (or end of file). Use the smallest fileOffset > macro.fileOffset across
  // all macros — neighbors aren't necessarily sorted by index.
  let capacityEnd = state.tfmxFileData.byteLength;
  for (const m of macros) {
    if (m.fileOffset > macro.fileOffset && m.fileOffset < capacityEnd) {
      capacityEnd = m.fileOffset;
    }
  }
  const capacityBytes = capacityEnd - macro.fileOffset;
  const capacitySteps = Math.floor(capacityBytes / 4);

  // Build the new command byte sequence
  const oldCmds = macro.commands.map(c => [c.byte0, c.byte1, c.byte2, c.byte3]);
  let newCmds: number[][];
  if (op === 'insert') {
    if (oldCmds.length + 1 > capacitySteps) return false;
    const NOP = [0x20, 0x00, 0x00, 0x00]; // opcode 0x20 = NOP
    newCmds = [...oldCmds.slice(0, stepIdx), NOP, ...oldCmds.slice(stepIdx)];
  } else if (op === 'duplicate') {
    if (oldCmds.length + 1 > capacitySteps) return false;
    const dup = oldCmds[stepIdx].slice();
    newCmds = [...oldCmds.slice(0, stepIdx + 1), dup, ...oldCmds.slice(stepIdx + 1)];
  } else {
    // delete — keep at least one command
    if (oldCmds.length <= 1) return false;
    newCmds = [...oldCmds.slice(0, stepIdx), ...oldCmds.slice(stepIdx + 1)];
  }

  // Write new bytes into tfmxFileData starting at macro.fileOffset.
  // Pad the unused trailing capacity with zeros so old data can't sneak in.
  const view = new Uint8Array(state.tfmxFileData);
  for (let i = 0; i < newCmds.length; i++) {
    const off = macro.fileOffset + i * 4;
    view[off]     = newCmds[i][0];
    view[off + 1] = newCmds[i][1];
    view[off + 2] = newCmds[i][2];
    view[off + 3] = newCmds[i][3];
  }
  // Zero out the bytes between the new end and the original end (or capacity end)
  const newEnd = macro.fileOffset + newCmds.length * 4;
  const oldEnd = macro.fileOffset + oldCmds.length * 4;
  const wipeEnd = Math.max(oldEnd, newEnd);
  for (let off = newEnd; off < wipeEnd; off++) view[off] = 0;

  // Rebuild the in-memory commands[] array from the new bytes
  macro.commands = newCmds.map((bytes, i) => {
    const [b0, b1, b2, b3] = bytes;
    return {
      step: i,
      raw: ((b0 << 24) | (b1 << 16) | (b2 << 8) | b3) >>> 0,
      fileOffset: macro.fileOffset + i * 4,
      byte0: b0, byte1: b1, byte2: b2, byte3: b3,
      opcode: b0 & 0x3F,
      flags: b0 & 0xC0,
    };
  });
  macro.length = macro.commands.length;
  return true;
}

const clearNative = (state: any) => {
  state.furnaceNative = null;
  state.furnaceSamples = null;
  state.furnaceWavetables = null;
  state.hivelyNative = null;
  state.hivelyFileData = null;
  state.klysNative = null;
  state.sunTronicNative = null;
  state.klysFileData = null;
  state.musiclineFileData = null;
  state.hivelyMeta = null;
  state.furnaceSubsongs = null;
  state.furnaceActiveSubsong = 0;
  state.channelTrackTables = null;
  state.positionTable = null;
  state.channelTrackTransposes = null;
  state.channelSpeeds = null;
  state.channelGrooves = null;
  state.musiclineMetadata = null;
  state.musiclineKeyboardMode = 'mono';
  state.tfmxNative = null;
  state.tfmxSelectedPattern = 0;
};

/**
 * Shared helper: re-project the SunTronic display grid after any pool mutation
 * (transpose edit OR note edit). Reads the fresh native data from `get()` and
 * pushes the updated patterns into the tracker store via getTrackerStoreRef().
 *
 * Callers pass `context` (the action name) for error-log attribution.
 * Swallows the known sentinel thrown before the tracker store registers; re-
 * throws any other unexpected error as a console warning (same policy as the
 * former inline block in setSunTronicPositionCell).
 */
/**
 * After a trackstep edit patched the TFMX module bytes: decode the grid again from those bytes, so the
 * pattern editor, the play check and the exporter see the new arrangement, and hand the module to the
 * running tune. Grid cell edits not yet in the bytes (TFMX cell edits reach the module only at play or
 * export) are written into the bytes first, so the decode keeps them; the grid is then the new baseline,
 * and the next play loads the patched bytes as they are.
 */
async function reprojectTFMXFromBytes(get: () => FormatStore): Promise<void> {
  try {
    const [{ parseTFMXFile }, { writeEditedTFMXCells }, gridBaseline, { rememberTFMXInsert }] = await Promise.all([
      import('@/lib/import/formats/TFMXParser'),
      import('@/lib/export/TFMXExporter'),
      import('@/lib/song/gridBaseline'),
      import('@/lib/export/tfmxInsertNote'),
    ]);
    const fmt = get();
    if (!fmt.tfmxFileData || !fmt.tfmxNative) return;
    const trackerStore = getTrackerStoreRef();
    const tracker = trackerStore.getState() as ReturnType<typeof _TrackerStoreType.getState>;
    const warnings: string[] = [];
    const before = new Uint8Array(fmt.tfmxFileData);
    const module = fmt.uadePatternLayout ? writeEditedTFMXCells(before, fmt.uadePatternLayout, tracker.patterns, warnings) : before;
    const tfmxFileData = module.slice().buffer as ArrayBuffer;
    if (warnings.length > 0) notify.warning(warnings.length === 1 ? warnings[0] : `${warnings[0]} (and ${warnings.length - 1} more)`);

    const song = parseTFMXFile(tfmxFileData, fmt.uadeEditableFileName ?? 'mdat.edited', fmt.tfmxNative.activeSubsong);
    const samplesEdited = gridBaseline.sampleIsEdited();
    const laidOut = gridBaseline.getGridBaseline(), laidOutExtra = gridBaseline.getGridBaselineExtra();
    const cells = gridBaseline.baselineOf(song.patterns), extra = gridBaseline.extraBaselineOf(song.patterns);
    if (module.length > before.length && laidOut && laidOutExtra) rememberTFMXInsert([laidOut, laidOutExtra], [cells, extra], before.slice(), module);
    gridBaseline.setGridBaseline(cells, extra);
    if (samplesEdited) gridBaseline.markSampleEdited();
    // gridSteps, gridRowTicks and the stacks follow the grid as parsed again
    const native = get().tfmxNative;
    useFormatStore.setState({
      tfmxFileData,
      uadePatternLayout: song.uadePatternLayout ?? null,
      tfmxTimingTable: song.tfmxTimingTable ?? null,
      ...(native && song.tfmxNative ? { tfmxNative: { ...native, tracksteps: song.tfmxNative.tracksteps, patternPointers: song.tfmxNative.patternPointers, patterns: song.tfmxNative.patterns, gridSteps: song.tfmxNative.gridSteps, gridPasses: song.tfmxNative.gridPasses, gridRowTicks: song.tfmxNative.gridRowTicks, gridTicksPerRow: song.tfmxNative.gridTicksPerRow, gridDelays: song.tfmxNative.gridDelays, gridDelayRows: song.tfmxNative.gridDelayRows, gridStackOffsets: song.tfmxNative.gridStackOffsets, gridRepeats: song.tfmxNative.gridRepeats, gridSharedOffsets: song.tfmxNative.gridSharedOffsets, gridChannelRowTicks: song.tfmxNative.gridChannelRowTicks, gridStepTicks: song.tfmxNative.gridStepTicks, gridHiddenStacks: song.tfmxNative.gridHiddenStacks, gridJiffiesPerTick: song.tfmxNative.gridJiffiesPerTick } } : {}),
    } as Partial<FormatStore>);
    const update: { patterns: typeof song.patterns; patternOrder?: number[] } = { patterns: song.patterns };
    if (song.songPositions.length !== tracker.patternOrder.length) update.patternOrder = [...song.songPositions];
    trackerStore.setState(update);

    // The running tune takes the patched module and plays on from where it is
    const { TFMXEngine } = await import('@/engine/tfmx/TFMXEngine');
    if (TFMXEngine.hasInstance()) TFMXEngine.getInstance().swapModule(tfmxFileData.slice(0));
  } catch (err) {
    console.warn('[setTFMXTrackstepVoice] grid re-projection failed:', err);
  }
}

/**
 * After a SunTronic position-matrix edit (block or transpose of one voice): write the matrix into the
 * module bytes (exportAsSunTronic patches the sequence entries), hand the bytes to the running UADE tune
 * (chip-RAM diff against the module it plays), then decode the grid again from the new bytes. The grid
 * is a replayer walk, so a block change can change the pattern count; the decode is the only projection
 * that stays right. Pending grid edits are in the export, so the decode keeps them; the grid is then the
 * new baseline, and the next play loads the new bytes as they are (owner 2026-11-03: matrix edits looked
 * applied but play played the unchanged song).
 */
async function rebuildSunTronicFromPositions(get: () => FormatStore): Promise<void> {
  // No module bytes, nothing to rebuild: skip the imports (left pending, they outlived the store tests and
  // the torn-down test worker rejected them unhandled).
  if (!get().uadeEditableFileData || !get().sunTronicNative) return;
  try {
    const [{ exportAsSunTronic }, { parseSunTronicFile }, { liveTrackerSong }, gridBaseline] = await Promise.all([
      import('@/lib/export/SunTronicExporter'),
      import('@/lib/import/formats/SunTronicParser'),
      import('@/lib/song/liveSong'),
      import('@/lib/song/gridBaseline'),
    ]);
    const fmt = get();
    if (!fmt.uadeEditableFileData || !fmt.sunTronicNative) return;
    const song = liveTrackerSong();
    const bytes = exportAsSunTronic(song).data;

    // The running tune first: the chip-RAM diff keys on the module object the song was loaded with.
    const { UADEEngine } = await import('@/engine/uade/UADEEngine');
    if (UADEEngine.hasInstance()) {
      const { applyEditedModuleToChipRam } = await import('@/engine/uade/liveModuleEdits');
      await applyEditedModuleToChipRam(song);
    }

    const buffer = bytes.slice().buffer as ArrayBuffer;
    const parsed = parseSunTronicFile(buffer.slice(0), fmt.uadeEditableFileName ?? song.name ?? 'song', undefined, song.fileSubsongs);
    const samplesEdited = gridBaseline.sampleIsEdited();
    gridBaseline.setGridBaseline(gridBaseline.baselineOf(parsed.patterns), gridBaseline.extraBaselineOf(parsed.patterns));
    if (samplesEdited) gridBaseline.markSampleEdited();
    useFormatStore.setState({
      uadeEditableFileData: buffer,
      ...(fmt.sunTronicSongFileData ? { sunTronicSongFileData: buffer.slice(0) } : {}),
      sunTronicNative: parsed.sunTronicNative ?? fmt.sunTronicNative,
      uadeVariableLayout: parsed.uadeVariableLayout ?? fmt.uadeVariableLayout,
    } as Partial<FormatStore>);
    getTrackerStoreRef().setState({ patterns: parsed.patterns, patternOrder: [...parsed.songPositions] });
  } catch (err) {
    console.warn('[setSunTronicPositionCell] module rebuild failed:', err);
  }
}

function runSunTronicReproject(
  get: () => FormatStore,
  context: string,
): void {
  try {
    const trackerStore = getTrackerStoreRef();
    const native = get().sunTronicNative;
    if (native) {
      const trackerState = trackerStore.getState() as ReturnType<typeof _TrackerStoreType.getState>;
      // Deep-clone patterns before passing to reprojectSunGrid so it can mutate cell
      // notes freely. trackerState.patterns may be frozen immer proxies when accessed
      // immediately after a setCell/clearCell immer mutation — a shallow slice() is not
      // enough to unfreeze the inner cell objects.
      const patterns = JSON.parse(JSON.stringify(trackerState.patterns)) as ReturnType<typeof _TrackerStoreType.getState>['patterns'];
      reprojectSunGrid(patterns, native);
      trackerStore.setState({ patterns });
    }
  } catch (err) {
    if (
      !(err instanceof Error) ||
      !err.message.includes('[storeAccess] useTrackerStore accessed before registration')
    ) {
      console.warn(`${context} unexpected reprojection error`, err);
    }
  }
}

/** Mutation discriminated union for mutateMaxTraxSample. */
export type MaxTraxSampleMutation =
  | { kind: 'field'; field: 'number' | 'tune' | 'volume' | 'octaves' | 'attackLen' | 'sustainLen'; value: number }
  | { kind: 'envField'; side: 'attack' | 'release'; pointIndex: number; field: 'duration' | 'volume'; value: number }
  | { kind: 'addEnvPoint'; side: 'attack' | 'release'; duration: number; volume: number }
  | { kind: 'removeEnvPoint'; side: 'attack' | 'release'; pointIndex: number };

/**
 * MusicLine wavesample cleanup ("Remove Unused Wavesamples", "Merge Equal
 * Wavesamples"): remap the cells to the plan's new numbers, then remove the
 * instruments and renumber the rest. The debounced re-export rebuilds the
 * live module from the stores, as the other MusicLine edits do.
 * Returns how many wavesamples went.
 */
function applyWavesamplePlan(plan: (patterns: Pattern[], instruments: InstrumentConfig[]) => WavesampleCleanupPlan): number {
  const trackerStore = getTrackerStoreRef();
  const trackerState = trackerStore.getState() as ReturnType<typeof _TrackerStoreType.getState>;
  const instrumentStore = getInstrumentStoreRef();
  const instrumentState = instrumentStore.getState() as ReturnType<typeof _InstrumentStoreType.getState>;
  const { removeIds, idMap } = plan(trackerState.patterns, instrumentState.instruments);
  if (removeIds.length === 0) return 0;
  trackerStore.setState((draft: { patterns: Pattern[] }) => { applyWavesampleIdMap(draft.patterns, idMap); });
  instrumentState.removeInstrumentsRenumbered(removeIds);
  return removeIds.length;
}

/** Move a MusicLine channel's position transposes with its track table: insert drops the last entry, delete pads. */
function shiftTrackTransposes(tr: number[] | undefined, position: number, insert: boolean): void {
  if (!tr || position < 0 || position >= tr.length) return;
  if (insert) { tr.splice(position, 0, 0); tr.length -= 1; } else { tr.splice(position, 1); tr.push(0); }
}

/** The song positions follow a row of the Furnace order matrix; their undo step carries the row. */
function editSongPositionsWithFurnaceRow(
  edit: (tracker: ReturnType<typeof _TrackerStoreType.getState>) => void,
  furnaceRow: NonNullable<NativeOrderChange['furnaceRow']>,
): void {
  const tracker = () => getTrackerStoreRef().getState() as ReturnType<typeof _TrackerStoreType.getState>;
  const before = tracker().patternOrder;
  edit(tracker());
  if (tracker().patternOrder !== before) useHistoryStore.getState().attachNativeOrder({ furnaceRow });
}

export const useFormatStore = create<FormatStore>()(
  immer((set, get) => ({
    editorMode: 'classic' as EditorMode,
    furnaceNative: null,
    furnaceSamples: null,
    furnaceWavetables: null,
    hivelyNative: null,
    hivelyFileData: null,
    klysNative: null,
    sunTronicNative: null,
    klysFileData: null,
    musiclineFileData: null,
    c64SidFileData: null,
    c64MemPatches: null,
    goatTrackerData: null,
    cheeseCutterFileData: null,
    jamCrackerFileData: null,
    futurePlayerFileData: null,
    preTrackerFileData: null,
    maFileData: null,
    hippelFileData: null,
    sonixFileData: null,
    sonixSidecarFiles: null,
    pxtoneFileData: null,
    pxtoneEvents: null,
    organyaFileData: null,
    eupFileData: null,
    eupFmBankData: null,
    eupPcmBankData: null,
    ixsFileData: null,
    psycleFileData: null,
    protrekkrFileData: null,
    protrekkrFieldEdits: {},
    sc68FileData: null,
    zxtuneFileData: null,
    pumaTrackerFileData: null,
    protracker4FileData: null,
    steveTurnerFileData: null,
    sidmon1WasmFileData: null,
    artOfNoiseFileData: null,
    cinter4FileData: null,
    digitalSymphonyFileData: null,
    digiBoosterProFileData: null,
    cinter4RawData: null,
    fmplayerFileData: null,
    qsfFileData: null,
    gsfFileData: null,
    startrekkerAMFileData: null,
    startrekkerAMNtData: null,
    soundMonFileData: null,
    sonicArrangerFileData: null,
    robHubbardFileData: null,
    digMugFileData: null,
    davidWhittakerFileData: null,
    soundControlFileData: null,
    deltaMusic1FileData: null,
    deltaMusic2FileData: null,
    soundFxFileData: null,
    gmcFileData: null,
    voodooFileData: null,    bdFileData: null,
    fredReplayerFileData: null,
    oktalyzerFileData: null,
    inStereo1FileData: null,
    futureComposerFileData: null,
    inStereo2FileData: null,
    quadraComposerFileData: null,    sd2FileData: null,
    ayFileData: null,
    piyoPiyoFileData: null,
    tfmFileData: null,
    sndhFileData: null,
    hippelStFileData: null,
    sndhSubtune: null,
    gmeFileData: null,
    nsfFileData: null,
    nedFileData: null,
    furnaceFileData: null,
    gmeTrack: null,
    asapSong: null,
    nativeSubsongs: null,
    fileSubsongs: null,
    orderSubsongs: null,
    goatTrackerSubsongs: null,
    sf2Subsongs: null,
    maxTraxScore: 0,
    s98FileData: null,
    stoneTrackerFileData: null,
    amigaHybridFileData: null,
    musicMakerFileData: null,
    stoneTrackerSampleData: null,
    nuadeFileData: null,
    nuadePlayerId: null,
    nuadeFileName: null,
    nuadeSubsong: null,
    nuadeModuleFields: null,
    eaglePlayerFileData: null,
    eaglePlayerId: null,
    eaglePlayerFileName: null,
    eaglePlayerSubsong: null,
    eaglePlayerTickGrid: null,
    asapFileData: null,
    mdxminiFileData: null,
    mdxPdxData: null,
    pmdFileData: null,
    ronKlarenFileData: null,
    actionamicsFileData: null,
    monotoneFileData: null,
    kdmFileData: null,
    dtlFileData: null,
    sidWizardFileData: null,
    kdmBankData: null,
    pieceFileData: null,
    t0astFileData: null,
    voices8FileData: null,
    jxsFileData: null,
    beRoTrackerFileData: null,
    axsFileData: null,
    buzFileData: null,
    activisionProFileData: null,
    activisionProSubsongCount: 0,
    activisionProCurrentSubsong: 0,
    synthesisFileData: null,
    dssFileData: null,
    xmfFileData: null,
    radFileData: null,
    zoundMonitorFileData: null,
    soundFactoryFileData: null,
    faceTheMusicFileData: null,    symphonieFileData: null,
    sawteethFileData: null,
    v2mFileData: null,
    td3FileData: null,
    midiFileData: null,
    sunvoxFileData: null,
    uadeEditableFileData: null,
    sunTronicSongFileData: null,
    sunTronicCompanionPcm: null,
    maxTraxFileData: null,
    maxTraxFileName: null,
    nativeSamplePlayback: false,
    maxTraxData: null,
    maxTraxRev: 0,
    adplugFileData: null,
    adplugFileName: null,
    asapFilename: null,
    adplugTicksPerRow: null,
    uadeCompanionFiles: null,
    uadePatternLayout: null,
    uadeVariableLayout: null,
    tfmxFileData: null,
    tfmxSmplData: null,
    uadeEditableFileName: null,
    gridUnmatchedReason: null,
    tfmxTimingTable: null,
    tfmxNative: null,
    tfmxSelectedPattern: 0,
    uadeEditableSubsongs: null,
    uadeEditableCurrentSubsong: 0,
    uadeFirstTick: null,
    uadeLoopRows: null,
    playedPositions: null,
    playedPositionsOrder: null,
    uadePlayerTickGrid: false,
    uadePassTicks: null,
    uadePlayerFirstTick: null,
    davidWhittakerClock: null,
    libopenmptFileData: null,
    libopenmptStartBpm: null,
    hivelyMeta: null,
    furnaceSubsongs: null,
    furnaceActiveSubsong: 0,
    channelTrackTables: null,
    positionTable: null,
    channelTrackTransposes: null,
    channelSpeeds: null,
    channelGrooves: null,
    musiclineMetadata: null,
    musiclineKeyboardMode: 'mono',
    originalModuleData: null,
    songDBInfo: null,
    songSourceKey: null,
    sourceFileName: null,
    sourceThemeKey: null,
    songFormat: null,
    songSourceFormat: null,
    activeFormatId: null,
    projectDocument: false,
    sidMetadata: null,
    hivelyUndoStack: [],
    hivelyRedoStack: [],
    klysInstrumentUndoStack: [],
    klysInstrumentRedoStack: [],

    setEditorMode: (mode) => set((state) => { state.editorMode = mode; }),
    setMaxTraxData: (data) => set((state) => { state.maxTraxData = data; state.maxTraxRev = 0; state.maxTraxScore = 0; }),
    mutateMaxTraxScore: (scoreIndex, fn) => set((state) => {
      const d = state.maxTraxData;
      if (!d || !d.scores[scoreIndex]) return;
      fn(d.scores[scoreIndex]);
      state.maxTraxRev += 1;
    }),
    mutateMaxTraxSample: (sampleIndex, mutation) => set((state) => {
      const d = state.maxTraxData;
      if (!d) return;
      let tail = d.tailRaw;
      const layout = locateMaxTraxSampleInTailRaw(tail, sampleIndex);
      if (!layout) return;

      if (mutation.kind === 'field') {
        // In-place write — no size change
        const dv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
        const b = layout.headerBase;
        switch (mutation.field) {
          case 'number':    dv.setUint16(b, mutation.value); break;
          case 'tune':      dv.setInt16(b + 2, mutation.value); break;
          case 'volume':    dv.setUint16(b + 4, mutation.value); break;
          case 'octaves':   dv.setUint16(b + 6, mutation.value); break;
          case 'attackLen': dv.setUint32(b + 8, mutation.value); break;
          case 'sustainLen':dv.setUint32(b + 12, mutation.value); break;
        }
        // tailRaw already mutated in-place (DataView writes through)
      } else if (mutation.kind === 'envField') {
        const { side, pointIndex, field, value } = mutation;
        const dv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
        // attack points come first, then release
        const absIndex = side === 'attack' ? pointIndex : layout.attackCount + pointIndex;
        if (absIndex >= layout.attackCount + layout.releaseCount) return;
        const envOffset = layout.envBase + absIndex * 4 + (field === 'volume' ? 2 : 0);
        dv.setUint16(envOffset, value);
      } else if (mutation.kind === 'addEnvPoint') {
        const { side, duration, volume } = mutation;
        const ac = layout.attackCount;
        const rc = layout.releaseCount;
        // Insert at end of attack array (if side='attack') or end of release array
        const insertAt = side === 'attack'
          ? layout.envBase + ac * 4
          : layout.envBase + (ac + rc) * 4;
        const newTail = new Uint8Array(tail.length + 4);
        newTail.set(tail.slice(0, insertAt));
        const dv = new DataView(newTail.buffer);
        dv.setUint16(insertAt, duration);
        dv.setUint16(insertAt + 2, volume);
        newTail.set(tail.slice(insertAt), insertAt + 4);
        // Update attackCount or releaseCount in new buffer
        const countOffset = layout.headerBase + (side === 'attack' ? 16 : 18);
        const newCount = (side === 'attack' ? ac : rc) + 1;
        new DataView(newTail.buffer).setUint16(countOffset, newCount);
        tail = newTail;
        d.tailRaw = tail;
      } else if (mutation.kind === 'removeEnvPoint') {
        const { side, pointIndex } = mutation;
        const ac = layout.attackCount;
        const rc = layout.releaseCount;
        const absIndex = side === 'attack' ? pointIndex : ac + pointIndex;
        const maxIdx = (side === 'attack' ? ac : rc) - 1;
        if (pointIndex < 0 || pointIndex > maxIdx) return;
        const removeAt = layout.envBase + absIndex * 4;
        const newTail = new Uint8Array(tail.length - 4);
        newTail.set(tail.slice(0, removeAt));
        newTail.set(tail.slice(removeAt + 4), removeAt);
        // Update count
        const countOffset = layout.headerBase + (side === 'attack' ? 16 : 18);
        const newCount = (side === 'attack' ? ac : rc) - 1;
        new DataView(newTail.buffer).setUint16(countOffset, newCount);
        tail = newTail;
        d.tailRaw = tail;
      }

      state.maxTraxRev += 1;
    }),
    setFurnaceNative: (data) => set((state) => { state.furnaceNative = data; }),
    setFurnaceOrderEntry: (channel, position, patternIndex) => {
      let applied = false;
      set((state) => {
        if (!state.furnaceNative) return;
        const sub = state.furnaceNative.subsongs[state.furnaceNative.activeSubsong];
        if (!sub) return;
        if (channel < 0 || channel >= sub.orders.length) return;
        if (position < 0 || position >= sub.ordersLen) return;
        sub.orders[channel][position] = patternIndex;
        applied = true;
      });
      if (!applied) return;
      // The next play uploads the edited orders; a running WASM sequencer gets the
      // entry now, so the tune already playing follows the matrix edit too.
      void import('@engine/furnace-dispatch/FurnaceDispatchEngine').then(({ FurnaceDispatchEngine }) => {
        if (FurnaceDispatchEngine.hasInstance()) FurnaceDispatchEngine.getInstance().seqSetOrder(channel, position, patternIndex);
      }).catch(() => {});
    },
    applyFurnaceCellEdit: (songPositions, editorPattern, ch, row, cell) => {
      let writes: SeqCellWrite[] = [];
      const effectCols = (native: FurnaceNativeData | null) => native?.subsongs[native.activeSubsong ?? 0]?.channels[ch]?.effectCols ?? 0;
      const colsBefore = effectCols(get().furnaceNative);
      // On the immer draft: the stored native is frozen, and it is the copy Play uploads.
      set((state) => {
        if (state.furnaceNative) writes = applyEditorCellEdit(state.furnaceNative as FurnaceNativeData, songPositions, editorPattern, ch, row, cell);
      });
      if (writes.length === 0) return;
      // The sequencer holds this song from import on (and from every Play), so it gets the cell now.
      const list = writes;
      const colsAfter = effectCols(get().furnaceNative);
      void import('@engine/furnace-dispatch/FurnaceDispatchEngine').then(({ FurnaceDispatchEngine }) => {
        if (!FurnaceDispatchEngine.hasInstance()) return;
        const engine = FurnaceDispatchEngine.getInstance();
        // The edit opened an effect column (applyEditorCellEdit): the sequencer reads only the open ones.
        if (colsAfter > colsBefore) engine.seqSetEffectCols(ch, colsAfter);
        for (const w of list) engine.seqSetCell(w.ch, w.pat, w.row, w.col, w.val);
      }).catch(() => {});
    },
    setFurnaceModuleSample: (index, sample) => {
      const before = get().furnaceSamples;
      if (!before || index < 0 || index >= before.length) return;
      set((state) => {
        if (state.furnaceSamples) state.furnaceSamples[index] = sample;
      });
      // Read the list after the producer: a copy taken inside it holds draft proxies, revoked once it
      // ends, and every later sample upload to a chip then throws (a user instrument's synth init fails).
      const list = get().furnaceSamples;
      if (!list) return;
      void import('@engine/furnace-dispatch/FurnaceDispatchEngine').then(({ FurnaceDispatchEngine }) => {
        if (FurnaceDispatchEngine.hasInstance()) FurnaceDispatchEngine.getInstance().replaceModuleSamples(list);
      }).catch(() => {});
      if (sample.data instanceof Int16Array) {
        void import('@lib/import/wasm/FurnaceFileOps').then(({ setFurSampleWasm }) => setFurSampleWasm(index, sample.data as Int16Array, sample.rate, sample.loopStart, sample.loopEnd)).catch(() => {});
      }
    },
    setSnesChipFlags: (chipIndex, updates) => {
      let flagsStr: string | null = null;
      let chipIds: number[] = [];
      set((state) => {
        const native = state.furnaceNative;
        if (!native || chipIndex < 0 || chipIndex >= native.chipIds.length) return;
        if (!native.chipFlags) native.chipFlags = native.chipIds.map(() => '');
        flagsStr = writeSnesChipFlags(native.chipFlags[chipIndex], updates);
        native.chipFlags[chipIndex] = flagsStr;
        chipIds = [...native.chipIds];
      });
      if (flagsStr === null) return;
      const stored = flagsStr;
      // The flag string is what the next chip reset and the exports read. A chip that is
      // already running only reads flags on reset, so it also gets the matching commands.
      void import('@engine/furnace-dispatch/FurnaceDispatchEngine').then(({ FurnaceDispatchEngine, DivCmd }) => {
        if (!FurnaceDispatchEngine.hasInstance()) return;
        const engine = FurnaceDispatchEngine.getInstance();
        const key = chipKeysFor(chipIds)[chipIndex];
        engine.setChipFlags(stored, key);
        const send = (cmd: number, val1: number, val2 = 0, chan = 0) => engine.dispatch(cmd, chan, val1, val2, key);
        if (updates.echo !== undefined) send(DivCmd.SNES_ECHO_ENABLE, updates.echo ? 1 : 0);
        if (updates.echoDelay !== undefined) send(DivCmd.SNES_ECHO_DELAY, updates.echoDelay);
        if (updates.echoFeedback !== undefined) send(DivCmd.SNES_ECHO_FEEDBACK, updates.echoFeedback);
        if (updates.echoVolL !== undefined) send(DivCmd.SNES_ECHO_VOL_LEFT, updates.echoVolL);
        if (updates.echoVolR !== undefined) send(DivCmd.SNES_ECHO_VOL_RIGHT, updates.echoVolR);
        if (updates.dryVolL !== undefined) send(DivCmd.SNES_GLOBAL_VOL_LEFT, updates.dryVolL);
        if (updates.dryVolR !== undefined) send(DivCmd.SNES_GLOBAL_VOL_RIGHT, updates.dryVolR);
        updates.echoFilter?.forEach((tap, i) => send(DivCmd.SNES_ECHO_FIR, i, tap));
        if (updates.echoMask !== undefined) {
          for (let ch = 0; ch < 8; ch++) send(DivCmd.SNES_ECHO, (updates.echoMask >> ch) & 1, 0, ch);
        }
      }).catch(() => {});
    },
    restoreFurnaceOrderRow: (position, values) => set((state) => {
      const sub = state.furnaceNative?.subsongs[state.furnaceNative.activeSubsong];
      if (!sub) return;
      sub.orders.forEach((order, ch) => { if (values) order.splice(position, 0, values[ch] ?? 0); else order.splice(position, 1); });
      sub.ordersLen += values ? 1 : -1;
    }),
    insertFurnaceOrderRow: (position) => {
      let applied = false;
      let values: number[] = [];
      set((state) => {
        if (!state.furnaceNative) return;
        const sub = state.furnaceNative.subsongs[state.furnaceNative.activeSubsong];
        if (!sub) return;
        if (position < 0 || position >= sub.ordersLen) return;
        if (sub.ordersLen >= 256) return; // Furnace max 256 orders
        // Insert a copy of the current row after the given position
        values = sub.orders.map((order) => order[position] ?? 0);
        for (let ch = 0; ch < sub.orders.length; ch++) {
          const srcVal = sub.orders[ch][position] ?? 0;
          sub.orders[ch].splice(position + 1, 0, srcVal);
        }
        sub.ordersLen++;
        applied = true;
      });
      // The editor's song positions mirror the orders (applyEditorCellEdit maps by index): same composite pattern at the copy.
      if (applied) editSongPositionsWithFurnaceRow((t) => t.duplicatePosition(position), { position: position + 1, values, inserted: true });
    },
    deleteFurnaceOrderRow: (position) => {
      let applied = false;
      let values: number[] = [];
      set((state) => {
        if (!state.furnaceNative) return;
        const sub = state.furnaceNative.subsongs[state.furnaceNative.activeSubsong];
        if (!sub) return;
        if (position < 0 || position >= sub.ordersLen) return;
        if (sub.ordersLen <= 1) return; // Keep at least 1
        values = sub.orders.map((order) => order[position] ?? 0);
        for (let ch = 0; ch < sub.orders.length; ch++) {
          sub.orders[ch].splice(position, 1);
        }
        sub.ordersLen--;
        applied = true;
      });
      if (applied) editSongPositionsWithFurnaceRow((t) => t.removeFromOrder(position), { position, values, inserted: false });
    },
    setHivelyNative: (data) => set((state) => { state.hivelyNative = data; state.hivelyUndoStack = []; state.hivelyRedoStack = []; }),
    setHivelyPositionCell: (pos, ch, field, value) => set((state) => {
      if (!state.hivelyNative) return;
      const p = state.hivelyNative.positions[pos];
      if (!p) return;
      if (field === 'track') {
        p.track[ch] = Math.max(0, Math.min(value, state.hivelyNative.tracks.length - 1));
      } else {
        p.transpose[ch] = Math.max(-128, Math.min(127, value));
      }
    }),
    setSunTronicPositionCell: (pos, ch, field, value) => {
      let changed = false;
      set((state) => {
        const native = state.sunTronicNative;
        if (!native) return;
        const p = native.positions[pos];
        if (!p || ch < 0 || ch > 3) return;
        if (field === 'blockIndex') {
          // A voice with no block (-1: trackPtr 0, no RELOC32 slot) stays empty.
          if (p.blockIndex[ch] < 0 || native.blocks.length === 0) return;
          const bi = Math.max(0, Math.min(native.blocks.length - 1, value));
          if (bi === p.blockIndex[ch]) return;
          p.blockIndex[ch] = bi;
        } else {
          const tr = Math.max(-128, Math.min(127, value));
          if (tr === p.transpose[ch]) return;
          p.transpose[ch] = tr;
        }
        changed = true;
      });
      if (!changed) return;
      // The grid shows a transpose at once; the bytes, the running tune and a block change follow the rebuild.
      if (field === 'transpose') runSunTronicReproject(get, '[setSunTronicPositionCell]');
      void rebuildSunTronicFromPositions(get);
    },
    applySunTronicGridNote: (blockIndex, rowInBlock, voice, displayNote, position) => {
      // 1. Mutate pool block inside the immer set() so the store's frozen proxy is
      //    correctly updated. applySunNoteEdit handles all range guards (no-ops on
      //    out-of-range indices). Using get() outside set() returns a frozen draft
      //    which silently rejects direct property writes.
      set((state) => {
        if (!state.sunTronicNative) return;
        applySunNoteEdit(state.sunTronicNative, blockIndex, rowInBlock, voice, displayNote, position);
      });
      // 2. Re-project display grid so every position sharing this block reflects the update.
      runSunTronicReproject(get, '[applySunTronicGridNote]');
    },
    insertHivelyPosition: (pos) => set((state) => {
      if (!state.hivelyNative) return;
      const positions = state.hivelyNative.positions;
      const ch = state.hivelyNative.channels;
      // Clone the current position or create blank
      const src = positions[pos];
      const newPos = src
        ? { track: [...src.track], transpose: [...src.transpose] }
        : { track: Array(ch).fill(0), transpose: Array(ch).fill(0) };
      positions.splice(pos + 1, 0, newPos);
    }),
    deleteHivelyPosition: (pos) => set((state) => {
      if (!state.hivelyNative) return;
      if (state.hivelyNative.positions.length <= 1) return; // Keep at least 1
      state.hivelyNative.positions.splice(pos, 1);
    }),
    setHivelyTrackStep: (trackIndex, stepIndex, update) => set((state) => {
      if (!state.hivelyNative) return;
      const track = state.hivelyNative.tracks[trackIndex];
      if (!track) return;
      const step = track.steps[stepIndex];
      if (!step) return;
      // Capture before state (plain copy from immer draft)
      const before: HivelyNativeStep = {
        note: step.note,
        instrument: step.instrument,
        fx: step.fx,
        fxParam: step.fxParam,
        fxb: step.fxb,
        fxbParam: step.fxbParam,
      };
      // Apply update
      if (update.note !== undefined) step.note = update.note;
      if (update.instrument !== undefined) step.instrument = update.instrument;
      if (update.fx !== undefined) step.fx = update.fx;
      if (update.fxParam !== undefined) step.fxParam = update.fxParam;
      if (update.fxb !== undefined) step.fxb = update.fxb;
      if (update.fxbParam !== undefined) step.fxbParam = update.fxbParam;
      // Capture after state
      const after: HivelyNativeStep = {
        note: step.note,
        instrument: step.instrument,
        fx: step.fx,
        fxParam: step.fxParam,
        fxb: step.fxb,
        fxbParam: step.fxbParam,
      };
      // Push undo entry
      state.hivelyUndoStack.push({
        trackIndex, stepIndex, before, after,
        description: 'Edit Hively track step',
        timestamp: Date.now(),
      });
      // Cap at 100 entries
      if (state.hivelyUndoStack.length > 100) {
        state.hivelyUndoStack.shift();
      }
      // Clear redo on new edit
      state.hivelyRedoStack = [];
    }),
    undoHivelyTrackStep: () => set((state) => {
      if (!state.hivelyNative || state.hivelyUndoStack.length === 0) return;
      const entry = state.hivelyUndoStack.pop()!;
      const track = state.hivelyNative.tracks[entry.trackIndex];
      if (!track) return;
      const step = track.steps[entry.stepIndex];
      if (!step) return;
      // Restore before state
      step.note = entry.before.note;
      step.instrument = entry.before.instrument;
      step.fx = entry.before.fx;
      step.fxParam = entry.before.fxParam;
      step.fxb = entry.before.fxb;
      step.fxbParam = entry.before.fxbParam;
      // Push to redo
      state.hivelyRedoStack.push(entry);
    }),
    redoHivelyTrackStep: () => set((state) => {
      if (!state.hivelyNative || state.hivelyRedoStack.length === 0) return;
      const entry = state.hivelyRedoStack.pop()!;
      const track = state.hivelyNative.tracks[entry.trackIndex];
      if (!track) return;
      const step = track.steps[entry.stepIndex];
      if (!step) return;
      // Restore after state
      step.note = entry.after.note;
      step.instrument = entry.after.instrument;
      step.fx = entry.after.fx;
      step.fxParam = entry.after.fxParam;
      step.fxb = entry.after.fxb;
      step.fxbParam = entry.after.fxbParam;
      // Push back to undo
      state.hivelyUndoStack.push(entry);
    }),
    canUndoHively: () => get().hivelyUndoStack.length > 0,
    canRedoHively: () => get().hivelyRedoStack.length > 0,
    insertHivelyTrackRow: (trackIndex, rowIndex) => set((state) => {
      if (!state.hivelyNative) return;
      const track = state.hivelyNative.tracks[trackIndex];
      if (!track) return;
      const emptyStep: HivelyNativeStep = { note: 0, instrument: 0, fx: 0, fxParam: 0, fxb: 0, fxbParam: 0 };
      // Insert empty row at rowIndex, shift everything down, drop last row
      track.steps.splice(rowIndex, 0, emptyStep);
      track.steps.length = state.hivelyNative.trackLength;
    }),
    deleteHivelyTrackRow: (trackIndex, rowIndex) => set((state) => {
      if (!state.hivelyNative) return;
      const track = state.hivelyNative.tracks[trackIndex];
      if (!track) return;
      const emptyStep: HivelyNativeStep = { note: 0, instrument: 0, fx: 0, fxParam: 0, fxb: 0, fxbParam: 0 };
      // Remove row at rowIndex, shift everything up, add empty row at bottom
      track.steps.splice(rowIndex, 1);
      track.steps.push(emptyStep);
    }),
    setKlysSequenceEntry: (channel, position, field, value) => set((state) => {
      if (!state.klysNative) return;
      const seq = state.klysNative.sequences[channel];
      if (!seq) return;
      const entry = seq.entries.find(e => e.position === position);
      if (!entry) {
        // Create a new entry at this position if it doesn't exist
        const newEntry = { position, pattern: 0, noteOffset: 0, [field]: value };
        seq.entries.push(newEntry);
        seq.entries.sort((a, b) => a.position - b.position);
        return;
      }
      if (field === 'pattern') {
        entry.pattern = Math.max(0, Math.min(value, state.klysNative.patterns.length - 1));
      } else {
        entry.noteOffset = Math.max(-128, Math.min(127, value));
      }
    }),
    setKlysInstrument: (index, patch) => set((state) => {
      const inst = state.klysNative?.instruments[index];
      if (!inst) return;
      const before = cloneKlysInstrument(inst);
      Object.assign(inst, patch);
      const after = cloneKlysInstrument(inst);
      if (JSON.stringify(before) === JSON.stringify(after)) return;
      state.klysNative!.instrumentsFrom = 'edited';
      state.klysInstrumentUndoStack.push({ index, before, after });
      if (state.klysInstrumentUndoStack.length > 100) state.klysInstrumentUndoStack.shift();
      state.klysInstrumentRedoStack = [];
    }),
    undoKlysInstrument: () => {
      const entry = get().klysInstrumentUndoStack.at(-1);
      if (!entry || !get().klysNative?.instruments[entry.index]) return null;
      set((state) => {
        state.klysInstrumentUndoStack.pop();
        state.klysNative!.instruments[entry.index] = cloneKlysInstrument(entry.before);
        state.klysInstrumentRedoStack.push(entry);
      });
      return entry;
    },
    redoKlysInstrument: () => {
      const entry = get().klysInstrumentRedoStack.at(-1);
      if (!entry || !get().klysNative?.instruments[entry.index]) return null;
      set((state) => {
        state.klysInstrumentRedoStack.pop();
        state.klysNative!.instruments[entry.index] = cloneKlysInstrument(entry.after);
        state.klysInstrumentUndoStack.push(entry);
      });
      return entry;
    },
    setKlysPatternStep: (patternIdx, stepIdx, field, value) => set((state) => {
      const step = state.klysNative?.patterns[patternIdx]?.steps[stepIdx];
      if (!step) return;
      step[field] = value;
    }),
    insertKlysSequenceEntry: (position) => set((state) => {
      if (!state.klysNative) return;
      // Insert a new position: shift all entries at positions > position down by 1
      for (const seq of state.klysNative.sequences) {
        for (const entry of seq.entries) {
          if (entry.position > position) entry.position++;
        }
        // Clone the entry at the current position (or create blank) at position+1
        const src = seq.entries.find(e => e.position === position);
        const newEntry = src
          ? { position: position + 1, pattern: src.pattern, noteOffset: src.noteOffset }
          : { position: position + 1, pattern: 0, noteOffset: 0 };
        seq.entries.push(newEntry);
        seq.entries.sort((a, b) => a.position - b.position);
      }
      state.klysNative.songLength++;
    }),
    deleteKlysSequenceEntry: (position) => set((state) => {
      if (!state.klysNative) return;
      if (state.klysNative.songLength <= 1) return; // Keep at least 1
      for (const seq of state.klysNative.sequences) {
        // Remove entries at this position
        const idx = seq.entries.findIndex(e => e.position === position);
        if (idx >= 0) seq.entries.splice(idx, 1);
        // Shift entries after this position up by 1
        for (const entry of seq.entries) {
          if (entry.position > position) entry.position--;
        }
      }
      state.klysNative.songLength--;
    }),
    setMusicLineTrackEntry: (channel, position, patternIndex) => set((state) => {
      if (!state.channelTrackTables) return;
      if (channel < 0 || channel >= state.channelTrackTables.length) return;
      const track = state.channelTrackTables[channel];
      if (position < 0 || position >= track.length) return;
      track[position] = patternIndex;
    }),
    setMusicLineTrackTranspose: (channel, position, semitones) => set((state) => {
      const track = state.channelTrackTables?.[channel];
      if (!track || position < 0 || position >= track.length) return;
      if (track[position] & 0x8000 || !Number.isInteger(semitones) || semitones < -16 || semitones > 15) return;
      // a song made without the table gets one shaped like the track tables
      state.channelTrackTransposes ??= state.channelTrackTables!.map((t) => Array<number>(t.length).fill(0));
      const tr = state.channelTrackTransposes[channel] ??= Array<number>(track.length).fill(0);
      while (tr.length < track.length) tr.push(0);
      tr[position] = semitones;
    }),
    clearMusicLineTrackEntry: (channel, position) => set((state) => {
      if (!state.channelTrackTables) return;
      if (channel < 0 || channel >= state.channelTrackTables.length) return;
      const track = state.channelTrackTables[channel];
      if (position < 0 || position >= track.length) return;
      track[position] = 0;
      const tr = state.channelTrackTransposes?.[channel];
      if (tr && position < tr.length) tr[position] = 0;
    }),
    insertMusicLineTrackEntry: (channel, position) => set((state) => {
      if (!state.channelTrackTables) return;
      if (channel < 0 || channel >= state.channelTrackTables.length) return;
      const track = state.channelTrackTables[channel];
      if (position < 0 || position >= track.length) return;
      // Insert empty entry (0) at position, shift down, drop last
      track.splice(position, 0, 0);
      track.length = track.length - 1;
      shiftTrackTransposes(state.channelTrackTransposes?.[channel], position, true);
    }),
    deleteMusicLineTrackEntry: (channel, position) => set((state) => {
      if (!state.channelTrackTables) return;
      if (channel < 0 || channel >= state.channelTrackTables.length) return;
      const track = state.channelTrackTables[channel];
      if (position < 0 || position >= track.length) return;
      const len = track.length;
      // Remove entry at position, shift up, add empty at bottom
      track.splice(position, 1);
      track.push(0);
      // Ensure length stays the same (immer draft safety)
      track.length = len;
      shiftTrackTransposes(state.channelTrackTransposes?.[channel], position, false);
    }),
    insertMusicLineTrackEntryAllChannels: (position) => set((state) => {
      if (!state.channelTrackTables) return;
      for (const track of state.channelTrackTables) {
        if (position < 0 || position >= track.length) continue;
        track.splice(position, 0, 0);
        track.length = track.length - 1;
      }
      for (const tr of state.channelTrackTransposes ?? []) shiftTrackTransposes(tr, position, true);
    }),
    deleteMusicLineTrackEntryAllChannels: (position) => set((state) => {
      if (!state.channelTrackTables) return;
      for (const track of state.channelTrackTables) {
        if (position < 0 || position >= track.length) continue;
        const len = track.length;
        track.splice(position, 1);
        track.push(0);
        track.length = len;
      }
      for (const tr of state.channelTrackTransposes ?? []) shiftTrackTransposes(tr, position, false);
    }),
    removeUnusedMusicLineParts: () => {
      const state = get();
      const tables = state.channelTrackTables;
      if (!tables || tables.length === 0) return 0;

      // The tracker store is reached through the late-bound registry, which is
      // what the rest of this file already uses. It used to be a CommonJS call
      // here, which throws in the browser bundle, so this action always bailed
      // out before it deleted anything.
      const trackerState = getTrackerStoreRef().getState() as ReturnType<typeof _TrackerStoreType.getState>;
      const totalPatterns = trackerState.patterns.length;
      if (totalPatterns === 0) return 0;

      // 1. Collect all referenced pattern indices from track tables
      const referenced = new Set<number>();
      for (const track of tables) {
        for (const entry of track) {
          // Skip special commands (bit 15 set) and empty sentinels
          if (entry & 0x8000) continue;
          if (entry === 0xFFFF) continue;
          referenced.add(entry);
        }
      }

      // 2. Find unused pattern indices
      const unused: number[] = [];
      for (let i = 0; i < totalPatterns; i++) {
        if (!referenced.has(i)) unused.push(i);
      }
      if (unused.length === 0) return 0;

      // Don't remove ALL patterns — keep at least one
      if (unused.length >= totalPatterns) return 0;

      // 3. Build old->new index map (accounting for removals)
      const indexMap = new Map<number, number>();
      const unusedSet = new Set(unused);
      let newIdx = 0;
      for (let oldIdx = 0; oldIdx < totalPatterns; oldIdx++) {
        if (!unusedSet.has(oldIdx)) {
          indexMap.set(oldIdx, newIdx);
          newIdx++;
        }
      }

      // 4. Update track tables — remap pattern indices
      set((draft) => {
        if (!draft.channelTrackTables) return;
        for (const track of draft.channelTrackTables) {
          for (let i = 0; i < track.length; i++) {
            const entry = track[i];
            if (entry & 0x8000) continue; // special command
            if (entry === 0xFFFF) continue; // empty
            const mapped = indexMap.get(entry);
            if (mapped !== undefined) {
              track[i] = mapped;
            }
          }
        }
      });

      // 5. Remove unused patterns from tracker store (highest index first to avoid shifting)
      for (let i = unused.length - 1; i >= 0; i--) {
        trackerState.deletePattern(unused[i]);
      }

      return unused.length;
    },
    removeUnusedMusicLineWavesamples: () => applyWavesamplePlan(planUnusedWavesampleRemoval),
    mergeEqualMusicLineWavesamples: () => applyWavesamplePlan((_patterns, instruments) => planEqualWavesampleMerge(instruments, musicLineInstrumentBytes)),
    toggleMusicLineKeyboardMode: () => set((state) => {
      state.musiclineKeyboardMode = state.musiclineKeyboardMode === 'mono' ? 'poly' : 'mono';
    }),
    setMusicLineMetadataField: (field, value) => set((state) => {
      if (!state.musiclineMetadata) {
        state.musiclineMetadata = { title: '', author: '', date: '', duration: '', infoText: ['', '', '', '', ''] };
      }
      if (field === 'title') state.musiclineMetadata.title = value;
      else if (field === 'author') state.musiclineMetadata.author = value;
      else if (field === 'date') state.musiclineMetadata.date = value;
      else if (field === 'duration') state.musiclineMetadata.duration = value;
      else if (field.startsWith('info')) {
        const idx = parseInt(field.replace('info', ''), 10);
        if (idx >= 0 && idx < 5) state.musiclineMetadata.infoText[idx] = value;
      }
    }),
    setSongDBInfo: (info) => set((state) => { state.songDBInfo = info; }),
    setSidMetadata: (info) => set((state) => { state.sidMetadata = info; }),
    setSongSourceKey: (key) => set((state) => { state.songSourceKey = key; }),
    setSourceFileName: (name) => set((state) => { state.sourceFileName = name; }),
    setProjectDocument: (on) => set((state) => { state.projectDocument = on; }),
    clearSongInfo: () => set((state) => { state.sidMetadata = null; state.songDBInfo = null; state.songSourceKey = null; }),
    setOriginalModuleData: (data) => set((state) => { state.originalModuleData = data; }),

    applyEditorMode: (song) => {
      useEditorStore.getState().setLinearPeriods(song.linearPeriods ?? false);
      // Clear automation capture data from previous song
      import('../engine/automation/AutomationCapture').then(m => m.getAutomationCapture().clear());
      const newEditorMode: EditorMode = editorModeOfSong(song);
      // One store update: the format theme (subscriber below) resolves once per song, from its complete state.
      set((state) => {
        state.songFormat = song.format ?? null;
        state.songSourceFormat = song.sourceFormat ?? null;
        state.activeFormatId = lockFormatId(song) || null;
        state.projectDocument = song.projectDocument ?? false;
        state.c64SidFileData = song.c64SidFileData ?? null;
        state.c64MemPatches = (song as any).c64MemPatches ?? null;
        state.goatTrackerData = song.goatTrackerData ?? null;
        state.cheeseCutterFileData = (song as any).cheeseCutterFileData ?? null;
        state.jamCrackerFileData = song.jamCrackerFileData ?? null;
        state.futurePlayerFileData = song.futurePlayerFileData ?? null;
        state.preTrackerFileData = song.preTrackerFileData ?? null;
        state.maFileData = song.maFileData ?? null;
        state.hippelFileData = song.hippelFileData ?? null;
        state.sonixFileData = song.sonixFileData ?? null;
        state.sonixSidecarFiles = song.sonixSidecarFiles ?? null;
        state.pxtoneFileData = song.pxtoneFileData ?? null;
        state.pxtoneEvents = song.pxtoneEvents ?? null;
        state.organyaFileData = song.organyaFileData ?? null;
        state.eupFileData = song.eupFileData ?? null;
        state.eupFmBankData = song.eupFmBankData ?? null;
        state.eupPcmBankData = song.eupPcmBankData ?? null;
        state.ixsFileData = song.ixsFileData ?? null;
        state.psycleFileData = song.psycleFileData ?? null;
        state.protrekkrFileData = song.protrekkrFileData ?? null;
        state.protrekkrFieldEdits = {};
        state.sc68FileData = song.sc68FileData ?? null;
        state.zxtuneFileData = song.zxtuneFileData ?? null;
        state.pumaTrackerFileData = (song as any).pumaTrackerFileData ?? null;
        state.protracker4FileData = (song as any).protracker4FileData ?? null;
        state.steveTurnerFileData = (song as any).steveTurnerFileData ?? null;
        state.sidmon1WasmFileData = (song as any).sidmon1WasmFileData ?? null;
        state.artOfNoiseFileData = (song as any).artOfNoiseFileData ?? null;
        state.cinter4FileData = (song as any).cinter4FileData ?? null;
        state.digitalSymphonyFileData = (song as any).digitalSymphonyFileData ?? null;
        state.digiBoosterProFileData = (song as any).digiBoosterProFileData ?? null;
        state.cinter4RawData = (song as any).cinter4RawData ?? null;
        state.fmplayerFileData = (song as any).fmplayerFileData ?? null;
        state.qsfFileData = (song as any).qsfFileData ?? null;
        state.gsfFileData = (song as any).gsfFileData ?? null;
        state.startrekkerAMFileData = (song as any).startrekkerAMFileData ?? null;
        state.startrekkerAMNtData = (song as any).startrekkerAMNtData ?? null;
        state.soundMonFileData = (song as any).soundMonFileData ?? null;
        state.sonicArrangerFileData = (song as any).sonicArrangerFileData ?? null;
        state.robHubbardFileData = (song as any).robHubbardFileData ?? null;
        state.digMugFileData = (song as any).digMugFileData ?? null;
        state.davidWhittakerFileData = (song as any).davidWhittakerFileData ?? null;
        state.soundControlFileData = (song as any).soundControlFileData ?? null;
        state.deltaMusic1FileData = (song as any).deltaMusic1FileData ?? null;
        state.deltaMusic2FileData = (song as any).deltaMusic2FileData ?? null;
        state.soundFxFileData = (song as any).soundFxFileData ?? null;
        state.gmcFileData = (song as any).gmcFileData ?? null;
        state.voodooFileData = (song as any).voodooFileData ?? null;        state.bdFileData = (song as any).bdFileData ?? null;
        state.fredReplayerFileData = (song as any).fredReplayerFileData ?? null;
        state.oktalyzerFileData = (song as any).oktalyzerFileData ?? null;
        state.inStereo1FileData = (song as any).inStereo1FileData ?? null;
        state.futureComposerFileData = (song as any).futureComposerFileData ?? null;
        state.inStereo2FileData = (song as any).inStereo2FileData ?? null;
        state.quadraComposerFileData = (song as any).quadraComposerFileData ?? null;        state.sd2FileData = (song as any).sd2FileData ?? null;
        state.ayFileData = (song as any).ayFileData ?? null;
        state.piyoPiyoFileData = (song as any).piyoPiyoFileData ?? null;
        state.tfmFileData = (song as any).tfmFileData ?? null;
        state.sndhFileData = (song as any).sndhFileData ?? null;
        state.hippelStFileData = song.hippelStFileData ?? null;
        state.sndhSubtune = (song as any).sndhSubtune ?? null;
        state.gmeFileData = (song as any).gmeFileData ?? null;
        state.nsfFileData = (song as any).nsfFileData ?? null;
        state.nedFileData = (song as any).nedFileData ?? null;
        state.furnaceFileData = (song as any).furnaceFileData ?? null;
        state.gmeTrack = (song as any).gmeTrack ?? null;
        state.asapSong = (song as any).asapSong ?? null;
        // The new song's engine reports its subsongs once it has loaded.
        // A song on nuade already knows its count (asked of the player at import): the control shows before play.
        const nuadeSubs = (song as { nuadeSubsongs?: { count: number; defaultSubsong: number } }).nuadeSubsongs;
        // A game-music file knows its track count from its header: the control shows before play too.
        const gmeTracks = (song as { gmeTracks?: number }).gmeTracks;
        state.nativeSubsongs = nuadeSubs && (song as { nuadePlayerId?: string }).nuadePlayerId
          ? normalizeSubsongs('Nuade', nuadeSubs.count, (song as { nuadeSubsong?: number }).nuadeSubsong ?? nuadeSubs.defaultSubsong)
          : (song as any).gmeFileData && gmeTracks && gmeTracks > 1
            ? normalizeSubsongs('Gme', gmeTracks, (song as any).gmeTrack ?? 0)
            : null;
        state.fileSubsongs = (song as any).fileSubsongs ?? null;
        state.positionTable = (song as { positionTable?: import('@/types/tracker').PositionTable }).positionTable ?? null;
        state.s98FileData = (song as any).s98FileData ?? null;
        state.stoneTrackerFileData = (song as any).stoneTrackerFileData ?? null;
        state.amigaHybridFileData = (song as { amigaHybridFileData?: ArrayBuffer }).amigaHybridFileData ?? null;
        state.musicMakerFileData = (song as any).musicMakerFileData ?? null;
        state.stoneTrackerSampleData = (song as any).stoneTrackerSampleData ?? null;
        state.nuadeFileData = (song as any).nuadeFileData ?? null;
        state.nuadePlayerId = (song as any).nuadePlayerId ?? null;
        state.nuadeFileName = (song as any).nuadeFileName ?? null;
        state.nuadeSubsong = (song as any).nuadeSubsong ?? null;
        state.nuadeModuleFields = (song as any).nuadeModuleFields ?? null;
        state.eaglePlayerFileData = (song as any).eaglePlayerFileData ?? null;
        state.eaglePlayerId = (song as any).eaglePlayerId ?? null;
        state.eaglePlayerFileName = (song as any).eaglePlayerFileName ?? null;
        state.eaglePlayerSubsong = (song as any).eaglePlayerSubsong ?? null;
        state.eaglePlayerTickGrid = (song as any).eaglePlayerTickGrid ?? null;
        state.asapFileData = (song as any).asapFileData ?? null;
        state.mdxminiFileData = (song as any).mdxminiFileData ?? null;
        state.mdxPdxData = (song as any).mdxPdxData ?? null;
        state.pmdFileData = (song as any).pmdFileData ?? null;
        state.ronKlarenFileData = (song as any).ronKlarenFileData ?? null;
        state.actionamicsFileData = (song as any).actionamicsFileData ?? null;
        state.monotoneFileData = (song as any).monotoneFileData ?? null;
        state.kdmFileData = (song as any).kdmFileData ?? null;
        state.dtlFileData = (song as any).dtlFileData ?? null;
        state.sidWizardFileData = (song as any).sidWizardFileData ?? null;
        state.kdmBankData = (song as any).kdmBankData ?? null;
        state.pieceFileData = (song as any).pieceFileData ?? null;
        state.t0astFileData = (song as any).t0astFileData ?? null;
        state.voices8FileData = (song as any).voices8FileData ?? null;
        state.jxsFileData = (song as any).jxsFileData ?? null;
        state.beRoTrackerFileData = (song as any).beRoTrackerFileData ?? null;
        state.axsFileData = (song as any).axsFileData ?? null;
        state.buzFileData = (song as any).buzFileData ?? null;
        state.activisionProFileData = (song as any).activisionProFileData ?? null;
        state.synthesisFileData = (song as any).synthesisFileData ?? null;
        state.dssFileData = (song as any).dssFileData ?? null;
        state.xmfFileData = (song as any).xmfFileData ?? null;
        state.radFileData = (song as any).radFileData ?? null;
        state.zoundMonitorFileData = (song as any).zoundMonitorFileData ?? null;
        state.soundFactoryFileData = (song as any).soundFactoryFileData ?? null;
        state.faceTheMusicFileData = (song as any).faceTheMusicFileData ?? null;        state.symphonieFileData = (song as any).symphonieFileData ?? null;
        state.sawteethFileData = (song as any).sawteethFileData ?? null;
        state.v2mFileData = (song as any).v2mFileData ?? null;
        state.td3FileData = song.td3FileData ?? null;
        state.midiFileData = song.midiFileData ?? null;
        state.sunvoxFileData = song.sunvoxFileData ?? null;
        state.uadeEditableFileData = (song as any).uadeEditableFileData ?? null;
        state.sunTronicSongFileData = (song as any).sunTronicSongFileData ?? null;
        state.sunTronicCompanionPcm = (song as any).sunTronicCompanionPcm ?? null;
        state.sunTronicNative = song.sunTronicNative ?? null;
        state.uadeEditableFileName = (song as any).uadeEditableFileName ?? null;
        state.gridUnmatchedReason = song.gridUnmatchedReason ?? null;
        // openSong names the file only after the load: its name is taken from the load here, or the theme switched twice.
        state.sourceFileName = (song as any).sourceFileName ?? useSongLoadStore.getState().fileName ?? null;
        state.sourceThemeKey = song.themeKey ?? null;
        state.maxTraxFileData = (song as any).maxTraxFileData ?? null;
        state.maxTraxFileName = (song as any).maxTraxFileName ?? null;
        state.nativeSamplePlayback = (song as any).nativeSamplePlayback ?? false;
        state.maxTraxData = (song as any).maxTraxData ?? null;
        if ((song as any).maxTraxData) state.maxTraxRev = 0;
        state.maxTraxScore = 0;
        state.adplugFileData = (song as any).adplugFileData ?? null;
        state.adplugFileName = (song as any).adplugFileName ?? null;
        state.asapFilename = (song as any).asapFilename ?? null;
        state.adplugTicksPerRow = (song as any).adplugTicksPerRow ?? null;
        state.uadeCompanionFiles = (song as any).uadeCompanionFiles ?? null;
        state.uadePatternLayout = (song as any).uadePatternLayout ?? null;
        state.uadeVariableLayout = (song as any).uadeVariableLayout ?? null;
        state.tfmxFileData = (song as any).tfmxFileData ?? null;
        state.tfmxSmplData = (song as any).tfmxSmplData ?? null;
        state.tfmxTimingTable = (song as any).tfmxTimingTable ?? null;
        state.uadeEditableSubsongs = (song as any).uadeEditableSubsongs ?? null;
        state.uadeEditableCurrentSubsong = (song as { uadeEditableCurrentSubsong?: number }).uadeEditableCurrentSubsong ?? (song as any).uadeEditableSubsongs?.start ?? 0;
        state.uadeFirstTick = (song as any).uadeFirstTick ?? null;
        state.uadeLoopRows = (song as any).uadeLoopRows ?? null;
        state.playedPositions = song.playedPositions ?? null;
        state.playedPositionsOrder = song.playedPositions ? [...(getTrackerStoreRef().getState() as ReturnType<typeof _TrackerStoreType.getState>).patternOrder] : null;
        state.uadePlayerTickGrid = (song as any).uadePlayerTickGrid === true;
        state.uadePassTicks = (song as any).uadePassTicks ?? null;
        state.uadePlayerFirstTick = song.uadePlayerFirstTick ?? null;
        state.davidWhittakerClock = (song as any).davidWhittakerClock ?? null;
        state.libopenmptFileData = (song as any).libopenmptFileData ?? null;
        // Every mode clears the previous song's native data (a MOD after an AHX kept hivelyNative), then sets its own.
        state.editorMode = newEditorMode;
        clearNative(state);
        switch (newEditorMode) {
          case 'furnace':
            state.furnaceNative = song.furnaceNative ?? null;
            state.furnaceSamples = song.furnaceSamples ?? null;
            state.furnaceWavetables = song.furnaceWavetables ?? null;
            state.furnaceSubsongs = song.furnaceSubsongs ?? null;
            state.furnaceActiveSubsong = song.furnaceActiveSubsong ?? 0;
            break;
          case 'hively':
            state.hivelyNative = song.hivelyNative ?? null;
            state.hivelyFileData = song.hivelyFileData ?? null;
            state.hivelyMeta = song.hivelyMeta ?? null;
            break;
          case 'suntronic':
            state.sunTronicNative = song.sunTronicNative ?? null;
            state.sunTronicSongFileData = song.sunTronicSongFileData ?? null;
            state.sunTronicCompanionPcm = song.sunTronicCompanionPcm ?? null;
            break;
          case 'klystrack':
            state.klysNative = song.klysNative ?? null;
            state.klysInstrumentUndoStack = [];
            state.klysInstrumentRedoStack = [];
            state.klysFileData = song.klysFileData ?? null;
            break;
          case 'tfmx':
            state.tfmxNative = song.tfmxNative ?? null;
            state.tfmxSelectedPattern = 0;
            break;
          case 'musicline':
            state.musiclineFileData = song.musiclineFileData ?? null;
            state.channelTrackTables = song.channelTrackTables ?? null;
            state.channelTrackTransposes = song.channelTrackTransposes ?? null;
            state.channelSpeeds = song.channelSpeeds ?? null;
            state.channelGrooves = song.channelGrooves ?? null;
            state.musiclineMetadata = song.musiclineMetadata ?? null;
            break;
        }
      });
      // Ensure the tracker window is in tracker sub-view for all custom editor
      // modes — they render inside viewMode === 'tracker'. Without this, loading
      // a GoatTracker file while on 'grid' would leave the custom
      // editor invisible until the user manually switched views.
      if (newEditorMode !== 'classic') {
        const ui = useUIStore.getState();
        ui.setActiveView('tracker');
        ui.setTrackerViewMode('tracker');
      }
      // Populate SF2 store when SF2 format is detected
      if (song.sf2StoreData) {
        useSF2Store.getState().loadSF2Data(song.sf2StoreData);
        set({ sf2Subsongs: sf2SubsongsOf(useSF2Store.getState()) });
        // Grid / Piano Roll / Matrix show and edit the SF2 sequences
        void import('@/engine/sf2/sf2TrackerProjection').then((m) => m.installSF2TrackerProjection());
      }
      // Populate CheeseCutter store when CheeseCutter format is detected
      if (song.cheeseCutterStoreData) {
        useCheeseCutterStore.getState().loadData(song.cheeseCutterStoreData);
        // Grid / Piano Roll / Matrix show and edit the CheeseCutter sequences
        void import('@/engine/cheesecut/ccTrackerProjection').then((m) => m.installCCTrackerProjection());
      }
    },

    setFurnaceActiveSubsong: (index) => set((state) => { state.furnaceActiveSubsong = index; }),

    setActivisionProSubsongs: (count) => set((state) => { state.activisionProSubsongCount = count; }),
    reportNativeSubsongs: (subsongs) => set((state) => {
      state.nativeSubsongs = subsongs;
      Object.assign(state, subsongStartField(subsongs));
    }),
    setActivisionProCurrentSubsong: (index) => set((state) => { state.activisionProCurrentSubsong = index; }),

    // TFMX mutations
    setTFMXNative: (data) => set((state) => { state.tfmxNative = data; }),
    setTFMXSelectedPattern: (idx) => set((state) => { state.tfmxSelectedPattern = idx; }),
    reprojectTFMXGrid: () => reprojectTFMXFromBytes(get),
    setTFMXTrackstepVoice: (stepIdx, voiceIdx, patNum, transpose) => {
      let patched = false;
      set((state) => {
        if (!state.tfmxNative) return;
        const step = state.tfmxNative.tracksteps.find(s => s.stepIndex === stepIdx);
        if (!step || step.isEFFE || voiceIdx >= step.voices.length) return;
        const voice = step.voices[voiceIdx];
        voice.patternNum = patNum;
        voice.transpose = transpose;
        voice.isHold = false;
        voice.isStop = patNum < 0;
        // The module bytes are what play loads: patch the trackstep entry in place (pattern byte, transpose byte)
        const base = state.tfmxNative.trackstepOffset;
        if (state.tfmxFileData && base !== undefined) {
          const view = new Uint8Array(state.tfmxFileData);
          const off = base + stepIdx * 16 + voiceIdx * 2;
          if (off >= 0 && off + 1 < view.length) {
            view[off] = patNum < 0 ? 0xFF : patNum & 0xFF;
            view[off + 1] = transpose & 0xFF;
            patched = true;
          }
        }
      });
      if (patched) void reprojectTFMXFromBytes(get);
    },
    insertTFMXTrackstep: (idx) => set((state) => {
      if (!state.tfmxNative) return;
      const steps = state.tfmxNative.tracksteps;
      if (idx < 0 || idx >= steps.length) return;
      // Clone the current step
      const src = steps[idx];
      const clone: typeof src = {
        stepIndex: src.stepIndex,
        voices: src.voices.map(v => ({ ...v })),
        isEFFE: src.isEFFE,
        effeCommand: src.effeCommand,
        effeParam: src.effeParam,
        effeParam2: src.effeParam2,
      };
      steps.splice(idx + 1, 0, clone);
      // Renumber step indices
      for (let i = 0; i < steps.length; i++) steps[i].stepIndex = state.tfmxNative.firstStep + i;
      state.tfmxNative.lastStep = state.tfmxNative.firstStep + steps.length - 1;
    }),
    deleteTFMXTrackstep: (idx) => set((state) => {
      if (!state.tfmxNative) return;
      const steps = state.tfmxNative.tracksteps;
      if (idx < 0 || idx >= steps.length || steps.length <= 1) return;
      steps.splice(idx, 1);
      for (let i = 0; i < steps.length; i++) steps[i].stepIndex = state.tfmxNative.firstStep + i;
      state.tfmxNative.lastStep = state.tfmxNative.firstStep + steps.length - 1;
    }),
    setTFMXPatternCommand: (patIdx, rowIdx, field, value) => set((state) => {
      if (!state.tfmxNative) return;
      const pat = state.tfmxNative.patterns[patIdx];
      if (!pat || rowIdx < 0 || rowIdx >= pat.length) return;
      const cmd = pat[rowIdx];
      if (field === 'note') cmd.note = value;
      else if (field === 'macro') cmd.macro = value;
      else if (field === 'wait') cmd.wait = value;
      else if (field === 'detune') cmd.detune = value;
    }),

    setTFMXMacroByte: (macroIdx, stepIdx, byteIdx, value) => set((state) => {
      if (!state.tfmxNative) return;
      const macro = state.tfmxNative.macros[macroIdx];
      if (!macro) return;
      const cmd = macro.commands[stepIdx];
      if (!cmd) return;
      const v = value & 0xFF;
      if (byteIdx === 0) cmd.byte0 = v;
      else if (byteIdx === 1) cmd.byte1 = v;
      else if (byteIdx === 2) cmd.byte2 = v;
      else cmd.byte3 = v;
      cmd.raw = ((cmd.byte0 << 24) | (cmd.byte1 << 16) | (cmd.byte2 << 8) | cmd.byte3) >>> 0;
      cmd.opcode = cmd.byte0 & 0x3F;
      cmd.flags = cmd.byte0 & 0xC0;
      // Patch tfmxFileData buffer in place
      if (state.tfmxFileData) {
        const view = new Uint8Array(state.tfmxFileData);
        const off = cmd.fileOffset + byteIdx;
        if (off >= 0 && off < view.length) view[off] = v;
      }
    }),

    setTFMXMacroCommand: (macroIdx, stepIdx, b0, b1, b2, b3) => set((state) => {
      if (!state.tfmxNative) return;
      const macro = state.tfmxNative.macros[macroIdx];
      if (!macro) return;
      const cmd = macro.commands[stepIdx];
      if (!cmd) return;
      cmd.byte0 = b0 & 0xFF;
      cmd.byte1 = b1 & 0xFF;
      cmd.byte2 = b2 & 0xFF;
      cmd.byte3 = b3 & 0xFF;
      cmd.raw = ((cmd.byte0 << 24) | (cmd.byte1 << 16) | (cmd.byte2 << 8) | cmd.byte3) >>> 0;
      cmd.opcode = cmd.byte0 & 0x3F;
      cmd.flags = cmd.byte0 & 0xC0;
      if (state.tfmxFileData) {
        const view = new Uint8Array(state.tfmxFileData);
        const off = cmd.fileOffset;
        if (off >= 0 && off + 4 <= view.length) {
          view[off] = cmd.byte0;
          view[off + 1] = cmd.byte1;
          view[off + 2] = cmd.byte2;
          view[off + 3] = cmd.byte3;
        }
      }
    }),

    // ── Macro structural mutations (insert / delete / duplicate) ─────────────
    //
    // These operate within the macro's existing in-file capacity (the bytes
    // between this macro's start and the next macro's start). For insert &
    // duplicate the macro grows by 1 command — we refuse if there's no room.
    // For delete we shrink by 1 and pad the trailing slot with a NOP/Stop.
    //
    // The bytes are written directly into tfmxFileData so the existing
    // reloadModule() path picks them up; the in-memory commands[] array is
    // rebuilt from the patched bytes to keep fileOffsets correct.
    insertTFMXMacroStep: (macroIdx, stepIdx) => {
      let ok = false;
      set((state) => {
        ok = restructureTFMXMacro(state, macroIdx, stepIdx, 'insert');
      });
      return ok;
    },
    deleteTFMXMacroStep: (macroIdx, stepIdx) => {
      let ok = false;
      set((state) => {
        ok = restructureTFMXMacro(state, macroIdx, stepIdx, 'delete');
      });
      return ok;
    },
    duplicateTFMXMacroStep: (macroIdx, stepIdx) => {
      let ok = false;
      set((state) => {
        ok = restructureTFMXMacro(state, macroIdx, stepIdx, 'duplicate');
      });
      return ok;
    },

    reset: () => set((state) => {
      state.editorMode = 'classic';
      clearNative(state);
      state.c64SidFileData = null;
      state.c64MemPatches = null;
      state.goatTrackerData = null;
      state.cheeseCutterFileData = null;
      state.jamCrackerFileData = null;
      state.futurePlayerFileData = null;
      state.preTrackerFileData = null;
      state.maFileData = null;
      state.hippelFileData = null;
      state.sonixFileData = null;
      state.sonixSidecarFiles = null;
      state.pxtoneFileData = null;
      state.pxtoneEvents = null;
      state.organyaFileData = null;
      state.eupFileData = null;
      state.eupFmBankData = null;
      state.eupPcmBankData = null;
      state.ixsFileData = null;
      state.psycleFileData = null;
      state.protrekkrFileData = null;
      state.protrekkrFieldEdits = {};
      state.sc68FileData = null;
      state.zxtuneFileData = null;
      state.pumaTrackerFileData = null;
      state.protracker4FileData = null;
      state.steveTurnerFileData = null;
      state.sidmon1WasmFileData = null;
      state.artOfNoiseFileData = null;
      state.cinter4FileData = null;
      state.digitalSymphonyFileData = null;
      state.digiBoosterProFileData = null;
      state.cinter4RawData = null;
      state.fmplayerFileData = null;
      state.qsfFileData = null;
      state.gsfFileData = null;
      state.startrekkerAMFileData = null;
      state.startrekkerAMNtData = null;
      state.soundMonFileData = null;
      state.sonicArrangerFileData = null;
      state.robHubbardFileData = null;
      state.digMugFileData = null;
      state.davidWhittakerFileData = null;
      state.soundControlFileData = null;
      state.deltaMusic1FileData = null;
      state.deltaMusic2FileData = null;
      state.soundFxFileData = null;
      state.gmcFileData = null;
      state.voodooFileData = null;      state.bdFileData = null;
      state.fredReplayerFileData = null;
      state.oktalyzerFileData = null;
      state.inStereo1FileData = null;
      state.futureComposerFileData = null;
      state.inStereo2FileData = null;
      state.quadraComposerFileData = null;      state.sd2FileData = null;
      state.ayFileData = null;
      state.piyoPiyoFileData = null;
      state.tfmFileData = null;
      state.sndhFileData = null;
      state.hippelStFileData = null;
      state.sndhSubtune = null;
      state.gmeFileData = null;
      state.nsfFileData = null;
      state.nedFileData = null;
      state.furnaceFileData = null;
      state.gmeTrack = null;
      state.asapSong = null;
      state.nativeSubsongs = null;
      state.fileSubsongs = null;
      state.orderSubsongs = null;
      state.goatTrackerSubsongs = null;
      state.sf2Subsongs = null;
      state.maxTraxScore = 0;
      state.s98FileData = null;
      state.stoneTrackerFileData = null;
      state.amigaHybridFileData = null;
      state.musicMakerFileData = null;
      state.stoneTrackerSampleData = null;
      state.nuadeFileData = null;
      state.nuadePlayerId = null;
      state.nuadeFileName = null;
      state.nuadeSubsong = null;
      state.nuadeModuleFields = null;
      state.eaglePlayerFileData = null;
      state.eaglePlayerId = null;
      state.eaglePlayerFileName = null;
      state.eaglePlayerSubsong = null;
      state.eaglePlayerTickGrid = null;
      state.asapFileData = null;
      state.mdxminiFileData = null;
      state.mdxPdxData = null;
      state.pmdFileData = null;
      state.songFormat = null;
      state.songSourceFormat = null;
      state.activeFormatId = null;
      state.projectDocument = false;
      state.ronKlarenFileData = null;
      state.actionamicsFileData = null;
      state.monotoneFileData = null;
      state.kdmFileData = null;
      state.dtlFileData = null;
      state.sidWizardFileData = null;
      state.kdmBankData = null;
      state.pieceFileData = null;
      state.t0astFileData = null;
      state.voices8FileData = null;
      state.jxsFileData = null;
      state.beRoTrackerFileData = null;
      state.axsFileData = null;
      state.buzFileData = null;
      state.activisionProFileData = null;
      state.activisionProSubsongCount = 0;
      state.activisionProCurrentSubsong = 0;
      state.synthesisFileData = null;
      state.dssFileData = null;
      state.xmfFileData = null;
      state.radFileData = null;
      state.zoundMonitorFileData = null;
      state.soundFactoryFileData = null;
      state.faceTheMusicFileData = null;      state.symphonieFileData = null;
      state.sawteethFileData = null;
      state.v2mFileData = null;
      state.td3FileData = null;
      state.midiFileData = null;
      state.sunvoxFileData = null;
      state.uadeEditableFileData = null;
      state.uadeEditableFileName = null;
      state.gridUnmatchedReason = null;
      state.sunTronicSongFileData = null;
      state.sunTronicCompanionPcm = null;
      state.sunTronicNative = null;
      state.maxTraxFileData = null;
      state.maxTraxFileName = null;
      state.nativeSamplePlayback = false;
      state.maxTraxData = null;
      state.maxTraxRev = 0;
      state.adplugFileData = null;
      state.adplugFileName = null;
      state.asapFilename = null;
      state.adplugTicksPerRow = null;
      state.uadeCompanionFiles = null;
      state.uadePatternLayout = null;
      state.uadeVariableLayout = null;
      state.tfmxFileData = null;
      state.tfmxSmplData = null;
      state.tfmxTimingTable = null;
      state.tfmxNative = null;
      state.tfmxSelectedPattern = 0;
      state.uadeEditableSubsongs = null;
      state.uadeEditableCurrentSubsong = 0;
      state.uadeFirstTick = null;
      state.uadeLoopRows = null;
      state.playedPositions = null;
      state.playedPositionsOrder = null;
      state.uadePlayerTickGrid = false;
      state.uadePassTicks = null;
      state.uadePlayerFirstTick = null;
      state.davidWhittakerClock = null;
      state.libopenmptFileData = null;
      state.originalModuleData = null;
      state.songDBInfo = null;
      state.songSourceKey = null;
      state.sourceFileName = null;
      state.sourceThemeKey = null;
      state.sidMetadata = null;
    }),
  }))
);

// Late-bound access for engine modules that must not import this store
// statically. See `storeAccess` for why.
registerFormatStore(useFormatStore);

// A MusicLine track-table edit (part or transpose) reloads the playing engine with the edited module, the way a
// grid edit does. A load or reset swaps the source bytes too and is not an edit.
useFormatStore.subscribe((s, p) => {
  if (!s.musiclineFileData || s.musiclineFileData !== p.musiclineFileData) return;
  if (s.channelTrackTables === p.channelTrackTables && s.channelTrackTransposes === p.channelTrackTransposes) return;
  void import('./useTrackerStore').then((m) => m.debouncedWasmEngineReexport()).catch(() => { /* store not ready */ });
});

// The theme store resolves the per-format editor theme from the loaded format.
// The file name's FORMAT_REGISTRY key goes first: the palette sheet is keyed by it.
// `<key>.<extension>` and `<key>.<prefix>` come before it: one registry format can hold two editors (hvl: HivelyTracker and AHX).
let themeKeyOf: { name: string | null; furnace: boolean; keys: string[] } = { name: null, furnace: false, keys: [] };
useFormatStore.subscribe((s) => {
  const furnace = !!s.furnaceNative;
  if (themeKeyOf.name !== s.sourceFileName || themeKeyOf.furnace !== furnace) {
    const key = loadedFormat(s.sourceFileName, heldModuleBytes(s))?.key;
    themeKeyOf = { name: s.sourceFileName, furnace, keys: fileThemeKeys(key, s.sourceFileName, furnace) };
  }
  // The sound chip goes before the file keys of `fur` and `vgm` only: they hold many systems (cardLooks PLATFORM_FORMATS, orderThemeKeys).
  // A multi-chip song is keyed by its first chip. A VGM carries no chip list past its parser; its first
  // instrument's synth type names the chip (instruments are loaded before the editor mode and the file name).
  const vgmSynth = themeKeyOf.keys.includes('vgm') ? (getInstrumentStoreRef().getState() as { instruments?: InstrumentConfig[] }).instruments?.[0]?.synthType : undefined;
  const chipKeys = [...furChipThemeKeys(s.furnaceNative?.chipIds?.[0], s.furnaceNative?.chipFlags?.[0], s.furnaceNative?.chipIds), vgmSynth && `vgm.${vgmSynth}`];
  // The file header names the editor where one format has several (MOD tag, XM tracker name, MED id).
  // MMD0-MMD2 play through UADE, MMD3 through libopenmpt (AmigaFormatParsers), so both carriers are read.
  const headerKeys = headerThemeKeys(themeKeyOf.keys[2], s.libopenmptFileData ?? s.startrekkerAMFileData ?? s.uadeEditableFileData ?? s.s98FileData);
  // `songFormat` is the engine format (`MOD` for many Amiga parsers): a look key only for a song with no file (new song, preset).
  // A file format with no editor of its own shows the user's theme, not the ProTracker look (editorlessSongLook.test.ts).
  const engineKey = themeKeyOf.keys.length ? null : s.songFormat;
  useThemeStore.getState().setActiveFormat([s.sourceThemeKey, ...orderThemeKeys(chipKeys.filter((k): k is string => !!k), headerKeys, themeKeyOf.keys), s.activeFormatId, engineKey].filter((k): k is string => !!k));
});

/** SID Factory II song list as the shared subsong control reads it: null below two songs. */
function sf2SubsongsOf(s: { songCount: number; currentSong: number }): { count: number; current: number } | null {
  return s.songCount > 1 ? { count: s.songCount, current: s.currentSong } : null;
}

// Mirror the SF2 song list into the format store, so the FT2 subsong box (subsongSwitch.ts) follows song switches made anywhere.
useSF2Store.subscribe((s, prev) => {
  if (s.songCount === prev.songCount && s.currentSong === prev.currentSong) return;
  if (!useFormatStore.getState().sf2Subsongs && s.songCount <= 1) return;
  useFormatStore.setState({ sf2Subsongs: sf2SubsongsOf(s) });
});
