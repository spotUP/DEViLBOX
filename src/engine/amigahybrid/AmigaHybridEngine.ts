/**
 * AmigaHybridEngine.ts - Singleton WASM engine wrapper for Amiga Hybrid songs (.hyb)
 *
 * amiga-hybrid-wasm/ runs the 68k core of the Amiga player (amiga-hybrid/core/hy_core.s) on Musashi; the grid comes from
 * the same wasm (AmigaHybridParser).
 */

import { PositionCallbacks, type EnginePositionUpdate } from '@engine/wasm/PositionCallbacks';
import { useOscilloscopeStore } from '@stores/useOscilloscopeStore';
import { hybridLoadPercent, useAmigaHybridLoad } from './amigaHybridCost';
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

  /** Load a .hyb song; it starts at its first position. */
  async loadTune(song: ArrayBuffer): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('AmigaHybridEngine not initialized');
    const answered = this.beginModuleLoad();
    this.workletNode.port.postMessage({ type: 'loadModule', moduleData: song });
    await answered;
  }

  /** An edited song takes the place of the playing one, which plays on. */
  swapModule(song: ArrayBuffer): void {
    this.workletNode?.port.postMessage({ type: 'swapModule', moduleData: song });
  }

  /** Play on from a song position and row (play from the cursor). */
  seekToRow(songPos: number, row: number): void {
    this.workletNode?.port.postMessage({ type: 'seekToRow', songPos, row });
  }

  play(): void { /* the song starts on load */ }

  /** Bit N set = track N+1 audible - the mixer's solo/mute. */
  setMuteMask(mask: number): void {
    this.workletNode?.port.postMessage({ type: 'setMuteMask', mask });
  }
  stop(): void { this.workletNode?.port.postMessage({ type: 'stop' }); }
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
