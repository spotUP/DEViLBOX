/**
 * RonKlarenEngine.ts — Singleton WASM engine wrapper for RonKlaren replayer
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
import { GridFollow, songTickGrid, type GridFollowPosition, type TickGridSong } from '@engine/replayer/tickGridFollow';
import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';

function ronklarenTransform(code: string): string {
  return code
    .replace(/import\.meta\.url/g, "'.'")
    .replace(/export\s+default\s+\w+;?/g, '')
    .replace(/self\.location\.href/g, "'.'")
    .replace(/_scriptName=globalThis\.document\?\.currentScript\?\.src/, '_scriptName="."')
    .replace(/var\s+wasmBinary;/, 'var wasmBinary = Module["wasmBinary"];')
    .replace('HEAPU8=new Uint8Array(b);', 'HEAPU8=Module["HEAPU8"]=new Uint8Array(b);')
    .replace('HEAPF32=new Float32Array(b);', 'HEAPF32=Module["HEAPF32"]=new Float32Array(b);');
}

export class RonKlarenEngine extends WASMChannelOutputsEngine {
  /** The worklet narrows its Amiga L/R mix by the stereo separation setting (worklets/channel-outputs.js). */
  protected override supportsStereoSeparation(): boolean { return true; }

  private static instance: RonKlarenEngine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  private _songEndCallback: (() => void) | null = null;
  private readonly follow = new GridFollow();

  private constructor() {
    super();
    this.initialize(RonKlarenEngine.cache);
  }

  static getInstance(): RonKlarenEngine {
    if (RonKlarenEngine.instance && !RonKlarenEngine.instance._disposed) {
      try {
        const currentCtx = getDevilboxAudioContext();
        if (RonKlarenEngine.instance.audioContext !== currentCtx) {
          RonKlarenEngine.instance.dispose();
        }
      } catch { /* context not yet set */ }
    }
    if (!RonKlarenEngine.instance || RonKlarenEngine.instance._disposed) {
      RonKlarenEngine.instance = new RonKlarenEngine();
    }
    return RonKlarenEngine.instance;
  }

  static hasInstance(): boolean {
    return !!RonKlarenEngine.instance && !RonKlarenEngine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'ronklaren',
      workletFile: 'RonKlaren.worklet.js',
      wasmFile: 'RonKlaren.wasm',
      jsFile: 'RonKlaren.js',
      transformJS: ronklarenTransform,
      workletCacheBust: true,
    };
  }

  protected createNode(): void {
    const ctx = this.audioContext;
    this.workletNode = new AudioWorkletNode(ctx, 'ronklaren-processor', channelOutputNodeOptions(4));

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          console.log('[RonKlarenEngine] WASM ready');
          this.markNodeReady();
          if (this._resolveInit) { this._resolveInit(); this._resolveInit = null; }
          break;
        case 'moduleLoaded':
          useOscilloscopeStore.getState().setChipInfo(4, 0, ['Paula 0', 'Paula 1', 'Paula 2', 'Paula 3']);
          console.log('[RonKlarenEngine] Module loaded, subsongs:', data.subsongCount);
          break;
        case 'oscData':
          useOscilloscopeStore.getState().updateChannelData(data.channels, data.frame, data.sampleRate);
          break;
        case 'position':
          // rk_tick_count: tick 1 reads grid row 0, apply_hardware writes it to Paula on tick 2 (measured: first
          // sound at tick 2), so row r is heard from tick 2 + r * speed.
          this.follow.followTicks(Math.max(0, (data.ticks as number) - 2));
          break;
        case 'songEnd':
          this._songEndCallback?.();
          break;
        case 'error':
          console.error('[RonKlarenEngine]', data.message);
          break;
      }
    };

    this.workletNode.port.postMessage({
      type: 'init', sampleRate: ctx.sampleRate,
      wasmBinary: RonKlarenEngine.cache.wasmBinary, jsCode: RonKlarenEngine.cache.jsCode,
    });
    this.workletNode.connect(this.output, 0);
  }

  async loadTune(buffer: ArrayBuffer): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('RonKlarenEngine not initialized');
    this.workletNode.port.postMessage({ type: 'loadModule', moduleData: buffer });
    this.loadedModule = new Uint8Array(buffer.slice(0));
  }

  /** The module as it was last loaded: its commands' offsets are the ones setCell and setTrackByte take. */
  loadedModule: Uint8Array | null = null;
  private _keyModule: Promise<void> | null = null;
  private _keyGen = 0;
  /** The key still waiting for its module: its release follows it. */
  private _attack: Promise<void> | null = null;

  /** With no song loaded, load the shipped template (Ron Klaren's "Astra 2", a real song) so the
   *  keyboard voice and the instrument editor have instruments to use. */
  ensureModule(): Promise<void> {
    if (this.loadedModule) return Promise.resolve();
    this._keyModule ??= fetch('/templates/ronklaren.rk')
      .then((r) => { if (!r.ok) throw new Error(`Ron Klaren template fetch failed: ${r.status}`); return r.arrayBuffer(); })
      .then((b) => this.loadTune(b))
      .catch((err: unknown) => { this._keyModule = null; throw err; });
    return this._keyModule;
  }

  /** Keyboard key (C rk_key on voice 0, the song's own track routine; the period picks the nearest
   *  entry of the replayer's period table). The first key freezes the song; an instrument edit is
   *  heard on the next key. Ron Klaren has no note volume, so velocity is unused. */
  noteOn(instrument: number, period: number, _velocity: number): void {
    const gen = ++this._keyGen;
    const key = () => {
      if (gen !== this._keyGen) return;
      this._attack = null;
      this.workletNode?.port.postMessage({ type: 'noteOn', instrument, period });
    };
    this._attack = this.ensureModule().then(key, (err) => console.error('[RonKlarenEngine] key module', err));
  }

  noteOff(): void {
    const gen = this._keyGen;
    releaseAfterAttack(this._attack, () => { if (gen === this._keyGen) this.workletNode?.port.postMessage({ type: 'noteOff' }); });
  }

  play(): void {
    this.workletNode?.port.postMessage({ type: 'play' });
    this.afterPlay();
  }
  stop(): void { this.workletNode?.port.postMessage({ type: 'stop' }); }
  pause(): void { this.workletNode?.port.postMessage({ type: 'pause' }); }

  setMuteMask(mask: number): void {
    this.workletNode?.port.postMessage({ type: 'setChannelMask', mask });
  }

  onSongEnd(callback: () => void): void { this._songEndCallback = callback; }

  /** The grid the replayer's tick count maps onto: the song as loaded (initialSpeed ticks per row). Set by the route on start. */
  setGrid(song: TickGridSong): void { this.follow.setGrid(songTickGrid(song)); }

  /** The replayer's grid position as it plays (each song tick). */
  onPositionUpdate(cb: (p: GridFollowPosition) => void): () => void { return this.follow.onPosition(cb); }

  /**
   * Set the note of the track command at `offset` in the module file (the
   * grid cell's offset from the importer's layout). `note` is the period-table
   * index heard at `position` on `channel`; the replayer removes that
   * position's transpose and keeps the command's wait byte.
   */
  setCell(position: number, channel: number, offset: number, note: number): void {
    this.workletNode?.port.postMessage({ type: 'setCell', position, channel, offset, note });
  }

  /**
   * Write one byte of the module at `offset` when a loaded track holds it: the
   * argument byte of a track command (SetInstrument, effect arguments), as the
   * importer's effectPatches name them. The command keeps its length.
   */
  setTrackByte(offset: number, value: number): void {
    this.workletNode?.port.postMessage({ type: 'setTrackByte', offset, value });
  }

  /** Set an instrument parameter by name */
  setInstrumentParam(instrument: number, param: string, value: number): void {
    this.workletNode?.port.postMessage({ type: 'setInstrumentParam', instrument, param, value });
  }

  override dispose(): void {
    super.dispose();
    if (RonKlarenEngine.instance === this) RonKlarenEngine.instance = null;
  }
}
