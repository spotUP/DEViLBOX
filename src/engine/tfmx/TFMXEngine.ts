/**
 * TFMXEngine.ts — Singleton AudioWorklet wrapper for TFMX WASM synth
 *
 * Manages loading TFMX.wasm + TFMX.worklet.js and creating/communicating
 * with the AudioWorklet. Follows the SoundMonEngine singleton pattern exactly.
 *
 * Usage: call TFMXEngine.getInstance() to get (or create) the singleton.
 * Multiple TFMXSynth instances share this single engine.
 */

import { getDevilboxAudioContext } from '@/utils/audio-context';
import { useOscilloscopeStore } from '@stores/useOscilloscopeStore';
import { getFormatStoreRefOrNull } from '@stores/storeAccess';
import { ChannelMeterFeed } from '../tone/channelMeterFeed';
import {
  WASMChannelOutputsEngine,
  channelOutputNodeOptions,
  createWASMAssetsCache,
  type WASMAssetsCache,
  type WASMLoaderConfig,
} from '@engine/wasm/WASMSingletonBase';

export function tfmxTransform(code: string): string {
  return code
    .replace(/import\.meta\.url/g, "'.'")
    .replace(/export\s+default\s+\w+;?/g, '')
    .replace(/var\s+wasmBinary;/, 'var wasmBinary = Module["wasmBinary"];')
    .replace('HEAPU8=new Uint8Array(b);', 'HEAPU8=Module["HEAPU8"]=new Uint8Array(b);')
    .replace('HEAPF32=new Float32Array(b);', 'HEAPF32=Module["HEAPF32"]=new Float32Array(b);');
}

/** A module-player position report, about every 100 ms. */
export interface TFMXModulePosition {
  samplesRendered: number;
  elapsedMs?: number;
  songEnd: boolean;
  /** Hippel decoders: voice 0's track step from the song's first; -1 otherwise. */
  step?: number;
  /** Hippel decoders: file offset of voice 0's next pattern byte; -1 otherwise. */
  patternOffset?: number;
  /** TFMX decoder: ticks the playing command still waits (Note+wait ee, F3 bb count down); Hippel COSO: steps of the playing event still to come; -1 otherwise. */
  wait?: number;
  /** TFMX decoder: every track's place, flat [step, offset0, wait0, offset1, wait1, ...]: the mdat offset of the command the track is on (-1: the track plays nothing) and the ticks it still waits there. Absent for Hippel. */
  tracks?: number[];
  /** TFMX decoder: how far the running pattern tick has played, 0..1, and one pattern tick in seconds (tfmx_module_tick_clock). */
  tickPhase?: number;
  tickSec?: number;
  /** Audio context time (seconds) of the last sample rendered before this report. */
  audioTime?: number;
}

/** Channel VU feed: the worklet's per-channel note starts (Paula DMA-on) and levels. */
const tfmxMeterFeed = new ChannelMeterFeed();

export class TFMXEngine extends WASMChannelOutputsEngine {
  private static instance: TFMXEngine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  private _playerHandleResolvers: Array<(handle: number) => void> = [];
  private _positionCallbacks: Array<(update: TFMXModulePosition) => void> = [];
  private _songEndCallbacks: Array<() => void> = [];
  private _moduleLoadedInfo: { voices: number; songs: number; duration: number } = { voices: 0, songs: 0, duration: 0 };

  /** The subsong loadTune started; a reload (a macro edit, a grid edit) keeps it. */
  private _subsong = 0;
  /** The song and subsong the keyboard decoder holds; null after an edit of the module (its bytes change in place). */
  private _keySong: { mdat: ArrayBuffer; subsong: number } | null = null;
  /** The key the keyboard decoder sounds (it plays one at a time, as a channel does). */
  private _heldKey: { macroIdx: number; note: number } | null = null;
  private _smplData: ArrayBuffer | null = null;
  /** The module the decoder plays now: the one loadTune started, or the last reloadModule. */
  private _mdatData: ArrayBuffer | null = null;

