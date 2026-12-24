/**
 * PxtoneEngine.ts - Singleton WASM engine wrapper for PxTone replayer
 *
 * Manages the AudioWorklet node for PxTone Collage module playback.
 * Follows the JamCrackerEngine/FCEngine/PreTrackerEngine singleton pattern.
 */

import { useOscilloscopeStore } from '@stores/useOscilloscopeStore';
import { PXTONE_ROWS_PER_BEAT, PXTONE_PATTERN_ROWS } from '@/lib/import/formats/PxtoneWasmGrid';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import {
  WASMSingletonBase,
  createWASMAssetsCache,
  type WASMAssetsCache,
  type WASMLoaderConfig,
} from '@engine/wasm/WASMSingletonBase';

/** Flat events: 4 int32 per record (clock, unit, kind, value), clock order. */
export interface PxtoneEvents {
  events: Int32Array;
  beatClock: number;
  beatTempo: number;
  beatNum: number;
}

export class PxtoneEngine extends WASMSingletonBase {
  private static instance: PxtoneEngine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  private _eventsWaiter: ((r: PxtoneEvents) => void) | null = null;
  private _setWaiter: ((added: number) => void) | null = null;
  private _positionCallbacks = new Set<(update: { row: number; songPos: number }) => void>();

  protected constructor() {
    super();
    this.initialize(PxtoneEngine.cache);
  }

  static getInstance(): PxtoneEngine {
    const currentCtx = getDevilboxAudioContext();
    if (!PxtoneEngine.instance || PxtoneEngine.instance._disposed ||
        PxtoneEngine.instance.audioContext !== currentCtx) {
      if (PxtoneEngine.instance && !PxtoneEngine.instance._disposed) {
        PxtoneEngine.instance.dispose();
      }
      PxtoneEngine.instance = new PxtoneEngine();
    }
    return PxtoneEngine.instance;
  }

  static hasInstance(): boolean {
    return !!PxtoneEngine.instance && !PxtoneEngine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'pxtone',
      workletFile: 'Pxtone.worklet.js',
      wasmFile: 'Pxtone.wasm',
      jsFile: 'Pxtone.js',
    };
  }

  protected createNode(): void {
    const ctx = this.audioContext;

    this.workletNode = new AudioWorkletNode(ctx, 'pxtone-processor', {
      outputChannelCount: [2],
      numberOfOutputs: 1,
    });

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          console.log('[PxtoneEngine] WASM ready');
          if (this._resolveInit) {
            this._resolveInit();
            this._resolveInit = null;
          }
          break;

        case 'moduleLoaded':
          useOscilloscopeStore.getState().setChipInfo(data.numUnits ?? 0, 0, data.unitNames ?? []);
          this.settleModuleLoad();
          console.log('[PxtoneEngine] Module loaded');
          break;

        case 'oscData':
          useOscilloscopeStore.getState().updateChannelData(data.channels, data.frame, data.sampleRate);
          break;

        case 'position': {
          // Song clock -> global grid row -> pattern + row, the split PxtoneParser uses.
          const globalRow = Math.floor((data.clock * PXTONE_ROWS_PER_BEAT) / data.beatClock);
          const update = { row: globalRow % PXTONE_PATTERN_ROWS, songPos: Math.floor(globalRow / PXTONE_PATTERN_ROWS) };
          for (const cb of this._positionCallbacks) cb(update);
          break;
        }

        case 'events':
          this._eventsWaiter?.({ events: data.events, beatClock: data.beatClock, beatTempo: data.beatTempo, beatNum: data.beatNum });
          this._eventsWaiter = null;
          break;

        case 'eventsSet':
          this._setWaiter?.(data.added);
          this._setWaiter = null;
          break;

        case 'error':
          console.error('[PxtoneEngine]', data.message);
          this.failModuleLoad(String(data.message ?? 'module load failed'));
          break;
      }
    };

    this.workletNode.port.postMessage({
      type: 'init',
      sampleRate: ctx.sampleRate,
      wasmBinary: PxtoneEngine.cache.wasmBinary,
      jsCode: PxtoneEngine.cache.jsCode,
    });

    this.workletNode.connect(this.output);
  }

  async loadTune(buffer: ArrayBuffer): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('PxtoneEngine not initialized');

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

  setMuteMask(mask: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'setMuteMask', mask });
  }

  async getEvents(): Promise<PxtoneEvents> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('PxtoneEngine not initialized');
    const reply = new Promise<PxtoneEvents>((res) => { this._eventsWaiter = res; });
    this.workletNode.port.postMessage({ type: 'getEvents' });
    return reply;
  }

  /** Live swap: replaces the whole event list and keeps playing from the current clock. Resolves with the number added. */
  async setEvents(events: Int32Array): Promise<number> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('PxtoneEngine not initialized');
    const reply = new Promise<number>((res) => { this._setWaiter = res; });
    this.workletNode.port.postMessage({ type: 'setEvents', events });
    return reply;
  }

  /** Playhead feed for the generic native-engine routing (NativeEngineRouting). */
  onPositionUpdate(cb: (update: { row: number; songPos: number }) => void): () => void {
    this._positionCallbacks.add(cb);
    return () => { this._positionCallbacks.delete(cb); };
  }

  override dispose(): void {
    this._positionCallbacks.clear();
    super.dispose();
    if (PxtoneEngine.instance === this) {
      PxtoneEngine.instance = null;
    }
  }
}
