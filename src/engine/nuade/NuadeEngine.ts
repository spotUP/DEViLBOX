/**
 * NuadeEngine.ts - the one engine for every format played by nuade (emoon/nuade: native C ports of the UADE players).
 *
 * nuade-wasm renders the stereo mix plus one mono buffer per voice; the worklet (public/nuade/Nuade.worklet.js) hands
 * the voices to the per-channel dub sends, isolation slots and scopes. Which player runs is the song's `nuadePlayerId`
 * (the nuade player id), forced at load. Protocol: nuadeProtocol.ts. Plan: thoughts/shared/plans/2026-10-13-nuade-engine.md.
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
import { SubsongRequests, reportSubsongs } from '@engine/wasm/subsongRequests';
import { advanceNativeSubsong } from '@engine/replayer/nativeSubsongPlayback';
import type { SubsongPlayer } from '@/lib/tracker/nativeSubsongs';
import { ChannelMeterFeed } from '@engine/tone/channelMeterFeed';
import { GridFollow, songTickGrid, type GridFollowPosition, type TickGridSong } from '@engine/replayer/tickGridFollow';
import { clipTransferables, type RowClip } from '@engine/rowPreview/rowClip';
import type { RowTarget } from '@engine/rowPreview/rowTarget';
import type { RowClipPlayer } from '@engine/rowPreview/rowClipPlayer';
import {
  parseNuadeOut,
  NUADE_NODE_VOICES, type NuadeIn, type NuadeOut, type NuadeVoiceState,
} from './nuadeProtocol';
import { nuadeVoiceCounter } from './nuadeProbe';
import { nuadeFormatForPlayer, NUADE_INSTRUMENT_BASE } from './nuadeFormats';
import { createNuadeEditPort, recordNuadePlayerCaps, type NuadeEditPort } from './nuadeEditPort';
import { outputLatencyFrames } from '../audioLatency';

export type NuadePosition = GridFollowPosition;

/** How the player's position maps to the grid: its order and row, or its tick count (reconstructed grids). */
export type NuadeFollowBy = 'orderRow' | 'tick';

/** What a load reported: the player that runs and what it knows about the song. */
export interface NuadeLoaded {
  voices: number; subsongs: number; defaultSubsong: number; startedSubsong?: number;
  playerId: string; playerName: string;
  meta: Record<string, string>;
  instruments: { index: number; name: string }[];
  caps: number;
}

/** The keyboard synth whose key is down; an edit of its instrument reaches the held key through it. */
export interface KeyOwner { refreshHeldKey?(): void }

export class NuadeEngine extends WASMChannelOutputsEngine implements SubsongPlayer, RowClipPlayer {
  private static instance: NuadeEngine | null = null;
  private static cache: WASMAssetsCache = createWASMAssetsCache();

  private _songEndCallback: (() => void) | null = null;
  private readonly follow = new GridFollow();
  private followBy: NuadeFollowBy = 'orderRow';
  private readonly subsongRequests = new SubsongRequests();
  private readonly meterFeed = new ChannelMeterFeed();
  private _loaded: NuadeLoaded | null = null;
  /** The voices the audio node is declared for (outputs 1 + 4 + voices): the loaded song's, NUADE_NODE_VOICES before one. */
  private _nodeVoices = NUADE_NODE_VOICES;
  private _muteMask: number | null = null;
  private _rate = 1;
  private _editPort: NuadeEditPort | null = null;
  private _lastSwapMs: number | null = null;
  private readonly swapCallbacks = new Set<(ms: number) => void>();
  private readonly loadCallbacks = new Set<(l: NuadeLoaded) => void>();
  private readonly voiceCallbacks = new Set<(voices: NuadeVoiceState[]) => void>();
  private readonly stateRequests: Array<(bytes: ArrayBuffer) => void> = [];

