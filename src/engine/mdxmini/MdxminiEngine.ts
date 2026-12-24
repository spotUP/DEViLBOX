/**
 * MdxminiEngine.ts - Singleton WASM engine wrapper for mdxmini MDX player
 *
 * Follows the Sc68Engine/ZxtuneEngine singleton pattern.
 * Plays Sharp X68000 MDX files with built-in YM2151 emulation.
 */

import { getDevilboxAudioContext } from "@/utils/audio-context";
import {
  WASMSingletonBase,
  createWASMAssetsCache,
  type WASMAssetsCache,
  type WASMLoaderConfig,
} from '@engine/wasm/WASMSingletonBase';
import { PositionCallbacks, type EnginePositionUpdate } from '@engine/wasm/PositionCallbacks';
import { mdxGridClock } from '@lib/import/formats/MDXParser';

export class MdxminiEngine extends WASMSingletonBase {
  private static instance: MdxminiEngine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();
  private readonly _positions = new PositionCallbacks();

  private constructor() {
    super();
    this.initialize(MdxminiEngine.cache);
  }

  static getInstance(): MdxminiEngine {
    // AudioContext-swap guard (see JamCrackerEngine:48-63 for the reference).
    // Without this, the engine stays attached to a dead context on HMR /
    // iOS suspend / page reload and goes silent with no error.
    const currentCtx = getDevilboxAudioContext();
    if (
      !MdxminiEngine.instance ||
      MdxminiEngine.instance._disposed ||
      MdxminiEngine.instance.audioContext !== currentCtx
    ) {
      if (MdxminiEngine.instance && !MdxminiEngine.instance._disposed) {
        MdxminiEngine.instance.dispose();
      }
      MdxminiEngine.instance = new MdxminiEngine();
    }
    return MdxminiEngine.instance;
  }

  static hasInstance(): boolean {
    return !!MdxminiEngine.instance && !MdxminiEngine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'mdxmini',
      workletFile: 'Mdxmini.worklet.js',
      wasmFile: 'Mdxmini.wasm',
      jsFile: 'Mdxmini.js',
    };
  }

  protected createNode(): void {
    const ctx = this.audioContext;
    this.workletNode = new AudioWorkletNode(ctx, 'mdxmini-processor', {
      outputChannelCount: [2], numberOfOutputs: 1,
    });

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          console.log('[MdxminiEngine] WASM ready');
          if (this._resolveInit) { this._resolveInit(); this._resolveInit = null; }
          break;
        case 'moduleLoaded':
          this.settleModuleLoad();
          console.log('[MdxminiEngine] MDX module loaded');
          break;
        case 'pdxLoaded':
          console.log('[MdxminiEngine] PDX samples loaded');
          break;
        case 'position':
          this._positions.emit(data);
          break;
        case 'error':
          console.error('[MdxminiEngine]', data.message);
          this.failModuleLoad(String(data.message ?? 'module load failed'));
          break;
      }
    };

    this.workletNode.port.postMessage({
      type: 'init', sampleRate: ctx.sampleRate,
      wasmBinary: MdxminiEngine.cache.wasmBinary, jsCode: MdxminiEngine.cache.jsCode,
    });
    this.workletNode.connect(this.output);
  }

  /** `pdx`: the PDX bank the MDX header names; mdxmini_wasm_load_pdx needs the MDX loaded first. */
  async loadTune(buffer: ArrayBuffer, pdx?: ArrayBuffer): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('MdxminiEngine not initialized');
    const answered = this.beginModuleLoad();
    this.workletNode.port.postMessage({ type: 'loadModule', moduleData: buffer, grid: mdxGridClock(buffer) });
    await answered;
    if (pdx) await this.loadPdx(pdx);
  }

  /** An edited song takes the place of the playing one at the position it has reached. */
  swapModule(buffer: ArrayBuffer, pdx?: ArrayBuffer): void {
    this.workletNode?.port.postMessage({ type: 'swapModule', moduleData: buffer, pdxData: pdx, grid: mdxGridClock(buffer) });
  }

  async loadPdx(buffer: ArrayBuffer): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('MdxminiEngine not initialized');
    this.workletNode.port.postMessage({ type: 'loadPdx', pdxData: buffer });
  }

  play(): void { /* MDX starts playing immediately on load */ }

  /** Bit N set = track N audible (0-7 FM, 8-15 PCM) - the mixer's solo/mute (ledger F25). */
  setMuteMask(mask: number): void {
    this.workletNode?.port.postMessage({ type: 'setMuteMask', mask });
  }
  stop(): void { this.workletNode?.port.postMessage({ type: 'stop' }); }
  pause(): void { this.workletNode?.port.postMessage({ type: 'stop' }); }

  /** The replayer's own row and order position; NativeEngineRouting wires it to the pattern editor's playhead. */
  onPositionUpdate(cb: (update: EnginePositionUpdate) => void): () => void { return this._positions.add(cb); }

  override dispose(): void {
    this._positions.clear();
    super.dispose();
    if (MdxminiEngine.instance === this) MdxminiEngine.instance = null;
  }
}
