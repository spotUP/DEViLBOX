/**
 * MusicLineEngine.ts - Singleton WASM engine wrapper for MusicLine Editor replayer
 *
 * Manages the AudioWorklet node for MusicLine (.ml) song playback and
 * per-instrument preview. Follows the HivelyEngine pattern: static WASM/JS
 * caching, per-context worklet loading.
 */

import { getDevilboxAudioContext } from '@/utils/audio-context';
import { endWorklet } from '@engine/audio/endWorklet';
import { useOscilloscopeStore } from '@stores/useOscilloscopeStore';
import { useFormatStore } from '@stores/useFormatStore';
import { MUSICLINE_TEMPLATE_URL } from './musicLineTemplate';
import {
  WASMSingletonBase,
  createWASMAssetsCache,
  type WASMAssetsCache,
  type WASMLoaderConfig,
} from '@engine/wasm/WASMSingletonBase';
import { getNativeFormatMetadata } from '@/lib/import/NativeFormatMetadata';

export interface MusicLineSongInfo {
  title: string;
  author: string;
  subsongs: number;
}

export interface MusicLinePositionUpdate {
  position: number;
  row: number;
  speed: number;
  channelRows?: number[];
  channelPositions?: number[];
}

export interface MusicLineArpEntry {
  note: number;
  smpl: number;
  fx1: number;
  param1: number;
  fx2: number;
  param2: number;
}

type PositionCallback = (update: MusicLinePositionUpdate) => void;

export class MusicLineEngine extends WASMSingletonBase {
  private static instance: MusicLineEngine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  private _rejectInit: ((err: Error) => void) | null = null;
  private _loadPromise: Promise<MusicLineSongInfo> | null = null;
  private _resolveLoad: ((info: MusicLineSongInfo) => void) | null = null;
  /** Channels the loaded song's play mode plays (musicLinePlayedChannels); 0 = unknown. */
  private _playedChannels = 0;
  private _rejectLoad: ((err: Error) => void) | null = null;
  private _positionCallbacks: Set<PositionCallback> = new Set();
  private _endedCallbacks: Set<() => void> = new Set();
  private _playing = false;
  /** Every loadSong in call order: a load waits for the one before it to be acknowledged, and play() for the last. */
  private _loadChain: Promise<unknown> = Promise.resolve();
  /** Bumped by every play/pause/stop: a play still waiting for a load is dropped once a later transport call came. */
  private _transportGen = 0;

  private _patternCallbacks: Map<string, (data: any) => void> = new Map();
  private _requestId = 0;

  private constructor() {
    super();
    // Replace the base init promise with one that carries a reject handle,
    // so upstream errors surface on ready().
    this._initPromise = new Promise<void>((resolve, reject) => {
      this._resolveInit = resolve;
      this._rejectInit = reject;
    });
    this.initialize(MusicLineEngine.cache).catch((err) => {
      this._rejectInit?.(err instanceof Error ? err : new Error(String(err)));
      this._rejectInit = null;
      this._resolveInit = null;
    });
  }

  static getInstance(): MusicLineEngine {
    const currentCtx = getDevilboxAudioContext();
    if (!MusicLineEngine.instance || MusicLineEngine.instance._disposed ||
        MusicLineEngine.instance.audioContext !== currentCtx) {
      // Dispose stale instance if context changed (HMR or rapid reload)
      if (MusicLineEngine.instance && !MusicLineEngine.instance._disposed) {
        MusicLineEngine.instance.dispose();
      }
      MusicLineEngine.instance = new MusicLineEngine();
    }
    return MusicLineEngine.instance;
  }