  /** The module the decoder plays now (a grid edit can reload a CoSo song laid out again, at other offsets). */
  get currentModule(): ArrayBuffer | null {
    return this._mdatData;
  }

  private constructor() {
    super();
    this.initialize(TFMXEngine.cache);
  }

  static getInstance(): TFMXEngine {
    const currentCtx = getDevilboxAudioContext();
    if (!TFMXEngine.instance || TFMXEngine.instance._disposed ||
        TFMXEngine.instance.audioContext !== currentCtx) {
      if (TFMXEngine.instance && !TFMXEngine.instance._disposed) {
        TFMXEngine.instance.dispose();
      }
      TFMXEngine.instance = new TFMXEngine();
    }
    return TFMXEngine.instance;
  }

  static hasInstance(): boolean {
    return !!TFMXEngine.instance && !TFMXEngine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'tfmx',
      workletFile: 'TFMX.worklet.js',
      wasmFile: 'TFMX.wasm',
      jsFile: 'TFMX.js',
      transformJS: tfmxTransform,
    };
  }

  protected createNode(): void {
    const ctx = this.audioContext;

    // Output 0 is the mix; 5..36 carry each voice as a dub send
    // (worklets/channel-outputs.js), 1..4 the isolation slots: the decoder
    // leaves their voices and instruments out of its mix itself.
    this.workletNode = new AudioWorkletNode(ctx, 'tfmx-processor', channelOutputNodeOptions(8));

    this.workletNode.port.onmessage = (event) => {
      const data = event.data;
      switch (data.type) {
        case 'ready':
          this.markNodeReady();
          if (this._resolveInit) {
            this._resolveInit();
            this._resolveInit = null;
          }
          break;

        case 'error':
          console.error('[TFMXEngine]', data.message);
          // Unblock any pending waitForPlayerHandle() callers (e.g. pool-full) with sentinel -1
          if (this._playerHandleResolvers.length > 0) {
            const resolve = this._playerHandleResolvers.shift()!;
            resolve(-1);
          }
          // A refusal rejects the load in flight (no-op when none is in flight).
          this.failModuleLoad(String(data.message ?? 'TFMX worklet error'));
          break;

        case 'playerCreated':
          if (this._playerHandleResolvers.length > 0) {
            const resolve = this._playerHandleResolvers.shift()!;
            resolve(data.handle);
          }
          break;

        case 'moduleLoaded':
          // One scope per editor-grid channel: the decoder streams 8 for TFMX
          // (grid column c = Paula voice c; a 4-voice song leaves 4-7 silent) and
          // one per voice for Hippel. Where scopes and voices differ in count the scopes carry
          // the grid's own channel names, so none are given here.
          useOscilloscopeStore.getState().setChipInfo(
            data.scopeChannels ?? data.voices, 0,
            (data.scopeChannels ?? data.voices) === data.voices
              ? Array.from({ length: data.voices }, (_: unknown, v: number) => `Paula ${v}`)
              : undefined,
          );
          this._moduleLoadedInfo = { voices: data.voices, songs: data.songs, duration: data.duration };
          this.settleModuleLoad();
          break;

        case 'chLevels':
          tfmxMeterFeed.reportFromWorklet(data, this.audioContext);
          break;

        case 'oscData':
          useOscilloscopeStore.getState().updateChannelData(data.channels, data.frame, data.sampleRate);
          break;

        case 'modulePosition':
          for (const cb of this._positionCallbacks) {
            cb({ samplesRendered: data.samplesRendered, elapsedMs: data.elapsedMs, songEnd: data.songEnd, step: data.step, patternOffset: data.patternOffset, wait: data.wait, tracks: data.tracks, tickPhase: data.tickPhase, tickSec: data.tickSec, audioTime: data.audioTime });
          }
          break;

        case 'songEnd':
          for (const cb of [...this._songEndCallbacks]) cb();
          break;
      }
    };

    this.workletNode.port.postMessage({
      type: 'init',
      sampleRate: ctx.sampleRate,
      wasmBinary: TFMXEngine.cache.wasmBinary,
      jsCode: TFMXEngine.cache.jsCode,
    });

    this.workletNode.connect(this.output, 0);
  }

  sendMessage(msg: Record<string, unknown>, transfers?: Transferable[]): void {
    if (!this.workletNode) return;
    if (transfers) {
      this.workletNode.port.postMessage(msg, transfers);
    } else {
      this.workletNode.port.postMessage(msg);
    }
  }

  waitForPlayerHandle(): Promise<number> {
    return new Promise<number>((resolve) => {
      this._playerHandleResolvers.push(resolve);
    });
  }

  // ── Full-module playback API (singleton engine pattern) ──────────────────

  /**
   * Load a full TFMX module (mdat + optional smpl companion) for playback.
   * Returns module info: { voices, songs, duration }.
   */
  /** `subsong`: the song of the module's table to play (0-based) - for a Hippel song, the tune its grid shows. */
  async loadTune(mdatData: ArrayBuffer, smplData?: ArrayBuffer, subsong = 0): Promise<{ voices: number; songs: number; duration: number }> {
    await this._initPromise;
    this._subsong = subsong;
    this._smplData = smplData ?? null;
    this._mdatData = mdatData;
    if (!this.workletNode) throw new Error('TFMXEngine not initialized');

    const mdatCopy = mdatData.slice(0);
    const smplCopy = smplData ? smplData.slice(0) : null;
    const transfers: Transferable[] = [mdatCopy];
    if (smplCopy) transfers.push(smplCopy);

    const promise = this.beginModuleLoad();
    tfmxMeterFeed.clearHeld();

    this.workletNode.port.postMessage({
      type: 'loadModule',
      mdatBuffer: mdatCopy,
      smplBuffer: smplCopy,
      subsong,
    }, transfers);

    await promise;
    return this._moduleLoadedInfo;
  }

  /**
   * Re-load a TFMX module without resetting the engine — used by the macro
   * editor for live preview after editing instruments. The patched mdat
   * buffer is shipped to the worklet which runs `_tfmx_load_module` again.
   * If playback was active before reload it resumes automatically.
   */
  /**
   * Swap the playing module for an edited one without restarting (G24): reloadModule, which the worklet follows with a seek to the
   * time already played. The sample companion is the one the song was loaded with unless the caller has it.
   */
  swapModule(mdatData: ArrayBuffer, smplData?: ArrayBuffer | null): void {
    this.reloadModule(mdatData, smplData ?? this._smplData);
  }

  reloadModule(mdatData: ArrayBuffer, smplData?: ArrayBuffer | null): void {
    if (!this.workletNode) return;
    this._keySong = null;
    this._mdatData = mdatData;
    const mdatCopy = mdatData.slice(0);
    const smplCopy = smplData ? smplData.slice(0) : null;
    const transfers: Transferable[] = [mdatCopy];
    if (smplCopy) transfers.push(smplCopy);
    this.workletNode.port.postMessage({
      type: 'reloadModule',
      mdatBuffer: mdatCopy,
      smplBuffer: smplCopy,
      subsong: this._subsong,
    }, transfers);
  }

  play(): void {
    this.sendMessage({ type: 'modulePlay' });
    this.afterPlay();
  }

  pause(): void {
    // TFMX doesn't support true pause — stop the module
    this.sendMessage({ type: 'moduleStop' });
  }

  stop(): void {
    tfmxMeterFeed.clearHeld();
    this.sendMessage({ type: 'moduleStop' });
    this.sendMessage({ type: 'resetPlayers' });
    this._positionCallbacks = [];
    this._songEndCallbacks = [];
  }

  /** The TFMX decoder tells which macro each voice plays; the Hippel decoder in the same engine does not. */
  override supportsInstrumentSlots(): boolean {
    return !!(getFormatStoreRefOrNull()?.getState() as { tfmxFileData?: ArrayBuffer | null } | undefined)?.tfmxFileData;
  }

  /** Instrument ids are the module's macros + 1. */
  protected override playerInstruments(ids: readonly number[]): number[] { return ids.map((id) => id - 1); }

  onPositionUpdate(callback: (update: TFMXModulePosition) => void): () => void {
    this._positionCallbacks.push(callback);
    return () => {
      const idx = this._positionCallbacks.indexOf(callback);
      if (idx >= 0) this._positionCallbacks.splice(idx, 1);
    };
  }

  /** The song's own data stopped the player (track command EFFE 0000, or every track ended); a song that loops never reports it. The worklet renders no more of it. */
  onSongEnd(callback: () => void): () => void {
    this._songEndCallbacks.push(callback);
    return () => {
      const idx = this._songEndCallbacks.indexOf(callback);
      if (idx >= 0) this._songEndCallbacks.splice(idx, 1);
    };
  }

  /**
   * DEViLBOX extension: trigger a single instrument macro on a chosen voice
   * for editor preview/audition. Hits the new C export
   * `tfmx_module_preview_macro` which sets up the sequencer's `cmd` struct
   * and runs the regular noteCmd path; the next render tick produces audio.
   *
   * @param macroIdx 0..127  TFMX macro pointer-table index
   * @param note     0..63   TFMX note value (matches the editor's note range)
   * @param volume   0..15   relative volume (high nibble of cmd.cd)
   * @param channel  0..7    voice index — defaults to 0
   */
  previewMacro(macroIdx: number, note: number, volume: number, channel: number = 0): void {
    this.sendMessage({
      type: 'modulePreviewMacro',
      macroIdx,
      note,
      volume,
      channel,
    });
  }

  /**
   * Hand the worklet the song's mdat (and smpl) for its keyboard decoder: the song's own replayer with
   * its sequencer off, so a key plays only the macro it starts, at the subsong's tempo (tfmx_key_load).
   * Loaded once per song and subsong for all instruments, and again after an edit of the module.
   */
  keyLoad(mdat: ArrayBuffer, smpl: ArrayBuffer | null, subsong = 0): void {
    if (!this.workletNode || this._keySong?.mdat === mdat && this._keySong.subsong === subsong) return;
    this._keySong = { mdat, subsong };
    const mdatCopy = mdat.slice(0);
    const smplCopy = smpl ? smpl.slice(0) : null;
    const transfers: Transferable[] = [mdatCopy];
    if (smplCopy) transfers.push(smplCopy);
    this.sendMessage({ type: 'keyLoad', mdatBuffer: mdatCopy, smplBuffer: smplCopy, subsong }, transfers);
  }

  /** One key on the keyboard decoder: macro `macroIdx` (0..127) at TFMX note `note` (0..63), relative volume 0..15. */
  keyNote(macroIdx: number, note: number, volume: number): void {
    this._heldKey = { macroIdx, note };
    this.sendMessage({ type: 'keyNote', macroIdx, note, volume, channel: 0 });
  }

  /** The replayer's key-up for the key that sounds. A key that a later one replaced has no voice left to release. */
  keyRelease(macroIdx: number, note: number): void {
    if (this._heldKey?.macroIdx !== macroIdx || this._heldKey.note !== note) return;
    this._heldKey = null;
    this.sendMessage({ type: 'keyOff', release: true });
  }

  /** Silence the keyboard decoder at once. */
  keyOff(): void {
    this._heldKey = null;
    this.sendMessage({ type: 'keyOff' });
  }

  setMuteMask(mask: number): void {
    // The project-wide convention (useMixerStore, TrackerReplayer): bit N = 1
    // means voice N is AUDIBLE. This engine read it inverted, which went
    // unnoticed while nothing forwarded the mixer's mask to it; once Hippel
    // songs played here, the mask of four audible channels muted all four.
    for (let v = 0; v < 7; v++) {
      this.sendMessage({ type: 'moduleMuteVoice', voice: v, mute: (mask & (1 << v)) === 0 });
    }
  }

  override dispose(): void {
    super.dispose();
    this._positionCallbacks = [];
    this._songEndCallbacks = [];
    if (TFMXEngine.instance === this) {
      TFMXEngine.instance = null;
    }
  }
}
