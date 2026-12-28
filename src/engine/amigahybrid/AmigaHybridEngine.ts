/**
 * AmigaHybridEngine.ts - Singleton WASM engine wrapper for Amiga Hybrid songs (.hyb)
 *
 * amiga-hybrid-wasm/ runs the 68k core of the Amiga player (amiga-hybrid/core/hy_core.s) on Musashi; the grid comes from
 * the same wasm (AmigaHybridParser).
 */

import { PositionCallbacks, type EnginePositionUpdate } from '@engine/wasm/PositionCallbacks';
import { useOscilloscopeStore } from '@stores/useOscilloscopeStore';
import { hybridLoadPercent, useAmigaHybridLoad, useAmigaHybridSum } from './amigaHybridCost';
import { hybridWorkers, openedHybridSong, type HybridBuild } from './hybridBuild';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import {
  WASMSingletonBase,
  createWASMAssetsCache,
  type WASMAssetsCache,
  type WASMLoaderConfig,
} from '@engine/wasm/WASMSingletonBase';

export class AmigaHybridEngine extends WASMSingletonBase {
  private static instance: AmigaHybridEngine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  private readonly _positions = new PositionCallbacks();
  /** Counts the loads and the swaps: only the newest is sent when its build is there. */
  private _loads = 0;
  private _swaps = 0;
  /** The load whose build is under way. A swap comes after it. */
  private _opening: Promise<void> | null = null;
  /** The newest swap, for the worklet that asks for its build. */
  private _swap: { moduleData: ArrayBuffer; previewOnly?: boolean } | null = null;

  protected constructor() {
    super();
    this.initialize(AmigaHybridEngine.cache);
  }

  static getInstance(): AmigaHybridEngine {
    // AudioContext-swap guard (see JamCrackerEngine:48-63 for the reference).
    const held = AmigaHybridEngine.instance;
    if (held && !held._disposed && held.audioContext === getDevilboxAudioContext()) return held;
    if (held && !held._disposed) held.dispose();
    return (AmigaHybridEngine.instance = new AmigaHybridEngine());
  }

  static hasInstance(): boolean {
    return !!AmigaHybridEngine.instance && !AmigaHybridEngine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'amiga-hybrid',
      workletFile: 'AmigaHybrid.worklet.js',
      wasmFile: 'AmigaHybrid.wasm',
      jsFile: 'AmigaHybrid.js',
    };
  }

  protected createNode(): void {
    this.workletNode = new AudioWorkletNode(this.audioContext, 'amigahybrid-processor', {
      outputChannelCount: [2], numberOfOutputs: 1,
    });

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          if (this._resolveInit) { this._resolveInit(); this._resolveInit = null; }
          break;
        case 'moduleLoaded':
          this.settleModuleLoad();
          break;
        case 'needsBuild':
          if (data.swap === this._swaps) void this.sendBuiltSwap();
          break;
        case 'tracks':
          // The channel VU meters and the scopes read this store: one entry per track.
          useOscilloscopeStore.getState().setChipInfo(data.tracks, 0, Array.from({ length: data.tracks }, (_, c) => `Channel ${c + 1}`));
          break;
        case 'oscData':
          if (Array.isArray(data.channels)) {
            useOscilloscopeStore.getState().updateChannelData(data.channels, data.frame ?? 0, data.sampleRate ?? 0);
          }
          break;
        case 'load':
          useAmigaHybridLoad.setState({ percent: data.counts ? hybridLoadPercent(data.counts) : null });
          break;
        case 'sum':
          useAmigaHybridSum.setState({ held: { block: data.block, sum: data.sum, comparable: data.comparable } });
          break;
        case 'position':
          this._positions.emit(data);
          break;
        case 'error':
          console.error('[AmigaHybridEngine]', data.message);
          this.failModuleLoad(String(data.message ?? 'module load failed'));
          break;
      }
    };

    this.workletNode.port.postMessage({
      type: 'init',
      wasmBinary: AmigaHybridEngine.cache.wasmBinary, jsCode: AmigaHybridEngine.cache.jsCode,
    });
    this.workletNode.connect(this.output);
  }

  /** Load a .hyb song; play() starts it, at its first position unless seekToRow came first. */
  async loadTune(song: ArrayBuffer): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('AmigaHybridEngine not initialized');
    const answered = this.beginModuleLoad();
    await Promise.all([answered, this.sendLoad(song)]);
  }

  private build(song: ArrayBuffer): Promise<HybridBuild | null> {
    const { wasmBinary, jsCode } = AmigaHybridEngine.cache;
    if (!wasmBinary || !jsCode) return Promise.resolve(null);
    return openedHybridSong({ wasmBinary, jsCode, song, sampleRate: Math.round(this.audioContext.sampleRate) });
  }

  /** The song opened by a worker, then sent. Resolves when the newest load is sent. */
  protected sendLoad(moduleData: ArrayBuffer, previewOnly?: boolean): Promise<void> {
    const load = this._loads = (this._loads || 0) + 1;
    this._swap = null;
    const opening: Promise<void> = this.build(moduleData).then((build) => {
      if (load !== this._loads) return this._opening ?? undefined;
      this._opening = null;
      this.workletNode?.port.postMessage({ type: 'loadModule', moduleData, previewOnly, build, held: !previewOnly });
    });
    return (this._opening = opening);
  }

  private async sendBuiltSwap(): Promise<void> {
    const swap = this._swap;
    if (!swap) return;
    const build = await this.build(swap.moduleData);
    if (swap === this._swap) this.workletNode?.port.postMessage({ type: 'swapModule', ...swap, build });
  }

  /** An edited song takes the place of the playing one, which plays on. */
  swapModule(song: ArrayBuffer, previewOnly?: boolean): void {
    if (this._opening) { void this._opening.then(() => this.swapModule(song, previewOnly)); return; }
    this._swap = { moduleData: song, previewOnly };
    this._swaps = (this._swaps || 0) + 1;
    this.workletNode?.port.postMessage({ type: 'swapModule', ...this._swap, askBuild: hybridWorkers.make ? this._swaps : 0 });
  }

  /** Play on from a song position and row (play from the cursor). */
  seekToRow(songPos: number, row: number): void {
    this.workletNode?.port.postMessage({ type: 'seekToRow', songPos, row });
  }

  /** Start the loaded song: held until here, or its first notes sounded before a seek arrived. */
  play(): void {
    this.workletNode?.port.postMessage({ type: 'play' });
  }

  /** Bit N set = track N+1 audible - the mixer's solo/mute. */
  setMuteMask(mask: number): void {
    this.workletNode?.port.postMessage({ type: 'setMuteMask', mask });
  }
  stop(): void {
    this._swap = null;
    this.workletNode?.port.postMessage({ type: 'stop' });
  }
  pause(): void { this.stop(); }

  /** The order and row the player is on, as the grid shows them. */
  onPositionUpdate(cb: (update: EnginePositionUpdate) => void): () => void {
    return this._positions.add(cb);
  }

  override dispose(): void {
    this._positions.clear();
    super.dispose();
    if (AmigaHybridEngine.instance !== this) return;
    AmigaHybridEngine.instance = null;
    useAmigaHybridLoad.setState({ percent: null });
  }
}
