/**
 * UADEEngine.ts - Singleton WASM engine wrapper for UADE (Universal Amiga Dead-player Engine)
 *
 * Manages the AudioWorklet node for playback of 130+ exotic Amiga music formats
 * (JochenHippel, TFMX, Future Composer, FRED, SidMon, Hippel-7V, etc.).
 *
 * The UADE WASM module emulates the full Amiga 68000 CPU + Paula chip, running
 * real eagleplayer binaries embedded in the WASM. The fork()/socketpair() IPC
 * is replaced with in-memory ring buffers in shim_ipc.c.
 *
 * Follows the HivelyEngine pattern: static WASM/JS caching, per-context worklet loading.
 */

import { uadeFormatLabel } from './uadeFormatLabel';
import { uadePlayerHint } from '@/lib/import/uadePlayerHint';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import type { IsolationCapableEngine } from '@engine/tone/ChannelRoutedEffects';
import { registerIsolationEngineResolver } from '@engine/tone/ChannelRoutedEffects';
import type { PlaybackCoordinator } from '@engine/PlaybackCoordinator';
import type { TrackerSong } from '@engine/TrackerReplayer';
import { GridFollow, songTickGrid } from '@engine/replayer/tickGridFollow';
import { clipTransferables, type RowClip } from '@engine/rowPreview/rowClip';
import type { RowTarget } from '@engine/rowPreview/rowTarget';
import type { RowClipPlayer } from '@engine/rowPreview/rowClipPlayer';
import { uadeEditableLoadArgs, uadeMask, uadeRowClock, uadeRowFrames, type UadeLoadArgs } from './uadeLoadArgs';
import { tickGridPosition, playerTickGridPosition, type TickGrid } from '@/lib/tracker/tickGridPosition';
import { playedRowsOf } from '@/lib/tracker/orderWalk';
import { useOscilloscopeStore } from '@stores/useOscilloscopeStore';
import { ChannelMeterFeed } from '../tone/channelMeterFeed';
import {
  WASMSingletonBase,
  createWASMAssetsCache,
  type WASMAssetsCache,
  type WASMLoaderConfig,
} from '@engine/wasm/WASMSingletonBase';

const meterFeed = new ChannelMeterFeed();

import { uadeTransform } from './uadeGlue';
import { UadeScanClient } from './UadeScanClient';
import type { UadeScanResult } from './uadeWorkletHost';
import { getScanParams } from './uadeScanLists';
export { uadeTransform };

export interface UADEScanRow {
  period: number;
  volume: number;
  samplePtr: number;
}

/** Enhanced scan row — includes detected effects and sample metadata */
export interface UADEEnhancedScanRow extends UADEScanRow {
  sampleStart: number;  // Current playback pointer
  sampleLen: number;    // Sample length in words
  effTyp: number;       // Detected effect type (XM format: 0=arpeggio, 1=portaUp, etc.)
  eff: number;          // Detected effect parameter
}

/** Extracted PCM sample from Amiga chip RAM */
export interface UADEExtractedSample {
  pcm: Uint8Array;      // 8-bit signed Amiga PCM
  length: number;       // Bytes
  loopStart: number;    // Bytes (0 = no loop)
  loopLength: number;   // Bytes
  typicalPeriod: number; // Most common playback period (for sample rate calculation)
}

/** Enhanced scan data from the worklet */
export interface UADEEnhancedScanData {
  samples: Record<number, UADEExtractedSample>; // samplePtr → extracted sample
  tempoChanges: Array<{ row: number; bpm: number; speed: number }>;
  bpm: number;          // Detected BPM
  speed: number;        // Detected speed (CIA ticks per row)
  firstTick: number;    // CIA tick of the first row (offset for position calculation)
  loopRows?: number;    // Rows of the loop the scan stopped on (0: it stopped for another reason)
  warnings?: string[];  // Degradation notices (e.g. VBlank fallback, no PCM extracted)
}

/** Paula register write log entry — captured during enhanced scan */
export interface PaulaLogEntry {
  channel:    number;  // 0-3
  reg:        number;  // PAULA_REG_* (0=LCH,1=LCL,2=LEN,3=PER,4=VOL,5=DAT)
  value:      number;  // Value written to Paula register
  sourceAddr: number;  // Chip RAM address that sourced the value
  tick:       number;  // CIA-A tick count at write time
}

export interface UADEChannelTickState {
  period:    number;  // AUDx PER (current Amiga period)
  volume:    number;  // AUDx VOL (0-64)
  lc:        number;  // AUDx LC — chip RAM address of current sample
  len:       number;  // AUDx LEN — sample length in words
  dmaEn:     number;  // 1 if DMA active on this channel
  triggered: number;  // 1 if DMA restarted this tick (new note started)
}

export interface UADETickSnapshot {
  tick:     number;               // CIA-A Timer A tick count
  channels: UADEChannelTickState[]; // [ch0, ch1, ch2, ch3]
}

/** Memory watchpoint hit */
export interface WatchpointHit {
  addr:    number;
  value:   number;
  tick:    number;
  isWrite: boolean;
  wpSlot:  number;
}

/** One sample a compiled player's Paula DMA plays (UADEEngine.scanPaulaSamples). */
export interface UADEPaulaSample {
  voice: number;
  /** Period and channel volume (0-64) of the first note that started it. */
  period: number;
  volume: number;
  /**
   * The channel volume over the first 160 ms of that note, one value per 10 ms render chunk. A player with a
   * per-tick envelope (Jeroen Tel's ADSR) writes AUDxVOL every tick: the note's level is this trajectory and
   * `volume` is only the step it started on.
   */
  volumes: number[];
  /** Times the song started it, and the 10 ms render chunk of the first start. */
  count: number;
  firstChunk: number;
  attackPtr: number;
  /** Words. */
  attackLen: number;
  /** The pointer / length (words) written after the note start; null = never rewritten (the attack loops itself). */
  loopPtr: number | null;
  loopLen: number;
  /** The attack bytes, followed by the loop bytes when the loop lies outside the attack. */
  pcm: Uint8Array;
  /** Byte offsets into pcm; loopLength 0 = plays once. */
  loopStart: number;
  loopLength: number;
}

export interface UADEMetadata {
  player: string;       // Detected eagleplayer name (e.g. "JochenHippel")
  formatName: string;   // Human-readable format (e.g. "Jochen Hippel")
  minSubsong: number;
  maxSubsong: number;
  subsongCount: number;
  /** The subsong playback starts on: the requested one, or the first audible one when none was requested (0 = the module's default). */
  startSubsong?: number;
  scanData?: UADEScanRow[][];            // Pre-scanned pattern data: rows of 4 channels
  enhancedScan?: UADEEnhancedScanData;   // Enhanced scan data with samples + effects
  shortScanTicks?: UADETickSnapshot[];   // Tick snapshots from short scan (compiled replayers)
  scanStats?: UADEScanStats;             // How much the scan rendered and what ended it
}

/** The worklet's (or the scan worker's) `loaded` message as the metadata `load()` resolves with. */
export function uadeMetaFromLoaded(data: Record<string, any>): UADEMetadata { // eslint-disable-line @typescript-eslint/no-explicit-any
  const meta: UADEMetadata = {
    player: data.player ?? 'Unknown',
    formatName: uadeFormatLabel(data.formatName, data.player),
    minSubsong: data.minSubsong ?? 1,
    maxSubsong: data.maxSubsong ?? 1,
    subsongCount: data.subsongCount ?? 1,
    startSubsong: data.startSubsong ?? 0,
    scanData: data.scanData,
  };
  if (data.enhancedScan) {
    meta.enhancedScan = { ...data.enhancedScan, warnings: data.enhancedScan.warnings ?? [] };
  }
  // Tick snapshots from a short scan (captured before the WASM reinit)
  if (data.shortScanTicks) meta.shortScanTicks = data.shortScanTicks;
  if (data.scanStats) meta.scanStats = data.scanStats;
  return meta;
}

