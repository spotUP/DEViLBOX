/**
 * OktalyzerEngine.ts — Singleton WASM engine wrapper for Oktalyzer replayer
 * Whole-song replayer: loads entire file, WASM handles sequencing + audio.
 * Follows the BdEngine/SonicArrangerEngine pattern.
 */

import { encodeOktalyzerCell } from '@/engine/uade/encoders/OktalyzerEncoder';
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

export function oktalyzerTransform(code: string): string {
  return code
    .replace(/import\.meta\.url/g, "'.'")
    .replace(/export\s+default\s+\w+;?/g, '')
    .replace(/self\.location\.href/g, "'.'")
    .replace(/_scriptName=globalThis\.document\?\.currentScript\?\.src/, '_scriptName="."')
    .replace(/var\s+wasmBinary;/, 'var wasmBinary = Module["wasmBinary"];')
    .replace('HEAPU8=new Uint8Array(b);', 'HEAPU8=Module["HEAPU8"]=new Uint8Array(b);')
    .replace('HEAPF32=new Float32Array(b);', 'HEAPF32=Module["HEAPF32"]=new Float32Array(b);');
}

export class OktalyzerEngine extends WASMChannelOutputsEngine {
  private static instance: OktalyzerEngine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  private readonly _positions = new PositionCallbacks();

  private _songEndCallback: (() => void) | null = null;

  private constructor() {
    super();
    this.initialize(OktalyzerEngine.cache);
  }

  static getInstance(): OktalyzerEngine {
    if (OktalyzerEngine.instance && !OktalyzerEngine.instance._disposed) {
      try {
        const currentCtx = getDevilboxAudioContext();
        if (OktalyzerEngine.instance.audioContext !== currentCtx) {
          OktalyzerEngine.instance.dispose();
        }
      } catch { /* context not yet set */ }
    }
    if (!OktalyzerEngine.instance || OktalyzerEngine.instance._disposed) {
      OktalyzerEngine.instance = new OktalyzerEngine();
    }
    return OktalyzerEngine.instance;
  }

  static hasInstance(): boolean {
    return !!OktalyzerEngine.instance && !OktalyzerEngine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'oktalyzer',
      workletFile: 'Oktalyzer.worklet.js',
      wasmFile: 'Oktalyzer.wasm',
      jsFile: 'Oktalyzer.js',
      transformJS: oktalyzerTransform,
      workletCacheBust: true,
    };
  }

  protected createNode(): void {
    const ctx = this.audioContext;
    // Output 0 is the mix; 1..4 isolation slots and 5..36 per-channel dub
    // sends (worklets/channel-outputs.js).
    this.workletNode = new AudioWorkletNode(ctx, 'oktalyzer-processor', channelOutputNodeOptions(8));

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          console.log('[OktalyzerEngine] WASM ready');
          this.markNodeReady();
          if (this._resolveInit) { this._resolveInit(); this._resolveInit = null; }
          break;
        case 'moduleLoaded':
          this.settleModuleLoad();
          useOscilloscopeStore.getState().setChipInfo(
            data.channels, 0, Array.from({ length: data.channels }, (_: unknown, i: number) => `Channel ${i + 1}`),
          );
          console.log('[OktalyzerEngine] Module loaded, subsongs:', data.subsongCount);
          break;
        case 'oscData':
          useOscilloscopeStore.getState().updateChannelData(data.channels, data.frame, data.sampleRate);
          break;
        case 'position':
          this._positions.emit(data);
          break;
        case 'songEnd':
          this._songEndCallback?.();
          break;
        case 'error':
          console.error('[OktalyzerEngine]', data.message);
          this.failModuleLoad(String(data.message ?? 'module load failed'));
          break;
      }
    };

    this.workletNode.port.postMessage({
      type: 'init', sampleRate: ctx.sampleRate,
      wasmBinary: OktalyzerEngine.cache.wasmBinary, jsCode: OktalyzerEngine.cache.jsCode,
    });
    this.workletNode.connect(this.output, 0);
  }

  async loadTune(buffer: ArrayBuffer): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('OktalyzerEngine not initialized');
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

  /** The row and song-order index the replayer is on, as the grid shows them. */
  onPositionUpdate(cb: (update: EnginePositionUpdate) => void): () => void {
    return this._positions.add(cb);
  }

  /** Edit a pattern cell in the WASM replayer. Takes the grid's terms; the replayer stores the module's own note index and effect command. */
  setCell(index: number, row: number, channel: number, note: number, instrument: number, effTyp: number, eff: number, _volume = 0): void {
    const raw = encodeOktalyzerCell({ note, instrument, volume: 0, effTyp, eff, effTyp2: 0, eff2: 0 });
    this.workletNode?.port.postMessage({ type: 'setCell', index, row, channel, note: raw[0], instrument: raw[1], effect: raw[2], effectArg: raw[3] });
  }

  /** Set an instrument parameter by name */
  setInstrumentParam(instrument: number, param: string, value: number): void {
    this.workletNode?.port.postMessage({ type: 'setInstrumentParam', instrument, param, value });
  }

  override dispose(): void {
    this._positions.clear();
    super.dispose();
    if (OktalyzerEngine.instance === this) OktalyzerEngine.instance = null;
  }
}