  /** The song row as it plays, null on stop: the isolation slots of instruments sleep between their notes (slotSleep.ts). */
  onSongRow: ((at: { position: number; row: number } | null) => void) | null = null;

  private constructor() {
    super();
    this.follow.onPosition(({ songPos, row }) => this.onSongRow?.({ position: songPos, row }));
    this.initialize(NuadeEngine.cache);
  }

  static getInstance(): NuadeEngine {
    // AudioContext-swap guard (see JamCrackerEngine for the reference).
    const currentCtx = getDevilboxAudioContext();
    if (!NuadeEngine.instance || NuadeEngine.instance._disposed || NuadeEngine.instance.audioContext !== currentCtx) {
      if (NuadeEngine.instance && !NuadeEngine.instance._disposed) NuadeEngine.instance.dispose();
      NuadeEngine.instance = new NuadeEngine();
    }
    return NuadeEngine.instance;
  }

  static hasInstance(): boolean {
    return !!NuadeEngine.instance && !NuadeEngine.instance._disposed;
  }

  protected getLoaderConfig(): WASMLoaderConfig {
    return { dir: 'nuade', workletFile: 'Nuade.worklet.js', wasmFile: 'Nuade.wasm', jsFile: 'Nuade.js' };
  }

  /** The voices the node is declared for. A song's own count once one is loaded (see resizeNode). */
  get nodeVoices(): number { return this._nodeVoices; }

  protected createNode(): void {
    this.workletNode = new AudioWorkletNode(this.audioContext, 'nuade-processor', channelOutputNodeOptions(this._nodeVoices));
    this.workletNode.port.onmessage = (event) => this.handleWorkletMessage(event.data);
    this.post({
      type: 'init',
      wasmBinary: NuadeEngine.cache.wasmBinary, jsCode: NuadeEngine.cache.jsCode,
      sampleRate: this.audioContext.sampleRate,
    });
    this.workletNode.connect(this.output, 0);
  }

  /**
   * Replace the audio node with one declared for exactly `voices` voices: each declared output costs audio-thread time
   * whether it is connected or not (channelOutputsSizedByVoices.test.ts), and nuade's voice count differs per player (2 to 8).
   * The old node is disposed and disconnected; the new one boots like the first (init message, ready) and the engine
   * state a node holds (the mute mask) is posted again. Isolation slots and dub sends are the mixer's: they are re-posted
   * by afterPlay when the song plays, to the node that is there then.
   */
  private async resizeNode(voices: number): Promise<void> {
    const old = this.workletNode;
    if (old) {
      try { old.port.postMessage({ type: 'dispose' }); } catch { /* port closed */ }
      old.port.onmessage = null;
      try { old.disconnect(); } catch { /* already disconnected */ }
    }
    this.workletNode = null;
    this.forgetKeyModule(); // it was loaded in the old node; the new one ignores keyOn until keyLoad is sent again
    this.clearIsolationTracking();
    this.markNodeNotReady();
    this._initPromise = new Promise((resolve) => { this._resolveInit = resolve; });
    this._nodeVoices = voices;
    this.createNode();
    const node = this.workletNode as AudioWorkletNode | null;
    if (node) {
      node.onprocessorerror = (event) => console.error('[NuadeEngine] worklet processor error - the engine stopped:', event);
    }
    await this._initPromise;
    if (this._muteMask !== null) this.post({ type: 'setMuteMask', mask: this._muteMask });
    if (this._rate !== 1) this.post({ type: 'setRate', rate: this._rate });
  }

  private post(msg: NuadeIn, transfer?: Transferable[]): void {
    this.workletNode?.port.postMessage(msg, transfer ?? []);
  }

