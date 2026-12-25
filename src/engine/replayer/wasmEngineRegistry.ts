/**
 * The native engine registry: which WASM engine plays a song, as data.
 *
 * Each descriptor names the song field that carries its file data; the first
 * descriptor in table order whose data a song carries plays it. Kept apart
 * from NativeEngineRouting (which starts, stops and routes the engines) so
 * the question "which engine plays this song" costs no engine import: the
 * importer asks it while parsing (playsOnDedicatedEngine), and a cold
 * NativeEngineRouting import pulls in Tone and every statically linked
 * engine (~10 s in a test worker).
 *
 * To add a new WASM engine, add one entry to WASM_ENGINES[].
 */

import type { TrackerSong } from '../TrackerReplayer';
import { FILE_DATA_FIELDS } from '../formatFileDataFields';
import { nuadeSongHasCellWrite } from '../nuade/nuadeCaps';
import { makeRowClock } from '../../lib/import/formats/stepRowClock';
import { dwRowStartTick } from '../davidwhittaker/dwGridTicks';
import { CINTER4_ROWS_PER_PATTERN } from '../../lib/import/formats/cinter4Music';
import { uadeEditableLoadArgs } from '../uade/uadeLoadArgs';

// ---------------------------------------------------------------------------
// Engine registry types
// ---------------------------------------------------------------------------

/** Minimal interface shared by all singleton WASM engines */
export interface WASMSingletonEngine {
  ready(): Promise<void>;
  loadTune?(data: ArrayBuffer | Uint8Array, ...args: any[]): Promise<void>;
  loadSong?(data: ArrayBuffer | Uint8Array): Promise<any>;
  play(): void;
  stop(): void;
  pause(): void;
  output: GainNode;
}

export interface WASMSingletonStatic {
  getInstance(): WASMSingletonEngine;
  hasInstance(): boolean;
  /**
   * A grid edit made while the engine is not running: written into the module
   * the song carries, so the next load plays it (engines with `gridCellEdits`
   * whose module the grid is a reading of).
   */
  patchModuleCell?(pattern: number, row: number, channel: number, note: number, instrument: number, effTyp?: number, eff?: number): void;
}

/** Descriptor for a singleton WASM engine in the registry */
export interface NativeEngineDescriptor {
  /** Unique key for logging */
  key: string;
  /** SynthType name used for audio routing */
  synthType: string;
  /** Whether to suppress TrackerReplayer note triggers */
  suppressNotes: boolean;
  /** Which song field holds the raw file data */
  fileDataKey: keyof TrackerSong;
  /** Load method name on the engine instance */
  loadMethod: 'loadTune' | 'loadSong';
  /** Extra args to pass after file data (e.g., stereoMode for Hively) */
  getLoadArgs?: (song: TrackerSong) => any[];
  /** Whether this engine supports true pause (vs stop on pause) */
  supportsPause: boolean;
  /** Whether this engine supports true resume via play() after pause */
  supportsResume: boolean;
  /** Whether the engine needs explicit routing (no instrument in song.instruments) */
  needsDirectRouting: boolean;
  /** Static ref for statically-imported engines (null = use dynamic import) */
  staticRef: WASMSingletonStatic | null;
  /** Dynamic import path (used when staticRef is null) — DEPRECATED, use dynamicResolver */
  dynamicImport?: string;
  /** Export name from dynamic import — DEPRECATED, use dynamicResolver */
  dynamicExportName?: string;
  /** Dynamic resolver function (preferred over dynamicImport for Vite compatibility) */
  dynamicResolver?: () => Promise<WASMSingletonStatic>;
  /**
   * The engine applies grid cell edits live: its instance has
   * setCell(pattern, row, channel, note, instrument, effTyp, eff, volume) and
   * its WASM exports the cell write. sendCellEditsToEngine routes every grid
   * edit (set, clear, bulk) of a song this engine plays there.
   */
  gridCellEdits?: true;
  /**
   * Like `gridCellEdits`, decided per song when the route is chosen: the engine's player reports a cell write
   * (nuade: nw_caps CELL_WRITE, recorded at load). False/absent: the descriptor's other routes (liveSwap) apply.
   */
  gridCellEditsWhen?: (song: TrackerSong) => boolean;
  /**
   * The engine's instance has swapModule(module, ...loadArgs): it takes the edited module while it plays and runs on from the
   * position already played (engineModuleSwap.ts). sendCellEditsToEngine hands every grid edit of a song this engine plays there.
   */
  liveSwap?: true;
  /** Optional post-start hook for engine-specific setup (e.g., Klys onSongData) */
  onStarted?: (instance: WASMSingletonEngine, song: TrackerSong) => void;
  /**
   * Start-position seam: move the loaded engine to output frame `frame` of the song, called once before play() when the
   * transport starts away from song position 0 row 0 (NativeEngineRouting resolves the frame from the grid row with the
   * row-preview search, rowStartFrame). Absent: the engine starts at the top of the song.
   */
  startAt?: (instance: WASMSingletonEngine, frame: number) => void | Promise<void>;
  /**
   * Engines without a row preview (so no rowStartFrame) name their seek target themselves: the unit startAt takes for grid
   * row (`songPos`, `row`) of this song. Absent or null: the target is the grid / row-preview frame below.
   */
  /**
   * 'grid': the frame comes from the song's grid clock (gridStartFrame), for engines whose worklet renders and
   * discards frames up to a `seekFrames` target on play (public/worklets/channel-outputs.js discardSeek).
   */
  startFrames?: 'grid';
  startTargetOf?: (song: TrackerSong, songPos: number, row: number, sampleRate: number) => number | null;
  /**
   * How the tracker pitch slider (and its Key Lock) reaches this engine natively. applyNativeEnginePitch
   * (nativeEnginePitch.ts) drives it from computeTempoPitchSplit while the engine plays, and again when it starts.
   * Absent: the slider does not reach the engine natively. A direct-routed engine then does not follow the slider at
   * all; one on the synth bus (needsDirectRouting false) gets the bus resampler's pitch only, tempo unchanged.
   * Census: thoughts/shared/research/2026-10-15_pitch-slider-engine-census.md.
   */
  tempoPitch?: EngineTempoPitchControl;
  /**
   * Play Pattern loop inside the replayer: keep playing grid song positions `range.start`..`range.end` (inclusive), null
   * clears it. NativeEngineRouting.setNativePatternLoop sends it to the playing engine and again after every load.
   * Absent: Play Pattern on this engine plays the song on (the loop guard in TrackerReplayer only seeks libopenmpt).
   */
  setPatternLoop?: (instance: WASMSingletonEngine, range: PatternLoopRange | null, song?: TrackerSong) => void;
}

