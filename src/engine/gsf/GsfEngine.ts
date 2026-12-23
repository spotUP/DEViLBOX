/**
 * GsfEngine.ts - Singleton WASM engine wrapper for GSF (Game Boy Advance) playback.
 * The song is an ARM program; the mGBA core runs it (wasm/chip-players/gsf-wasm).
 */

import { getDevilboxAudioContext } from '@/utils/audio-context';
import {
  WASMSingletonBase,
  createWASMAssetsCache,
  type WASMAssetsCache,
  type WASMLoaderConfig,
} from '@engine/wasm/WASMSingletonBase';

export class GsfEngine extends WASMSingletonBase {
  private static instance: GsfEngine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  private readonly _songEndCbs = new Set<() => void>();

  private constructor() {
    super();
    this.initialize(GsfEngine.cache);
  }

  static getInstance(): GsfEngine {
    // AudioContext-swap guard (see JamCrackerEngine:48-63 for the reference).
    // Without this, the engine stays attached to a dead context on HMR /
    // iOS suspend / page reload and goes silent with no error.
    const currentCtx = getDevilboxAudioContext();
    if (
      !GsfEngine.instance ||
      GsfEngine.instance._disposed ||
      GsfEngine.instance.audioContext !== currentCtx
    ) {
      if (GsfEngine.instance && !GsfEngine.instance._disposed) {
        GsfEngine.instance.dispose();
      }
      GsfEngine.instance = new GsfEngine();
    }
    return GsfEngine.instance;
  }

  static hasInstance(): boolean {
    return !!GsfEngine.instance && !GsfEngine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'gsf',
      workletFile: 'Gsf.worklet.js',
      wasmFile: 'Gsf.wasm',
      jsFile: 'Gsf.js',
      workletCacheBust: true,
    };
  }

  protected createNode(): void {
    const ctx = this.audioContext;
    this.workletNode = new AudioWorkletNode(ctx, 'gsf-processor', {
      outputChannelCount: [2], numberOfOutputs: 1,
    });

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          console.log('[GsfEngine] WASM ready');
          if (this._resolveInit) { this._resolveInit(); this._resolveInit = null; }
          break;
        case 'moduleLoaded':
          this.settleModuleLoad();
          console.log('[GsfEngine] GSF module loaded');
          break;
        case 'songEnd':
          for (const cb of this._songEndCbs) cb();
          break;
        case 'error':
          console.error('[GsfEngine]', data.message);
          this.failModuleLoad(String(data.message ?? 'module load failed'));
          break;
      }
    };

    this.workletNode.port.postMessage({
      type: 'init', sampleRate: ctx.sampleRate,
      wasmBinary: GsfEngine.cache.wasmBinary, jsCode: GsfEngine.cache.jsCode,
    });
    this.workletNode.connect(this.output);
  }

  async loadTune(buffer: ArrayBuffer): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('GsfEngine not initialized');
    const answered = this.beginModuleLoad();
    this.workletNode.port.postMessage({ type: 'loadModule', moduleData: buffer });
    await answered;
  }

  play(): void { this.workletNode?.port.postMessage({ type: 'play' }); }
  stop(): void { this.workletNode?.port.postMessage({ type: 'stop' }); }
  pause(): void { this.workletNode?.port.postMessage({ type: 'stop' }); }

  /** The song's length and fade are over. Returns the unsubscribe. */
  onSongEnd(cb: () => void): () => void {
    this._songEndCbs.add(cb);
    return () => { this._songEndCbs.delete(cb); };
  }

  /** Bit N set = voice N audible (Pulse 1, Pulse 2, Wave, Noise, Sample A, Sample B): the mixer's mute and solo. */
  setMuteMask(mask: number): void {
    this.workletNode?.port.postMessage({ type: 'setMuteMask', mask });
  }

  override dispose(): void {
    this._songEndCbs.clear();
    super.dispose();
    if (GsfEngine.instance === this) GsfEngine.instance = null;
  }
}
