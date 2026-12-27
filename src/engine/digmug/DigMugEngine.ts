/**
 * DigMugEngine.ts — Singleton WASM engine wrapper for DigMug replayer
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

function digmugTransform(code: string): string {
  return code
    .replace(/import\.meta\.url/g, "'.'")
    .replace(/export\s+default\s+\w+;?/g, '')
    .replace(/self\.location\.href/g, "'.'")
    .replace(/_scriptName=globalThis\.document\?\.currentScript\?\.src/, '_scriptName="."')
    .replace(/var\s+wasmBinary;/, 'var wasmBinary = Module["wasmBinary"];')
    .replace('HEAPU8=new Uint8Array(b);', 'HEAPU8=Module["HEAPU8"]=new Uint8Array(b);')
    .replace('HEAPF32=new Float32Array(b);', 'HEAPF32=Module["HEAPF32"]=new Float32Array(b);');
}

export class DigMugEngine extends WASMChannelOutputsEngine {
  /** The worklet narrows its Amiga L/R mix by the stereo separation setting (worklets/channel-outputs.js). */
  protected override supportsStereoSeparation(): boolean { return true; }

  private static instance: DigMugEngine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  private readonly _positions = new PositionCallbacks();

  private _songEndCallback: (() => void) | null = null;

  private constructor() {
    super();
    this.initialize(DigMugEngine.cache);
  }

  static getInstance(): DigMugEngine {
    if (DigMugEngine.instance && !DigMugEngine.instance._disposed) {
      try {
        const currentCtx = getDevilboxAudioContext();
        if (DigMugEngine.instance.audioContext !== currentCtx) {
          DigMugEngine.instance.dispose();
        }
      } catch { /* context not yet set */ }
    }
    if (!DigMugEngine.instance || DigMugEngine.instance._disposed) {
      DigMugEngine.instance = new DigMugEngine();
    }
    return DigMugEngine.instance;
  }

  static hasInstance(): boolean {
    return !!DigMugEngine.instance && !DigMugEngine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'digmug',
      workletFile: 'DigMug.worklet.js',
      wasmFile: 'DigMug.wasm',
      jsFile: 'DigMug.js',
      transformJS: digmugTransform,
      workletCacheBust: true,
    };
  }

  protected createNode(): void {
    const ctx = this.audioContext;
    this.workletNode = new AudioWorkletNode(ctx, 'digmug-processor', channelOutputNodeOptions(4));

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          console.log('[DigMugEngine] WASM ready');
          this.markNodeReady();
          if (this._resolveInit) { this._resolveInit(); this._resolveInit = null; }
          break;
        case 'moduleLoaded':
          this.settleModuleLoad();
          useOscilloscopeStore.getState().setChipInfo(4, 0, ['Paula 0', 'Paula 1', 'Paula 2', 'Paula 3']);
          console.log('[DigMugEngine] Module loaded, subsongs:', data.subsongCount);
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
          console.error('[DigMugEngine]', data.message);
          this.failModuleLoad(String(data.message ?? 'module load failed'));
          break;
      }
    };

    this.workletNode.port.postMessage({
      type: 'init', sampleRate: ctx.sampleRate,
      wasmBinary: DigMugEngine.cache.wasmBinary, jsCode: DigMugEngine.cache.jsCode,
    });
    this.workletNode.connect(this.output, 0);
  }

  async loadTune(buffer: ArrayBuffer): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('DigMugEngine not initialized');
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
    this.previewParams.clear();
    this.postKey({ type: 'previewLoad', buffer });
  }
  /** Each `key` (the instrument's id in the song) has its own voice (public/shared/keyVoices.js). */
  readonly keyVoicePerInstrument = true;
  /** One key: the 1-based instrument (the cell's sample byte) at the replayer's note byte. */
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

  /** What the keyboard copy already has: a key sends hundreds of table values, and only the changed ones need to go. */
  private readonly previewParams = new Map<string, number>();
  /** The same key on the keyboard copy only (a preset-bank instrument's params; the song is untouched). */
  previewSetInstrumentParam(instrument: number, param: string, value: number, key?: number): void {
    if (!this.workletNode) return;
    if (key === undefined) {
      if (this.previewParams.get(`${instrument}:${param}`) === value) return;
      this.previewParams.set(`${instrument}:${param}`, value);
    }
    this.workletNode.port.postMessage({ type: 'setInstrumentParam', preview: true, instrument, param, value, key });
  }

  /** The row and song-order index the replayer is on, as the grid shows them. */
  onPositionUpdate(cb: (update: EnginePositionUpdate) => void): () => void {
    return this._positions.add(cb);
  }

  override dispose(): void {
    this._positions.clear();
    super.dispose();
    if (DigMugEngine.instance === this) DigMugEngine.instance = null;
  }
}
