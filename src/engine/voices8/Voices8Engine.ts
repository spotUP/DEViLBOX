/**
 * Voices8Engine.ts - Singleton WASM engine wrapper for the 8 Voices (Shining 1989) replayer
 * (voices8-wasm/src/voices8.cpp, transcribed from the editor's 68k code). Follows T0astEngine.
 */

import { getDevilboxAudioContext } from '@/utils/audio-context';

import {
  WASMChannelOutputsEngine,
  channelOutputNodeOptions,
  createWASMAssetsCache,
  type WASMAssetsCache,
  type WASMLoaderConfig,
} from '@engine/wasm/WASMSingletonBase';
import { actionamicsTransform } from '@engine/actionamics/ActionamicsEngine';

/** Where the sequencer is: songPos = order position, row = pattern row. */
export interface Voices8PositionUpdate {
  songPos: number;
  row: number;
}

export class Voices8Engine extends WASMChannelOutputsEngine {
  private static instance: Voices8Engine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  private _songEndCallback: (() => void) | null = null;
  private _muteMask: number | null = null;
  private _positionCallbacks = new Set<(update: Voices8PositionUpdate) => void>();

  private constructor() {
    super();
    this.initialize(Voices8Engine.cache);
  }

  static getInstance(): Voices8Engine {
    if (Voices8Engine.instance && !Voices8Engine.instance._disposed) {
      try {
        const currentCtx = getDevilboxAudioContext();
        if (Voices8Engine.instance.audioContext !== currentCtx) {
          Voices8Engine.instance.dispose();
        }
      } catch { /* context not yet set */ }
    }
    if (!Voices8Engine.instance || Voices8Engine.instance._disposed) {
      Voices8Engine.instance = new Voices8Engine();
    }
    return Voices8Engine.instance;
  }

  static hasInstance(): boolean {
    return !!Voices8Engine.instance && !Voices8Engine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'voices8',
      workletFile: 'Voices8.worklet.js',
      wasmFile: 'Voices8.wasm',
      jsFile: 'Voices8.js',
      // Same emscripten ES-module glue rewrite as every other whole-song engine.
      transformJS: actionamicsTransform,
      workletCacheBust: true,
    };
  }

  protected createNode(): void {
    const ctx = this.audioContext;
    // Eight channels: the worklet splits each Paula side per channel (voices8_render_voices).
    this.workletNode = new AudioWorkletNode(ctx, 'voices8-processor', channelOutputNodeOptions(8));

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          console.log('[Voices8Engine] WASM ready');
          this.markNodeReady();
          if (this._muteMask !== null) this.setMuteMask(this._muteMask);
          if (this._resolveInit) { this._resolveInit(); this._resolveInit = null; }
          break;
        case 'moduleLoaded':
          console.log('[Voices8Engine] Module loaded');
          break;
        case 'position':
          for (const cb of this._positionCallbacks) cb({ songPos: data.songPos, row: data.row });
          break;
        case 'songEnd':
          this._songEndCallback?.();
          break;
        case 'error':
          console.error('[Voices8Engine]', data.message);
          break;
      }
    };

    this.workletNode.port.postMessage({
      type: 'init', sampleRate: ctx.sampleRate,
      wasmBinary: Voices8Engine.cache.wasmBinary, jsCode: Voices8Engine.cache.jsCode,
    });
    this.workletNode.connect(this.output, 0);
  }

  async loadTune(buffer: ArrayBuffer): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('Voices8Engine not initialized');
    this.workletNode.port.postMessage({ type: 'loadModule', moduleData: buffer });
  }


  /** Live edit: write bytes at a file offset inside the pattern block (voices8_cell_offset); heard when that row next plays. */
  poke(offset: number, bytes: Uint8Array): void {
    this.workletNode?.port.postMessage({ type: 'poke', offset, bytes: bytes.slice() });
  }

  /** Live instrument edit (engineModuleSwap): the edited song replaces the playing one's bytes; position plays on (voices8_set_song). */
  swapModule(buffer: ArrayBuffer): void {
    this.workletNode?.port.postMessage({ type: 'swapModule', moduleData: buffer });
  }

  /** Bit N set = channel N audible - the mixer's solo/mute. Kept, so a mask set before the worklet is ready still applies. */
  setMuteMask(mask: number): void {
    this._muteMask = mask;
    this.workletNode?.port.postMessage({ type: 'setVoiceMuteMask', mask });
  }

  play(): void {
    this.workletNode?.port.postMessage({ type: 'play' });
    this.afterPlay();
  }
  stop(): void { this.workletNode?.port.postMessage({ type: 'stop' }); }
  pause(): void { this.workletNode?.port.postMessage({ type: 'pause' }); }

  onPositionUpdate(cb: (update: Voices8PositionUpdate) => void): () => void {
    this._positionCallbacks.add(cb);
    return () => this._positionCallbacks.delete(cb);
  }

  onSongEnd(callback: () => void): void { this._songEndCallback = callback; }

  override dispose(): void {
    this._positionCallbacks.clear();
    super.dispose();
    if (Voices8Engine.instance === this) Voices8Engine.instance = null;
  }
}
