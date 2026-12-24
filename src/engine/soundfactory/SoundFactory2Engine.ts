/**
 * SoundFactory2Engine.ts — Singleton WASM engine wrapper for SoundFactory2 replayer
 * Whole-song replayer: loads entire file, WASM handles sequencing + audio.
 * Follows the BdEngine/SonicArrangerEngine pattern.
 */

import { PositionCallbacks, type EnginePositionUpdate } from '@engine/wasm/PositionCallbacks';
import { useOscilloscopeStore } from '@stores/useOscilloscopeStore';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import {
  WASMChannelOutputsEngine,
  channelOutputNodeOptions,
  createWASMAssetsCache,
  type WASMAssetsCache,
  type WASMLoaderConfig,
} from '@engine/wasm/WASMSingletonBase';
import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';

function soundfactoryTransform(code: string): string {
  return code
    .replace(/import\.meta\.url/g, "'.'")
    .replace(/export\s+default\s+\w+;?/g, '')
    .replace(/self\.location\.href/g, "'.'")
    .replace(/_scriptName=globalThis\.document\?\.currentScript\?\.src/, '_scriptName="."')
    .replace(/var\s+wasmBinary;/, 'var wasmBinary = Module["wasmBinary"];')
    .replace('HEAPU8=new Uint8Array(b);', 'HEAPU8=Module["HEAPU8"]=new Uint8Array(b);')
    .replace('HEAPF32=new Float32Array(b);', 'HEAPF32=Module["HEAPF32"]=new Float32Array(b);');
}

export class SoundFactory2Engine extends WASMChannelOutputsEngine {
  /** The worklet narrows its Amiga L/R mix by the stereo separation setting (worklets/channel-outputs.js). */
  protected override supportsStereoSeparation(): boolean { return true; }

  private static instance: SoundFactory2Engine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  private readonly _positions = new PositionCallbacks();

  private _songEndCallback: (() => void) | null = null;

  private constructor() {
    super();
    this.initialize(SoundFactory2Engine.cache);
  }

  static getInstance(): SoundFactory2Engine {
    if (SoundFactory2Engine.instance && !SoundFactory2Engine.instance._disposed) {
      try {
        const currentCtx = getDevilboxAudioContext();
        if (SoundFactory2Engine.instance.audioContext !== currentCtx) {
          SoundFactory2Engine.instance.dispose();
        }
      } catch { /* context not yet set */ }
    }
    if (!SoundFactory2Engine.instance || SoundFactory2Engine.instance._disposed) {
      SoundFactory2Engine.instance = new SoundFactory2Engine();
    }
    return SoundFactory2Engine.instance;
  }

