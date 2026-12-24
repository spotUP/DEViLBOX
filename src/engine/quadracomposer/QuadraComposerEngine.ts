/**
 * QuadraComposerEngine.ts — Singleton WASM engine wrapper for QuadraComposer replayer
 * Whole-song replayer: loads entire file, WASM handles sequencing + audio.
 * Follows the BdEngine/SonicArrangerEngine pattern.
 */

import { qcLiveCellFields } from '@/engine/uade/encoders/QuadraComposerEncoder';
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

export function quadracomposerTransform(code: string): string {
  return code
    .replace(/import\.meta\.url/g, "'.'")
    .replace(/export\s+default\s+\w+;?/g, '')
    .replace(/self\.location\.href/g, "'.'")
    .replace(/_scriptName=globalThis\.document\?\.currentScript\?\.src/, '_scriptName="."')
    .replace(/var\s+wasmBinary;/, 'var wasmBinary = Module["wasmBinary"];')
    .replace('HEAPU8=new Uint8Array(b);', 'HEAPU8=Module["HEAPU8"]=new Uint8Array(b);')
    .replace('HEAPF32=new Float32Array(b);', 'HEAPF32=Module["HEAPF32"]=new Float32Array(b);');
}

export class QuadraComposerEngine extends WASMChannelOutputsEngine {
  private readonly _positions = new PositionCallbacks();
  /** The worklet narrows its Amiga L/R mix by the stereo separation setting (worklets/channel-outputs.js). */
  protected override supportsStereoSeparation(): boolean { return true; }

  private static instance: QuadraComposerEngine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  private _songEndCallback: (() => void) | null = null;

  private constructor() {
    super();
    this.initialize(QuadraComposerEngine.cache);
  }

  static getInstance(): QuadraComposerEngine {
    if (QuadraComposerEngine.instance && !QuadraComposerEngine.instance._disposed) {
      try {
        const currentCtx = getDevilboxAudioContext();
        if (QuadraComposerEngine.instance.audioContext !== currentCtx) {
          QuadraComposerEngine.instance.dispose();
        }
      } catch { /* context not yet set */ }
    }
    if (!QuadraComposerEngine.instance || QuadraComposerEngine.instance._disposed) {
      QuadraComposerEngine.instance = new QuadraComposerEngine();
    }
    return QuadraComposerEngine.instance;
  }

  static hasInstance(): boolean {
    return !!QuadraComposerEngine.instance && !QuadraComposerEngine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'quadracomposer',
      workletFile: 'QuadraComposer.worklet.js',
      wasmFile: 'QuadraComposer.wasm',
      jsFile: 'QuadraComposer.js',
      transformJS: quadracomposerTransform,
      workletCacheBust: true,
    };
  }

  protected createNode(): void {
    const ctx = this.audioContext;
    this.workletNode = new AudioWorkletNode(ctx, 'quadracomposer-processor', channelOutputNodeOptions(4));

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          console.log('[QuadraComposerEngine] WASM ready');
          this.markNodeReady();
          if (this._resolveInit) { this._resolveInit(); this._resolveInit = null; }
          break;
        case 'moduleLoaded':
          this.settleModuleLoad();
          useOscilloscopeStore.getState().setChipInfo(4, 0, ['Paula 0', 'Paula 1', 'Paula 2', 'Paula 3']);
          console.log('[QuadraComposerEngine] Module loaded, subsongs:', data.subsongCount);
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
          console.error('[QuadraComposerEngine]', data.message);
          this.failModuleLoad(String(data.message ?? 'module load failed'));
          break;
      }
    };

    this.workletNode.port.postMessage({
      type: 'init', sampleRate: ctx.sampleRate,
      wasmBinary: QuadraComposerEngine.cache.wasmBinary, jsCode: QuadraComposerEngine.cache.jsCode,
    });
    this.workletNode.connect(this.output, 0);
  }

  async loadTune(buffer: ArrayBuffer): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('QuadraComposerEngine not initialized');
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

  get keyVoicePerInstrument(): boolean { return true; }

  /** Keyboard preview on a voice of its own (0-based instrument, Amiga period, velocity 0-64); holds the song tick until the last noteOff. */
  noteOn(instrument: number, period: number, velocity: number, atTime?: number): void {
    this.postKey({ type: 'noteOn', atTime, instrument, period, velocity });
  }

  /** Lets go of one instrument's key, or of every key without `instrument`. */
  noteOff(atTime?: number, instrument?: number): void {
    this.postKey({ type: 'noteOff', atTime, instrument });
  }

  setMuteMask(mask: number): void {
    this.workletNode?.port.postMessage({ type: 'setChannelMask', mask });
  }

  onSongEnd(callback: () => void): void { this._songEndCallback = callback; }

  /**
   * Edit a pattern cell in the WASM replayer. The arguments are the grid cell's (XM note, instrument, effect type and
   * parameter); the replayer takes the module's own fields (qc_set_cell: sample, note byte 0-35, effect, argument),
   * the same bytes the encoder writes to the file.
   */
  setCell(index: number, row: number, channel: number, note: number, instrument: number, effect: number, effectArg: number): void {
    const f = qcLiveCellFields({ note, instrument, effTyp: effect, eff: effectArg });
    this.workletNode?.port.postMessage({ type: 'setCell', index, row, channel, sample: f.sample, note: f.note, effect: f.effect, effectArg: f.effectArg });
  }

  /** Set an instrument parameter by name */
  setInstrumentParam(instrument: number, param: string, value: number): void {
    this.workletNode?.port.postMessage({ type: 'setInstrumentParam', instrument, param, value });
  }

  /** The row and song-order index the replayer is on, as the grid shows them. */
  onPositionUpdate(cb: (update: EnginePositionUpdate) => void): () => void { return this._positions.add(cb); }

  override dispose(): void {
    this._positions.clear();
    super.dispose();
    if (QuadraComposerEngine.instance === this) QuadraComposerEngine.instance = null;
  }
}