/** What the grid scan did, reported by the worklet (ledger F7). */
export interface UADEScanStats {
  mode: 'basic' | 'enhanced';
  rows: number;
  renderedSec: number;
  wallMs: number;
  wallLimitMs: number;
  stoppedBy: 'end' | 'rows' | 'seconds' | 'deadline' | 'loop';
}

export interface UADEPositionUpdate {
  subsong: number;
  position: number;
  tickCount?: number;
  /** Player interrupts run (CIA-A Timer B), the clock of a parser-decoded grid; see TrackerSong.uadePlayerTickGrid. */
  playerTickCount?: number;
  totalFrames?: number;
  audioTime?: number;
}

export interface UADEChannelData {
  period: number;
  volume: number;
  dma: boolean;
  triggered: boolean;  // New note detected (period changed)
  samplePtr: number;   // Paula lc register — identifies which sample/instrument
}

type PositionCallback = (update: UADEPositionUpdate) => void;
type ChannelCallback = (channels: UADEChannelData[], totalFrames: number) => void;

/** A song's partner files by the name UADE opens them under (two-file formats: smp.*, .ins, .set). */
export type UADECompanions = ReadonlyMap<string, ArrayBuffer>;

export class UADEEngine extends WASMSingletonBase implements IsolationCapableEngine, RowClipPlayer {
  /** The last scan's statistics, for get_format_state (ledger F7). */
  lastScanStats: UADEScanStats | null = null;
  private static readonly MAX_ISOLATION_SLOTS = 4;
  /** Per-channel dub-send outputs. UADE has 4 Paula channels — the worklet
   * exposes 32 dub slots for consistency with the other isolation engines
   * (LibOpenMPT uses all 32 for XM; unused indices are simply idle no-ops). */
  private static readonly MAX_DUB_CHANNELS = 32;
  private _isolationSlotMasks: (number | null)[] = new Array(4).fill(null);
  private static instance: UADEEngine | null = null;
  private static previewInstance: UADEEngine | null = null;
  private static deckInstance: UADEEngine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  private _rejectInit: ((err: Error) => void) | null = null;
  private _initProgress = 0;
  private _initPhase = '';
  private _onInitProgress: ((progress: number, phase: string) => void) | null = null;

  /** Subscribe to init progress updates (0-100). Returns unsubscribe function. */
  onInitProgress(cb: (progress: number, phase: string) => void): () => void {
    this._onInitProgress = cb;
    return () => { this._onInitProgress = null; };
  }

  /** Current init progress (0-100) */
  get initProgress(): number { return this._initProgress; }
  get initPhase(): string { return this._initPhase; }
  private _loadPromise: Promise<UADEMetadata> | null = null;
  private _resolveLoad: ((meta: UADEMetadata) => void) | null = null;
  private _rejectLoad: ((err: Error) => void) | null = null;
  private _renderPromise: Promise<ArrayBuffer> | null = null;
  private _resolveRender: ((buffer: ArrayBuffer) => void) | null = null;
  private _rejectRender: ((err: Error) => void) | null = null;
  private _subsongScanPromise: Promise<{ subsong: number; scanResult: UADEEnhancedScanData & { rows: unknown[][] } }> | null = null;
  private _resolveSubsongScan: ((result: { subsong: number; scanResult: UADEEnhancedScanData & { rows: unknown[][] } }) => void) | null = null;
  private _rejectSubsongScan: ((err: Error) => void) | null = null;
  // Queued isolated channel renders: Map<channelIndex, {resolve, reject}>
  private _isolateChannelPending: Map<number, { resolve: (result: { channelIndex: number; pcm: ArrayBuffer; sampleRate: number; framesWritten: number }) => void; reject: (err: Error) => void }> = new Map();
  // Pending Paula sample scans: Map<requestId, {resolve, reject}>
  private _paulaSamplesPending = new Map<number, { resolve: (samples: UADEPaulaSample[]) => void; reject: (err: Error) => void }>();
  private _paulaSamplesNextId = 0;
  private _positionCallbacks: Set<PositionCallback> = new Set();
  private _channelCallbacks: Set<ChannelCallback> = new Set();
  private _songEndCallbacks: Set<() => void> = new Set();
  // Pending readString requests: Map<requestId, {resolve, reject}>
  private _readStringPending: Map<number, { resolve: (s: string) => void; reject: (e: Error) => void }> = new Map();
  private _readStringNextId = 0;
  // Pending scanMemory requests: Map<requestId, {resolve, reject}>
  private _scanMemoryPending: Map<number, { resolve: (addr: number) => void; reject: (e: Error) => void }> = new Map();
  private _scanMemoryNextId = 0;
  // Pending readMemory requests: Map<requestId, {resolve, reject}>
  private _readMemoryPending = new Map<number, { resolve: (v: Uint8Array) => void; reject: (e: Error) => void }>();
  private _readMemoryNextId = 0;
  // Pending writeMemory requests: Map<requestId, {resolve, reject}>
  private _writeMemoryPending = new Map<number, { resolve: () => void; reject: (e: Error) => void }>();
  private _writeMemoryNextId = 0;
  // Pending getPaulaLog requests: Map<requestId, {resolve, reject}>
  private _paulaLogPending = new Map<number, { resolve: (v: PaulaLogEntry[]) => void; reject: (e: Error) => void }>();
  private _paulaLogNextId = 0;
  // Pending getTickSnapshots requests: Map<requestId, {resolve, reject}>
  private _tickSnapPending = new Map<number, { resolve: (v: UADETickSnapshot[]) => void; reject: (e: Error) => void }>();
  private _tickSnapNextId = 0;
  // Pending getWatchpointHits requests: Map<requestId, {resolve, reject}>
  private _wpHitsPending = new Map<number, { resolve: (v: WatchpointHit[]) => void; reject: (e: Error) => void }>();
  private _wpHitsNextId = 0;

  /** The scan runs in a worker with its own UADE instance, never on the audio thread. */
  readonly scanClient = new UadeScanClient();
  /** Tick snapshots were switched on by the caller: the scan, in the worker, switches them on too. */
  private _tickSnapshotsOn = false;

  // Live tick capture: accumulated snapshots from playback for incremental pattern reconstruction
  private _liveTickSnapshots: UADETickSnapshot[] = [];
  private _liveTickCallbacks: Set<(snapshots: UADETickSnapshot[]) => void> = new Set();

  /** True when UADE WASM hit a fatal error (protocol cascade, OOM abort).
   *  getInstance() checks this and recreates the engine. */
  private _poisoned = false;

