/**
 * BuzEngine.ts - Singleton WASM engine wrapper for the Buzzic 1 / Buzzic 2 (.buz / .buz2) replayer
 * (buz-wasm/src/buz_engine.cpp, clean-room). Whole-song replayer: the WASM engine
 * sequences the notes and renders the audio. Follows the KdmEngine pattern.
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
import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';

/** Where the replayer is: the block (songPos) and the row inside it (0..15) last handed out. */
export interface BuzPositionUpdate {
  songPos: number;
  row: number;
}

export class BuzEngine extends WASMChannelOutputsEngine {
  /**
   * The worklet renders one mixed stereo buffer (no per-voice buffers yet), so it cannot fill isolation slots:
   * say so, and a channel-targeted master effect stays on the whole mix instead of playing nowhere
   * (ISO-1 guard; thoughts/spot/channel-isolation-audit.md sec 3, ISO-10 lifts it).
   */
  override supportsIsolationSlots(): boolean {
    return false;
  }

  private static instance: BuzEngine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  private _songEndCallback: (() => void) | null = null;
  private _positionCallbacks = new Set<(update: BuzPositionUpdate) => void>();

  private constructor() {
    super();
    this.initialize(BuzEngine.cache);
  }

  static getInstance(): BuzEngine {
    if (BuzEngine.instance && !BuzEngine.instance._disposed) {
      try {
        const currentCtx = getDevilboxAudioContext();
        if (BuzEngine.instance.audioContext !== currentCtx) {
          BuzEngine.instance.dispose();
        }
      } catch { /* context not yet set */ }
    }
    if (!BuzEngine.instance || BuzEngine.instance._disposed) {
      BuzEngine.instance = new BuzEngine();
    }
    return BuzEngine.instance;
  }

  static hasInstance(): boolean {
    return !!BuzEngine.instance && !BuzEngine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'buz',
      workletFile: 'Buz.worklet.js',
      wasmFile: 'Buz.wasm',
      jsFile: 'Buz.js',
      // Same emscripten ES-module glue rewrite as every other whole-song engine.
      transformJS: actionamicsTransform,
      workletCacheBust: true,
    };
  }

  protected createNode(): void {
    const ctx = this.audioContext;
    // One stereo mix; the replayer has no per-voice outputs.
    this.workletNode = new AudioWorkletNode(ctx, 'buz-processor', channelOutputNodeOptions(1));

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          console.log('[BuzEngine] WASM ready');
          this.markNodeReady();
          if (this._resolveInit) { this._resolveInit(); this._resolveInit = null; }
          break;
        case 'moduleLoaded':
          console.log('[BuzEngine] Module loaded');
          break;
        case 'position':
          for (const cb of this._positionCallbacks) cb({ songPos: data.songPos, row: data.row });
          break;
        case 'songEnd':
          this._songEndCallback?.();
          break;
        case 'error':
          console.error('[BuzEngine]', data.message);
          break;
      }
    };

    this.workletNode.port.postMessage({
      type: 'init', sampleRate: ctx.sampleRate,
      wasmBinary: BuzEngine.cache.wasmBinary, jsCode: BuzEngine.cache.jsCode,
    });
    this.workletNode.connect(this.output, 0);
  }

  async loadTune(buffer: ArrayBuffer): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('BuzEngine not initialized');
    this.workletNode.port.postMessage({ type: 'loadModule', moduleData: buffer });
    this._hasModule = true;
  }

  private _hasModule = false;
  private _keyModule: Promise<void> | null = null;
  private _keyGen = 0;
  /** The key still waiting for its module: its release follows it. */
  private _attack: Promise<void> | null = null;

  /** With no song loaded, load the shipped template so the keyboard voice and the instrument
   *  editor have instruments to use. */
  ensureModule(): Promise<void> {
    if (this._hasModule) return Promise.resolve();
    this._keyModule ??= fetch('/templates/buzzic.buz2')
      .then((r) => { if (!r.ok) throw new Error(`Buzzic template fetch failed: ${r.status}`); return r.arrayBuffer(); })
      .then((b) => this.loadTune(b))
      .catch((err: unknown) => { this._keyModule = null; throw err; });
    return this._keyModule;
  }

  /** Keyboard key (C buz_key: one note of the instrument through the song's own note routine,
   *  the length the song gives it). The first key freezes the song. Velocity is unused. */
  noteOn(instrument: number, period: number, _velocity: number): void {
    const gen = ++this._keyGen;
    const key = () => {
      if (gen !== this._keyGen) return;
      this._attack = null;
      this.workletNode?.port.postMessage({ type: 'noteOn', instrument, period });
    };
    this._attack = this.ensureModule().then(key, (err) => console.error('[BuzEngine] key module', err));
  }

  noteOff(): void {
    const gen = this._keyGen;
    releaseAfterAttack(this._attack, () => { if (gen === this._keyGen) this.workletNode?.port.postMessage({ type: 'noteOff' }); });
  }

  /** Set an instrument parameter by name (only 'volume', the key volume in percent). */
  setInstrumentParam(instrument: number, param: string, value: number): void {
    this.workletNode?.port.postMessage({ type: 'setInstrumentParam', instrument, param, value });
  }

  /** Swap in an edited song while it plays (the replayer reopens it at the same song row). */
  replaceModule(buffer: ArrayBuffer): void {
    this.workletNode?.port.postMessage({ type: 'replaceModule', moduleData: buffer });
  }

  play(): void {
    this.workletNode?.port.postMessage({ type: 'play' });
    this.afterPlay();
  }
  stop(): void { this.workletNode?.port.postMessage({ type: 'stop' }); }
  pause(): void { this.workletNode?.port.postMessage({ type: 'pause' }); }

  /** Bit N set = instrument channel N audible: the mixer's mute and solo. */
  setMuteMask(mask: number): void {
    this.workletNode?.port.postMessage({ type: 'setMuteMask', mask });
  }

  onPositionUpdate(cb: (update: BuzPositionUpdate) => void): () => void {
    this._positionCallbacks.add(cb);
    return () => this._positionCallbacks.delete(cb);
  }

  onSongEnd(callback: () => void): void { this._songEndCallback = callback; }

  override dispose(): void {
    this._positionCallbacks.clear();
    super.dispose();
    if (BuzEngine.instance === this) BuzEngine.instance = null;
  }
}