/** Song positions a Play Pattern loop keeps playing, both inclusive. */
export interface PatternLoopRange { start: number; end: number }

/** An engine's native tempo/pitch controls (NativeEngineDescriptor.tempoPitch). */
export interface EngineTempoPitchControl {
  /** Varispeed: tempo and pitch move together, 1 = normal (a tape transport). */
  setRate(instance: WASMSingletonEngine, factor: number): void;
  /**
   * Tempo only, pitch untouched, 1 = the song's tempo (e.g. the replayer's samples per tick). With it Key Lock holds
   * the song's key; without it the slider stays a varispeed on this engine.
   */
  setTempoScale?(instance: WASMSingletonEngine, factor: number): void;
}

/** HivelyEngine's tempo/pitch surface, typed here so the registry stays free of engine imports. */
interface HivelyTempoPitch {
  setSliderRate(f: number): void;
  setTempoScale(f: number): void;
}

// ---------------------------------------------------------------------------
// Engine registry - add new WASM engines here
// ---------------------------------------------------------------------------

/** Registry fields of an engine on the shared worklet seek: the grid row's frame, then the `seekFrames` message. */
const GRID_FRAME_SEEK = {
  startFrames: 'grid',
  startAt: (instance: WASMSingletonEngine, frame: number): void => {
    (instance as unknown as { seekFrames(frame: number): void }).seekFrames(frame);
  },
} as const;

/**
 * TFMX start frame: the parser's timing table holds each grid row's time in 50 Hz jiffies from the decoder's own
 * speed / rate walk (tfmxSongWalk.ts, every pass of a repeated step); the grid's speed / BPM is only a scroll pace, so gridStartFrame
 * would land elsewhere. A song without the table (none parsed) gives null: the router then takes the grid clock
 * (startFrames 'grid'). Calling gridStartFrame here would pull its dj/dub imports into this leaf registry.
 */
export function tfmxStartFrame(song: TrackerSong, songPos: number, row: number, sampleRate: number): number | null {
  const pattern = song.songPositions[songPos] ?? songPos;
  // The table is in playing order: a step the song plays again starts at its first pass. A trackstep command line takes no time (no table entry): play starts on the next line that plays.
  const at = song.tfmxTimingTable?.find((e) => e.patternIndex === pattern && e.row === row)
    ?? song.tfmxTimingTable?.find((e) => e.patternIndex > pattern);
  return at ? Math.round((at.cumulativeJiffies * sampleRate) / 50) : null;
}

/** Registry field of an engine whose instance loops Play Pattern itself (instance `setPatternLoop`, worklet `setLoop`). */
const NATIVE_PATTERN_LOOP = {
  setPatternLoop: (instance: WASMSingletonEngine, range: PatternLoopRange | null): void => {
    (instance as unknown as { setPatternLoop(r: PatternLoopRange | null): void }).setPatternLoop(range);
  },
} as const;

/**
 * Registry fields of an engine whose grid is the replayer's own order position and row (one pattern per order entry):
 * the target packs both into one number (startTargetOf), startAt unpacks it for the engine's seekToRow.
 */
const POSITION_ROW_SPAN = 0x10000;
const positionRowTarget = (songPos: number, row: number): number => songPos * POSITION_ROW_SPAN + row;
const seekToPositionRow = (instance: WASMSingletonEngine, target: number): void => {
  (instance as unknown as { seekToRow(songPos: number, row: number): void }).seekToRow(
    Math.floor(target / POSITION_ROW_SPAN), target % POSITION_ROW_SPAN);
};

