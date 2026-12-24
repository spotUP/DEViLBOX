/**
 * VoodooEngine.ts — Singleton WASM engine wrapper for Voodoo replayer
 * Whole-song replayer: loads entire file, WASM handles sequencing + audio.
 * Follows the BdEngine/SonicArrangerEngine pattern.
 */

import { useOscilloscopeStore } from '@stores/useOscilloscopeStore';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { getFormatStoreRefOrNull } from '@/stores/storeAccess';
import {
  WASMChannelOutputsEngine,
  channelOutputNodeOptions,
  createWASMAssetsCache,
  type WASMAssetsCache,
  type WASMLoaderConfig,
} from '@engine/wasm/WASMSingletonBase';
import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';

function voodooTransform(code: string): string {
  return code
    .replace(/import\.meta\.url/g, "'.'")
    .replace(/export\s+default\s+\w+;?/g, '')
    .replace(/self\.location\.href/g, "'.'")
    .replace(/_scriptName=globalThis\.document\?\.currentScript\?\.src/, '_scriptName="."')
    .replace(/var\s+wasmBinary;/, 'var wasmBinary = Module["wasmBinary"];')
    .replace('HEAPU8=new Uint8Array(b);', 'HEAPU8=Module["HEAPU8"]=new Uint8Array(b);')
    .replace('HEAPF32=new Float32Array(b);', 'HEAPF32=Module["HEAPF32"]=new Float32Array(b);');
}

/** The file of the open song if it is a Voodoo Supreme song; UADE or nuade plays it, so this engine has not loaded it. */
function openSongBytes(): ArrayBuffer | null {
  const s = getFormatStoreRefOrNull()?.getState() as
    { uadeVariableLayout?: { formatId: string } | null; uadeEditableFileData?: ArrayBuffer | null; nuadeFileData?: ArrayBuffer | null } | undefined;
  return s?.uadeVariableLayout?.formatId === 'uade_vss' ? s.uadeEditableFileData ?? s.nuadeFileData ?? null : null;
}

export class VoodooEngine extends WASMChannelOutputsEngine {
  /** The worklet narrows its Amiga L/R mix by the stereo separation setting (worklets/channel-outputs.js). */
  protected override supportsStereoSeparation(): boolean { return true; }

  private static instance: VoodooEngine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  private _songEndCallback: (() => void) | null = null;

  private constructor() {
    super();
    this.initialize(VoodooEngine.cache);
  }

  static getInstance(): VoodooEngine {
    if (VoodooEngine.instance && !VoodooEngine.instance._disposed) {
      try {
        const currentCtx = getDevilboxAudioContext();
        if (VoodooEngine.instance.audioContext !== currentCtx) {
          VoodooEngine.instance.dispose();
        }
      } catch { /* context not yet set */ }
    }
    if (!VoodooEngine.instance || VoodooEngine.instance._disposed) {
      VoodooEngine.instance = new VoodooEngine();
    }
    return VoodooEngine.instance;
  }

  static hasInstance(): boolean {
    return !!VoodooEngine.instance && !VoodooEngine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'voodoo',
      workletFile: 'Voodoo.worklet.js',
      wasmFile: 'Voodoo.wasm',
      jsFile: 'Voodoo.js',
      transformJS: voodooTransform,
      workletCacheBust: true,
    };
  }

  protected createNode(): void {
    const ctx = this.audioContext;
    this.workletNode = new AudioWorkletNode(ctx, 'voodoo-processor', channelOutputNodeOptions(4));

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          console.log('[VoodooEngine] WASM ready');
          this.markNodeReady();
          if (this._resolveInit) { this._resolveInit(); this._resolveInit = null; }
          break;
        case 'moduleLoaded':
          useOscilloscopeStore.getState().setChipInfo(4, 0, ['Paula 0', 'Paula 1', 'Paula 2', 'Paula 3']);
          console.log('[VoodooEngine] Module loaded, subsongs:', data.subsongCount);
          break;
        case 'oscData':
          useOscilloscopeStore.getState().updateChannelData(data.channels, data.frame, data.sampleRate);
          break;
        case 'songEnd':
          this._songEndCallback?.();
          break;
        case 'error':
          console.error('[VoodooEngine]', data.message);
          break;
      }
    };

    this.workletNode.port.postMessage({
      type: 'init', sampleRate: ctx.sampleRate,
      wasmBinary: VoodooEngine.cache.wasmBinary, jsCode: VoodooEngine.cache.jsCode,
    });
    this.workletNode.connect(this.output, 0);
  }

  async loadTune(buffer: ArrayBuffer): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('VoodooEngine not initialized');
    this.workletNode.port.postMessage({ type: 'loadModule', moduleData: buffer });
  }

  private _keyModule: Promise<void> | null = null;
  /** The song bytes _keyModule loaded; null = the template. */
  private _keySource: ArrayBuffer | null = null;
  private _keyGen = 0;
  /** The key still waiting for its module: its release follows it. */
  private _attack: Promise<void> | null = null;

  /** The keyboard voice and the instrument editor use the open song's instruments. With no Voodoo song open they
   *  use the shipped template (a copy of the real song voo8.vss). */
  ensureModule(): Promise<void> {
    const source = openSongBytes();
    if (this._keyModule && this._keySource === source) return this._keyModule;
    this._keySource = source;
    const bytes = source
      ? Promise.resolve(source)
      : fetch('/templates/voodoo.vss').then((r) => { if (!r.ok) throw new Error(`Voodoo template fetch failed: ${r.status}`); return r.arrayBuffer(); });
    const loading: Promise<void> = bytes
      .then((b) => { if (this._keyModule === loading) return this.loadTune(b); })
      .catch((err: unknown) => { if (this._keyModule === loading) this._keyModule = null; throw err; });
    this._keyModule = loading;
    return loading;
  }

  /** Keyboard key (C vs_key on voice 0, the song's own track routine with the instrument's song
   *  setup; the period picks the nearest entry of the replayer's period table). The first key
   *  freezes the song; a volume edit is heard on the next key. Velocity is unused. */
  noteOn(instrument: number, period: number, _velocity: number): void {
    const gen = ++this._keyGen;
    const key = () => {
      if (gen !== this._keyGen) return;
      this._attack = null;
      this.workletNode?.port.postMessage({ type: 'noteOn', instrument, period });
    };
    this._attack = this.ensureModule().then(key, (err) => console.error('[VoodooEngine] key module', err));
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

  /** Edit a pattern cell in the WASM replayer */
  setCell(index: number, row: number, channel: number, note: number, instrument: number, effect: number, effectArg: number): void {
    this.workletNode?.port.postMessage({ type: 'setCell', index, row, channel, note, instrument, effect, effectArg });
  }

  /** Set an instrument parameter by name */
  setInstrumentParam(instrument: number, param: string, value: number): void {
    this.workletNode?.port.postMessage({ type: 'setInstrumentParam', instrument, param, value });
  }

  override dispose(): void {
    super.dispose();
    if (VoodooEngine.instance === this) VoodooEngine.instance = null;
  }
}
