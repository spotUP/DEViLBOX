/**
 * ProTrekkrEngine.ts - Singleton WASM engine wrapper for ProTrekkr and NoiseTrekker songs (.ptk, .ntk):
 * ProTrekkr's own replayer (protrekkr-wasm). Whole-song replayer: the WASM engine sequences the notes
 * and renders the audio. Follows the JxsEngine pattern.
 */

import { getDevilboxAudioContext } from '@/utils/audio-context';

import {
  WASMChannelOutputsEngine,
  channelOutputNodeOptions,
  createWASMAssetsCache,
  type WASMAssetsCache,
  type WASMLoaderConfig,
} from '@engine/wasm/WASMSingletonBase';
import { useOscilloscopeStore } from '@stores/useOscilloscopeStore';
import { ChannelMeterFeed } from '@engine/tone/channelMeterFeed';
import { actionamicsTransform } from '@engine/actionamics/ActionamicsEngine';

/** Where the replayer is, in the engine position contract: the index into songPositions (= the song's sequence position) and the row. */
export interface ProTrekkrPositionUpdate {
  songPos: number;
  row: number;
}

/** Tracks a ProTrekkr song can carry (the replayer's MAX_TRACKS). */
export const PROTREKKR_MAX_TRACKS = 16;

/** The channel VU meters' feed: per-voice levels and note-start counts from the worklet. */
const meterFeed = new ChannelMeterFeed();

export class ProTrekkrEngine extends WASMChannelOutputsEngine {
  private static instance: ProTrekkrEngine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  private _songEndCallback: (() => void) | null = null;
  /** Bit c set = voice c audible (the mixer's mask); the worklet mutes the rest in the WASM. */
  private _muteMask = 0xffff;
  private _positionCallbacks = new Set<(update: ProTrekkrPositionUpdate) => void>();

  private constructor() {
    super();
    this.initialize(ProTrekkrEngine.cache);
  }

  static getInstance(): ProTrekkrEngine {
    if (ProTrekkrEngine.instance && !ProTrekkrEngine.instance._disposed) {
      try {
        const currentCtx = getDevilboxAudioContext();
        if (ProTrekkrEngine.instance.audioContext !== currentCtx) {
          ProTrekkrEngine.instance.dispose();
        }
      } catch { /* context not yet set */ }
    }
    if (!ProTrekkrEngine.instance || ProTrekkrEngine.instance._disposed) {
      ProTrekkrEngine.instance = new ProTrekkrEngine();
    }
    return ProTrekkrEngine.instance;
  }

  static hasInstance(): boolean {
    return !!ProTrekkrEngine.instance && !ProTrekkrEngine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return {
      dir: 'protrekkr',
      workletFile: 'ProTrekkr.worklet.js',
      wasmFile: 'ProTrekkr.wasm',
      jsFile: 'ProTrekkr.js',
      // Same emscripten ES-module glue rewrite as every other whole-song engine.
      transformJS: actionamicsTransform,
      workletCacheBust: true,
    };
  }

  protected createNode(): void {
    const ctx = this.audioContext;
    // The main mix plus one output per voice the format can carry; the worklet renders every voice into its own buffer.
    this.workletNode = new AudioWorkletNode(ctx, 'protrekkr-processor', channelOutputNodeOptions(PROTREKKR_MAX_TRACKS));

    this.workletNode.port.onmessage = (event) => this.handleWorkletMessage(event.data);

    this.workletNode.port.postMessage({
      type: 'init', sampleRate: ctx.sampleRate,
      wasmBinary: ProTrekkrEngine.cache.wasmBinary, jsCode: ProTrekkrEngine.cache.jsCode,
    });
    this.sendMuteMask();
    this.workletNode.connect(this.output, 0);
  }

  /** One message from the worklet. */
  handleWorkletMessage(data: {
    type: string; songPos: number; row: number; message?: string;
    channels?: number | Int16Array[]; frame?: number; sampleRate?: number;
    levels?: number[]; noteStarts?: number[]; audioTime?: number;
  }): void {
    switch (data.type) {
      case 'ready':
        console.log('[ProTrekkrEngine] WASM ready');
        this.markNodeReady();
        if (this._resolveInit) { this._resolveInit(); this._resolveInit = null; }
        break;
      case 'moduleLoaded': {
        this.settleModuleLoad();
        // The channel VU meters and the per-channel oscilloscopes read the oscilloscope store: one entry per voice.
        const voices = typeof data.channels === 'number' ? data.channels : 0;
        useOscilloscopeStore.getState().setChipInfo(voices, 0, Array.from({ length: voices }, (_, c) => `Channel ${c + 1}`));
        console.log('[ProTrekkrEngine] Module loaded, voices:', voices);
        break;
      }
      case 'oscData':
        // Per-voice audio from the worklet's DevilboxChannelStream.
        if (Array.isArray(data.channels)) {
          useOscilloscopeStore.getState().updateChannelData(data.channels, data.frame ?? 0, data.sampleRate ?? 0);
        }
        break;
      case 'chLevels':
        if (data.levels) meterFeed.reportFromWorklet({ levels: data.levels, noteStarts: data.noteStarts, audioTime: data.audioTime }, this.audioContext);
        break;
      case 'position':
        for (const cb of this._positionCallbacks) cb({ songPos: data.songPos, row: data.row });
        break;
      case 'songEnd':
        this._songEndCallback?.();
        break;
      case 'error':
        console.error('[ProTrekkrEngine]', data.message);
        this.failModuleLoad(String(data.message ?? 'module load failed'));
        break;
    }
  }