  static hasInstance(): boolean {
    return !!SoundFactory2Engine.instance && !SoundFactory2Engine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'soundfactory',
      workletFile: 'SoundFactory2.worklet.js',
      wasmFile: 'SoundFactory2.wasm',
      jsFile: 'SoundFactory2.js',
      transformJS: soundfactoryTransform,
      workletCacheBust: true,
    };
  }

  protected createNode(): void {
    const ctx = this.audioContext;
    this.workletNode = new AudioWorkletNode(ctx, 'soundfactory-processor', channelOutputNodeOptions(4));

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          console.log('[SoundFactory2Engine] WASM ready');
          this.markNodeReady();
          if (this._resolveInit) { this._resolveInit(); this._resolveInit = null; }
          break;
        case 'moduleLoaded':
          this.settleModuleLoad();
          useOscilloscopeStore.getState().setChipInfo(4, 0, ['Paula 0', 'Paula 1', 'Paula 2', 'Paula 3']);
          console.log('[SoundFactory2Engine] Module loaded, subsongs:', data.subsongCount);
          break;
        case 'oscData':
          useOscilloscopeStore.getState().updateChannelData(data.channels, data.frame, data.sampleRate);
          break;
        case 'songEnd':
          this._songEndCallback?.();
          break;
        case 'position':
          this._positions.emit(data);
          break;
        case 'error':
          console.error('[SoundFactory2Engine]', data.message);
          this.failModuleLoad(String(data.message ?? 'module load failed'));
          break;
      }
    };

    this.workletNode.port.postMessage({
      type: 'init', sampleRate: ctx.sampleRate,
      wasmBinary: SoundFactory2Engine.cache.wasmBinary, jsCode: SoundFactory2Engine.cache.jsCode,
    });
    this.workletNode.connect(this.output, 0);
  }

  /** `rowStep` = ticks per grid row (the song's initialSpeed): the playhead row is floor(tick / rowStep). Past `totalRows` the playhead
   *  goes round the last `loopRows` rows as the replayer does (0: the song ends, it holds the last row). `subsong` counts from 0. */
  async loadTune(buffer: ArrayBuffer, rowStep = 1, totalRows = 0, loopRows = 0, subsong = 0): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('SoundFactory2Engine not initialized');
    const answered = this.beginModuleLoad();
    this.workletNode.port.postMessage({ type: 'loadModule', moduleData: buffer, rowStep, totalRows, loopRows, subsong });
    await answered;
    this._hasModule = true;
  }

  private _hasModule = false;
  private _keyModule: Promise<void> | null = null;
  private _keyGen = 0;
  /** The key still waiting for its module: its release follows it. */
  private _attack: Promise<void> | null = null;

  /** Keyboard key on voice 0 (C sf_key; Amiga period, 856 = C-1). In an empty song the worklet
   *  holds the shipped template module first: sf_key plays the module's own instrument, so an
   *  instrument edit (setInstrumentParam) is heard on the next key. */
  noteOn(instrument: number, period: number, _velocity: number): void {
    const gen = ++this._keyGen;
    const key = () => {
      if (gen !== this._keyGen) return;
      this._attack = null;
      this.workletNode?.port.postMessage({ type: 'noteOn', instrument, period });
    };
    if (this._hasModule) { key(); return; }
    this._keyModule ??= fetch('/templates/soundFactory.psf')
      .then((r) => { if (!r.ok) throw new Error(`SoundFactory2 template fetch failed: ${r.status}`); return r.arrayBuffer(); })
      .then((b) => this.loadTune(b));
    this._attack = this._keyModule.then(key, (err) => { this._keyModule = null; console.error('[SoundFactory2Engine] key module', err); });
  }

  noteOff(): void {
    const gen = this._keyGen;
    releaseAfterAttack(this._attack, () => { if (gen === this._keyGen) this.workletNode?.port.postMessage({ type: 'noteOff' }); });
  }

  /** Start-at-position: the next play() runs the sequencer silently to grid tick `tick` and plays from there. */
  seekTick(tick: number): void {
    this.workletNode?.port.postMessage({ type: 'seek', tick });
  }

  /** Swap the playing module for an edited one without restarting: the worklet runs it silently up to the position played. */
  swapModule(buffer: ArrayBuffer, rowStep = 1, totalRows = 0, loopRows = 0): void {
    this.workletNode?.port.postMessage({ type: 'swapModule', moduleData: buffer, rowStep, totalRows, loopRows });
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

  /** Edit a pattern cell in the WASM replayer */
  setCell(index: number, row: number, channel: number, note: number, instrument: number, effect: number, effectArg: number): void {
    this.workletNode?.port.postMessage({ type: 'setCell', index, row, channel, note, instrument, effect, effectArg });
  }

  /**
   * Set an instrument parameter by name on the DefineInstr record that starts at `recordOffset`
   * (file offset, the parser's soundFactoryInstrument.recordOffset). Reaches the live playing copy.
   */
  setInstrumentParam(recordOffset: number, param: string, value: number): void {
    this.workletNode?.port.postMessage({ type: 'setInstrumentParam', recordOffset, param, value });
  }

  /** The row and song-order index the replayer is on, as the grid shows them. */
  onPositionUpdate(cb: (update: EnginePositionUpdate) => void): () => void {
    return this._positions.add(cb);
  }

  override dispose(): void {
    this._positions.clear();
    super.dispose();
    if (SoundFactory2Engine.instance === this) SoundFactory2Engine.instance = null;
  }
}
