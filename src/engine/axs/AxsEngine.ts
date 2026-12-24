/**
 * AxsEngine.ts - Singleton WASM engine wrapper for the AXS (AXSF) song replayer
 * (axs-wasm/src/axs.cpp, clean-room): up to 16 tracks of 7 synth instruments plus a drum
 * sampler, stereo at 44.1 kHz. Follows the AxsEngine pattern.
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

/** Where the sequencer is: song position and row. */
export interface AxsPositionUpdate {
  position: number;
  row: number;
}

export class AxsEngine extends WASMChannelOutputsEngine {
  /**
   * The worklet renders one mixed stereo buffer (no per-voice buffers yet), so it cannot fill isolation slots:
   * say so, and a channel-targeted master effect stays on the whole mix instead of playing nowhere
   * (ISO-1 guard; thoughts/spot/channel-isolation-audit.md sec 3, ISO-10 lifts it).
   */
  override supportsIsolationSlots(): boolean {
    return false;
  }

  private static instance: AxsEngine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  private _songEndCallback: (() => void) | null = null;
  private _positionCallbacks = new Set<(update: AxsPositionUpdate) => void>();

  private constructor() {
    super();
    this.initialize(AxsEngine.cache);
  }

  static getInstance(): AxsEngine {
    if (AxsEngine.instance && !AxsEngine.instance._disposed) {
      try {
        const currentCtx = getDevilboxAudioContext();
        if (AxsEngine.instance.audioContext !== currentCtx) {
          AxsEngine.instance.dispose();
        }
      } catch { /* context not yet set */ }
    }
    if (!AxsEngine.instance || AxsEngine.instance._disposed) {
      AxsEngine.instance = new AxsEngine();
    }
    return AxsEngine.instance;
  }

  static hasInstance(): boolean {
    return !!AxsEngine.instance && !AxsEngine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'axs',
      workletFile: 'Axs.worklet.js',
      wasmFile: 'Axs.wasm',
      jsFile: 'Axs.js',
      // Same emscripten ES-module glue rewrite as every other whole-song engine.
      transformJS: actionamicsTransform,
      workletCacheBust: true,
    };
  }

  protected createNode(): void {
    const ctx = this.audioContext;
    // One stereo mix; the replayer has no per-track outputs.
    this.workletNode = new AudioWorkletNode(ctx, 'axs-processor', channelOutputNodeOptions(1));

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          console.log('[AxsEngine] WASM ready');
          this.markNodeReady();
          if (this._resolveInit) { this._resolveInit(); this._resolveInit = null; }
          break;
        case 'moduleLoaded':
          console.log('[AxsEngine] Module loaded');
          break;
        case 'position':
          for (const cb of this._positionCallbacks) cb({ position: data.position, row: data.row });
          break;
        case 'songEnd':
          this._songEndCallback?.();
          break;
        case 'error':
          console.error('[AxsEngine]', data.message);
          break;
      }
    };

    this.workletNode.port.postMessage({
      type: 'init', sampleRate: ctx.sampleRate,
      wasmBinary: AxsEngine.cache.wasmBinary, jsCode: AxsEngine.cache.jsCode,
    });
    this.workletNode.connect(this.output, 0);
  }

  async loadTune(buffer: ArrayBuffer): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('AxsEngine not initialized');
    this.workletNode.port.postMessage({ type: 'loadModule', moduleData: buffer });
    this._hasModule = true;
  }

  private _hasModule = false;
  private _keyModule: Promise<void> | null = null;
  private _keyGen = 0;
  /** The key still waiting for its module: its release follows it. */
  private _attack: Promise<void> | null = null;

  /** With no song loaded, load the shipped template (Luigi Auriemma's 4 patterns test, all seven
   *  instruments audible) so the keyboard voice and the instrument editor have instruments to use. */
  ensureModule(): Promise<void> {
    if (this._hasModule) return Promise.resolve();
    this._keyModule ??= fetch('/templates/axs.axs')
      .then((r) => { if (!r.ok) throw new Error(`AXS template fetch failed: ${r.status}`); return r.arrayBuffer(); })
      .then((b) => this.loadTune(b))
      .catch((err: unknown) => { this._keyModule = null; throw err; });
    return this._keyModule;
  }

  /** Keyboard key (C axs_key on key track 15). Amiga period 856 = XM C-1 (note 13) = MIDI 24, the
   *  grid's own mapping (MIDI = tracker note + 11). The first key stops the song; an instrument edit
   *  (setInstrumentParam, a MIDI controller) is heard on the next key. */
  noteOn(instrument: number, period: number, velocity: number): void {
    const gen = ++this._keyGen;
    const note = 24 + Math.round(12 * Math.log2(856 / Math.max(1, period)));
    const key = () => {
      if (gen !== this._keyGen) return;
      this._attack = null;
      this.workletNode?.port.postMessage({ type: 'noteOn', instrument, note, velocity });
    };
    this._attack = this.ensureModule().then(key, (err) => console.error('[AxsEngine] key module', err));
  }

  noteOff(): void {
    const gen = this._keyGen;
    releaseAfterAttack(this._attack, () => { if (gen === this._keyGen) this.workletNode?.port.postMessage({ type: 'noteOff' }); });
  }

  /** Live edit (gridCellEdits): one grid cell (pattern = block, channel = track); the WASM
   *  (axs_set_grid_cell) turns it into the stored bytes. Heard when the row next plays. */
  setCell(pattern: number, row: number, channel: number, note: number, instrument: number, effTyp: number, eff: number, volume: number): void {
    this.workletNode?.port.postMessage({ type: 'setCell', pattern, row, channel, note, instrument, effTyp, eff, volume });
  }

  play(): void {
    this.workletNode?.port.postMessage({ type: 'play' });
    this.afterPlay();
  }
  stop(): void { this.workletNode?.port.postMessage({ type: 'stop' }); }
  pause(): void { this.workletNode?.port.postMessage({ type: 'pause' }); }

  /** Bit N set = track N audible: the mixer's mute and solo. */
  setMuteMask(mask: number): void {
    this.workletNode?.port.postMessage({ type: 'setMuteMask', mask });
  }

  onPositionUpdate(cb: (update: AxsPositionUpdate) => void): () => void {
    this._positionCallbacks.add(cb);
    return () => this._positionCallbacks.delete(cb);
  }

  onSongEnd(callback: () => void): void { this._songEndCallback = callback; }

  override dispose(): void {
    this._positionCallbacks.clear();
    super.dispose();
    if (AxsEngine.instance === this) AxsEngine.instance = null;
  }
}