  async loadTune(buffer: ArrayBuffer): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('ProTrekkrEngine not initialized');
    meterFeed.clearHeld();
    const answered = this.beginModuleLoad();
    this.workletNode.port.postMessage({ type: 'loadModule', moduleData: buffer });
    await answered;
    this.sendMuteMask();
  }

  play(): void {
    this.workletNode?.port.postMessage({ type: 'play' });
    this.afterPlay();
  }
  stop(): void { meterFeed.clearHeld(); this.workletNode?.port.postMessage({ type: 'stop' }); }
  /** Go to a song position and row; the worklet keeps it for the next play. */
  seekToRow(songPos: number, row: number): void {
    meterFeed.clearHeld();
    this.workletNode?.port.postMessage({ type: 'seekToRow', songPos, row });
  }
  pause(): void { this.workletNode?.port.postMessage({ type: 'pause' }); }

  /** Mixer mute/solo: bit c set = voice c audible. Muted voices are silent in the main mix and in their per-voice outputs. */
  setMuteMask(mask: number): void {
    this._muteMask = mask;
    this.sendMuteMask();
  }
  private sendMuteMask(): void {
    this.workletNode?.port.postMessage({ type: 'setMuteMask', mutedVoices: ~this._muteMask & 0xffff });
    // The 303 units' grid channels (protrekkr303Projection) mute the unit itself.
    this._303Channels.forEach((ch, unit) => {
      this.workletNode?.port.postMessage({ type: 'set303Mute', unit, on: ch !== null && !((this._muteMask >>> ch) & 1) });
    });
  }

  private _303Channels: (number | null)[] = [null, null];
  /** The grid channel of each 303 unit (null: not shown). */
  set303Channels(channels: (number | null)[]): void {
    this._303Channels = channels;
    this.sendMuteMask();
  }

  /** Live edit: one 303 step (ptk_303_set_step). */
  set303Step(unit: number, pattern: number, step: number, tone: number, flags: number): void {
    this.workletNode?.port.postMessage({ type: 'set303Step', unit, pattern, step, tone, flags });
  }

  /** Live edit: one song field by name (ptk_set_field), e.g. a 303 knob. */
  setField(name: string, index: number, value: number): void {
    this.workletNode?.port.postMessage({ type: 'setField', name, index, value });
  }

  /** The song bytes the worklet's keyboard copy of the module holds. */
  private _previewSource: ArrayBuffer | null = null;
  /** Hand the worklet the song's bytes for its keyboard copy of the module. All instruments share the copy: false
   *  when it holds this song already, since loading it again would end the keys that sound. */
  previewLoad(buffer: ArrayBuffer): boolean {
    if (buffer === this._previewSource) return false;
    this._previewSource = buffer;
    this.postKey({ type: 'previewLoad', buffer });
    return true;
  }
  /** One key: the 1-based instrument (the cell's instrument byte) at the replayer's raw note number, volume 0..1. */
  /** `unit303`: play the note on that 303 unit (`note` is then the unit's tone, C-2 = 0) instead of `instrument`. */
  noteOn(instrument: number, note: number, volume: number, atTime?: number, unit303?: 0 | 1): void {
    this.postKey({ type: 'noteOn', atTime, instrument, note, volume, unit303 });
  }
  /** Lets go of the key of `instrument` (1-based) or of `unit303`, of every key without them. */
  noteOff(atTime?: number, instrument?: number, unit303?: 0 | 1): void { this.postKey({ type: 'noteOff', atTime, instrument, unit303 }); }

  /** Live edit: a cell's 42 raw bytes into the playing song (ptk_set_cell, kept across the restart at song end). */
  setCell(pattern: number, row: number, track: number, bytes: Uint8Array): void {
    this.workletNode?.port.postMessage({ type: 'setCell', pattern, row, track, bytes });
  }

  /** Live edit: switch a track on or off at one song position (ptk_set_active, kept across the restart). */
  setActive(position: number, track: number, on: boolean): void {
    this.workletNode?.port.postMessage({ type: 'setActive', position, track, on });
  }

  /** Live edit: synth parameters of one instrument slot (0-based), keyed by Synth_Parameters field name. */
  setInstrumentParams(instrument: number, params: Record<string, unknown>): void {
    this.workletNode?.port.postMessage({ type: 'setInstrumentParams', instrument, params });
  }

  onPositionUpdate(cb: (update: ProTrekkrPositionUpdate) => void): () => void {
    this._positionCallbacks.add(cb);
    return () => this._positionCallbacks.delete(cb);
  }

  onSongEnd(callback: () => void): void { this._songEndCallback = callback; }

  override dispose(): void {
    this._positionCallbacks.clear();
    super.dispose();
    if (ProTrekkrEngine.instance === this) ProTrekkrEngine.instance = null;
  }
}
