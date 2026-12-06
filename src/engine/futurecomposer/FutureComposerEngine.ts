/**
 * FutureComposerEngine.ts — Singleton WASM engine wrapper for FutureComposer replayer
 * Whole-song replayer: loads entire file, WASM handles sequencing + audio.
 * Follows the BdEngine/SonicArrangerEngine pattern.
 */

import { PositionCallbacks, type EnginePositionUpdate } from '@engine/wasm/PositionCallbacks';
import { useOscilloscopeStore } from '@stores/useOscilloscopeStore';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import {
  WASMChannelOutputsEngine,
  channelOutputNodeOptions,
  createWASMAssetsCache,
  type WASMAssetsCache,
  type WASMLoaderConfig,
} from '@engine/wasm/WASMSingletonBase';

function futurecomposerTransform(code: string): string {
  return code
    .replace(/import\.meta\.url/g, "'.'")
    .replace(/export\s+default\s+\w+;?/g, '')
    .replace(/self\.location\.href/g, "'.'")
    .replace(/_scriptName=globalThis\.document\?\.currentScript\?\.src/, '_scriptName="."')
    .replace(/var\s+wasmBinary;/, 'var wasmBinary = Module["wasmBinary"];')
    .replace('HEAPU8=new Uint8Array(b);', 'HEAPU8=Module["HEAPU8"]=new Uint8Array(b);')
    .replace('HEAPF32=new Float32Array(b);', 'HEAPF32=Module["HEAPF32"]=new Float32Array(b);');
}

export class FutureComposerEngine extends WASMChannelOutputsEngine {
  /** The worklet narrows its Amiga L/R mix by the stereo separation setting (worklets/channel-outputs.js). */
  protected override supportsStereoSeparation(): boolean { return true; }

  private static instance: FutureComposerEngine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  private readonly _positions = new PositionCallbacks();

  private _songEndCallback: (() => void) | null = null;

  private constructor() {
    super();
    this.initialize(FutureComposerEngine.cache);
  }

  static getInstance(): FutureComposerEngine {
    if (FutureComposerEngine.instance && !FutureComposerEngine.instance._disposed) {
      try {
        const currentCtx = getDevilboxAudioContext();
        if (FutureComposerEngine.instance.audioContext !== currentCtx) {
          FutureComposerEngine.instance.dispose();
        }
      } catch { /* context not yet set */ }
    }
    if (!FutureComposerEngine.instance || FutureComposerEngine.instance._disposed) {
      FutureComposerEngine.instance = new FutureComposerEngine();
    }
    return FutureComposerEngine.instance;
  }

  static hasInstance(): boolean {
    return !!FutureComposerEngine.instance && !FutureComposerEngine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'futurecomposer',
      workletFile: 'FutureComposer.worklet.js',
      wasmFile: 'FutureComposer.wasm',
      jsFile: 'FutureComposer.js',
      transformJS: futurecomposerTransform,
      workletCacheBust: true,
    };
  }

  protected createNode(): void {
    const ctx = this.audioContext;
    this.workletNode = new AudioWorkletNode(ctx, 'futurecomposer-processor', channelOutputNodeOptions(4));

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          console.log('[FutureComposerEngine] WASM ready');
          this.markNodeReady();
          if (this._resolveInit) { this._resolveInit(); this._resolveInit = null; }
          break;
        case 'moduleLoaded':
          this.settleModuleLoad();
          useOscilloscopeStore.getState().setChipInfo(4, 0, ['Paula 0', 'Paula 1', 'Paula 2', 'Paula 3']);
          console.log('[FutureComposerEngine] Module loaded, subsongs:', data.subsongCount);
          break;
        case 'oscData':
          useOscilloscopeStore.getState().updateChannelData(data.channels, data.frame, data.sampleRate);
          break;
        case 'songEnd':
          this._songEndCallback?.();
          break;
        case 'position':
          this._positions.emit(data);
          break;
        case 'error':
          console.error('[FutureComposerEngine]', data.message);
          this.failModuleLoad(String(data.message ?? 'module load failed'));
          break;
      }
    };

    this.workletNode.port.postMessage({
      type: 'init', sampleRate: ctx.sampleRate,
      wasmBinary: FutureComposerEngine.cache.wasmBinary, jsCode: FutureComposerEngine.cache.jsCode,
    });
    this.workletNode.connect(this.output, 0);
  }

  async loadTune(buffer: ArrayBuffer): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('FutureComposerEngine not initialized');
    const answered = this.beginModuleLoad();
    this.workletNode.port.postMessage({ type: 'loadModule', moduleData: buffer });
    await answered;
  }

  play(): void {
    this.workletNode?.port.postMessage({ type: 'play' });
    this.afterPlay();
  }
  stop(): void { this.workletNode?.port.postMessage({ type: 'stop' }); }
  pause(): void { this.workletNode?.port.postMessage({ type: 'pause' }); }

  setMuteMask(mask: number): void {
    this.workletNode?.port.postMessage({ type: 'setChannelMask', mask });
  }

  onSongEnd(callback: () => void): void { this._songEndCallback = callback; }

  /** Play Pattern: the replayer loops sequence positions `start`..`end` (inclusive) itself; null clears it. */
  setPatternLoop(range: { start: number; end: number } | null): void {
    this.workletNode?.port.postMessage({ type: 'setLoop', range });
  }

  /** Write one cell of an FC pattern (fc_set_cell): `note` and `instrument` are the stored note and val bytes. */
  setTrackCell(index: number, row: number, note: number, instrument: number): void {
    this.workletNode?.port.postMessage({ type: 'setTrackCell', index, row, note, instrument });
  }

  /** Set an instrument parameter by name */
  setInstrumentParam(instrument: number, param: string, value: number): void {
    this.workletNode?.port.postMessage({ type: 'setInstrumentParam', instrument, param, value });
  }

  /** Write bytes of an instrument's 64-byte volume sequence (fc_set_vol_byte); `instrument` is the 0-based file index. */
  setVolBytes(instrument: number, offset: number, bytes: number[]): void {
    this.workletNode?.port.postMessage({ type: 'setVolBytes', instrument, offset, bytes });
  }

  /** Write bytes of a 64-byte frequency sequence (fc_set_frq_byte); `seq` is the 0-based file index. */
  setFrqBytes(seq: number, offset: number, bytes: number[]): void {
    this.workletNode?.port.postMessage({ type: 'setFrqBytes', seq, offset, bytes });
  }

  /** The row and song-order index the replayer is on, as the grid shows them. */
  onPositionUpdate(cb: (update: EnginePositionUpdate) => void): () => void {
    return this._positions.add(cb);
  }

  override dispose(): void {
    this._positions.clear();
    super.dispose();
    if (FutureComposerEngine.instance === this) FutureComposerEngine.instance = null;
  }
}