  /** Everything the worklet posts. Public so tests can feed the real worklet's messages through the same path. */
  handleWorkletMessage(raw: unknown): void {
    const data: NuadeOut | null = parseNuadeOut(raw);
    if (!data) {
      console.error('[NuadeEngine] unrecognised worklet message', raw);
      return;
    }
    switch (data.type) {
      case 'ready':
        this.markNodeReady();
        if (this._resolveInit) { this._resolveInit(); this._resolveInit = null; }
        break;
      case 'moduleLoaded': {
        this._loaded = data;
        recordNuadePlayerCaps(data.playerId, data.caps);
        this._editPort = createNuadeEditPort(data.caps, (m) => this.post(m));
        useOscilloscopeStore.getState().setChipInfo(data.voices, 0, Array.from({ length: data.voices }, (_, i) => `Voice ${i + 1}`));
        // nuade subsongs are 0-based already; what plays is the subsong the load started (asked for, else the file's default).
        reportSubsongs('Nuade', data.subsongs, data.startedSubsong ?? data.defaultSubsong);
        for (const cb of this.loadCallbacks) cb(data);
        this.settleModuleLoad();
        break;
      }
      case 'subsongStarted':
        if (data.index >= 0) reportSubsongs('Nuade', this._loaded?.subsongs ?? 1, data.index);
        this.subsongRequests.settle(data.index);
        break;
      case 'position': {
        if (this.followBy === 'tick') this.follow.followTicks(data.row * Math.max(1, data.speed) + data.tick);
        else this.follow.followOrderRow(data.order, data.row);
        for (const cb of this.voiceCallbacks) cb(data.voices);
        break;
      }
      case 'vu':
        // The same meter feed the other engines report to (what the channel meters and get_audio_level's callers read).
        this.meterFeed.reportFromWorklet(data, this.audioContext);
        break;
      case 'oscData':
        useOscilloscopeStore.getState().updateChannelData(data.channels, data.frame, data.sampleRate);
        break;
      case 'songEnd':
        this._songEndCallback?.();
        void advanceNativeSubsong('Nuade', this);
        break;
      case 'swapDone':
        this._lastSwapMs = data.ms;
        for (const cb of this.swapCallbacks) cb(data.ms);
        break;
      case 'state':
        this.stateRequests.shift()?.(data.bytes);
        break;
      case 'writeResult':
        if (data.status < 0) console.warn(`[NuadeEngine] ${data.op} write refused (${data.status})`);
        break;
      case 'stopped':
      case 'rowClipStarted':
      case 'rowClipDone':
        break;
      case 'error':
        console.error('[NuadeEngine]', data.message);
        this.failModuleLoad(data.message);
        break;
    }
  }

  /**
   * Load a module on the player `playerId` (the nuade player id), under `fileName`, with the files the player opens
   * beside it (`companions`, by name). `subsong` is 0-based; undefined plays the file's default.
   */
  async loadTune(moduleData: ArrayBuffer, playerId?: string, fileName?: string, subsong?: number, companions?: Map<string, ArrayBuffer>): Promise<void> {
    await this._initPromise;
    if (!this.workletNode) throw new Error('NuadeEngine not initialized');
    this.meterFeed.clearHeld();
    if (!playerId) throw new Error('NuadeEngine: no player id');
    // The node is sized for this song: ask the player how many voices it has before the module goes to the worklet.
    const voices = (await nuadeVoiceCounter()(new Uint8Array(moduleData), fileName || playerId, playerId, companions))?.voices ?? null;
    if (voices !== null && voices >= 1 && voices <= NUADE_NODE_VOICES && voices !== this._nodeVoices) await this.resizeNode(voices);
    if (!this.workletNode) throw new Error('NuadeEngine not initialized');
    this._editPort = null;
    this._loaded = null;
    const answered = this.beginModuleLoad();
    this.post({
      type: 'loadModule',
      bytes: moduleData, playerId, fileName: fileName || playerId,
      subsong: typeof subsong === 'number' && subsong >= 0 ? subsong : undefined,
      companions: Array.from(companions ?? [], ([name, data]) => ({ name, data: data.slice(0) })),
    }, [moduleData]);
    this.resumeHeldKey();
    await answered;
  }

