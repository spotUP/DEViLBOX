/**
 * DeltaMusic2Engine.ts — Singleton WASM engine wrapper for DeltaMusic2 replayer
 * Whole-song replayer: loads entire file, WASM handles sequencing + audio.
 * Follows the BdEngine/SonicArrangerEngine pattern.
 */

import { useOscilloscopeStore } from '@stores/useOscilloscopeStore';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { PositionCallbacks, type EnginePositionUpdate } from '@engine/wasm/PositionCallbacks';
import {
  WASMChannelOutputsEngine,
  channelOutputNodeOptions,
  createWASMAssetsCache,
  type WASMAssetsCache,
  type WASMLoaderConfig,
} from '@engine/wasm/WASMSingletonBase';

function deltamusic2Transform(code: string): string {
  return code
    .replace(/import\.meta\.url/g, "'.'")
    .replace(/export\s+default\s+\w+;?/g, '')
    .replace(/self\.location\.href/g, "'.'")
    .replace(/_scriptName=globalThis\.document\?\.currentScript\?\.src/, '_scriptName="."')
    .replace(/var\s+wasmBinary;/, 'var wasmBinary = Module["wasmBinary"];')
    .replace('HEAPU8=new Uint8Array(b);', 'HEAPU8=Module["HEAPU8"]=new Uint8Array(b);')
    .replace('HEAPF32=new Float32Array(b);', 'HEAPF32=Module["HEAPF32"]=new Float32Array(b);');
}

export class DeltaMusic2Engine extends WASMChannelOutputsEngine {
  private readonly _positions = new PositionCallbacks();
  /** The worklet narrows its Amiga L/R mix by the stereo separation setting (worklets/channel-outputs.js). */
  protected override supportsStereoSeparation(): boolean { return true; }

  private static instance: DeltaMusic2Engine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  private _songEndCallback: (() => void) | null = null;

  private constructor() {
    super();
    this.initialize(DeltaMusic2Engine.cache);
  }

  static getInstance(): DeltaMusic2Engine {
    if (DeltaMusic2Engine.instance && !DeltaMusic2Engine.instance._disposed) {
      try {
        const currentCtx = getDevilboxAudioContext();
        if (DeltaMusic2Engine.instance.audioContext !== currentCtx) {
          DeltaMusic2Engine.instance.dispose();
        }
      } catch { /* context not yet set */ }
    }
    if (!DeltaMusic2Engine.instance || DeltaMusic2Engine.instance._disposed) {
      DeltaMusic2Engine.instance = new DeltaMusic2Engine();
    }
    return DeltaMusic2Engine.instance;
  }

  static hasInstance(): boolean {
    return !!DeltaMusic2Engine.instance && !DeltaMusic2Engine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'deltamusic2',
      workletFile: 'DeltaMusic2.worklet.js',
      wasmFile: 'DeltaMusic2.wasm',
      jsFile: 'DeltaMusic2.js',
      transformJS: deltamusic2Transform,
      workletCacheBust: true,
    };
  }

  protected createNode(): void {
    const ctx = this.audioContext;
    this.workletNode = new AudioWorkletNode(ctx, 'deltamusic2-processor', channelOutputNodeOptions(4));

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          console.log('[DeltaMusic2Engine] WASM ready');
          this.markNodeReady();
          if (this._resolveInit) { this._resolveInit(); this._resolveInit = null; }
          break;
        case 'moduleLoaded':
          this.settleModuleLoad();
          useOscilloscopeStore.getState().setChipInfo(4, 0, ['Paula 0', 'Paula 1', 'Paula 2', 'Paula 3']);
          console.log('[DeltaMusic2Engine] Module loaded, subsongs:', data.subsongCount);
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
          console.error('[DeltaMusic2Engine]', data.message);
          this.failModuleLoad(String(data.message ?? 'module load failed'));
          break;
      }
    };

    this.workletNode.port.postMessage({
      type: 'init', sampleRate: ctx.sampleRate,
      wasmBinary: DeltaMusic2Engine.cache.wasmBinary, jsCode: DeltaMusic2Engine.cache.jsCode,
    });
    this.workletNode.connect(this.output, 0);
  }

  async loadTune(buffer: ArrayBuffer): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('DeltaMusic2Engine not initialized');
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

  /** Hand the worklet the song's bytes for its keyboard copy of the module. */
  previewLoad(buffer: ArrayBuffer): void {
    this.postKey({ type: 'previewLoad', buffer });
  }
  /** Each `key` (the instrument's id in the song) has its own voice (public/shared/keyVoices.js). */
  readonly keyVoicePerInstrument = true;
  /** One key: the 0-based instrument at the replayer's note (a period-table index). */
  noteOn(instrument: number, note: number, atTime?: number, key?: number): void {
    this.postKey({ type: 'noteOn', atTime, instrument, note, key });
  }
  /** Lets go of `key`, of every key without it. */
  noteOff(atTime?: number, key?: number): void { this.postKey({ type: 'noteOff', atTime, key }); }

  onSongEnd(callback: () => void): void { this._songEndCallback = callback; }

  /** Edit a cell of the replayer's own track pool (its index and row, not the grid's pattern). */
  setTrackCell(index: number, row: number, note: number, instrument: number, arpeggio: number, effect: number, effectArg: number): void {
    this.workletNode?.port.postMessage({ type: 'setTrackCell', index, row, note, instrument, arpeggio, effect, effectArg });
  }

  /** Set an instrument parameter by name */
  setInstrumentParam(instrument: number, param: string, value: number): void {
    this.workletNode?.port.postMessage({ type: 'setInstrumentParam', instrument, param, value });
  }

  /** The same key on the keyboard copy only (a preset-bank instrument's params; the song is untouched). */
  previewSetInstrumentParam(instrument: number, param: string, value: number, key?: number): void {
    this.workletNode?.port.postMessage({ type: 'setInstrumentParam', preview: true, instrument, param, value, key });
  }

  /** The row and song-order index the replayer is on, as the grid shows them. */
  onPositionUpdate(cb: (update: EnginePositionUpdate) => void): () => void { return this._positions.add(cb); }

  override dispose(): void {
    this._positions.clear();
    super.dispose();
    if (DeltaMusic2Engine.instance === this) DeltaMusic2Engine.instance = null;
  }
}
