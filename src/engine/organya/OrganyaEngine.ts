/**
 * OrganyaEngine.ts - Singleton WASM engine wrapper for Organya replayer
 *
 * Manages the AudioWorklet node for Organya (Cave Story) module playback.
 * Follows the JamCrackerEngine/FCEngine/PreTrackerEngine singleton pattern.
 */

import { decodeOrganyaModule } from '@/lib/import/formats/organyaGrid';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { PositionCallbacks, type EnginePositionUpdate } from '@engine/wasm/PositionCallbacks';
import {
  WASMSingletonBase,
  createWASMAssetsCache,
  type WASMAssetsCache,
  type WASMLoaderConfig,
  loadWASMAssets,
} from '@engine/wasm/WASMSingletonBase';

export class OrganyaEngine extends WASMSingletonBase {
  private readonly _positions = new PositionCallbacks();
  private static instance: OrganyaEngine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();
  private static soundbankData: ArrayBuffer | null = null;

  /** False for the keyboard voice, which loads a song per key. */
  protected get logsLoads(): boolean { return true; }

  protected constructor() {
    super();
    // Use overridden initialize() below to also fetch the soundbank.
    void this._initOrganya();
  }

  static getInstance(): OrganyaEngine {
    const currentCtx = getDevilboxAudioContext();
    if (!OrganyaEngine.instance || OrganyaEngine.instance._disposed ||
        OrganyaEngine.instance.audioContext !== currentCtx) {
      if (OrganyaEngine.instance && !OrganyaEngine.instance._disposed) {
        OrganyaEngine.instance.dispose();
      }
      OrganyaEngine.instance = new OrganyaEngine();
    }
    return OrganyaEngine.instance;
  }

  static hasInstance(): boolean {
    return !!OrganyaEngine.instance && !OrganyaEngine.instance._disposed;
  }

  private async _initOrganya(): Promise<void> {
    try {
      // Fetch the soundbank in parallel with standard WASM asset loading.
      const baseUrl = import.meta.env.BASE_URL || '/';
      const [, sbResp] = await Promise.all([
        loadWASMAssets(this.audioContext, OrganyaEngine.cache, this.getLoaderConfig()),
        !OrganyaEngine.soundbankData
          ? fetch(`${baseUrl}organya/wave100.wdb`).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (sbResp && sbResp.ok && !OrganyaEngine.soundbankData) {
        OrganyaEngine.soundbankData = await sbResp.arrayBuffer();
        console.log('[OrganyaEngine] Loaded wave100.wdb soundbank:', OrganyaEngine.soundbankData.byteLength, 'bytes');
      }
      this.createNode();
    } catch (err) {
      console.error('[OrganyaEngine] Initialization failed:', err);
    }
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'organya',
      workletFile: 'Organya.worklet.js',
      wasmFile: 'Organya.wasm',
      jsFile: 'Organya.js',
    };
  }

  protected createNode(): void {
    const ctx = this.audioContext;

    this.workletNode = new AudioWorkletNode(ctx, 'organya-processor', {
      outputChannelCount: [2],
      numberOfOutputs: 1,
    });

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          console.log('[OrganyaEngine] WASM ready');
          // Send soundbank before resolving init so loadTune() can use it
          if (OrganyaEngine.soundbankData && this.workletNode) {
            this.workletNode.port.postMessage(
              { type: 'loadSoundbank', soundbankData: OrganyaEngine.soundbankData },
            );
          }
          if (this._resolveInit) {
            this._resolveInit();
            this._resolveInit = null;
          }
          break;

        case 'moduleLoaded':
          this.settleModuleLoad();
          if (this.logsLoads) console.log('[OrganyaEngine] Module loaded');
          break;

        case 'position':
          this._positions.emit(data);
          break;
        case 'error':
          console.error('[OrganyaEngine]', data.message);
          this.failModuleLoad(String(data.message ?? 'module load failed'));
          break;
      }
    };

    this.workletNode.port.postMessage({
      type: 'init',
      sampleRate: ctx.sampleRate,
      wasmBinary: OrganyaEngine.cache.wasmBinary,
      jsCode: OrganyaEngine.cache.jsCode,
    });

    this.workletNode.connect(this.output);
  }

  /** How the grid cuts the song's position ticks into rows; the worklet reports its position in them. */
  private _gridShape(buffer: ArrayBuffer): { ticksPerRow?: number; patterns?: number } {
    const m = decodeOrganyaModule(new Uint8Array(buffer));
    return m ? { ticksPerRow: m.zoom, patterns: m.patterns } : {};
  }

  async loadTune(buffer: ArrayBuffer): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('OrganyaEngine not initialized');

    const answered = this.beginModuleLoad();
    this.workletNode.port.postMessage(
      { type: 'loadModule', moduleData: buffer, ...this._gridShape(buffer) },
    );
    await answered;
  }

  /** Swap an edited module in while the song plays (the core restarts it from the top). */
  replaceModule(buffer: ArrayBuffer): void {
    this.workletNode?.port.postMessage({ type: 'replaceModule', moduleData: buffer, ...this._gridShape(buffer) });
  }

  play(): void {
    this.workletNode?.port.postMessage({ type: 'play' });
  }

  stop(): void {
    this.workletNode?.port.postMessage({ type: 'stop' });
  }

  pause(): void {
    this.workletNode?.port.postMessage({ type: 'stop' });
  }

  setMuteMask(mask: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'setMuteMask', mask });
  }

  /** The row and song-order index the replayer is on, as the grid shows them. */
  onPositionUpdate(cb: (update: EnginePositionUpdate) => void): () => void { return this._positions.add(cb); }

  override dispose(): void {
    this._positions.clear();
    super.dispose();
    if (OrganyaEngine.instance === this) {
      OrganyaEngine.instance = null;
    }
  }
}