  play(): void {
    this.post({ type: 'play', latencyFrames: outputLatencyFrames(this.audioContext) });
    this.afterPlay();
  }
  stop(): void { this.meterFeed.clearHeld(); this.post({ type: 'stop' }); this.onSongRow?.(null); }
  pause(): void { this.post({ type: 'pause' }); }

  private _keyModule: ArrayBuffer | null = null;
  private _keyFile: { bytes: ArrayBuffer; playerId: string; fileName: string } | null = null;
  /** The key that is down, and the synth that pressed it: every nuade keyboard synth shares the one key voice. */
  private _heldKey: { instrument: number; sounding: number; owner: KeyOwner | undefined } | null = null;
  private _keyModuleOpens = 0;
  /** Counts the modules opened for keys. Opening one ends the note that sounds. */
  get keyModuleOpens(): number { return this._keyModuleOpens; }
  /**
   * Keyboard voice (nuade-wasm patch 0002, Medley): the worklet opens `bytes` on a second, parked player and plays keys
   * on it through the replayer's own note start, mixed into this engine's output. Sent once per module.
   */
  async keyLoad(bytes: ArrayBuffer, playerId: string, fileName: string): Promise<void> {
    // A song load can replace the node during the wait (resizeNode): a node that is not ready drops the message.
    let ready: Promise<void>;
    do { ready = this._initPromise; await ready; } while (ready !== this._initPromise);
    this.postKeyModule({ bytes, playerId, fileName });
  }
  private postKeyModule(file: { bytes: ArrayBuffer; playerId: string; fileName: string }): void {
    this._keyFile = file;
    const { bytes, playerId, fileName } = file;
    if (this._keyModule === bytes) return;
    this._keyModule = bytes;
    this._keyModuleOpens++;
    const copy = bytes.slice(0);
    this.post({ type: 'keyLoad', bytes: copy, playerId, fileName }, [copy]);
  }
  /** The key module's bytes were edited in place (Medley instrument editor): the next keyLoad sends them again, and a held key starts again on them. */
  forgetKeyModule(): void {
    this._keyModule = null;
    this._heldKey?.owner?.refreshHeldKey?.();
  }
  keyOn(instrument: number, sounding: number, owner?: KeyOwner): void {
    this._heldKey = { instrument, sounding, owner };
    this.post({ type: 'keyOn', instrument, sounding });
  }
  /** Releases the key; with an `owner`, only when that synth's key is the one that is down. */
  keyOff(owner?: object): void {
    if (owner && this._heldKey?.owner !== owner) return;
    this._heldKey = null;
    this.post({ type: 'keyOff' });
  }
  /** loadModule closes the worklet's key player, and a new node has none: a key that is still down starts again. */
  private resumeHeldKey(): void {
    if (!this._heldKey || !this._keyFile) return;
    this.postKeyModule(this._keyFile);
    this.post({ type: 'keyOn', instrument: this._heldKey.instrument, sounding: this._heldKey.sounding });
  }

  /** Bit N set = voice N audible - the mixer's solo/mute. */
  setMuteMask(mask: number): void { this._muteMask = mask; this.post({ type: 'setMuteMask', mask }); }

  /** The app's stereo separation setting reaches the nuade mixer itself (nw_set_separation), not worklets/channel-outputs.js narrowStereo. */
  protected override supportsStereoSeparation(): boolean { return true; }

  /**
   * Varispeed, 1 = normal: tempo and pitch move together (NativeEngineDescriptor.tempoPitch.setRate, which the tracker
   * scratch and the pitch slider drive). Clamped to libopenmpt's range, (0, 4]; anything not finite plays at 1.
   */
  setRate(factor: number): void {
    this._rate = Number.isFinite(factor) ? Math.min(4, Math.max(0.001, factor)) : 1;
    this.post({ type: 'setRate', rate: this._rate });
  }

