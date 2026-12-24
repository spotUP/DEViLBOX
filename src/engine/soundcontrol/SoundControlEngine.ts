/**
 * SoundControlEngine.ts — Singleton WASM engine wrapper for SoundControl replayer
 * Whole-song replayer: loads entire file, WASM handles sequencing + audio.
 * Follows the BdEngine/SonicArrangerEngine pattern.
 */

import { useOscilloscopeStore } from '@stores/useOscilloscopeStore';
import type { PlaybackCoordinator } from '@engine/PlaybackCoordinator';
import type { TrackerSong } from '@engine/TrackerReplayer';
import { tickGridPosition, type TickGrid } from '@/lib/tracker/tickGridPosition';
import { getDevilboxAudioContext } from '@/utils/audio-context';
import { ChannelMeterFeed } from '../tone/channelMeterFeed';
import {
  WASMChannelOutputsEngine,
  channelOutputNodeOptions,
  createWASMAssetsCache,
  type WASMAssetsCache,
  type WASMLoaderConfig,
} from '@engine/wasm/WASMSingletonBase';
import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';

function soundcontrolTransform(code: string): string {
  return code
    .replace(/import\.meta\.url/g, "'.'")
    .replace(/export\s+default\s+\w+;?/g, '')
    .replace(/self\.location\.href/g, "'.'")
    .replace(/_scriptName=globalThis\.document\?\.currentScript\?\.src/, '_scriptName="."')
    .replace(/var\s+wasmBinary;/, 'var wasmBinary = Module["wasmBinary"];')
    .replace('HEAPU8=new Uint8Array(b);', 'HEAPU8=Module["HEAPU8"]=new Uint8Array(b);')
    .replace('HEAPF32=new Float32Array(b);', 'HEAPF32=Module["HEAPF32"]=new Float32Array(b);');
}

/**
 * Grid ticks (speed per row) the song has played after `frames` output frames, -1 before the first row. The player runs
 * on 50 Hz plays, the first ~one play in; a 3.x song (uadePlayerTickGrid: 1.5 plays a step) plays its first step on the
 * second play (sc3x_play: speed_counter2 reaches 2), so row r starts on play 2 + r * speed.
 * shortcut: 4.x songs (fractional BPM grid) take a one-play lead unmeasured; measure when one is reported off.
 */
export function soundControlGridTicks(frames: number, sampleRate: number, song: Pick<TrackerSong, 'initialBPM' | 'uadePlayerTickGrid'>): number {
  const lead = song.uadePlayerTickGrid ? 2 : 1;
  const t = frames / sampleRate - lead / 50;
  return t < 0 ? -1 : Math.floor((t * (song.initialBPM || 125)) / 2.5 + 1e-9);
}

const meterFeed = new ChannelMeterFeed();

export class SoundControlEngine extends WASMChannelOutputsEngine {
  /** The worklet narrows its Amiga L/R mix by the stereo separation setting (worklets/channel-outputs.js). */
  protected override supportsStereoSeparation(): boolean { return true; }

  private static instance: SoundControlEngine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  private _songEndCallback: (() => void) | null = null;

  private constructor() {
    super();
    this.initialize(SoundControlEngine.cache);
  }

  static getInstance(): SoundControlEngine {
    if (SoundControlEngine.instance && !SoundControlEngine.instance._disposed) {
      try {
        const currentCtx = getDevilboxAudioContext();
        if (SoundControlEngine.instance.audioContext !== currentCtx) {
          SoundControlEngine.instance.dispose();
        }
      } catch { /* context not yet set */ }
    }
    if (!SoundControlEngine.instance || SoundControlEngine.instance._disposed) {
      SoundControlEngine.instance = new SoundControlEngine();
    }
    return SoundControlEngine.instance;
  }