export const WASM_ENGINES: NativeEngineDescriptor[] = [
  {
    key: 'Hively',
    synthType: 'HivelySynth',
    suppressNotes: true,
    fileDataKey: 'hivelyFileData',
    loadMethod: 'loadTune',
    getLoadArgs: (song) => [song.hivelyMeta?.stereoMode ?? 2],
    supportsPause: true,
    supportsResume: true,
    needsDirectRouting: false,
    // Linked statically by NativeEngineRouting (STATIC_ENGINES) for its sync stop/pause/resume.
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/hively/HivelyEngine')).HivelyEngine as unknown as WASMSingletonStatic,
    // Varispeed: the worklet reads its ring at a rate (composes with the dub tape stop);
    // tempo only: hively_set_tempo_scale scales the replayer's samples per tick.
    tempoPitch: {
      setRate: (instance, f) => (instance as unknown as HivelyTempoPitch).setSliderRate(f),
      setTempoScale: (instance, f) => (instance as unknown as HivelyTempoPitch).setTempoScale(f),
    },
    // Order position and row of the replayer itself: the importer's songPositions are 0..n-1, one pattern per position.
    startTargetOf: (_song, songPos, row) => positionRowTarget(songPos, row),
    startAt: seekToPositionRow,
  },
  {
    key: 'Klystrack',
    synthType: 'KlysSynth',
    suppressNotes: true,
    fileDataKey: 'klysFileData',
    loadMethod: 'loadSong',
    supportsPause: true,
    supportsResume: true,
    needsDirectRouting: true,
    staticRef: null,
    // Play from a position (F6, Play at a clicked position): sequence step + row; KlysEngine.seekToRow makes the song row.
    startTargetOf: (_song, songPos, row) => positionRowTarget(songPos, row),
    startAt: seekToPositionRow,
    dynamicResolver: async () => (await import('@/engine/klystrack/KlysEngine')).KlysEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'JamCracker',
    ...GRID_FRAME_SEEK,
    synthType: 'JamCrackerSynth',
    suppressNotes: true,
    fileDataKey: 'jamCrackerFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    // Linked statically by NativeEngineRouting (STATIC_ENGINES) for its sync stop/pause/resume.
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/jamcracker/JamCrackerEngine')).JamCrackerEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'FuturePlayer',
    synthType: 'FuturePlayerSynth',
    suppressNotes: true,
    fileDataKey: 'futurePlayerFileData',
    loadMethod: 'loadTune',
    getLoadArgs: (song) => [song.fileSubsongs?.current ?? 0],
    liveSwap: true,
    supportsPause: true,
    supportsResume: true,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/futureplayer/FuturePlayerEngine')).FuturePlayerEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'PreTracker',
    synthType: 'PreTrackerSynth',
    suppressNotes: true,
    fileDataKey: 'preTrackerFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/pretracker/PreTrackerEngine')).PreTrackerEngine as unknown as WASMSingletonStatic,
    // Order position and row of the replayer itself (player_get_position / player_get_row); songPositions are 0..n-1.
    startTargetOf: (_song, songPos, row) => positionRowTarget(songPos, row),
    startAt: seekToPositionRow,
  },
  {
    key: 'MusicAssembler',
    liveSwap: true,
    synthType: 'MusicAssemblerSynth',
    suppressNotes: true,
    fileDataKey: 'maFileData',
    loadMethod: 'loadTune',
    getLoadArgs: (song) => [song.fileSubsongs?.current ?? 0],
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/ma/MaEngine')).MaEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'BenDaglish',
    liveSwap: true,
    synthType: 'BenDaglishSynth',
    suppressNotes: true,
    fileDataKey: 'bdFileData',
    loadMethod: 'loadTune',
    getLoadArgs: (song) => [song.fileSubsongs?.current ?? 0, song.initialSpeed],
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/bd/BdEngine')).BdEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'Hippel',
    synthType: 'HippelSynth',
    suppressNotes: true,
    fileDataKey: 'hippelFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    // Jochen Hippel's formats are decoded by libtfmxaudiodecoder, which lives
    // in the TFMX WASM (its Jochen/ tree: COSO, TFMX-ST, MCMD, SMOD/FC). The
    // old Hippel WASM was a transpile of UADE's player shell: its InitPlayer
    // jumped through UADE callbacks that do not exist outside UADE, so every
    // Hippel song played silence (prehistoric_tale.hipc, 2026-09-28). A
    // single-file module has no companion smpl file.
    dynamicResolver: async () => (await import('@/engine/tfmx/TFMXEngine')).TFMXEngine as unknown as WASMSingletonStatic,
    // smplData: none (a single-file module); the tune is the song's subsong.
    getLoadArgs: (song) => [undefined, song.fileSubsongs?.current ?? 0],
    ...GRID_FRAME_SEEK,
  },
  {
    key: 'Sonix',
    synthType: 'SonixSynth',
    suppressNotes: true,
    fileDataKey: 'sonixFileData',
    // Activate whenever sonixFileData exists. It is attached only by
    // SonixMusicDriverParser.parseSonixFile for genuine Sonix modules (SNX, and
    // FORM/SMUS carrying an SNX1 synth chunk). The SMUS path keeps song.format
    // = 'IFF SMUS' for the editable view; the WASM C port synthesizes from the
    // SNX1 chunk directly (UADE can't synth the external instruments).
    loadMethod: 'loadTune',
    // Pass external instrument files + the memfs song path to loadTune so the WASM
    // engine can load sample-based instruments (.instr/.ss) via memfs. 'sonix/song'
    // must match SonixMusicDriverParser.SONIX_MEMFS_SONG_PATH (its parent 'sonix' is
    // where sidecarFiles' Instruments/ dir lives).
    // The store's instruments go along raw: SonixEngine.loadTune/swapModule write their edits (synth .instr
    // params, Sampler .ss sample/loop) into the sidecars, so the registry stays free of parser imports.
    getLoadArgs: (song) => [song.sonixSidecarFiles ?? [], 'sonix/song', song.instruments],
    // Grid edits: the edited SMUS (IffSmusExporter via editedModuleForPlay) is swapped into the playing engine (SonixEngine.swapModule).
    liveSwap: true,
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/sonix/SonixEngine')).SonixEngine as unknown as WASMSingletonStatic,
    // Start at a position: the worklet replays ahead silently to the grid row's frame (Sonix.worklet.js 'play').
    ...GRID_FRAME_SEEK,
  },
  {
    key: 'MaxTrax',
    synthType: 'MaxTraxSynth',
    suppressNotes: true,
    fileDataKey: 'maxTraxFileData',
    // Activate whenever maxTraxFileData exists (set by MaxTraxParser).
    // The WASM replayer drives all audio; the tracker scheduler must not
    // also trigger the Sampler instruments that the parser decoded for display.
    loadMethod: 'loadTune',
    getLoadArgs: () => [0], // score 0 = first sub-song
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/maxtrax/MaxTraxEngine')).MaxTraxEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'Pxtone',
    synthType: 'PxtoneSynth',
    suppressNotes: true,
    fileDataKey: 'pxtoneFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/pxtone/PxtoneEngine')).PxtoneEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'Organya',
    synthType: 'OrganyaSynth',
    suppressNotes: true,
    fileDataKey: 'organyaFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/organya/OrganyaEngine')).OrganyaEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'Sawteeth',
    synthType: 'SawteethSynth',
    suppressNotes: true,
    fileDataKey: 'sawteethFileData',
    liveSwap: true,
    loadMethod: 'loadTune',
    // The grid's clock: the worklet turns the player's tick into the row to follow.
    getLoadArgs: (song: TrackerSong) => [{
      rowTicks: song.initialSpeed,
      rows: song.songPositions.reduce((n, p) => n + (song.patterns[p]?.length ?? 0), 0),
      restartRow: song.restartPosition * 64,
    }],
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/sawteeth/SawteethEngine')).SawteethEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'Eupmini',
    synthType: 'EupminiSynth',
    suppressNotes: true,
    fileDataKey: 'eupFileData',
    loadMethod: 'loadTune',
    liveSwap: true,
    // The FMB / PMB banks the song's header names ride as load args.
    getLoadArgs: (song: TrackerSong) => [song.eupFmBankData, song.eupPcmBankData],
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/eupmini/EupminiEngine')).EupminiEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'Ixalance',
    synthType: 'IxalanceSynth',
    suppressNotes: true,
    fileDataKey: 'ixsFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/ixalance/IxalanceEngine')).IxalanceEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'Cpsycle',
    synthType: 'CpsycleSynth',
    suppressNotes: true,
    fileDataKey: 'psycleFileData',
    gridCellEdits: true,
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/cpsycle/CpsycleEngine')).CpsycleEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'ProTrekkr',
    synthType: 'ProTrekkrSynth',
    suppressNotes: true,
    fileDataKey: 'protrekkrFileData',
    loadMethod: 'loadTune',
    startTargetOf: (_song, songPos, row) => positionRowTarget(songPos, row),
    startAt: seekToPositionRow,
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/protrekkr/ProTrekkrEngine')).ProTrekkrEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'Sc68',
    synthType: 'Sc68Synth',
    suppressNotes: true,
    fileDataKey: 'sc68FileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/sc68/Sc68Engine')).Sc68Engine as unknown as WASMSingletonStatic,
  },
  {
    key: 'Qsf',
    synthType: 'QsfSynth',
    suppressNotes: true,
    fileDataKey: 'qsfFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/qsf/QsfEngine')).QsfEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'Gsf',
    synthType: 'GsfSynth',
    suppressNotes: true,
    fileDataKey: 'gsfFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/gsf/GsfEngine')).GsfEngine as unknown as WASMSingletonStatic,
  },
  {
    // ZX Spectrum .ay (ZXAY EMUL): aylet 0.5 compiled to wasm runs the tune's
    // own Z80 code with a real AY. The grid is a view (AYParser); the engine
    // plays the whole file (ledger F15).
    key: 'Aylet',
    synthType: 'AyletSynth',
    suppressNotes: true,
    fileDataKey: 'ayFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/aylet/AyletEngine')).AyletEngine as unknown as WASMSingletonStatic,
  },
  {
    // After Aylet: a PT3 song carries both keys (ZxtuneParser); aylet plays it through the real Bulba player
    // and zxtuneFileData stays the untouched file for export.
    key: 'Zxtune',
    synthType: 'ZxtuneSynth',
    suppressNotes: true,
    fileDataKey: 'zxtuneFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/zxtune/ZxtuneEngine')).ZxtuneEngine as unknown as WASMSingletonStatic,
  },
  {
    // Studio Pixel PiyoPiyo (.pmd): a worklet port of piyopiyo-rs plays the
    // whole file; the grid is a view (PiyoPiyoParser). Sweep 2026-10-05, B5.
    key: 'PiyoPiyo',
    synthType: 'PiyoPiyoSynth',
    suppressNotes: true,
    fileDataKey: 'piyoPiyoFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/piyopiyo/PiyoPiyoEngine')).PiyoPiyoEngine as unknown as WASMSingletonStatic,
  },
  {
    // TFM Music Maker (.tfe, ZX Spectrum TurboFM): ZXTune's player drives two
    // ymfm YM2203 in tfm-wasm; the grid is a view (TFMMusicMakerParser).
    key: 'TFM',
    synthType: 'TFMSynth',
    suppressNotes: true,
    fileDataKey: 'tfmFileData',
    liveSwap: true,
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/tfm/TFMEngine')).TFMEngine as unknown as WASMSingletonStatic,
  },
  {
    // Atari ST SNDH (.snd/.sndh, raw or ICE!-packed): PSG play runs the
    // file's own 68000 code with YM2149, MFP timers and STE DMA sound in
    // psgplay-wasm; the grid is a view (SNDHParser). SC68 containers stay
    // on Sc68. The subtune rides as a load arg (0 = the file's default).
    key: 'Psgplay',
    synthType: 'PsgplaySynth',
    suppressNotes: true,
    fileDataKey: 'sndhFileData',
    loadMethod: 'loadTune',
    getLoadArgs: (song: TrackerSong) => [song.sndhSubtune ?? 0],
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/psgplay/PsgplayEngine')).PsgplayEngine as unknown as WASMSingletonStatic,
  },
  {
    // Console game music (NSF/NSFE, GBS, HES, KSS, SPC, VGM/VGZ, GYM):
    // game-music-emu runs the game's own sound program, or replays the
    // register log, on the emulated CPU and sound chips (game-music-emu-wasm).
    // Nothing to edit: GameMusicParser reads the header, the song opens in
    // the scope view. The track rides as a load arg (0-based).
    key: 'Gme',
    synthType: 'GmeSynth',
    suppressNotes: true,
    fileDataKey: 'gmeFileData',
    loadMethod: 'loadTune',
    getLoadArgs: (song: TrackerSong) => [song.gmeTrack ?? 0],
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/gme/GmeEngine')).GmeEngine as unknown as WASMSingletonStatic,
  },
  {
    // S98 register logs (PC-88 / PC-98 / X1 / FM Towns / MSX): s98-wasm
    // replays the log on one ymfm chip per device. Nothing to edit:
    // S98Parser reads the header, the song opens in the scope view.
    key: 'S98',
    synthType: 'S98Synth',
    suppressNotes: true,
    fileDataKey: 's98FileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/s98/S98Engine')).S98Engine as unknown as WASMSingletonStatic,
  },
  {
    // StoneTracker (.spm + .sps, Amiga): the authors' StonePlayer_Hard.bin
    // runs on Musashi's 68020 with a Paula + CIA-B in stonetracker-wasm; the
    // grid is a view (StoneTrackerParser). The SPS bank rides as a load arg.
    key: 'StoneTracker',
    synthType: 'StoneTrackerSynth',
    suppressNotes: true,
    fileDataKey: 'stoneTrackerFileData',
    liveSwap: true,
    loadMethod: 'loadTune',
    getLoadArgs: (song: TrackerSong) => [song.stoneTrackerSampleData],
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/stonetracker/StoneTrackerEngine')).StoneTrackerEngine as unknown as WASMSingletonStatic,
  },
  {
    // Amiga Hybrid (.hyb): our own 68k player on Musashi (amiga-hybrid-wasm); the grid is read by the same wasm.
    key: 'AmigaHybrid',
    synthType: 'AmigaHybridSynth',
    suppressNotes: true,
    fileDataKey: 'amigaHybridFileData',
    liveSwap: true,
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/amigahybrid/AmigaHybridEngine')).AmigaHybridEngine as unknown as WASMSingletonStatic,
    startTargetOf: (_song, songPos, row) => positionRowTarget(songPos, row),
    startAt: seekToPositionRow,
  },
  {
    // Any UADE eagleplayer on the shared Musashi host (eagleplayer-wasm:
    // UADE's own sound core `score` drives the format's player). Which
    // player comes from the song's eaglePlayerId (eaglePlayerFormats.ts).
    // Ahead of UADEEditable: a song carrying both plays here.
    key: 'EaglePlayer',
    synthType: 'EaglePlayerSynth',
    suppressNotes: true,
    fileDataKey: 'eaglePlayerFileData',
    loadMethod: 'loadTune',
    // The subsong rides as a load arg (0-based, the native subsong model's
    // start field), then the files the player opens beside the module.
    getLoadArgs: (song: TrackerSong) => [song.eaglePlayerId, song.eaglePlayerFileName ?? song.name, song.eaglePlayerSubsong, song.uadeCompanionFiles],
    supportsPause: true,
    supportsResume: true,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/eagleplayer/EaglePlayerEngine')).EaglePlayerEngine as unknown as WASMSingletonStatic,
    // The player reports its tick count; the grid it maps onto is this song's.
    onStarted: (instance, song) => (instance as unknown as import('@/engine/eagleplayer/EaglePlayerEngine').EaglePlayerEngine).setGrid(song),
    // Start at a position: rowStartFrame (the row preview, on the player's own ticks) finds the row's first frame; the
    // worklet's 'play' renders ahead silently to it (discardSeek).
    startAt: (instance, frame) => (instance as unknown as { seekFrames(frame: number): void }).seekFrames(frame),
  },
  {
    // Any format nuade (emoon/nuade, native C ports of the UADE players) plays: nuade-wasm forces the player named by
    // the song's nuadePlayerId (nuadeFormats.ts). After EaglePlayer and ahead of UADEEditable: a song carrying both plays
    // here. Edits reach it by swapping the edited module in (liveSwap); a grid cell is written into the player only for
    // a player whose caps report CELL_WRITE (none at the pinned upstream), decided per song.
    key: 'Nuade',
    synthType: 'NuadeSynth',
    suppressNotes: true,
    fileDataKey: 'nuadeFileData',
    loadMethod: 'loadTune',
    // The subsong rides as a load arg (0-based), then the files the player opens beside the module.
    getLoadArgs: (song: TrackerSong) => [song.nuadePlayerId, song.nuadeFileName ?? song.name, song.nuadeSubsong, song.uadeCompanionFiles],
    supportsPause: true,
    supportsResume: true,
    needsDirectRouting: true,
    liveSwap: true,
    gridCellEditsWhen: (song: TrackerSong) => nuadeSongHasCellWrite(song),
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/nuade/NuadeEngine')).NuadeEngine as unknown as WASMSingletonStatic,
    // The player reports its order and row (or tick count); the grid it maps onto is this song's.
    onStarted: (instance, song) => (instance as unknown as import('@/engine/nuade/NuadeEngine').NuadeEngine).setGrid(song as never),
    startAt: (instance, frame) => (instance as unknown as import('@/engine/nuade/NuadeEngine').NuadeEngine).seekForStart(frame),
    setPatternLoop: (instance, range, song) => (instance as unknown as import('@/engine/nuade/NuadeEngine').NuadeEngine).setPatternLoop(range, song),
    // Varispeed in the worklet (song frames resampled to the output), so the tracker scratch and the slider reach it.
    tempoPitch: {
      setRate: (instance, f) => (instance as unknown as import('@/engine/nuade/NuadeEngine').NuadeEngine).setRate(f),
    },
  },
  {
    // MusicMaker V8 (.sdata + .ip, Amiga): a worklet replayer built from the
    // author's player source (MusicMaker4/8.asm) plays the song; the grid is a
    // view (MusicMakerParser). The song travels as one FORM/MMV8 IFF.
    key: 'MusicMaker',
    ...GRID_FRAME_SEEK,
    synthType: 'MusicMakerSynth',
    suppressNotes: true,
    fileDataKey: 'musicMakerFileData',
    loadMethod: 'loadTune',
    liveSwap: true,
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/musicmaker/MusicMakerEngine')).MusicMakerEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'PumaTracker',
    ...GRID_FRAME_SEEK,
    liveSwap: true,
    synthType: 'PumaTrackerSynth',
    suppressNotes: true,
    fileDataKey: 'pumaTrackerFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/pumatracker/PumaTrackerEngine')).PumaTrackerEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'ProTracker4',
    ...GRID_FRAME_SEEK,
    liveSwap: true,
    synthType: 'ProTracker4Synth',
    suppressNotes: true,
    fileDataKey: 'protracker4FileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/protracker4/ProTracker4Engine')).ProTracker4Engine as unknown as WASMSingletonStatic,
  },
  {
    key: 'SteveTurner',
    liveSwap: true,
    synthType: 'SteveTurnerSynth',
    suppressNotes: true,
    fileDataKey: 'steveTurnerFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/steveturner/SteveTurnerEngine')).SteveTurnerEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'SidMon1Replayer',
    ...GRID_FRAME_SEEK,
    synthType: 'SidMon1Synth',
    suppressNotes: true,
    fileDataKey: 'sidmon1WasmFileData',
    gridCellEdits: true,
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/sidmon1/SidMon1ReplayerEngine')).SidMon1ReplayerEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'ArtOfNoise',
    synthType: 'ArtOfNoiseSynth',
    suppressNotes: true,
    fileDataKey: 'artOfNoiseFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/artofnoise/ArtOfNoiseEngine')).ArtOfNoiseEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'Cinter4',
    synthType: 'Cinter4Synth',
    suppressNotes: true,
    fileDataKey: 'cinter4FileData',
    loadMethod: 'loadTune',
    getLoadArgs: (song) => [song.cinter4RawData, {
      spd: song.initialSpeed || 6,
      ticksPerTrack: song.cinter4Music?.ticksPerTrack ?? 0,
      restartTick: song.cinter4Music?.restartTick ?? 0,
    }],
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/cinter4/Cinter4Engine')).Cinter4Engine as unknown as WASMSingletonStatic,
    // The grid is the folded tick stream (foldCinter4ToModPatterns): CINTER4_ROWS_PER_PATTERN rows per pattern at the
    // recovered `initialSpeed` ticks per row, one order entry per pattern. The player is linear, so seekTo(tick) is exact.
    startTargetOf: (song, songPos, row) => ((song.songPositions[songPos] ?? songPos) * CINTER4_ROWS_PER_PATTERN + row) * song.initialSpeed,
    startAt: (instance, tick) => (instance as unknown as import('@/engine/cinter4/Cinter4Engine').Cinter4Engine).seekTo(tick),
  },
  {
    key: 'Pmdmini',
    synthType: 'PmdminiSynth',
    suppressNotes: true,
    fileDataKey: 'pmdFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    liveSwap: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/pmdmini/PmdminiEngine')).PmdminiEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'Fmplayer',
    synthType: 'FmplayerSynth',
    suppressNotes: true,
    fileDataKey: 'fmplayerFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/fmplayer/FmplayerEngine')).FmplayerEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'SidMon2',
    ...GRID_FRAME_SEEK,
    liveSwap: true,
    synthType: 'SidMon2Synth',
    suppressNotes: true,
    fileDataKey: 'sd2FileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/sidmon2/Sd2Engine')).Sd2Engine as unknown as WASMSingletonStatic,
  },
  {
    key: 'Mdxmini',
    synthType: 'MdxminiSynth',
    suppressNotes: true,
    fileDataKey: 'mdxminiFileData',
    liveSwap: true,
    loadMethod: 'loadTune',
    // The PDX bank the MDX header names rides as a load arg (ADPCM tracks are silent without it).
    getLoadArgs: (song: TrackerSong) => [song.mdxPdxData],
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/mdxmini/MdxminiEngine')).MdxminiEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'MusicLine',
    ...GRID_FRAME_SEEK,
    synthType: 'MusicLineSynth',
    suppressNotes: true,
    fileDataKey: 'musiclineFileData',
    loadMethod: 'loadSong',
    supportsPause: true,
    supportsResume: true,
    needsDirectRouting: true,
    // Linked statically by NativeEngineRouting (STATIC_ENGINES) for its sync stop/pause/resume.
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/musicline/MusicLineEngine')).MusicLineEngine as unknown as WASMSingletonStatic,
    ...NATIVE_PATTERN_LOOP,
  },
  {
    key: 'TFMXModule',
    liveSwap: true,
    synthType: 'TFMXModuleSynth',
    suppressNotes: true,
    fileDataKey: 'tfmxFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/tfmx/TFMXEngine')).TFMXEngine as unknown as WASMSingletonStatic,
    getLoadArgs: (song: TrackerSong) => [song.tfmxSmplData, song.tfmxNative?.activeSubsong ?? 0],
    ...GRID_FRAME_SEEK,
    startTargetOf: tfmxStartFrame,
  },
  {
    key: 'Asap',
    synthType: 'AsapSynth',
    suppressNotes: true,
    fileDataKey: 'asapFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/asap/AsapEngine')).AsapEngine as unknown as WASMSingletonStatic,
    getLoadArgs: (song: TrackerSong) => [song.asapFilename || 'tune.sap', song.asapSong ?? -1],
  },
  {
    key: 'SoundControlReplayer',
    liveSwap: true,
    synthType: 'SoundControlWasmSynth',
    suppressNotes: true,
    fileDataKey: 'soundControlFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/soundcontrol/SoundControlEngine')).SoundControlEngine as unknown as WASMSingletonStatic,
    ...GRID_FRAME_SEEK,
  },
  {
    key: 'DeltaMusic1Replayer',
    synthType: 'DeltaMusic1WasmSynth',
    suppressNotes: true,
    fileDataKey: 'deltaMusic1FileData',
    gridCellEdits: true,
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/deltamusic1/DeltaMusic1Engine')).DeltaMusic1Engine as unknown as WASMSingletonStatic,
    ...GRID_FRAME_SEEK,
  },
  {
    key: 'SoundFxReplayer',
    synthType: 'SoundFxWasmSynth',
    suppressNotes: true,
    fileDataKey: 'soundFxFileData',
    loadMethod: 'loadTune',
    liveSwap: true,
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/soundfx/SoundFxEngine')).SoundFxEngine as unknown as WASMSingletonStatic,
    ...GRID_FRAME_SEEK,
  },
  {
    key: 'GmcReplayer',
    synthType: 'GmcWasmSynth',
    suppressNotes: true,
    fileDataKey: 'gmcFileData',
    loadMethod: 'loadTune',
    liveSwap: true,
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/gmc/GmcEngine')).GmcEngine as unknown as WASMSingletonStatic,
    ...GRID_FRAME_SEEK,
  },
  {
    key: 'DeltaMusic2Replayer',
    synthType: 'DeltaMusic2WasmSynth',
    suppressNotes: true,
    fileDataKey: 'deltaMusic2FileData',
    gridCellEdits: true,
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/deltamusic2/DeltaMusic2Engine')).DeltaMusic2Engine as unknown as WASMSingletonStatic,
    ...GRID_FRAME_SEEK,
  },
  // RobHubbard, CoreDesign, StartrekkerAM — no NostalgicPlayer C# source,
  {
    key: 'RonKlarenReplayer',
    synthType: 'RonKlarenWasmSynth',
    suppressNotes: true,
    fileDataKey: 'ronKlarenFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/ronklaren/RonKlarenEngine')).RonKlarenEngine as unknown as WASMSingletonStatic,
    // The replayer reports its song tick count; the grid it maps onto is this song's.
    onStarted: (instance, song) => (instance as unknown as import('@/engine/ronklaren/RonKlarenEngine').RonKlarenEngine).setGrid(song),
    ...GRID_FRAME_SEEK,
  },
  {
    key: 'ActionamicsReplayer',
    synthType: 'ActionamicsWasmSynth',
    suppressNotes: true,
    fileDataKey: 'actionamicsFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/actionamics/ActionamicsEngine')).ActionamicsEngine as unknown as WASMSingletonStatic,
    ...GRID_FRAME_SEEK,
  },
  {
    key: 'MonotoneReplayer',
    synthType: 'MonotoneWasmSynth',
    suppressNotes: true,
    fileDataKey: 'monotoneFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/monotone/MonotoneEngine')).MonotoneEngine as unknown as WASMSingletonStatic,
    // Start at a position: the worklet's 'play' replays ahead silently to the grid row's frame (discardSeek).
    ...GRID_FRAME_SEEK,
  },
  {
    key: 'JxsReplayer',
    synthType: 'JxsWasmSynth',
    suppressNotes: true,
    fileDataKey: 'jxsFileData',
    loadMethod: 'loadTune',
    getLoadArgs: (song) => [song.fileSubsongs?.current ?? 0],
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/jxs/JxsEngine')).JxsEngine as unknown as WASMSingletonStatic,
    // Start at a position: the grid is the replayer's own bar (position) and step (row); jxs_seek plays on to it.
    startTargetOf: (_song, songPos, row) => positionRowTarget(songPos, row),
    startAt: seekToPositionRow,
  },
  {
    key: 'KdmReplayer',
    synthType: 'KdmWasmSynth',
    suppressNotes: true,
    fileDataKey: 'kdmFileData',
    loadMethod: 'loadTune',
    // The companion waves.kwv goes in with the song (the worklet stores it before opening).
    getLoadArgs: (song) => [song.kdmBankData],
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/kdm/KdmEngine')).KdmEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'BuzReplayer',
    synthType: 'BuzWasmSynth',
    suppressNotes: true,
    fileDataKey: 'buzFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/buz/BuzEngine')).BuzEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'PieceReplayer',
    synthType: 'PieceWasmSynth',
    suppressNotes: true,
    fileDataKey: 'pieceFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/piece/PieceEngine')).PieceEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'AxsReplayer',
    synthType: 'AxsWasmSynth',
    suppressNotes: true,
    fileDataKey: 'axsFileData',
    gridCellEdits: true,
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/axs/AxsEngine')).AxsEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'T0astReplayer',
    synthType: 'T0astWasmSynth',
    suppressNotes: true,
    fileDataKey: 't0astFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/t0ast/T0astEngine')).T0astEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'Voices8Replayer',
    synthType: 'Voices8WasmSynth',
    suppressNotes: true,
    fileDataKey: 'voices8FileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/voices8/Voices8Engine')).Voices8Engine as unknown as WASMSingletonStatic,
    // Start at a position: the worklet's 'play' replays ahead silently to the grid row's frame (discardSeek).
    ...GRID_FRAME_SEEK,
  },
  {
    key: 'BeRoTrackerReplayer',
    synthType: 'BeRoTrackerWasmSynth',
    suppressNotes: true,
    fileDataKey: 'beRoTrackerFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/berotracker/BeRoTrackerEngine')).BeRoTrackerEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'ActivisionProReplayer',
    synthType: 'ActivisionProWasmSynth',
    suppressNotes: true,
    fileDataKey: 'activisionProFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/activisionpro/ActivisionProEngine')).ActivisionProEngine as unknown as WASMSingletonStatic,
    ...GRID_FRAME_SEEK,
  },
  {
    key: 'SynthesisReplayer',
    synthType: 'SynthesisWasmSynth',
    suppressNotes: true,
    fileDataKey: 'synthesisFileData',
    gridCellEdits: true,
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/synthesis/SynthesisEngine')).SynthesisEngine as unknown as WASMSingletonStatic,
    ...GRID_FRAME_SEEK,
  },
  {
    key: 'DssReplayer',
    synthType: 'DssWasmSynth',
    suppressNotes: true,
    fileDataKey: 'dssFileData',
    gridCellEdits: true,
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/dss/DssEngine')).DssEngine as unknown as WASMSingletonStatic,
    ...GRID_FRAME_SEEK,
  },
  {
    key: 'SoundFactory2Replayer',
    synthType: 'SoundFactory2WasmSynth',
    suppressNotes: true,
    fileDataKey: 'soundFactoryFileData',
    loadMethod: 'loadTune',
    liveSwap: true,
    getLoadArgs: (song) => [song.initialSpeed, song.songPositions.reduce((n, p) => n + (song.patterns[p]?.length ?? 0), 0), song.uadeLoopRows ?? 0, song.fileSubsongs?.current ?? 0],
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/soundfactory/SoundFactory2Engine')).SoundFactory2Engine as unknown as WASMSingletonStatic,
    // The grid is one fixed clock (soundFactoryGrid.ts): `initialSpeed` 50 Hz ticks per row, 64 rows per pattern, one
    // order entry per pattern. The replayer's sequencer runs silently to that tick (C sf_seek_tick), exact by construction.
    startTargetOf: (song, songPos, row) => ((song.songPositions[songPos] ?? songPos) * 64 + row) * song.initialSpeed,
    startAt: (instance, tick) => (instance as unknown as import('@/engine/soundfactory/SoundFactory2Engine').SoundFactory2Engine).seekTick(tick),
  },
  {
    key: 'FaceTheMusicReplayer',
    synthType: 'FaceTheMusicWasmSynth',
    suppressNotes: true,
    fileDataKey: 'faceTheMusicFileData',
    gridCellEdits: true,
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/facethemusic/FaceTheMusicEngine')).FaceTheMusicEngine as unknown as WASMSingletonStatic,
    ...GRID_FRAME_SEEK,
  },
  {
    key: 'FredReplayer2',
    synthType: 'FredReplayerWasmSynth2',
    suppressNotes: true,
    fileDataKey: 'fredReplayerFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/fred-replayer/FredReplayerEngine')).FredReplayerEngine as unknown as WASMSingletonStatic,
    ...GRID_FRAME_SEEK,
  },
  {
    key: 'OktalyzerReplayer',
    synthType: 'OktalyzerWasmSynth',
    suppressNotes: true,
    fileDataKey: 'oktalyzerFileData',
    gridCellEdits: true,
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/oktalyzer/OktalyzerEngine')).OktalyzerEngine as unknown as WASMSingletonStatic,
    ...GRID_FRAME_SEEK,
  },
  {
    key: 'InStereo1Replayer',
    synthType: 'InStereo1WasmSynth',
    suppressNotes: true,
    fileDataKey: 'inStereo1FileData',
    liveSwap: true,
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/instereo1/InStereo1Engine')).InStereo1Engine as unknown as WASMSingletonStatic,
    ...GRID_FRAME_SEEK,
  },
  {
    key: 'FutureComposerReplayer',
    synthType: 'FutureComposerWasmSynth',
    suppressNotes: true,
    fileDataKey: 'futureComposerFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/futurecomposer/FutureComposerEngine')).FutureComposerEngine as unknown as WASMSingletonStatic,
    ...GRID_FRAME_SEEK,
    ...NATIVE_PATTERN_LOOP,
  },
  {
    key: 'InStereo2Replayer',
    synthType: 'InStereo2WasmSynth',
    suppressNotes: true,
    fileDataKey: 'inStereo2FileData',
    gridCellEdits: true,
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/instereo2/InStereo2Engine')).InStereo2Engine as unknown as WASMSingletonStatic,
    ...GRID_FRAME_SEEK,
  },
  {
    key: 'QuadraComposerReplayer',
    synthType: 'QuadraComposerWasmSynth',
    suppressNotes: true,
    fileDataKey: 'quadraComposerFileData',
    gridCellEdits: true,
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/quadracomposer/QuadraComposerEngine')).QuadraComposerEngine as unknown as WASMSingletonStatic,
    ...GRID_FRAME_SEEK,
  },
  // UADE-only. Fall through to UADE.
  {
    key: 'SoundMonReplayer',
    synthType: 'SoundMonWasmSynth',
    suppressNotes: true,
    fileDataKey: 'soundMonFileData',
    gridCellEdits: true,
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/soundmon/SoundMonEngine')).SoundMonEngine as unknown as WASMSingletonStatic,
    ...GRID_FRAME_SEEK,
  },
  {
    key: 'DigMugReplayer',
    synthType: 'DigMugWasmSynth',
    suppressNotes: true,
    fileDataKey: 'digMugFileData',
    gridCellEdits: true,
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/digmug/DigMugEngine')).DigMugEngine as unknown as WASMSingletonStatic,
    ...GRID_FRAME_SEEK,
  },
  {
    key: 'DavidWhittakerReplayer',
    liveSwap: true,
    synthType: 'DavidWhittakerWasmSynth',
    suppressNotes: true,
    fileDataKey: 'davidWhittakerFileData',
    loadMethod: 'loadTune',
    getLoadArgs: (song) => [song.fileSubsongs?.current ?? 0, song.davidWhittakerClock],
    // Play / Play Pattern away from the top: the tick of the grid row on the song's row clock, seeked before play().
    startTargetOf: (song, songPos, row) => song.davidWhittakerClock?.speedChanges.length
      ? dwRowStartTick(makeRowClock(song.davidWhittakerClock.speedChanges), songPos, row)
      : null,
    startAt: (instance, tick) => { (instance as unknown as import('@/engine/davidwhittaker/DavidWhittakerEngine').DavidWhittakerEngine).seekToTick(tick); },
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/davidwhittaker/DavidWhittakerEngine')).DavidWhittakerEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'SonicArranger',
    synthType: 'SonicArrangerWasmSynth',
    suppressNotes: true,
    fileDataKey: 'sonicArrangerFileData',
    gridCellEdits: true,
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/sonic-arranger/SonicArrangerEngine')).SonicArrangerEngine as unknown as WASMSingletonStatic,
    ...GRID_FRAME_SEEK,
  },
  {
    key: 'SunTronicSong',
    // MUST precede UADEEditable: the dispatch loop keeps only the FIRST
    // descriptor that activates (skips later ones once one engine started).
    // sunTronicSongFileData is attached ONLY when the user picks
    // the 'native' engine pref, so ordering it first makes native win over the
    // generic UADE-editable fallback for exactly those songs. Default pref leaves
    // the key unset → this descriptor is inert → UADEEditable still handles the song.
    synthType: 'SunTronicSongSynth',
    suppressNotes: true,
    fileDataKey: 'sunTronicSongFileData',
    loadMethod: 'loadTune',
    getLoadArgs: (song) => [song.sunTronicCompanionPcm ?? [], song.fileSubsongs?.current ?? 0],
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/suntronic/SunTronicSongEngine')).SunTronicSongEngine as unknown as WASMSingletonStatic,
    ...GRID_FRAME_SEEK,
  },
  {
    // Jochen Hippel Atari ST (.hst, .sog TFMX-ST/MMME, .soc COSO-ST): the Wanted Team
    // ST player transpiled to C (hippelst-wasm) leaves the YM2149 registers each 50 Hz
    // tick, Furnace's YM2149 core makes the sound. The playback image the grid is a
    // reading of (HstSongEdit.image) is the module; the subsong is the one the grid shows
    // (the format store's uadeEditableCurrentSubsong, read at load, as UADE's loadTune does).
    key: 'HippelSt',
    synthType: 'HippelStSongSynth',
    suppressNotes: true,
    fileDataKey: 'hippelStFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/hippelst/HippelStEngine')).HippelStEngine as unknown as WASMSingletonStatic,
  },
  {
    key: 'UADEEditable',
    synthType: 'UADEEditableSynth',
    suppressNotes: true,
    fileDataKey: 'uadeEditableFileData',
    loadMethod: 'loadTune',
    // The module name, subsong and companions UADE loads with, from the song (a song without a name falls back to the format store inside loadTune).
    getLoadArgs: (song: TrackerSong) => (song.uadeEditableFileName ? uadeEditableLoadArgs(song) : []),
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/uade/UADEEngine')).UADEEngine as unknown as WASMSingletonStatic,
    startAt: (instance, frame) => (instance as unknown as import('@/engine/uade/UADEEngine').UADEEngine).seek(frame),
    // Varispeed in the worklet (song frames resampled to the output), so the tracker scratch and the slider reach it.
    tempoPitch: {
      setRate: (instance, f) => (instance as unknown as import('@/engine/uade/UADEEngine').UADEEngine).setRate(f),
    },
    onStarted: (_instance, song) => {
      // After UADE loads, read pattern data from chip RAM for formats with a decoder
      const layout = song.uadePatternLayout;
      if (!layout) return;
      // Async: read patterns from chip RAM after UADE finishes unpacking
      setTimeout(async () => {
        try {
          const { UADEEngine } = await import('@/engine/uade/UADEEngine');
          if (!UADEEngine.hasInstance()) return;
          const { UADEChipEditor } = await import('@/engine/uade/UADEChipEditor');
          const editor = new UADEChipEditor(UADEEngine.getInstance());
          // A restored song's edits go into chip RAM first, so the read-back below keeps them.
          const { replayRestoredEdits } = await import('./liveCellEdits');
          await replayRestoredEdits(song);
          const { populatePatternsFromChipRAM } = await import('@/engine/uade/UADEChipRAMPatternReader');
          await populatePatternsFromChipRAM(editor, editor.layoutInRam(layout), song.instruments?.length ?? 0);
        } catch (err) {
          console.warn('[NativeEngineRouting] Chip RAM pattern read failed:', err);
        }
      }, 500);
    },
  },
  {
    key: 'V2M',
    synthType: 'V2MSynth',
    suppressNotes: true,
    fileDataKey: 'v2mFileData',
    loadMethod: 'loadTune',
    supportsPause: false,
    supportsResume: false,
    needsDirectRouting: true,
    staticRef: null,
    dynamicResolver: async () => (await import('@/engine/v2m/V2MEngine')).V2MEngine as unknown as WASMSingletonStatic,
  },
];