  /** Check if a live singleton instance exists (without creating one). */
  static hasInstance(): boolean {
    return !!MusicLineEngine.instance && !MusicLineEngine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'musicline',
      workletFile: 'MusicLine.worklet.js',
      wasmFile: 'MusicLine.wasm',
      jsFile: 'MusicLine.js',
    };
  }

  protected createNode(): void {
    const ctx = this.audioContext;

    this.workletNode = new AudioWorkletNode(ctx, 'musicline-processor', {
      outputChannelCount: [2],
      numberOfOutputs: 1,
    });

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          console.log('[MusicLineEngine] WASM ready');
          if (this._resolveInit) {
            this._resolveInit();
            this._resolveInit = null;
          }
          break;

        case 'loaded':
          // One scope per played channel; the worklet streams them (worklets/channel-stream.js).
          // The engine reports the header count, which play mode 0 cuts to 4 like the pattern grid.
          if (data.numChannels > 0) {
            const n = this._playedChannels > 0 ? Math.min(data.numChannels, this._playedChannels) : data.numChannels;
            useOscilloscopeStore.getState().setChipInfo(n, 0, Array.from({ length: n }, (_, i) => `Channel ${i + 1}`));
          }
          if (this._resolveLoad) {
            this._resolveLoad({
              title: data.title ?? '',
              author: data.author ?? '',
              subsongs: data.subsongs ?? 1,
            });
            this._resolveLoad = null;
            this._rejectLoad = null;
          }
          break;

        case 'oscData':
          useOscilloscopeStore.getState().updateChannelData(data.channels, data.frame, data.sampleRate);
          break;

        case 'ended':
          this._playing = false;
          for (const cb of this._endedCallbacks) {
            cb();
          }
          break;

        case 'position':
          for (const cb of this._positionCallbacks) {
            cb({ position: data.position, row: data.row, speed: data.speed, channelRows: data.channelRows, channelPositions: data.channelPositions });
          }
          break;

        case 'error':
          console.error('[MusicLineEngine]', data.message);
          if (this._rejectLoad) {
            this._rejectLoad(new Error(data.message));
            this._resolveLoad = null;
            this._rejectLoad = null;
          }
          break;

        case 'pattern-data':
          if (data.requestId && this._patternCallbacks.has(data.requestId)) {
            this._patternCallbacks.get(data.requestId)!(data);
          }
          break;

        case 'arp-data':
          if (data.requestId && this._patternCallbacks.has(data.requestId)) {
            this._patternCallbacks.get(data.requestId)!(data);
          }
          break;
      }
    };

    // Send init message with WASM binary and JS code
    this.workletNode.port.postMessage({
      type: 'init',
      sampleRate: ctx.sampleRate,
      wasmBinary: MusicLineEngine.cache.wasmBinary,
      jsCode: MusicLineEngine.cache.jsCode,
    });

    this.workletNode.connect(this.output);
  }

  /**
   * Load a .ml song from binary data. The native start path (engineLoadArgs) hands an owned ArrayBuffer, like
   * every registry engine gets; the synth and pre-init paths hand a Uint8Array view. Both are copied, then transferred.
   */
  loadSong(data: ArrayBuffer | Uint8Array): Promise<MusicLineSongInfo> {
    // Loads overlap on a first Play (replayer pre-init + the native start): each 'loaded' must answer its own load,
    // and a load the worklet takes after 'play' stops the song (its loadSong sets playing = false).
    const load = this._loadChain.catch(() => {}).then(() => this._postLoad(data));
    this._loadChain = load;
    return load;
  }

  private async _postLoad(data: ArrayBuffer | Uint8Array): Promise<MusicLineSongInfo> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('MusicLineEngine not initialized');

    this._loadPromise = new Promise<MusicLineSongInfo>((resolve, reject) => {
      this._resolveLoad = resolve;
      this._rejectLoad = reject;
    });

    const buffer = data instanceof Uint8Array ? data.slice().buffer : data.slice(0);
    this._playedChannels = Math.max(0, getNativeFormatMetadata('musicLine', buffer).channels);
    this.workletNode.port.postMessage(
      { type: 'load', buffer },
      [buffer]
    );

    return this._loadPromise;
  }

  /** Load a .mli instrument file for preview */
  async loadPreview(data: Uint8Array): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) return;

    const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    this.workletNode.port.postMessage(
      { type: 'preview-load', buffer },
      [buffer]
    );
  }

  private _previewSource: Uint8Array | string | null = null;
  private _previewPromise: Promise<void> | null = null;

  /**
   * Keep the preview backend loaded: the open MusicLine song, else the shipped template song, so
   * a standalone instrument (no MusicLine song open) has instruments to key and edit. Reloads only
   * when the source changes.
   */
  ensurePreview(): Promise<void> {
    const song = useFormatStore.getState().musiclineFileData;
    const source: Uint8Array | string = song ?? MUSICLINE_TEMPLATE_URL;
    if (source === this._previewSource && this._previewPromise) return this._previewPromise;
    this._previewSource = source;
    this._previewPromise = (async () => {
      const bytes = typeof source === 'string'
        ? new Uint8Array(await (await fetch(source)).arrayBuffer())
        : source;
      await this.loadPreview(bytes);
    })().catch((err) => {
      this._previewSource = null;
      this._previewPromise = null;
      console.error('[MusicLineEngine] preview load failed:', err);
    });
    return this._previewPromise;
  }

  play(): void {
    this._playing = true;
    const gen = ++this._transportGen;
    // Only after every load called so far is acknowledged: a 'play' ahead of a pending load is undone by it.
    void this._loadChain.catch(() => {}).then(() => {
      if (gen === this._transportGen) this.workletNode?.port.postMessage({ type: 'play' });
    });
  }

  /** Halts output but keeps the song loaded, so resume() (play) continues from here. */
  pause(): void {
    this._playing = false;
    this._transportGen++;
    this.workletNode?.port.postMessage({ type: 'pause' });
  }

  stop(): void {
    this._playing = false;
    this._transportGen++;
    this.workletNode?.port.postMessage({ type: 'stop' });
  }

  setSubsong(subsong: number): void {
    this.workletNode?.port.postMessage({ type: 'set-subsong', subsong });
  }

  /** Play Pattern: the replayer loops tune positions `start`..`end` (inclusive) on every channel itself; null clears it. */
  setPatternLoop(range: { start: number; end: number } | null): void {
    this.workletNode?.port.postMessage({ type: 'setLoop', range });
  }

  /**
   * Bit N set = channel N audible. The worklet has answered `setMuteMask`
   * since the engine was written, but no method here sent it, so the mixer's
   * registry (which looks for `setMuteMask` on the class) never registered
   * MusicLine and solo/mute did nothing on it (ledger F25).
   */
  setMuteMask(mask: number): void {
    this.workletNode?.port.postMessage({ type: 'setMuteMask', mask });
  }

  previewNoteOn(instIdx: number, midiNote: number, velocity: number, atTime?: number): void {
    this.workletNode?.port.postMessage({
      type: 'preview-note-on',
      atTime,
      instIdx,
      midiNote,
      velocity,
    });
  }

  previewNoteOff(instIdx: number, atTime?: number): void {
    this.workletNode?.port.postMessage({ type: 'preview-note-off', instIdx, atTime });
  }

  previewStop(): void {
    this.workletNode?.port.postMessage({ type: 'preview-stop' });
  }

  isPlaying(): boolean {
    return this._playing;
  }

  /** Subscribe to position updates (~250ms). Returns unsubscribe function. */
  onPosition(cb: PositionCallback): () => void {
    this._positionCallbacks.add(cb);
    return () => this._positionCallbacks.delete(cb);
  }

  /**
   * Wire this engine's position-update stream into a PlaybackCoordinator.
   */
  subscribeToCoordinator(coordinator: import('@engine/PlaybackCoordinator').PlaybackCoordinator): () => void {
    let lastRow = -1;
    let lastPosition = -1;
    return this.onPosition((update) => {
      if (update.row === lastRow && update.position === lastPosition) return;
      lastRow = update.row;
      lastPosition = update.position;
      coordinator.dispatchEnginePosition(update.row, update.position);
    });
  }

  /**
   * Generic position update interface used by NativeEngineRouting.
   * Maps MusicLine's {position, row, speed} to the {songPos, row} format.
   */
  onPositionUpdate(cb: (update: { songPos?: number; row: number }) => void): () => void {
    const wrapper: PositionCallback = (update) => {
      cb({ songPos: update.position, row: update.row });
    };
    this._positionCallbacks.add(wrapper);
    return () => this._positionCallbacks.delete(wrapper);
  }

  /** Subscribe to song end events. Returns unsubscribe function. */
  onEnded(cb: () => void): () => void {
    this._endedCallbacks.add(cb);
    return () => this._endedCallbacks.delete(cb);
  }

  // --------------------------------------------------------------------------
  // Pattern data access (read/write via WASM bridge)
  // --------------------------------------------------------------------------

  /** Get pattern data for a specific part index. Returns array of 128 rows. */
  getPatternData(partIdx: number): Promise<Array<{ note: number; inst: number; fx: number[] }>> {
    return new Promise((resolve) => {
      if (!this.workletNode) { resolve([]); return; }
      const requestId = `pat-${this._requestId++}`;
      this._patternCallbacks.set(requestId, (data) => {
        this._patternCallbacks.delete(requestId);
        resolve(data.rows);
      });
      this.workletNode.port.postMessage({ type: 'get-pattern-data', partIdx, requestId });
    });
  }

  /** Set a single cell in a pattern. Only provided fields are updated. */
  setPatternCell(partIdx: number, row: number, cell: { note?: number; inst?: number; fx?: number[] }): void {
    this.workletNode?.port.postMessage({
      type: 'set-pattern-cell',
      partIdx,
      row,
      note: cell.note,
      inst: cell.inst,
      fx: cell.fx,
    });
  }

  /** Request song info (numParts, numChannels, numInstruments). */
  getSongInfo(): Promise<{ numParts: number; numChannels: number; numInstruments: number }> {
    return new Promise((resolve) => {
      if (!this.workletNode) { resolve({ numParts: 0, numChannels: 0, numInstruments: 0 }); return; }
      const handler = (event: MessageEvent) => {
        if (event.data.type === 'song-info') {
          this.workletNode!.port.removeEventListener('message', handler);
          resolve(event.data);
        }
      };
      this.workletNode.port.addEventListener('message', handler);
      this.workletNode.port.postMessage({ type: 'get-song-info' });
    });
  }

  // --------------------------------------------------------------------------
  // Instrument parameter access (read/write via WASM bridge)
  // --------------------------------------------------------------------------

  readInstAll(instIdx: number, offsets: Record<string, number>, sizes?: Record<string, number>): Promise<Record<string, number>> {
    return new Promise((resolve) => {
      if (!this.workletNode) { resolve({}); return; }
      const handler = (event: MessageEvent) => {
        if (event.data.type === 'inst-all' && event.data.instIdx === instIdx) {
          this.workletNode!.port.removeEventListener('message', handler);
          resolve(event.data.data);
        }
      };
      this.workletNode.port.addEventListener('message', handler);
      this.workletNode.port.postMessage({ type: 'read-inst-all', instIdx, offsets, sizes });
    });
  }

  getInstOffsets(): Promise<{ offsets: number[]; instSizeof: number }> {
    return new Promise((resolve) => {
      if (!this.workletNode) { resolve({ offsets: [], instSizeof: 0 }); return; }
      const handler = (event: MessageEvent) => {
        if (event.data.type === 'inst-offsets') {
          this.workletNode!.port.removeEventListener('message', handler);
          resolve({ offsets: event.data.offsets, instSizeof: event.data.instSizeof });
        }
      };
      this.workletNode.port.addEventListener('message', handler);
      this.workletNode.port.postMessage({ type: 'get-inst-offsets' });
    });
  }

  writeInstField(instIdx: number, offset: number, size: number, value: number): void {
    this.workletNode?.port.postMessage({ type: 'write-inst-field', instIdx, offset, size, value });
  }

  setEffectFlag(instIdx: number, fxIndex: number, value: boolean): void {
    this.workletNode?.port.postMessage({ type: 'set-effect-flag', instIdx, fxIndex, value: value ? 1 : 0 });
  }

  // --------------------------------------------------------------------------
  // Arpeggio table access (read/write via WASM bridge)
  // --------------------------------------------------------------------------

  /** Read the instrument's arpeggio config (table index, speed, groove). */
  readInstArpConfig(instIdx: number): Promise<{ table: number; speed: number; groove: number; numArps: number }> {
    return new Promise((resolve) => {
      if (!this.workletNode) { resolve({ table: -1, speed: 0, groove: 0, numArps: 0 }); return; }
      const handler = (event: MessageEvent) => {
        if (event.data.type === 'inst-arp-config' && event.data.instIdx === instIdx) {
          this.workletNode!.port.removeEventListener('message', handler);
          resolve({ table: event.data.table, speed: event.data.speed, groove: event.data.groove, numArps: event.data.numArps });
        }
      };
      this.workletNode.port.addEventListener('message', handler);
      this.workletNode.port.postMessage({ type: 'get-inst-arp-config', instIdx });
    });
  }

  /** Read a full arpeggio table. Returns Promise with rows array. */
  readArpTable(arpIdx: number): Promise<{ length: number; rows: MusicLineArpEntry[] }> {
    return new Promise((resolve) => {
      if (!this.workletNode) { resolve({ length: 0, rows: [] }); return; }
      const requestId = `arp-${this._requestId++}`;
      this._patternCallbacks.set(requestId, (data) => {
        this._patternCallbacks.delete(requestId);
        resolve({ length: data.length, rows: data.rows });
      });
      this.workletNode.port.postMessage({ type: 'get-arp-data', arpIdx, requestId });
    });
  }

  /** Write a single field in an arpeggio entry (fire-and-forget). */
  writeArpEntry(arpIdx: number, row: number, fieldIdx: number, value: number): void {
    this.workletNode?.port.postMessage({ type: 'set-arp-entry', arpIdx, row, fieldIdx, value });
  }

  // --------------------------------------------------------------------------
  // Channel mute control (maps to m_ChannelsOn bitfield in WASM)
  // --------------------------------------------------------------------------

  /** Set a single channel on (unmuted) or off (muted). ch is 0-based. */
  setChannelOn(ch: number, on: boolean): void {
    this.workletNode?.port.postMessage({ type: 'set-channel-on', channel: ch, on });
  }

  /** Get the current channel-on bitmask (8 bits). Returns via callback. */
  getChannelsOn(): Promise<number> {
    return new Promise((resolve) => {
      if (!this.workletNode) { resolve(0xFF); return; }
      const handler = (event: MessageEvent) => {
        if (event.data.type === 'channels-on') {
          this.workletNode!.port.removeEventListener('message', handler);
          resolve(event.data.mask);
        }
      };
      this.workletNode.port.addEventListener('message', handler);
      this.workletNode.port.postMessage({ type: 'get-channels-on' });
    });
  }

  override dispose(): void {
    // Original used stop() + disconnect() (no 'dispose' message). Preserve.
    this._disposed = true;
    this.stop();
    endWorklet(this.workletNode);
    this.workletNode = null;
    this._positionCallbacks.clear();
    this._endedCallbacks.clear();
    if (MusicLineEngine.instance === this) {
      MusicLineEngine.instance = null;
    }
  }
}