  static hasInstance(): boolean {
    return !!SoundControlEngine.instance && !SoundControlEngine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'soundcontrol',
      workletFile: 'SoundControl.worklet.js',
      wasmFile: 'SoundControl.wasm',
      jsFile: 'SoundControl.js',
      transformJS: soundcontrolTransform,
      workletCacheBust: true,
    };
  }

  protected createNode(): void {
    const ctx = this.audioContext;
    this.workletNode = new AudioWorkletNode(ctx, 'soundcontrol-processor', channelOutputNodeOptions(4));

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          console.log('[SoundControlEngine] WASM ready');
          this.markNodeReady();
          if (this._resolveInit) { this._resolveInit(); this._resolveInit = null; }
          break;
        case 'moduleLoaded':
          this.settleModuleLoad();
          useOscilloscopeStore.getState().setChipInfo(4, 0, ['Paula 0', 'Paula 1', 'Paula 2', 'Paula 3']);
          console.log('[SoundControlEngine] Module loaded, subsongs:', data.subsongCount);
          break;
        case 'oscData':
          useOscilloscopeStore.getState().updateChannelData(data.channels, data.frame, data.sampleRate);
          break;
        case 'position':
          this._positionCallback?.(data.frames, data.audioTime);
          break;
        case 'chLevels':
          meterFeed.reportFromWorklet(data, this.audioContext);
          break;
        case 'songEnd':
          this._songEndCallback?.();
          break;
        case 'error':
          console.error('[SoundControlEngine]', data.message);
          this.failModuleLoad(String(data.message ?? 'module load failed'));
          break;
      }
    };

    this.workletNode.port.postMessage({
      type: 'init', sampleRate: ctx.sampleRate,
      wasmBinary: SoundControlEngine.cache.wasmBinary, jsCode: SoundControlEngine.cache.jsCode,
    });
    this.workletNode.connect(this.output, 0);
  }

  /** Swap the playing module for an edited one without restarting: the worklet runs it silently up to the position played. */
  swapModule(buffer: ArrayBuffer): void {
    this.workletNode?.port.postMessage({ type: 'swapModule', moduleData: buffer });
  }

  async loadTune(buffer: ArrayBuffer): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('SoundControlEngine not initialized');
    const answered = this.beginModuleLoad();
    meterFeed.clearHeld();
    this.workletNode.port.postMessage({ type: 'loadModule', moduleData: buffer });
    await answered;
    this._hasModule = true;
  }

  private _hasModule = false;
  private _keyModule: Promise<void> | null = null;
  private _keyGen = 0;
  /** The key still waiting for its module: its release follows it. */
  private _attack: Promise<void> | null = null;

  /** Keyboard key on voice 0 (C sc_key; Amiga period, 428 = C-2). In an empty song the worklet
   *  holds the shipped 4.0/5.0 template module first: sc_key plays the module's own instrument and
   *  envelope, so an instrument edit (setInstrumentParam) is heard on the next key. 3.x modules
   *  have no instrument table and stay keyless. */
  noteOn(instrument: number, period: number, _velocity: number): void {
    const gen = ++this._keyGen;
    const key = () => {
      if (gen !== this._keyGen) return;
      this._attack = null;
      this.workletNode?.port.postMessage({ type: 'noteOn', instrument, period });
    };
    if (this._hasModule) { key(); return; }
    this._keyModule ??= fetch('/templates/soundControl.sc')
      .then((r) => { if (!r.ok) throw new Error(`SoundControl template fetch failed: ${r.status}`); return r.arrayBuffer(); })
      .then((b) => this.loadTune(b));
    this._attack = this._keyModule.then(key, (err) => { this._keyModule = null; console.error('[SoundControlEngine] key module', err); });
  }

  noteOff(): void {
    const gen = this._keyGen;
    releaseAfterAttack(this._attack, () => { if (gen === this._keyGen) this.workletNode?.port.postMessage({ type: 'noteOff' }); });
  }

  play(): void {
    this.workletNode?.port.postMessage({ type: 'play' });
    this.afterPlay();
  }
  stop(): void { meterFeed.clearHeld(); this.workletNode?.port.postMessage({ type: 'stop' }); }
  pause(): void { this.workletNode?.port.postMessage({ type: 'pause' }); }

  setMuteMask(mask: number): void {
    this.workletNode?.port.postMessage({ type: 'setChannelMask', mask });
  }

  onSongEnd(callback: () => void): void { this._songEndCallback = callback; }

  private _positionCallback: ((frames: number, audioTime: number) => void) | null = null;

  /**
   * Drive the playhead from the frames this engine has played (owner 2026-12-10 "audio/video offset": the TS scheduler
   * started its rows on its own clock, apart from the worklet's first sample and without the output latency).
   */
  subscribeToCoordinator(coordinator: PlaybackCoordinator, song: TrackerSong): () => void {
    const grid: TickGrid = { speed: song.initialSpeed || 6, songPositions: song.songPositions, patternLengths: song.patterns.map((p) => p.length), loopFrom: song.restartPosition ?? 0 };
    const sr = this.audioContext.sampleRate;
    let lastRow = -1, lastPos = -1;
    this._positionCallback = (frames, audioTime) => {
      const ticks = soundControlGridTicks(frames, sr, song);
      if (ticks < 0) return;
      const { songPos, row } = tickGridPosition(ticks, grid);
      if (row === lastRow && songPos === lastPos) return;
      lastRow = row; lastPos = songPos;
      coordinator.dispatchEnginePosition(row, songPos, audioTime);
    };
    return () => { this._positionCallback = null; };
  }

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
    if (SoundControlEngine.instance === this) SoundControlEngine.instance = null;
  }
}