  /** DEViLBOX stereo separation 0-100 (%): 100 = full Amiga L/R, 0 = mono. The worklet scales it to nuade's 0..1. */
  override setStereoSeparation(percent: number): void { this.post({ type: 'setStereoSeparation', value: percent }); }

  /** The player says which instrument each voice plays; slots use it where its numbers are known to be the grid's. */
  override supportsInstrumentSlots(): boolean { return (this._loaded?.playerId ?? '') in NUADE_INSTRUMENT_BASE; }

  protected override playerInstruments(ids: readonly number[]): number[] {
    const base = NUADE_INSTRUMENT_BASE[this._loaded?.playerId ?? ''] ?? 0;
    return ids.map((id) => id - base);
  }

  /**
   * The mute mask a row clip is rendered with: the mixer's (bit N set = voice N audible) without the voices an isolation
   * slot took out of the main mix - the mask the worklet gives nw_render in playback.
   */
  get rowClipMask(): number { return ((this._muteMask ?? 0xFFFFFFFF) & ~this.isolatedMask) >>> 0; }

  /** Where grid row (songPos, row) of `song` is in the player's terms; the grid is the song as it is now. */
  targetOf(song: TickGridSong & { nuadePlayerId?: string }, songPos: number, row: number): RowTarget {
    this.setGrid(song as Parameters<NuadeEngine['setGrid']>[0]);
    return this.follow.targetOf(songPos, row, this.followBy);
  }

  /**
   * Sound a row clip (a grid row rendered by the row-preview worker) through the worklet's own output code while the
   * song is stopped. The worklet ignores it while the song plays and drops it when a song starts.
   */
  playRowClip(clip: RowClip): void {
    if (!this.workletNode) return;
    // A song never loaded here has told the scopes nothing about its voices.
    if (!this._loaded && clip.voices) {
      useOscilloscopeStore.getState().setChipInfo(clip.voices.length, 0, clip.voices.map((_, i) => `Voice ${i + 1}`));
    }
    this.post({ type: 'playRowClip', clip }, clipTransferables(clip));
  }

  private loopGeneration = 0;
  /** The Play Pattern loop's first frame (the row-preview search setPatternLoop starts), null without a loop. */
  private loopStart: Promise<number | null> = Promise.resolve(null);

  /**
   * Play Pattern: the worklet repeats song positions `range.start`..`range.end` gaplessly (setLoopFrames), null clears
   * it. The range reaches the worklet as output frames, found with the row-preview search (patternLoopFrames).
   */
  setPatternLoop(range: { start: number; end: number } | null, song?: import('@engine/TrackerReplayer').TrackerSong): void {
    const gen = ++this.loopGeneration;
    if (!range || !song) { this.loopStart = Promise.resolve(null); this.post({ type: 'setLoopFrames', loop: null }); return; }
    const routing = import('@engine/replayer/NativeEngineRouting');
    const start = routing.then(({ rowStartFrame }) => rowStartFrame(song, range.start, 0));
    this.loopStart = start.catch(() => null);
    void routing
      .then(({ patternLoopFrames }) => patternLoopFrames(song, range, start))
      .then((loop) => { if (gen === this.loopGeneration) this.post({ type: 'setLoopFrames', loop }); })
      .catch((e: unknown) => console.warn('[NuadeEngine] Play Pattern loop range not found:', e));
  }

  /** Move playback to an output frame (restart and silent render up to it). */
  seek(frame: number, loopStart?: number): void { this.post({ type: 'seek', frame, loopStart }); }

  /**
   * The transport's start frame (Play / Play Pattern at the cursor). Inside a Play Pattern loop past its start, the seek
   * passes the loop start so the worklet saves the song's state there and the first pass wraps on time.
   */
  async seekForStart(frame: number): Promise<void> {
    const start = await this.loopStart;
    this.seek(frame, start !== null && start < frame ? start : undefined);
  }