  private constructor() {
    super();
    // Override base init promise with one that carries a reject handle.
    this._initPromise = new Promise<void>((resolve, reject) => {
      this._resolveInit = resolve;
      this._rejectInit = reject;
    });
    this.initialize(UADEEngine.cache);
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'uade',
      workletFile: 'UADE.worklet.js',
      wasmFile: 'UADE.wasm',
      jsFile: 'UADE.js',
      transformJS: uadeTransform,
      // The worklet is hand-maintained JS that HMR never touches; without
      // this a reload can keep serving the old one from the memory cache,
      // as the other WASM engines already guard against.
      workletCacheBust: true,
    };
  }

  static getInstance(): UADEEngine {
    const currentCtx = getDevilboxAudioContext();
    if (!UADEEngine.instance || UADEEngine.instance._disposed ||
        UADEEngine.instance._poisoned ||
        UADEEngine.instance.audioContext !== currentCtx) {
      if (UADEEngine.instance && !UADEEngine.instance._disposed) {
        if (UADEEngine.instance._poisoned) {
          console.warn('[UADEEngine] Recreating poisoned UADE instance (protocol cascade recovery)');
        }
        UADEEngine.instance.dispose();
      }
      UADEEngine.instance = new UADEEngine();
    }
    return UADEEngine.instance;
  }

  /**
   * The engine a PREVIEW plays on (file browser, Modland, DJ browser). A second
   * instance with its own worklet and /uade filesystem: a preview loaded into
   * the editor's engine replaced the editor song's module and companions
   * (the call owns the companion set), and silenced it.
   */
  static getPreviewInstance(): UADEEngine {
    const currentCtx = getDevilboxAudioContext();
    const p = UADEEngine.previewInstance;
    if (!p || p._disposed || p._poisoned || p.audioContext !== currentCtx) {
      if (p && !p._disposed) p.dispose();
      UADEEngine.previewInstance = new UADEEngine();
    }
    return UADEEngine.previewInstance!;
  }

  /**
   * The engine a DJ DECK LOAD scans and parses on (plan 2026-10-07, U2.6a). Its
   * own worklet and /uade filesystem, separate from the editor's engine (a deck
   * load replaced the editor song's module and companions) and from the
   * preview engine (a deck load replaced the module a browser preview was
   * playing).
   */
  static getDeckInstance(): UADEEngine {
    const currentCtx = getDevilboxAudioContext();
    const d = UADEEngine.deckInstance;
    if (!d || d._disposed || d._poisoned || d.audioContext !== currentCtx) {
      if (d && !d._disposed) d.dispose();
      UADEEngine.deckInstance = new UADEEngine();
    }
    return UADEEngine.deckInstance!;
  }

  /** Check if a live singleton instance exists (without creating one). */
  static hasInstance(): boolean {
    return !!UADEEngine.instance && !UADEEngine.instance._disposed;
  }

  protected createNode(): void {
    const ctx = this.audioContext;

    // 37 stereo outputs: [0]=main mix, [1..4]=isolation slots for per-channel
    // effects, [5..36]=per-channel dub sends. See ChannelRoutedEffects.ts.
    const TOTAL_OUTPUTS = 1 + UADEEngine.MAX_ISOLATION_SLOTS + UADEEngine.MAX_DUB_CHANNELS;
    this.workletNode = new AudioWorkletNode(ctx, 'uade-processor', {
      outputChannelCount: new Array(TOTAL_OUTPUTS).fill(2),
      numberOfOutputs: TOTAL_OUTPUTS,
    });

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          console.log('[UADEEngine] WASM ready');
          if (this._resolveInit) {
            this._resolveInit();
            this._resolveInit = null;
            this._rejectInit = null;
          }
          break;

        case 'initProgress':
          this._initProgress = data.progress ?? 0;
          this._initPhase = data.phase ?? '';
          if (this._onInitProgress) this._onInitProgress(data.progress, data.phase);
          break;

        case 'loaded':
          if (this._resolveLoad) {
            const meta = uadeMetaFromLoaded(data);
            if (meta.scanStats) this.lastScanStats = meta.scanStats;
            this._resolveLoad(meta);
            this._resolveLoad = null;
            this._rejectLoad = null;
          }
          break;

        case 'error':
          console.error('[UADEEngine]', data.message);
          // Detect protocol cascade corruption — mark engine as poisoned
          // so getInstance() recreates it on next access.
          if (data.message?.includes('protocol error') ||
              data.message?.includes('Aborted') ||
              data.message?.includes('abort()') ||
              data.message?.includes('module check failed')) {
            this._poisoned = true;
          }
          // Reject init promise if still pending (WASM init failed)
          if (this._rejectInit) {
            this._rejectInit(new Error(data.message));
            this._resolveInit = null;
            this._rejectInit = null;
          }
          if (this._rejectLoad) {
            this._rejectLoad(new Error(data.message));
            this._resolveLoad = null;
            this._rejectLoad = null;
          }
          break;

        case 'position':
          for (const cb of this._positionCallbacks) {
            cb({
              subsong: data.subsong ?? 0,
              position: data.position ?? 0,
              tickCount: data.tickCount,
              playerTickCount: data.playerTickCount,
              totalFrames: data.totalFrames,
              audioTime: data.audioTime,
            });
          }
          break;

        case 'channels':
          for (const cb of this._channelCallbacks) {
            cb(data.channels, data.totalFrames);
          }
          break;

        case 'chLevels': {
          // Levels are read after the block that starts at audioTime; held until
          // that block is heard (the output latency later), not fed on arrival.
          meterFeed.reportFromWorklet(data, this.audioContext);
          break;
        }

        case 'oscData':
          useOscilloscopeStore.getState().updateChannelData(data.channels, data.frame, data.sampleRate);
          break;

        case 'songEnd':
          for (const cb of this._songEndCallbacks) {
            cb();
          }
          break;

        case 'renderComplete':
          if (this._resolveRender) {
            this._resolveRender(data.audioBuffer);
            this._resolveRender = null;
            this._rejectRender = null;
          }
          break;

        case 'renderError':
          if (this._rejectRender) {
            this._rejectRender(new Error(data.message));
            this._resolveRender = null;
            this._rejectRender = null;
          }
          break;

        case 'subsongScanned':
          if (this._resolveSubsongScan) {
            this._resolveSubsongScan({ subsong: data.subsong, scanResult: data.scanResult });
            this._resolveSubsongScan = null;
            this._rejectSubsongScan = null;
          }
          break;

        case 'subsongScanError':
          if (this._rejectSubsongScan) {
            this._rejectSubsongScan(new Error(data.message));
            this._resolveSubsongScan = null;
            this._rejectSubsongScan = null;
          }
          break;

        case 'instrumentIsolated': {
          const pending = this._isolateChannelPending.get(data.channelIndex);
          if (pending) {
            pending.resolve({ channelIndex: data.channelIndex, pcm: data.pcm, sampleRate: data.sampleRate, framesWritten: data.framesWritten });
            this._isolateChannelPending.delete(data.channelIndex);
          }
          break;
        }

        case 'paulaSamples': {
          const pending = this._paulaSamplesPending.get(data.requestId);
          if (pending) {
            this._paulaSamplesPending.delete(data.requestId);
            pending.resolve((data.samples as Array<Omit<UADEPaulaSample, 'pcm'> & { pcm: ArrayBuffer }>).map((x) => ({ ...x, pcm: new Uint8Array(x.pcm) })));
          }
          break;
        }

        case 'paulaSamplesError': {
          const pending = this._paulaSamplesPending.get(data.requestId);
          if (pending) {
            this._paulaSamplesPending.delete(data.requestId);
            pending.reject(new Error(data.message));
          }
          break;
        }

        case 'instrumentIsolatedError': {
          const pending = this._isolateChannelPending.get(data.channelIndex);
          if (pending) {
            pending.reject(new Error(data.message));
            this._isolateChannelPending.delete(data.channelIndex);
          }
          break;
        }

        case 'readStringResult': {
          const pending = this._readStringPending.get(data.requestId);
          if (pending) {
            pending.resolve(data.value ?? '');
            this._readStringPending.delete(data.requestId);
          }
          break;
        }

        case 'readStringError': {
          const pending = this._readStringPending.get(data.requestId);
          if (pending) {
            pending.reject(new Error(data.message));
            this._readStringPending.delete(data.requestId);
          }
          break;
        }

        case 'scanMemoryResult': {
          const pending = this._scanMemoryPending.get(data.requestId);
          if (pending) {
            pending.resolve(data.addr ?? -1);
            this._scanMemoryPending.delete(data.requestId);
          }
          break;
        }

        case 'scanMemoryError': {
          const pending = this._scanMemoryPending.get(data.requestId);
          if (pending) {
            pending.reject(new Error(data.message));
            this._scanMemoryPending.delete(data.requestId);
          }
          break;
        }

        case 'readMemoryResult': {
          const { requestId, data: buf } = data;
          this._readMemoryPending.get(requestId)?.resolve(new Uint8Array(buf));
          this._readMemoryPending.delete(requestId);
          break;
        }
        case 'readMemoryError': {
          const { requestId, error } = data;
          this._readMemoryPending.get(requestId)?.reject(new Error(error));
          this._readMemoryPending.delete(requestId);
          break;
        }
        case 'writeMemoryResult': {
          const { requestId } = data;
          this._writeMemoryPending.get(requestId)?.resolve();
          this._writeMemoryPending.delete(requestId);
          break;
        }
        case 'writeMemoryError': {
          const { requestId, error } = data;
          this._writeMemoryPending.get(requestId)?.reject(new Error(error));
          this._writeMemoryPending.delete(requestId);
          break;
        }
        case 'paulaLogResult': {
          const { requestId, entries } = data;
          this._paulaLogPending.get(requestId)?.resolve(entries as PaulaLogEntry[]);
          this._paulaLogPending.delete(requestId);
          break;
        }
        case 'paulaLogError': {
          const { requestId, error } = data;
          this._paulaLogPending.get(requestId)?.reject(new Error(error));
          this._paulaLogPending.delete(requestId);
          break;
        }
        case 'tickSnapshotsResult': {
          const { requestId, snapshots } = data;
          this._tickSnapPending.get(requestId)?.resolve(snapshots as UADETickSnapshot[]);
          this._tickSnapPending.delete(requestId);
          break;
        }
        case 'tickSnapshotsError': {
          const { requestId, error } = data;
          this._tickSnapPending.get(requestId)?.reject(new Error(error as string));
          this._tickSnapPending.delete(requestId);
          break;
        }
        case 'watchpointHitsResult': {
          const { requestId, hits } = data;
          this._wpHitsPending.get(requestId)?.resolve(hits as WatchpointHit[]);
          this._wpHitsPending.delete(requestId);
          break;
        }
        case 'watchpointHitsError': {
          const { requestId, error } = data;
          this._wpHitsPending.get(requestId)?.reject(new Error(error));
          this._wpHitsPending.delete(requestId);
          break;
        }
        case 'liveTickBatch': {
          const snapshots = data.snapshots as UADETickSnapshot[];
          if (snapshots.length > 0) {
            this._liveTickSnapshots.push(...snapshots);
            for (const cb of this._liveTickCallbacks) {
              cb(this._liveTickSnapshots);
            }
          }
          break;
        }
      }
    };

    // The bytes are CLONED, never transferred. Transferring detaches the
    // cache's only copy, and the loader will not refetch for a context it has
    // already loaded — so the SECOND worklet (a poison recovery, a dispose and
    // reload, a context switch) received `wasmBinary: null`, Emscripten fell
    // back to XHR, and an AudioWorklet has no XMLHttpRequest:
    //
    //   Aborted(ReferenceError: XMLHttpRequest is not defined)
    //     at instantiateArrayBuffer ... at createWasm
    //
    // UADE then worked exactly once per page load and every later UADE song
    // played silent — worse from the jukebox, which loads song after song in
    // one session, than from the tracker, where a reload hid it (2026-09-24).
    // Every other WASMSingletonBase engine already passes the reference and
    // lets structured clone do the copy; UADE was the only one transferring.
    this.workletNode.port.postMessage(
      { type: 'init', sampleRate: ctx.sampleRate, wasmBinary: UADEEngine.cache.wasmBinary, jsCode: UADEEngine.cache.jsCode },
    );

    this.workletNode.connect(this.output);

    // Handle worklet processor crash — prevents browser tab from dying
    this.workletNode.onprocessorerror = (event) => {
      console.error('[UADEEngine] AudioWorklet processor crashed:', event);
      // Disconnect to prevent further errors
      try { this.workletNode?.disconnect(); } catch { /* */ }
      try { this.output.gain.setValueAtTime(0, 0); } catch { /* */ }
    };
  }


  /**
   * Preemptive reinit — call before loading a new song to avoid delay during playback.
   * Only reinits if the engine has rendered audio (played a song). Returns a promise
   * that resolves when reinit is complete, with progress reported via onInitProgress.
   */
  async reinitIfNeeded(): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) return;
    // Create a new init promise that resolves when the worklet sends 'ready'
    return new Promise<void>((resolve) => {
      const port = this.workletNode!.port;
      // Settled exactly once, and the listener goes with it: when no reinit was
      // needed the worklet never sends 'ready', and the listener used to stay on
      // the port for the life of the page, one per song prepared.
      const settle = () => {
        port.removeEventListener('message', handler);
        clearTimeout(timer);
        resolve();
      };
      const handler = (event: MessageEvent) => {
        if (event.data.type === 'ready') settle();
        if (event.data.type === 'initProgress' && this._onInitProgress) {
          this._onInitProgress(event.data.progress, event.data.phase);
        }
      };
      // If no reinit needed, worklet won't send 'ready' - resolve after short timeout
      const timer = setTimeout(settle, 100);
      port.addEventListener('message', handler);
      port.postMessage({ type: 'reinit' });
    });
  }

  /**
   * Load an exotic Amiga music file.
   * @param data - Raw file bytes
   * @param filenameHint - Original filename (used by UADE for format detection)
   * @param companions - The song's partner files (smp.*, .ins, Instruments/...), keyed by the
   *   name UADE opens them under. The call owns them: this set REPLACES the previous load's
   *   (none given = none), so nothing is written out of band and no earlier song's file stays.
   */
  async load(data: ArrayBuffer, filenameHint: string, skipScan = false, subsong = 0, scanTimeoutSec?: number, looping?: boolean, pinSubsong = false, companions?: UADECompanions, signal?: AbortSignal): Promise<UADEMetadata> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('UADEEngine not initialized');
    meterFeed.clearHeld();

    // Clone buffer before transferring (caller may need it later for subsong switching)
    // Ensure we have a real ArrayBuffer — Uint8Array.slice() returns a Uint8Array,
    // which is not transferable. ArrayBuffer.slice() returns an ArrayBuffer.
    const raw: ArrayBuffer = data instanceof ArrayBuffer ? data : (data as Uint8Array).buffer as ArrayBuffer;
    const toBuffer = (b: ArrayBuffer | Uint8Array): ArrayBuffer => (b instanceof ArrayBuffer ? b : (b as Uint8Array).buffer as ArrayBuffer).slice(0);
    const companionList = () => [...(companions ?? [])].map(([filename, buf]) => ({ filename, buffer: toBuffer(buf) }));
    const hint = uadePlayerHint(filenameHint);

    // The scan (a full offline render, seconds for a long song) runs in the scan
    // worker; the audio thread only loads the song for playback, scan skipped.
    let scanned: UadeScanResult | null = null;
    if (!skipScan) {
      scanned = await this.scanClient.scan({
        buffer: toBuffer(raw), filenameHint: hint, subsong, scanTimeoutSec,
        companions: companionList(), tickSnapshots: this._tickSnapshotsOn,
      }, this.audioContext?.sampleRate ?? 44100, signal);
    }

    this._loadPromise = new Promise<UADEMetadata>((resolve, reject) => {
      this._resolveLoad = resolve;
      this._rejectLoad = reject;
    });
    const transferBuf = toBuffer(raw);
    const loadCompanions = companionList();
    this.workletNode.port.postMessage(
      scanned
        // The subsong the scan settled on (the first audible one when none was asked for) is the one to play: pinned, so the worklet does not probe again.
        ? { type: 'load', buffer: transferBuf, filenameHint: hint, skipScan: true, subsong: Number(scanned.startSubsong ?? subsong), scanTimeoutSec, pinSubsong: true, companions: loadCompanions }
        : { type: 'load', buffer: transferBuf, filenameHint: hint, skipScan, subsong, scanTimeoutSec, pinSubsong, companions: loadCompanions },
      [transferBuf, ...loadCompanions.map((c) => c.buffer)]
    );

    let meta = await this._loadPromise;
    if (scanned) {
      meta = uadeMetaFromLoaded(scanned);
      if (meta.scanStats) this.lastScanStats = meta.scanStats;
    }

    // Looping is otherwise decided by whether a scan happened to run — the
    // scan sets it to 0 so it can terminate, `skipScan` sets it to 1. A caller
    // that skips a scan it never needed says what it wants instead. After a
    // worker scan the worklet's own load skipped it, so the state a scan would
    // have left is set here, from the same table.
    const loops = looping ?? (scanned ? getScanParams(filenameHint).loops : undefined);
    if (loops !== undefined) {
      this.workletNode.port.postMessage({ type: 'setLooping', value: loops });
    }
    return meta;
  }

  /**
   * Load a module for PLAYBACK — the one entry every play path uses.
   *
   * NO SCAN. The scan is a full offline render of the whole song at emulation
   * speed, after which the worklet must reload the module because the scan
   * consumed its state — measured at 3661 ms on `maniacs-of-noise/unreal
   * flying.mon`, paid on the keypress. Every play path discards the metadata
   * it returns, so those milliseconds bought rows nobody reads. The import
   * path (UADEParser) is what scans, and it keeps the result.
   *
   * Pattern display does not depend on it either: the deferred capture
   * reconstructs patterns from LIVE tick snapshots taken during playback.
   *
   * Looping is passed explicitly because it was otherwise decided by whether a
   * scan happened to run — see `getScanParams().loops`. Skipping a scan must
   * not silently start looping a song that used to end.
   *
   * Call THIS, never `load()`, from anything that is about to play. Four sites
   * had grown their own copy of this incantation and two of them still ran the
   * scan (2026-09-24).
   */
  async loadForPlayback(data: ArrayBuffer, filenameHint: string, subsong = 0, pinSubsong = false, companions?: UADECompanions): Promise<void> {
    await this.load(data, filenameHint, true, subsong, undefined, getScanParams(filenameHint).loops, pinSubsong, companions);
  }

  /**
   * loadTune(buffer) — WASM engine registry compatible wrapper for load().
   * Reads the filename hint and current subsong from the format store.
   */
  async loadTune(buffer: ArrayBuffer, ...args: Partial<UadeLoadArgs>): Promise<void> {
    // The registry hands the song's own load arguments (uadeEditableLoadArgs); a caller with none gets what the format store holds.
    let load = args[0] === undefined ? undefined : args as UadeLoadArgs;
    if (!load) {
      const { useFormatStore } = await import('@/stores/useFormatStore');
      load = uadeEditableLoadArgs(useFormatStore.getState() as unknown as Parameters<typeof uadeEditableLoadArgs>[0]);
    }
    const [fileName, subsong, pin, companions] = load;
    await this.loadForPlayback(buffer, fileName, subsong, pin, companions);
  }

  /**
   * Cancel an in-progress load/scan.
   * The WASM scan continues in the worklet (it's synchronous and can't be stopped),
   * but the result will be discarded when it arrives — the returned promise is rejected
   * immediately so the caller can clean up.
   */
  cancelLoad(): void {
    this.scanClient.cancel();
    if (this._rejectLoad) {
      const cancelled = new Error('Scan cancelled');
      cancelled.name = 'AbortError';
      this._rejectLoad(cancelled);
    }
    this._resolveLoad = null;
    this._rejectLoad = null;
    this._loadPromise = null;
  }

  /** Start-at-position: the next play() fast-forwards the emulation silently to output frame `frame` of the song. */
  seek(frame: number): void {
    this.workletNode?.port.postMessage({ type: 'seek', frame });
  }

  play(): void {
    // Restore gain (muted by stop())
    try { this.output.gain.setValueAtTime(1, 0); } catch { /* best effort */ }
    this.workletNode?.port.postMessage({ type: 'play' });
    // Enable per-channel oscilloscope capture (4 Paula channels)
    useOscilloscopeStore.getState().setChipInfo(4, 0, ['Paula 0', 'Paula 1', 'Paula 2', 'Paula 3']);
    this.workletNode?.port.postMessage({ type: 'enableOsc' });
    // Re-hydrate the per-channel dub sends so a new tune picks them up
    // without the user having to toggle the knobs. Matches LibOpenMPT's
    // `_rebuildIsolationAfterPlay` hook.
    void import('../tone/ChannelRoutedEffects').then(({ getChannelRoutedEffectsManager }) => {
      try { void getChannelRoutedEffectsManager()?.rebuildDubConnections(); } catch { /* ok */ }
    });
  }

  stop(): void {
    meterFeed.clearHeld();
    this.workletNode?.port.postMessage({ type: 'stop' });
    this.workletNode?.port.postMessage({ type: 'disableOsc' });
    useOscilloscopeStore.getState().clear();
    // Immediately mute the output GainNode to prevent audio leaking while
    // the async stop message is processed by the worklet thread.
    // The gain is restored on next loadTune/play.
    try { this.output.gain.setValueAtTime(0, 0); } catch { /* best effort */ }
  }

  pause(): void {
    this.workletNode?.port.postMessage({ type: 'pause' });
  }

  setSubsong(index: number): void {
    this.workletNode?.port.postMessage({ type: 'setSubsong', index });
  }

  setLooping(value: boolean): void {
    this.workletNode?.port.postMessage({ type: 'setLooping', value });
  }

  /**
   * Varispeed, 1 = normal: tempo and pitch move together (NativeEngineDescriptor.tempoPitch.setRate, which the tracker
   * scratch and the pitch slider drive). Clamped to (0, 4] like nuade; anything not finite plays at 1.
   */
  setRate(factor: number): void {
    const rate = Number.isFinite(factor) ? Math.min(4, Math.max(0.001, factor)) : 1;
    this.workletNode?.port.postMessage({ type: 'setRate', rate });
  }

  /** Subscribe to position updates. Returns unsubscribe function. */
  onPositionUpdate(cb: PositionCallback): () => void {
    this._positionCallbacks.add(cb);
    return () => this._positionCallbacks.delete(cb);
  }

  /** Subscribe to live Paula channel data (~20Hz). Returns unsubscribe function. */
  onChannelData(cb: ChannelCallback): () => void {
    this._channelCallbacks.add(cb);
    return () => this._channelCallbacks.delete(cb);
  }

  /**
   * Wire this engine into a PlaybackCoordinator. Sets up:
   *
   *   1. Position-update subscription with CIA-tick→row math (uses
   *      song.uadeFirstTick + song.initialSpeed). Throttles to row-change
   *      events and dispatches via coordinator.dispatchEnginePosition.
   *   2. Paula register log polling (10Hz) — converts register writes to
   *      automation capture entries via decodePaulaRegister.
   *   3. Optional deferred pattern reconstruction for SKIP_SCAN formats —
   *      enables tick snapshots, runs reconstructPatterns() after 15s.
   *   4. Optional TFMX timing-table position subscription via
   *      onChannelData → jiffies → row math.
   *
   * Returns a cleanup function that:
   *   - Unsubscribes the position callback
   *   - Clears the Paula log polling interval
   *   - Disables tick snapshots
   *   - Unsubscribes the TFMX channel callback (if attached)
   *
   * Replaces ~110 lines of UADE-specific glue that previously lived inline
   * in TrackerReplayer.play().
   *
   * @param coordinator The PlaybackCoordinator dispatching position updates
   * @param song        The TrackerSong containing UADE timing metadata
   * @param isPlaying   A getter the engine reads to check if it should still
   *                    be processing (lets the cleanup race-free against stop()).
   */
  subscribeToCoordinator(
    coordinator: PlaybackCoordinator,
    song: TrackerSong,
    isPlaying: () => boolean,
  ): () => void {
    const cleanups: Array<() => void> = [];

    // ── 1. Position subscription with CIA-tick → row math ────────────────
    //
    // Runs for EVERY UADE song, not only those the scan gave a
    // `uadeFirstTick`. The worklet posts `tickCount` on every block
    // regardless, so the engine's own clock is always available — and it is
    // the only clock that matches what is coming out of the speakers.
    //
    // Without this, a song whose scan produced no anchor fell back to the TS
    // scheduler, which starts counting when PLAY was pressed. Some UADE
    // formats take seconds to initialise, so the grid was already pages ahead
    // by the time the first sample arrived and never came back: measured
    // 2026-09-24 on `actionamics/dynablaster.ast` — `rowsAdvancing: true`,
    // `currentGlobalRow: 128`, and nothing audible yet.
    //
    // When the scan gave no anchor, the FIRST tick actually observed becomes
    // one. A tick of 0 is not an anchor — it is the counter before the
    // replayer has run — so it is ignored until it moves.
    {
      const speed = song.initialSpeed || 6;
      const scannedFirstTick = song.uadeFirstTick;
      /** Anchor: the scan's, or the first real tick this playback reports. */
      let firstTick = scannedFirstTick ?? null;
      const grid: TickGrid = { speed, songPositions: song.songPositions, patternLengths: song.patterns.map(p => p.length), loopRows: song.uadeLoopRows };
      // The rows the player really plays: a Dxx / Bxx / Fxx in a parser-decoded grid moves it off the plain
      // pattern-after-pattern count (Audio Sculpture daisy.adsc breaks at row 23; its E starts a macro, ASREPLAY.S mt_com2).
      const audioSculpture = song.instruments.some((i) => i.startrekkerAM?.variant === 'audioSculpture');
      const played = song.uadeLoopRows ? null : playedRowsOf(song, { noExtended: audioSculpture, loopFrom: song.restartPosition ?? 0 });
      if (played) grid.played = played;
      let lastRow = -1;
      let lastPosition = -1;
      // A grid the parser decoded from the module counts the player's own
      // interrupts (CIA-A Timer B). The Timer A count above stays 0 for every
      // DTP_Interrupt player, so without this the subscription never anchored
      // and the grid ran on the TS scheduler's clock instead of UADE's.
      const playerClock = song.uadePlayerTickGrid === true;
      const playerGrid: TickGrid = { ...grid, loopFrom: song.restartPosition ?? 0, passTicks: song.uadePassTicks, firstTick: song.uadePlayerFirstTick };
      const unsub = this.onPositionUpdate((update) => {
        if (!isPlaying()) return;
        let at: { songPos: number; row: number };
        if (playerClock) {
          const ticks = update.playerTickCount ?? 0;
          if (ticks <= 0) return;       // the player has not run yet
          at = playerTickGridPosition(ticks, playerGrid);
        } else {
          const tickCount = update.tickCount ?? 0;
          if (firstTick === null) {
            if (tickCount <= 0) return;   // engine has not started yet
            firstTick = tickCount;
          }
          at = tickGridPosition(tickCount - firstTick, grid);
        }
        const { songPos: position, row } = at;
        if (row === lastRow && position === lastPosition) return;
        lastRow = row;
        lastPosition = position;
        // audioTime: the block the count was read after; the coordinator adds the
        // output latency so the row is shown when it is heard, not when the
        // message happened to arrive.
        coordinator.dispatchEnginePosition(row, position, update.audioTime);
      });
      cleanups.push(unsub);

      // ── 2. Paula register log polling (10Hz) ──────────────────────────
      this.enablePaulaLog(true);
      const paulaInterval = window.setInterval(async () => {
        if (!isPlaying()) return;
        try {
          const entries = await this.getPaulaLog();
          // Lazy-import to avoid pulling automation capture into the engine
          // module's static dependency graph.
          const { getAutomationCapture } = await import('@engine/automation/AutomationCapture');
          const { decodePaulaRegister } = await import('@engine/automation/decoders/PaulaRegisterDecoder');
          const capture = getAutomationCapture();
          for (const entry of entries) {
            const decoded = decodePaulaRegister(entry.channel, entry.reg, entry.value);
            for (const d of decoded) {
              capture.push(d.paramId, entry.tick, d.value, {
                type: 'effect',
                // Before the anchor is known there is no row to attribute a
                // register write to; 0 is the honest answer, not a guess.
                row: firstTick === null ? 0 : Math.floor((entry.tick - firstTick) / speed),
                channel: entry.channel,
                effectCol: 0,
              });
            }
          }
        } catch { /* ignore errors during shutdown */ }
      }, 100);
      cleanups.push(() => clearInterval(paulaInterval));
    }

    // ── 3. Deferred pattern capture for SKIP_SCAN formats ────────────────
    // Also enables live tick capture so patterns build up during playback.
    if (song.uadeDeferredCapture) {
      this.enableLiveTickCapture(true);
      const captureEngine = this;
      const captureSong = song;
      const deferredTimer = window.setTimeout(async () => {
        try {
          // Drain accumulated live tick snapshots (or fall back to ring buffer)
          let tickSnapshots = captureEngine.getLiveTickSnapshots();
          if (tickSnapshots.length < 10) {
            tickSnapshots = await captureEngine.getTickSnapshots();
          }
          captureEngine.enableLiveTickCapture(false);
          if (tickSnapshots.length < 10) return;

          const { reconstructPatterns } = await import('@engine/uade/UADEPatternReconstructor');
          const samplePtrToInstrIndex = new Map<number, number>();
          captureSong.instruments.forEach((inst, idx) => {
            const ptr = inst.sample?.uadeSamplePtr;
            if (ptr != null) samplePtrToInstrIndex.set(ptr, idx + 1);
          });

          const reconstructed = reconstructPatterns(
            tickSnapshots, samplePtrToInstrIndex, captureSong.numChannels, 6,
          );

          if (reconstructed.patterns.length > 0) {
            captureSong.patterns = reconstructed.patterns;
            captureSong.songPositions = reconstructed.patterns.map((_, i) => i);
            captureSong.songLength = reconstructed.patterns.length;
            captureSong.initialSpeed = reconstructed.speed;
            captureSong.uadeFirstTick = reconstructed.firstTick;
            captureSong.uadeDeferredCapture = false;

            // Update the TrackerStore so the UI reflects the new patterns
            try {
              const { useTrackerStore } = await import('@stores/useTrackerStore');
              const store = useTrackerStore.getState();
              store.loadPatterns(reconstructed.patterns);
              store.setPatternOrder(reconstructed.patterns.map((_, i) => i));
              console.log(`[UADEEngine] Deferred capture: ${reconstructed.patterns.length} patterns loaded into store`);
            } catch (storeErr) {
              console.warn('[UADEEngine] Could not update TrackerStore:', storeErr);
            }
          }
        } catch (e) {
          console.warn('[UADEEngine] Deferred pattern capture failed:', e);
        }
      }, 15000);
      cleanups.push(() => {
        clearTimeout(deferredTimer);
        this.enableLiveTickCapture(false);
      });
    }

    // ── 4. TFMX timing-table position subscription ───────────────────────
    if (song.tfmxTimingTable && song.tfmxTimingTable.length > 0) {
      const tt = song.tfmxTimingTable;
      let lastRow = -1;
      let lastPosition = -1;
      // Lazy-load the format playback store (UI plumbing for the pattern
      // editor RAF loop). TFMX is the only path that needs this — it doesn't
      // come through the main play() route that sets it elsewhere.
      let setFormatPlaybackRow: ((row: number) => void) | null = null;
      let setFormatPlaybackPlaying: ((playing: boolean) => void) | null = null;
      void import('@engine/FormatPlaybackState').then((mod) => {
        setFormatPlaybackRow = mod.setFormatPlaybackRow;
        setFormatPlaybackPlaying = mod.setFormatPlaybackPlaying;
      }).catch(() => { /* store unavailable */ });
      // Per-column rows (each voice column scrolls on its own row, as on the native route): the
      // canvas reads them from the WASM position store; the grid model follows matrix edits.
      let reportColumns: ((row: number, position: number, at: number, jiffies: number) => void) | null = null;
      void Promise.all([import('@stores/useFormatStore'), import('@stores/useWasmPositionStore'), import('@engine/tfmx/tfmxPlayPosition')])
        .then(([{ useFormatStore }, { useWasmPositionStore }, { tfmxTimingChannelRows }]) => {
          reportColumns = (row, position, at, jiffies) => {
            const grid = useFormatStore.getState().tfmxNative;
            const channelRows = grid ? tfmxTimingChannelRows(tt, at, jiffies, grid) : undefined;
            if (channelRows) useWasmPositionStore.getState().setPosition(row, position, channelRows);
          };
        }).catch(() => { /* stores unavailable */ });

      const tfmxUnsub = this.onChannelData((_channels, totalFrames) => {
        if (!isPlaying()) return;
        // Convert totalFrames to jiffies (PAL VBlank = 50 Hz = 882 samples at 44100)
        const exactJiffies = totalFrames / 882;
        const jiffies = Math.floor(exactJiffies);

        // Binary search the timing table
        let lo = 0, hi = tt.length - 1;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (tt[mid].cumulativeJiffies <= jiffies) lo = mid;
          else hi = mid - 1;
        }

        const entry = tt[lo];
        const position = entry.patternIndex;
        const row = entry.row;
        // Every callback: the columns move between rows too.
        reportColumns?.(row, position, lo, exactJiffies);
        if (row === lastRow && position === lastPosition) return;
        lastRow = row;
        lastPosition = position;

        // TFMX opts out of fireHybridNotes — sister UADE position
        // subscription block (above) already covers it for UADE-backed formats.
        coordinator.dispatchEnginePosition(row, position, undefined, /*fireHybrid*/ false);

        // Drive FormatPlaybackState for PatternEditorCanvas RAF loop
        if (setFormatPlaybackRow) setFormatPlaybackRow(row);
        if (setFormatPlaybackPlaying) setFormatPlaybackPlaying(true);
      });
      cleanups.push(tfmxUnsub);
    }

    // Return composite cleanup
    return () => {
      for (const fn of cleanups) {
        try { fn(); } catch { /* best-effort */ }
      }
    };
  }

  /** Subscribe to song end events. Returns unsubscribe function. */
  onSongEnd(cb: () => void): () => void {
    this._songEndCallbacks.add(cb);
    return () => this._songEndCallbacks.delete(cb);
  }

  /**
   * Render the loaded song to a complete audio buffer (WAV format).
   * Useful for pre-rendering UADE modules for DJ playback.
   * @param subsong - Optional subsong index (default: current subsong)
   * @returns ArrayBuffer containing encoded WAV audio
   */
  async renderFull(subsong?: number): Promise<ArrayBuffer> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('UADEEngine not initialized');

    this._renderPromise = new Promise<ArrayBuffer>((resolve, reject) => {
      this._resolveRender = resolve;
      this._rejectRender = reject;
    });

    this.workletNode.port.postMessage({ type: 'renderFull', subsong });

    return this._renderPromise;
  }

  /**
   * Re-scan a specific subsong using the last loaded file (no re-transfer needed).
   * Returns the enhanced scan result for that subsong.
   * @param subsong - Subsong index to scan (0-based, relative to minSubsong)
   */
  async scanSubsong(subsong: number): Promise<{ subsong: number; scanResult: UADEEnhancedScanData & { rows: unknown[][] } }> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('UADEEngine not initialized');

    this._subsongScanPromise = new Promise((resolve, reject) => {
      this._resolveSubsongScan = resolve;
      this._rejectSubsongScan = reject;
    });

    this.workletNode.port.postMessage({ type: 'scanSubsong', subsong });
    return this._subsongScanPromise;
  }

  /**
   * The samples the loaded player's DMA plays, from the Paula register write log (see the worklet's
   * _scanPaulaSamples): attack bytes with the loop that follows them, the period and channel volume of the
   * first note, how often the song starts it. Most-played first. Reloads the song for playback afterwards.
   */
  async scanPaulaSamples(durationMs = 20000): Promise<UADEPaulaSample[]> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('UADEEngine not initialized');
    const requestId = this._paulaSamplesNextId++;
    const promise = new Promise<UADEPaulaSample[]>((resolve, reject) => {
      this._paulaSamplesPending.set(requestId, { resolve, reject });
    });
    this.workletNode.port.postMessage({ type: 'scanPaulaSamples', requestId, durationMs });
    return promise;
  }

  /**
   * Render a single Paula channel in isolation.
   * Mutes all other channels, renders durationMs of audio, resets mute mask.
   * @param channelIndex - Paula channel 0-3 to isolate
   * @param durationMs   - Duration in milliseconds to render (default 2000)
   */
  async isolateChannel(channelIndex: number, durationMs = 2000): Promise<{ channelIndex: number; pcm: ArrayBuffer; sampleRate: number; framesWritten: number }> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('UADEEngine not initialized');

    const promise = new Promise<{ channelIndex: number; pcm: ArrayBuffer; sampleRate: number; framesWritten: number }>((resolve, reject) => {
      this._isolateChannelPending.set(channelIndex, { resolve, reject });
    });

    this.workletNode.port.postMessage({ type: 'isolateChannel', channelIndex, durationMs });
    return promise;
  }

  /**
   * Set the Paula channel mute mask for live playback.
   * Bit N=1 means channel N is ACTIVE (playing); bit N=0 means muted.
   * Bits 0-3 correspond to Paula channels 0-3.
   * Use 0x0F to unmute all channels.
   */
  setMuteMask(mask: number): void {
    this._muteMask = mask & 0xF;
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'setMuteMask', mask });
  }

  /** The mixer's mute mask as last posted (bit N set = Paula voice N audible). */
  private _muteMask = 0xF;

  /**
   * The mask a row clip is rendered with: the voices audible (the mixer's mute and solo) and the voices an isolation slot
   * holds out of the stereo mix (uadeMask) - the two masks the playing instance holds.
   */
  get rowClipMask(): number {
    const isolated = this._isolationSlotMasks.reduce<number>((a, m) => a | (m ?? 0), 0);
    return uadeMask(this._muteMask, isolated);
  }

  /** Where grid row (songPos, row) of `song` is in UADE's terms: ticks of the counter its grid follows, or a stretch of output frames. */
  targetOf(song: Pick<TrackerSong, 'initialSpeed' | 'songPositions' | 'patterns' | 'restartPosition' | 'initialBPM' | 'uadePlayerTickGrid' | 'uadeFirstTick' | 'tfmxTimingTable' | 'uadeEditableFileData'>, songPos: number, row: number): RowTarget {
    if (uadeRowClock(song).kind === 'frames') {
      const { from, to } = uadeRowFrames(song, songPos, row, this.audioContext?.sampleRate ?? 48000, !song.uadeEditableFileData);
      return { kind: 'frames', from, to };
    }
    const follow = new GridFollow();
    follow.setGrid(songTickGrid(song));
    return follow.targetOf(songPos, row, 'tick');
  }

  /** The arguments the row-preview player opens with: the play arguments and the clock the grid is named in. */
  rowLoadArgs(song: Parameters<typeof uadeRowClock>[0], args: unknown[]): unknown[] {
    return [...args, uadeRowClock(song)];
  }

  /**
   * Sound a row clip (a grid row rendered by the row-preview worker) through the worklet's own output code while stopped:
   * the scope stream is switched on as play() does, so the channels draw the clip.
   */
  playRowClip(clip: RowClip): void {
    if (!this.workletNode) return;
    useOscilloscopeStore.getState().setChipInfo(4, 0, ['Paula 0', 'Paula 1', 'Paula 2', 'Paula 3']);
    this.workletNode.port.postMessage({ type: 'enableOsc' });
    this.workletNode.port.postMessage({ type: 'playRowClip', clip }, clipTransferables(clip));
  }

  /**
   * Write new PCM data directly into Amiga chip RAM at the given address.
   * Used to apply edits from the Sampler instrument editor back to the running WASM.
   * @param samplePtr - Amiga chip RAM address (samplePtr from UADEExtractedSample)
   * @param pcmData   - New 8-bit signed PCM bytes to write
   */
  setInstrumentSample(samplePtr: number, pcmData: Uint8Array): void {
    if (!this.workletNode) return;
    // Transfer the buffer for zero-copy delivery to the worklet
    const copy = pcmData.slice();
    this.workletNode.port.postMessage(
      { type: 'setInstrumentSample', samplePtr, pcmData: copy.buffer },
      [copy.buffer],
    );
  }

  /**
   * Read a null-terminated string from Amiga chip RAM at the given address.
   * Wraps uade_wasm_read_string() via worklet message round-trip.
   * Useful for reading instrument names from format-specific memory offsets.
   * @param addr   - Amiga chip RAM address (e.g. 0x000000 = chip RAM base)
   * @param maxLen - Maximum string length to read (default 22, max 256)
   */
  async readStringFromMemory(addr: number, maxLen = 22): Promise<string> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('UADEEngine not initialized');
    const requestId = this._readStringNextId++;
    const promise = new Promise<string>((resolve, reject) => {
      this._readStringPending.set(requestId, { resolve, reject });
    });
    this.workletNode.port.postMessage({ type: 'readString', requestId, addr, maxLen });
    return promise;
  }

  /**
   * Scan Amiga chip RAM for a byte sequence (magic bytes) starting from address 0.
   * Returns the address of the first match, or -1 if not found.
   * Useful for locating module base address when format uses non-standard load address.
   * @param magic     - Byte sequence to search for
   * @param searchLen - How many bytes of chip RAM to search (default 512KB)
   */
  async scanMemoryForMagic(magic: Uint8Array, searchLen = 524288): Promise<number> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('UADEEngine not initialized');
    const requestId = this._scanMemoryNextId++;
    const promise = new Promise<number>((resolve, reject) => {
      this._scanMemoryPending.set(requestId, { resolve, reject });
    });
    const magicCopy = magic.slice();
    this.workletNode.port.postMessage(
      { type: 'scanMemory', requestId, magic: magicCopy.buffer, searchLen },
      [magicCopy.buffer],
    );
    return promise;
  }

  /** Read `length` bytes from Amiga chip RAM starting at `addr`. */
  async readMemory(addr: number, length: number): Promise<Uint8Array> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('UADEEngine not initialized');
    const requestId = this._readMemoryNextId++;
    const promise = new Promise<Uint8Array>((resolve, reject) => {
      this._readMemoryPending.set(requestId, { resolve, reject });
    });
    this.workletNode.port.postMessage({ type: 'readMemory', requestId, addr, length });
    return promise;
  }

  /** Write `data` bytes into Amiga chip RAM at `addr`. Changes take effect on next note trigger. */
  async writeMemory(addr: number, data: Uint8Array): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('UADEEngine not initialized');
    const requestId = this._writeMemoryNextId++;
    const promise = new Promise<void>((resolve, reject) => {
      this._writeMemoryPending.set(requestId, { resolve, reject });
    });
    const copy = data.slice();
    this.workletNode.port.postMessage(
      { type: 'writeMemory', requestId, addr, data: copy.buffer },
      [copy.buffer],
    );
    return promise;
  }

  /** Enable or disable Paula write logging (fires-and-forgets; no response). */
  enablePaulaLog(enable: boolean): void {
    this.workletNode?.port.postMessage({ type: 'enablePaulaLog', enable });
  }

  /**
   * Drain all queued Paula register write log entries accumulated since the
   * last call to enablePaulaLog(true). Returns entries sorted by tick.
   * Typically called after the enhanced scan completes.
   */
  async getPaulaLog(): Promise<PaulaLogEntry[]> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('UADEEngine not initialized');
    const requestId = this._paulaLogNextId++;
    const promise = new Promise<PaulaLogEntry[]>((resolve, reject) => {
      this._paulaLogPending.set(requestId, { resolve, reject });
    });
    this.workletNode.port.postMessage({ type: 'getPaulaLog', requestId });
    return promise;
  }

  /** Enable or disable CIA tick snapshot capture. */
  enableTickSnapshots(enable: boolean): void {
    this._tickSnapshotsOn = enable;
    this.workletNode?.port.postMessage({ type: 'enableTickSnapshots', enable });
  }

  /** Reset (clear) the accumulated tick snapshot ring buffer. */
  resetTickSnapshots(): void {
    this.workletNode?.port.postMessage({ type: 'resetTickSnapshots' });
  }

  /**
   * Drain all accumulated CIA tick snapshots since the last reset.
   * Each snapshot contains the CIA-A tick count and per-channel Paula DMA state.
   */
  async getTickSnapshots(): Promise<UADETickSnapshot[]> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('UADEEngine not initialized');
    const requestId = this._tickSnapNextId++;
    const promise = new Promise<UADETickSnapshot[]>((resolve, reject) => {
      this._tickSnapPending.set(requestId, { resolve, reject });
    });
    this.workletNode.port.postMessage({ type: 'getTickSnapshots', requestId });
    return promise;
  }

  /**
   * Enable/disable live tick capture during playback.
   * When enabled, tick snapshots are continuously captured and sent to the main thread
   * via liveTickBatch messages. Subscribe to updates via onLiveTickUpdate().
   */
  enableLiveTickCapture(enable: boolean): void {
    if (enable) {
      this._liveTickSnapshots = [];
    }
    this.workletNode?.port.postMessage({ type: 'enableLiveTickCapture', enable });
  }

  /** Subscribe to live tick batch updates. Returns unsubscribe function. */
  onLiveTickUpdate(cb: (allSnapshots: UADETickSnapshot[]) => void): () => void {
    this._liveTickCallbacks.add(cb);
    return () => { this._liveTickCallbacks.delete(cb); };
  }

  /** Get all accumulated live tick snapshots. */
  getLiveTickSnapshots(): UADETickSnapshot[] {
    return this._liveTickSnapshots;
  }

  /** Set a memory watchpoint on chip RAM. mode: 1=read, 2=write, 3=both. */
  setWatchpoint(slot: number, addr: number, size: number, mode: 1 | 2 | 3): void {
    this.workletNode?.port.postMessage({ type: 'setWatchpoint', slot, addr, size, mode });
  }

  /** Clear a single watchpoint slot. */
  clearWatchpoint(slot: number): void {
    this.workletNode?.port.postMessage({ type: 'clearWatchpoint', slot });
  }

  /** Clear all watchpoint slots and drain the hit log. */
  clearAllWatchpoints(): void {
    this.workletNode?.port.postMessage({ type: 'clearAllWatchpoints' });
  }

  /** Drain all accumulated watchpoint hits since the last clear. */
  async getWatchpointHits(): Promise<WatchpointHit[]> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('UADEEngine not initialized');
    const requestId = this._wpHitsNextId++;
    const promise = new Promise<WatchpointHit[]>((resolve, reject) => {
      this._wpHitsPending.set(requestId, { resolve, reject });
    });
    this.workletNode.port.postMessage({ type: 'getWatchpointHits', requestId });
    return promise;
  }

  // ========== IsolationCapableEngine interface ==========

  isAvailable(): boolean {
    return this.workletNode !== null && !this._disposed;
  }

  getWorkletNode(): AudioWorkletNode | null {
    return this.workletNode;
  }

  // getAudioContext(): WASMSingletonBase's - the engine's own context. The
  // override here read `.rawContext` off the native AudioContext, which has
  // none, so it always returned null and every channel-targeted effect on a
  // song played by this engine was dropped without a word (2026-09-30).

  addIsolation(slotIndex: number, channelMask: number): void {
    if (!this.workletNode || slotIndex < 0 || slotIndex >= UADEEngine.MAX_ISOLATION_SLOTS) return;
    this._isolationSlotMasks[slotIndex] = channelMask;
    this.workletNode.port.postMessage({ type: 'addIsolation', slotIndex, channelMask });
    console.log(`[UADEEngine] addIsolation: slot=${slotIndex}, mask=0x${channelMask.toString(16)}`);
  }

  removeIsolation(slotIndex: number): void {
    if (!this.workletNode || slotIndex < 0 || slotIndex >= UADEEngine.MAX_ISOLATION_SLOTS) return;
    this._isolationSlotMasks[slotIndex] = null;
    this.workletNode.port.postMessage({ type: 'removeIsolation', slotIndex });
  }

  diagIsolation(): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'diagIsolation' });
  }

  override dispose(): void {
    for (let i = 0; i < UADEEngine.MAX_ISOLATION_SLOTS; i++) {
      if (this._isolationSlotMasks[i] !== null) this.removeIsolation(i);
    }
    this._isolationSlotMasks.fill(null);
    this.scanClient.dispose();
    super.dispose();
    this._positionCallbacks.clear();
    this._channelCallbacks.clear();
    this._songEndCallbacks.clear();
    if (UADEEngine.instance === this) {
      UADEEngine.instance = null;
    }
    if (UADEEngine.previewInstance === this) {
      UADEEngine.previewInstance = null;
    }
    if (UADEEngine.deckInstance === this) {
      UADEEngine.deckInstance = null;
    }
  }
}

// Register with the per-channel isolation system (tfmx editor mode = UADE formats)
registerIsolationEngineResolver(async () => {
  if (UADEEngine.hasInstance()) {
    const engine = UADEEngine.getInstance();
    if (engine.isAvailable()) return engine;
  }
  return null;
}, 'tfmx');