export function shouldActivate(desc: NativeEngineDescriptor, song: TrackerSong): boolean {
  // The data decides: an engine plays the song that carries its file data.
  // A song.format gate used to sit here; parsers label their songs for the
  // grid (PumaTracker says 'MOD' for Amiga separation and editing), so the
  // PumaTracker and Psycle engines never started (owner, 2026-10-05: our own
  // WASM engines play whenever they can).
  // libopenmpt plays a song that carries its bytes (TrackerReplayer starts it on its own); UADE
  // starting too was a second engine, or "UADE could not play" for a PC module (DigiTrakker .mdl).
  if (desc.fileDataKey === 'uadeEditableFileData' && song.libopenmptFileData) return false;
  return !!song[desc.fileDataKey];
}

/**
 * Whether `song` plays on an engine of its own rather than on UADE: the
 * descriptor `startNativeEngines` would start for it is not the one fed
 * `uadeEditableFileData`. The importer asks this before it hands a song to
 * UADE, so "has a dedicated engine" is this registry, not a copy of it.
 */
export function playsOnDedicatedEngine(song: Partial<TrackerSong>): boolean {
  const desc = WASM_ENGINES.find((d) => shouldActivate(d, song as TrackerSong));
  return !!desc && desc.fileDataKey !== 'uadeEditableFileData';
}