  /** seek() by time: the frame is counted at the context's output rate, the rate the worklet renders at. */
  seekToMs(ms: number): void { this.seek(Math.round((Math.max(0, ms) / 1000) * this.audioContext.sampleRate)); }

  /**
   * Start subsong `index` (0-based). Resolves to the subsong started, or -1.
   */
  playSubsong(index: number): Promise<number> {
    if (!this.workletNode) return Promise.resolve(-1);
    return this.subsongRequests.request(() => this.post({ type: 'setSubsong', index }));
  }

  /**
   * The edited module while the song plays (liveSwap, engineModuleSwap.ts): the worklet opens it, runs it silently
   * to the frame already played and goes on from there. `onSwapDone` reports how long that took.
   */
  swapModule(moduleData: ArrayBuffer, ..._loadArgs: unknown[]): void {
    this.post({ type: 'swapModule', bytes: moduleData }, [moduleData]);
  }

  /** From the worklet taking the last swapModule to the edited module playing (ms; it is caught up across render quanta), null before any. */
  get lastSwapMs(): number | null { return this._lastSwapMs; }
  onSwapDone(cb: (ms: number) => void): () => void {
    this.swapCallbacks.add(cb);
    return () => this.swapCallbacks.delete(cb);
  }

  /** What the last load reported (null before it, and while a new load is in flight). */
  get loaded(): NuadeLoaded | null { return this._loaded; }
  onLoaded(cb: (l: NuadeLoaded) => void): () => void {
    this.loadCallbacks.add(cb);
    return () => this.loadCallbacks.delete(cb);
  }

  /** Per-voice state (note, instrument, volume, pan, active) at each row change. */
  onVoiceState(cb: (voices: NuadeVoiceState[]) => void): () => void {
    this.voiceCallbacks.add(cb);
    return () => this.voiceCallbacks.delete(cb);
  }

  /** The player's capability bits (nuadeProtocol NuadeCap) as of the last load; 0 before one. */
  get capabilities(): number { return this._loaded?.caps ?? 0; }

  /** Non-null only while the loaded player can be written into (never at the pinned upstream). */
  get editPort(): NuadeEditPort | null { return this._editPort; }

  /** The registry's `gridCellEdits` shape: one grid cell into the player, when it has a cell write. */
  setCell(pattern: number, row: number, channel: number, note: number, instrument: number, effTyp: number, eff: number, volume: number): void {
    this._editPort?.setCell?.(pattern, row, channel, [note, instrument, effTyp, eff, volume]);
  }

  /** Read `len` bytes at `offset` of the player's typed state (<id>_from_nuade). */
  readState(offset: number, len: number): Promise<ArrayBuffer> {
    return new Promise((resolve) => {
      this.stateRequests.push(resolve);
      this.post({ type: 'requestState', offset, len });
    });
  }

  /**
   * The grid the player's position maps onto. `followBy`: 'orderRow' for a player whose order and row are the grid's,
   * 'tick' for a reconstructed grid (the position's row * speed + tick is the player's tick count).
   */
  setGrid(song: TickGridSong & { eaglePlayerTickGrid?: undefined; nuadePlayerId?: string }, followBy?: NuadeFollowBy): void {
    // The table says how the player's position maps onto the grid (the registry may not import the table: dedicatedEngineFromRegistry).
    this.followBy = followBy ?? nuadeFormatForPlayer(song.nuadePlayerId)?.followBy ?? 'orderRow';
    this.follow.setGrid(songTickGrid(song));
  }

  /** The player's grid position as it plays. */
  onPositionUpdate(cb: (p: NuadePosition) => void): () => void {
    return this.follow.onPosition(cb);
  }

  onSongEnd(callback: () => void): void { this._songEndCallback = callback; }

  override dispose(): void {
    super.dispose();
    if (NuadeEngine.instance === this) NuadeEngine.instance = null;
  }
}
