/**
 * ArtOfNoiseEngine.ts - Singleton WASM engine for Art of Noise (AON4/AON8) replayer
 *
 * Uses a clean C11 port (from RetrovertApp/NostalgicPlayer) that supports
 * 4-channel (AON4) and 8-channel (AON8) formats with stereo float output.
 * Follows the PreTrackerEngine singleton pattern.
 */

import { getDevilboxAudioContext } from '@/utils/audio-context';
import { PositionCallbacks, type EnginePositionUpdate } from '@engine/wasm/PositionCallbacks';
import { getInstrumentStoreRefOrNull } from '@/stores/storeAccess';
import { ChannelMeterFeed } from '../tone/channelMeterFeed';
import {
  WASMSingletonBase,
  createWASMAssetsCache,
  type WASMAssetsCache,
  type WASMLoaderConfig,
} from '@engine/wasm/WASMSingletonBase';

const meterFeed = new ChannelMeterFeed();

export class ArtOfNoiseEngine extends WASMSingletonBase {
  private readonly _positions = new PositionCallbacks();
  private static instance: ArtOfNoiseEngine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  private constructor() {
    super();
    this.initialize(ArtOfNoiseEngine.cache);
  }

  static getInstance(): ArtOfNoiseEngine {
    const currentCtx = getDevilboxAudioContext();
    if (!ArtOfNoiseEngine.instance || ArtOfNoiseEngine.instance._disposed ||
        ArtOfNoiseEngine.instance.audioContext !== currentCtx) {
      if (ArtOfNoiseEngine.instance && !ArtOfNoiseEngine.instance._disposed) {
        ArtOfNoiseEngine.instance.dispose();
      }
      ArtOfNoiseEngine.instance = new ArtOfNoiseEngine();
    }
    return ArtOfNoiseEngine.instance;
  }

  static hasInstance(): boolean {
    return !!ArtOfNoiseEngine.instance && !ArtOfNoiseEngine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'artofnoise',
      workletFile: 'ArtOfNoise.worklet.js',
      wasmFile: 'ArtOfNoise.wasm',
      jsFile: 'ArtOfNoise.js',
    };
  }

  protected createNode(): void {
    const ctx = this.audioContext;

    this.workletNode = new AudioWorkletNode(ctx, 'artofnoise-processor', {
      outputChannelCount: [2],
      numberOfOutputs: 1,
    });

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          console.log('[ArtOfNoiseEngine] WASM ready');
          if (this._resolveInit) {
            this._resolveInit();
            this._resolveInit = null;
          }
          break;

        case 'moduleLoaded':
          this.settleModuleLoad();
          console.log('[ArtOfNoiseEngine] Module loaded');
          break;

        case 'chLevels':
          {
            const levels: number[] = data.levels;
            // levels is [ch0_L, ch0_R, ch1_L, ch1_R, ...] up to 8 channels
            const peaks: number[] = [];
            for (let ch = 0; ch < levels.length / 2; ch++) {
              peaks.push(Math.max(levels[ch * 2], levels[ch * 2 + 1]));
            }
            meterFeed.reportFromWorklet({ levels: peaks, noteStarts: data.noteStarts, audioTime: data.audioTime }, this.audioContext);
          }
          break;

        case 'position':
          this._positions.emit(data);
          break;
        case 'error':
          console.error('[ArtOfNoiseEngine]', data.message);
          this.failModuleLoad(String(data.message ?? 'module load failed'));
          break;
      }
    };

    this.workletNode.port.postMessage({
      type: 'init',
      sampleRate: ctx.sampleRate,
      wasmBinary: ArtOfNoiseEngine.cache.wasmBinary,
      jsCode: ArtOfNoiseEngine.cache.jsCode,
    });

    this.workletNode.connect(this.output);
  }

  /** Swap an edited module in while the song plays (the core reloads it). */
  replaceModule(buffer: ArrayBuffer): void {
    this.workletNode?.port.postMessage({ type: 'replaceModule', moduleData: buffer });
  }

  async loadTune(buffer: ArrayBuffer): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('ArtOfNoiseEngine not initialized');
    const answered = this.beginModuleLoad();
    meterFeed.clearHeld();

    this.workletNode.port.postMessage(
      { type: 'loadModule', moduleData: buffer },
    );
    await answered;
  }

  play(): void {
    for (const inst of getInstrumentStoreRefOrNull()?.getState().instruments ?? []) {
      if (inst.metadata?.loadedVolume !== undefined) this.setInstrumentVolume(inst.id, inst.volume);
    }
    this.workletNode?.port.postMessage({ type: 'play' });
  }

  stop(): void {
    meterFeed.clearHeld();
    this.workletNode?.port.postMessage({ type: 'stop' });
  }

  pause(): void {
    this.workletNode?.port.postMessage({ type: 'stop' });
  }

  setChannelGain(channel: number, gain: number): void {
    this.workletNode?.port.postMessage({ type: 'setChannelGain', channel, gain });
  }

  /** An instrument's volume (dB) as the format's 0-64; a note takes it when it starts. */
  setInstrumentVolume(instrumentId: number, volumeDb: number): void {
    const value = volumeDb <= -60 ? 0 : Math.min(64, Math.round(64 * Math.pow(10, volumeDb / 20)));
    this.workletNode?.port.postMessage({ type: 'setInstrumentParam', inst: instrumentId - 1, param: 'volume', value });
  }

  setSubsong(index: number): void {
    this.workletNode?.port.postMessage({ type: 'setSubsong', subsong: index });
  }

  /** Set per-channel mute mask. Bit N=1 means channel N is active, 0=muted. */
  setMuteMask(mask: number): void {
    if (!this.workletNode) return;
    this.workletNode.port.postMessage({ type: 'setMuteMask', mask });
  }

  /** The row and song-order index the replayer is on, as the grid shows them. */
  onPositionUpdate(cb: (update: EnginePositionUpdate) => void): () => void { return this._positions.add(cb); }

  override dispose(): void {
    this._positions.clear();
    super.dispose();
    if (ArtOfNoiseEngine.instance === this) {
      ArtOfNoiseEngine.instance = null;
    }
  }
}
