/**
 * CpsycleEngine.ts - Singleton WASM engine wrapper for Cpsycle (Psycle tracker) replayer
 *
 * Manages the AudioWorklet node for Psycle module playback.
 * Follows the JamCrackerEngine/FCEngine/PreTrackerEngine singleton pattern.
 */

import { getDevilboxAudioContext } from "@/utils/audio-context";
import {
  WASMSingletonBase,
  createWASMAssetsCache,
  type WASMAssetsCache,
  type WASMLoaderConfig,
} from '@engine/wasm/WASMSingletonBase';
import { PositionCallbacks, type EnginePositionUpdate } from '@engine/wasm/PositionCallbacks';
import { psycleTransportTempo } from '@/lib/import/formats/CpsycleParser';

export class CpsycleEngine extends WASMSingletonBase {
  private static instance: CpsycleEngine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();
  private readonly _positions = new PositionCallbacks();
  private readonly _tempos = new Set<(tempo: { speed: number; bpm: number }) => void>();

  protected constructor() {
    super();
    this.initialize(CpsycleEngine.cache);
  }

  static getInstance(): CpsycleEngine {
    // AudioContext-swap guard (see JamCrackerEngine:48-63 for the reference).
    // Without this, the engine stays attached to a dead context on HMR /
    // iOS suspend / page reload and goes silent with no error.
    const currentCtx = getDevilboxAudioContext();
    if (
      !CpsycleEngine.instance ||
      CpsycleEngine.instance._disposed ||
      CpsycleEngine.instance.audioContext !== currentCtx
    ) {
      if (CpsycleEngine.instance && !CpsycleEngine.instance._disposed) {
        CpsycleEngine.instance.dispose();
      }
      CpsycleEngine.instance = new CpsycleEngine();
    }
    return CpsycleEngine.instance;
  }

  static hasInstance(): boolean {
    return !!CpsycleEngine.instance && !CpsycleEngine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'cpsycle',
      workletFile: 'Cpsycle.worklet.js',
      wasmFile: 'Cpsycle.wasm',
      jsFile: 'Cpsycle.js',
    };
  }

  protected createNode(): void {
    const ctx = this.audioContext;

    this.workletNode = new AudioWorkletNode(ctx, 'cpsycle-processor', {
      outputChannelCount: [2],
      numberOfOutputs: 1,
    });

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          console.log('[CpsycleEngine] WASM ready');
          if (this._resolveInit) {
            this._resolveInit();
            this._resolveInit = null;
          }
          break;

        case 'moduleLoaded':
          this.settleModuleLoad();
          console.log('[CpsycleEngine] Module loaded');
          break;

        case 'position':
          this._positions.emit(data);
          break;
        case 'tempo': {
          // FF 00 stands still: no tempo to show
          if (!(data.bpm > 0 && data.linesPerBeat > 0)) break;
          const tempo = psycleTransportTempo(data.bpm, data.linesPerBeat);
          for (const cb of this._tempos) cb(tempo);
          break;
        }
        case 'error':
          console.error('[CpsycleEngine]', data.message);
          this.failModuleLoad(String(data.message ?? 'module load failed'));
          break;
      }
    };

    this.workletNode.port.postMessage({
      type: 'init',
      sampleRate: ctx.sampleRate,
      wasmBinary: CpsycleEngine.cache.wasmBinary,
      jsCode: CpsycleEngine.cache.jsCode,
    });

    this.workletNode.connect(this.output);
  }

  async loadTune(buffer: ArrayBuffer): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('CpsycleEngine not initialized');
    const answered = this.beginModuleLoad();

    this.workletNode.port.postMessage(
      { type: 'loadModule', moduleData: buffer },
    );
    await answered;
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

  setChannelGain(channel: number, gain: number): void {
    this.workletNode?.port.postMessage({ type: 'setChannelGain', channel, gain });
  }

  /** The replayer's own row and order position; NativeEngineRouting wires it to the pattern editor's playhead. */
  onPositionUpdate(cb: (update: EnginePositionUpdate) => void): () => void { return this._positions.add(cb); }

  /** The sequencer's tempo as the transport's speed and BPM, tempo commands included. */
  onTempoUpdate(cb: (tempo: { speed: number; bpm: number }) => void): () => void {
    this._tempos.add(cb);
    return () => { this._tempos.delete(cb); };
  }

  /** A grid edit in the running song (GridCellEngine in liveCellEdits.ts). */
  setCell(pattern: number, row: number, channel: number, note: number, instrument: number, effTyp: number, eff: number, _volume: number, effTyp2 = 0, eff2 = 0): void {
    this.workletNode?.port.postMessage({ type: 'setCell', pattern, row, channel, note, instrument, effTyp, eff, effTyp2, eff2 });
  }

  override dispose(): void {
    this._positions.clear();
    this._tempos.clear();
    super.dispose();
    if (CpsycleEngine.instance === this) {
      CpsycleEngine.instance = null;
    }
  }
}
