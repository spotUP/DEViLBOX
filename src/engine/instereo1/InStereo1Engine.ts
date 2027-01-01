/**
 * InStereo1Engine.ts — Singleton WASM engine wrapper for InStereo1 replayer
 * Whole-song replayer: loads entire file, WASM handles sequencing + audio.
 * Follows the BdEngine/SonicArrangerEngine pattern.
 */

import { useOscilloscopeStore } from '@stores/useOscilloscopeStore';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import {
  WASMChannelOutputsEngine,
  channelOutputNodeOptions,
  createWASMAssetsCache,
  type WASMAssetsCache,
  type WASMLoaderConfig,
} from '@engine/wasm/WASMSingletonBase';

export function instereo1Transform(code: string): string {
  return code
    .replace(/import\.meta\.url/g, "'.'")
    .replace(/export\s+default\s+\w+;?/g, '')
    .replace(/self\.location\.href/g, "'.'")
    .replace(/_scriptName=globalThis\.document\?\.currentScript\?\.src/, '_scriptName="."')
    .replace(/var\s+wasmBinary;/, 'var wasmBinary = Module["wasmBinary"];')
    .replace('HEAPU8=new Uint8Array(b);', 'HEAPU8=Module["HEAPU8"]=new Uint8Array(b);')
    .replace('HEAPF32=new Float32Array(b);', 'HEAPF32=Module["HEAPF32"]=new Float32Array(b);');
}

export interface InStereo1PositionUpdate {
  songPos: number;
  row: number;
}

export class InStereo1Engine extends WASMChannelOutputsEngine {
  /** The worklet narrows its Amiga L/R mix by the stereo separation setting (worklets/channel-outputs.js). */
  protected override supportsStereoSeparation(): boolean { return true; }

  private static instance: InStereo1Engine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  private _songEndCallback: (() => void) | null = null;
  private _positionCallbacks: Set<(update: InStereo1PositionUpdate) => void> = new Set();

  private constructor() {
    super();
    this.initialize(InStereo1Engine.cache);
  }

  static getInstance(): InStereo1Engine {
    if (InStereo1Engine.instance && !InStereo1Engine.instance._disposed) {
      try {
        const currentCtx = getDevilboxAudioContext();
        if (InStereo1Engine.instance.audioContext !== currentCtx) {
          InStereo1Engine.instance.dispose();
        }
      } catch { /* context not yet set */ }
    }
    if (!InStereo1Engine.instance || InStereo1Engine.instance._disposed) {
      InStereo1Engine.instance = new InStereo1Engine();
    }
    return InStereo1Engine.instance;
  }

  static hasInstance(): boolean {
    return !!InStereo1Engine.instance && !InStereo1Engine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'instereo1',
      workletFile: 'InStereo1.worklet.js',
      wasmFile: 'InStereo1.wasm',
      jsFile: 'InStereo1.js',
      transformJS: instereo1Transform,
      workletCacheBust: true,
    };
  }

  protected createNode(): void {
    const ctx = this.audioContext;
    this.workletNode = new AudioWorkletNode(ctx, 'instereo1-processor', channelOutputNodeOptions(4));

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          console.log('[InStereo1Engine] WASM ready');
          this.markNodeReady();
          if (this._resolveInit) { this._resolveInit(); this._resolveInit = null; }
          break;
        case 'moduleLoaded':
          this.settleModuleLoad();
          useOscilloscopeStore.getState().setChipInfo(4, 0, ['Paula 0', 'Paula 1', 'Paula 2', 'Paula 3']);
          console.log('[InStereo1Engine] Module loaded, subsongs:', data.subsongCount);
          break;
        case 'oscData':
          useOscilloscopeStore.getState().updateChannelData(data.channels, data.frame, data.sampleRate);
          break;
        case 'position':
          for (const cb of this._positionCallbacks) cb({ songPos: data.songPos, row: data.row });
          break;
        case 'songEnd':
          this._songEndCallback?.();
          break;
        case 'error':
          console.error('[InStereo1Engine]', data.message);
          this.failModuleLoad(String(data.message ?? 'module load failed'));
          break;
      }
    };

    this.workletNode.port.postMessage({
      type: 'init', sampleRate: ctx.sampleRate,
      wasmBinary: InStereo1Engine.cache.wasmBinary, jsCode: InStereo1Engine.cache.jsCode,
    });
    this.workletNode.connect(this.output, 0);
  }

  async loadTune(buffer: ArrayBuffer): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('InStereo1Engine not initialized');
    const answered = this.beginModuleLoad();
    this.workletNode.port.postMessage({ type: 'loadModule', moduleData: buffer });
    await answered;
  }

  /** Swap the playing module for an edited one without restarting: the worklet runs it silently up to the position played. */
  swapModule(buffer: ArrayBuffer): void {
    this.workletNode?.port.postMessage({ type: 'swapModule', moduleData: buffer });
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

  /** Hand the worklet the song's bytes for its keyboard copy of the module, or a one-instrument module and the `song` it is in. */
  previewLoad(buffer: ArrayBuffer, song?: number): void {
    this.postKey({ type: 'previewLoad', buffer, song });
  }
  /** Each `key` (the instrument's id in the song) has its own voice (public/shared/keyVoices.js). */
  readonly keyVoicePerInstrument = true;
  /** One key: the 1-based instrument at the replayer's note (index into its period table, 1-108). */
  noteOn(instrument: number, note: number, atTime?: number, key?: number): void {
    this.postKey({ type: 'noteOn', atTime, instrument, note, key });
  }
  /** Lets go of `key`, of every key without it. */
  noteOff(atTime?: number, key?: number): void { this.postKey({ type: 'noteOff', atTime, key }); }

  onSongEnd(callback: () => void): void { this._songEndCallback = callback; }

  /** The replayer's song position (the grid's pattern index) and row, as it moves. */
  onPositionUpdate(cb: (update: InStereo1PositionUpdate) => void): () => void {
    this._positionCallbacks.add(cb);
    return () => { this._positionCallbacks.delete(cb); };
  }


  /** Set an instrument parameter by name */
  setInstrumentParam(instrument: number, param: string, value: number): void {
    this.workletNode?.port.postMessage({ type: 'setInstrumentParam', instrument, param, value });
  }

  /** The same key on the keyboard copy only (the song is untouched). */
  previewSetInstrumentParam(instrument: number, param: string, value: number, key?: number): void {
    this.workletNode?.port.postMessage({ type: 'setInstrumentParam', preview: true, instrument, param, value, key });
  }

  override dispose(): void {
    super.dispose();
    this._positionCallbacks.clear();
    if (InStereo1Engine.instance === this) InStereo1Engine.instance = null;
  }
}