/**
 * The loaded song as the engine registry sees it, from what the stores hold:
 * the format store takes every engine's file data at apply time (the
 * replayer's song lags a load). For "which engine plays the loaded song".
 */
export function songFromStores(
  format: Record<string, unknown> & { songFormat?: string | null; originalModuleData?: { format?: string } | null },
  instruments: ReadonlyArray<{ synthType?: string }>,
): TrackerSong {
  const songLike: Record<string, unknown> = { format: format.songFormat ?? format.originalModuleData?.format ?? 'MOD', instruments };
  for (const field of FILE_DATA_FIELDS) if (format[field]) songLike[field] = format[field];
  return songLike as unknown as TrackerSong;
}

/**
 * A grid tagged 'UADE' is UADE's opaque player only when no engine of the
 * song's own plays it. A UADE-scanned grid on a song that carries its own
 * engine's data (an eagleplayer format whose grid UADE's scan drew, or a
 * project saved with such a grid) took the opaque-UADE branch of playback,
 * which never starts the song's engine: dynamite dux.core and primemover
 * 07.hot played silence, 2026-10-06.
 */
export function playsAsOpaqueUADE(
  sourceFormat: string | undefined,
  format: Parameters<typeof songFromStores>[0],
  instruments: Parameters<typeof songFromStores>[1],
): boolean {
  return sourceFormat === 'UADE' && !playsOnDedicatedEngine(songFromStores(format, instruments));
}
