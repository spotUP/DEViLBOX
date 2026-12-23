/**
 * SoundFxEngine.ts — Singleton WASM engine wrapper for SoundFx replayer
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
import { PositionCallbacks, type EnginePositionUpdate } from '@engine/wasm/PositionCallbacks';
import { ChannelMeterFeed } from '../tone/channelMeterFeed';
import { soundfxTransform } from './soundfxTransform';

const meterFeed = new ChannelMeterFeed();

export class SoundFxEngine extends WASMChannelOutputsEngine {
  /** The worklet narrows its Amiga L/R mix by the stereo separation setting (worklets/channel-outputs.js). */
  protected override supportsStereoSeparation(): boolean { return true; }

  private static instance: SoundFxEngine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  private _songEndCallback: (() => void) | null = null;
  private readonly _positions = new PositionCallbacks();

  private constructor() {
    super();
    this.initialize(SoundFxEngine.cache);
  }

  static getInstance(): SoundFxEngine {
    if (SoundFxEngine.instance && !SoundFxEngine.instance._disposed) {
      try {
        const currentCtx = getDevilboxAudioContext();
        if (SoundFxEngine.instance.audioContext !== currentCtx) {
          SoundFxEngine.instance.dispose();
        }
      } catch { /* context not yet set */ }
    }
    if (!SoundFxEngine.instance || SoundFxEngine.instance._disposed) {
      SoundFxEngine.instance = new SoundFxEngine();
    }
    return SoundFxEngine.instance;
  }

  static hasInstance(): boolean {
    return !!SoundFxEngine.instance && !SoundFxEngine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'soundfx',
      workletFile: 'SoundFx.worklet.js',
      wasmFile: 'SoundFx.wasm',
      jsFile: 'SoundFx.js',
      transformJS: soundfxTransform,
      workletCacheBust: true,
    };
  }

  protected createNode(): void {
    const ctx = this.audioContext;
    this.workletNode = new AudioWorkletNode(ctx, 'soundfx-processor', channelOutputNodeOptions(4));

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          console.log('[SoundFxEngine] WASM ready');
          this.markNodeReady();
          if (this._resolveInit) { this._resolveInit(); this._resolveInit = null; }
          break;
        case 'moduleLoaded':
          this.settleModuleLoad();
          useOscilloscopeStore.getState().setChipInfo(4, 0, ['Paula 0', 'Paula 1', 'Paula 2', 'Paula 3']);
          console.log('[SoundFxEngine] Module loaded, subsongs:', data.subsongCount);
          break;
        case 'oscData':
          useOscilloscopeStore.getState().updateChannelData(data.channels, data.frame, data.sampleRate);
          break;
        case 'position':
          this._positions.emit(data);
          break;
        case 'chLevels':
          meterFeed.reportFromWorklet(data, this.audioContext);
          break;
        case 'songEnd':
          this._songEndCallback?.();
          break;
        case 'error':
          console.error('[SoundFxEngine]', data.message);
          this.failModuleLoad(String(data.message ?? 'module load failed'));
          break;
      }
    };

    this.workletNode.port.postMessage({
      type: 'init', sampleRate: ctx.sampleRate,
      wasmBinary: SoundFxEngine.cache.wasmBinary, jsCode: SoundFxEngine.cache.jsCode,
    });
    this.workletNode.connect(this.output, 0);
  }

  async loadTune(buffer: ArrayBuffer): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('SoundFxEngine not initialized');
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
  stop(): void { meterFeed.clearHeld(); this.workletNode?.port.postMessage({ type: 'stop' }); }
  pause(): void { this.workletNode?.port.postMessage({ type: 'pause' }); }

  /** Keyboard preview on voice 0 (0-based instrument, Amiga period, velocity 0-64); holds the song tick until noteOff. */
  noteOn(instrument: number, period: number, velocity: number, atTime?: number): void {
    this.workletNode?.port.postMessage({ type: 'noteOn', atTime, instrument, period, velocity });
  }

  noteOff(atTime?: number): void {
    this.workletNode?.port.postMessage({ type: 'noteOff', atTime });
  }

  setMuteMask(mask: number): void {
    this.workletNode?.port.postMessage({ type: 'setChannelMask', mask });
  }

  /** The order index and row the replayer is on, as the grid shows them. */
  onPositionUpdate(cb: (update: EnginePositionUpdate) => void): () => void {
    return this._positions.add(cb);
  }

  onSongEnd(callback: () => void): void { this._songEndCallback = callback; }

  /** Edit a pattern cell in the WASM replayer */
  setCell(index: number, row: number, channel: number, note: number, instrument: number, effect: number, effectArg: number): void {
    this.workletNode?.port.postMessage({ type: 'setCell', index, row, channel, note, instrument, effect, effectArg });
  }

  /** Set an instrument parameter by name */
  setInstrumentParam(instrument: number, param: string, value: number): void {
    this.workletNode?.port.postMessage({ type: 'setInstrumentParam', instrument, param, value });
  }

  override dispose(): void {
    meterFeed.clearHeld();
    this._positions.clear();
    super.dispose();
    if (SoundFxEngine.instance === this) SoundFxEngine.instance = null;
  }
}
