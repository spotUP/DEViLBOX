/**
 * GTUltraEngine — TypeScript wrapper for GoatTracker Ultra WASM engine.
 *
 * Manages AudioWorklet lifecycle, WASM loading, and provides the
 * main-thread API for the tracker UI to interact with the engine.
 */

import { addWorkletModule } from '@engine/audio/loadOnce';
import { preprocessEmscriptenJS } from '../mame/mame-wasm-loader';
import { endWorklet } from '@engine/audio/endWorklet';
import { holdMasterAwake, wakeMaster } from '@engine/audio/masterIdle';
import { useOscilloscopeStore } from '@stores/useOscilloscopeStore';
import { useGTUltraStore } from '@stores/useGTUltraStore';
import { connectKeepalive } from '@engine/audio/workletKeepalive';
import { outputLatencyFrames } from '../audioLatency';
import type { GTUltraConfig } from '@/types/instrument/exotic';

// Cache fetched WASM+JS across instances
let modulePromise: Promise<{ wasmBinary: ArrayBuffer; jsCode: string }> | null = null;
const workletLoaded = new WeakSet<AudioContext>();
const CACHE_BUST = `?t=${Date.now()}`;

export interface GTUltraPosition {
  row: number;
  pos: number;
}

export interface GTUltraSongInfo {
  name: string;
  author: string;
  copyright: string;
  numPatterns: number;
  numInstruments: number;
  numSongs: number;
  /** Songs (subtunes) in use, by GoatTracker's own rule (gsong.c savesong): the last song whose first three order lists hold anything. */
  usedSongs: number;
  channelCount: number;
}

export interface GTUltraCallbacks {
  onReady?: () => void;
  onError?: (error: string) => void;
  onSongLoaded?: (ok: boolean, channelCount?: number, chipEngine?: number, multiplier?: number) => void;
  onPosition?: (pos: GTUltraPosition) => void;
  onAsidWrite?: (chip: number, reg: number, value: number, tick: number, tableType?: 'wave' | 'pulse' | 'filter', tableIndex?: number) => void;
  onPatternData?: (pattern: number, length: number, data: Uint8Array) => void;
  onOrderData?: (channel: number, data: Uint8Array) => void;
  onInstrumentData?: (instrument: number, data: Uint8Array) => void;
  onTableData?: (tableType: number, left: Uint8Array, right: Uint8Array) => void;
  onSidRegisters?: (sidIdx: number, data: Uint8Array) => void;
  onKnobCommands?: (data: Int32Array) => void;
  onSongInfo?: (info: GTUltraSongInfo) => void;
  onSngData?: (data: ArrayBuffer | null) => void;
  onPrgData?: (data: ArrayBuffer | null) => void;
  onSidData?: (data: ArrayBuffer | null) => void;
  onBinData?: (data: ArrayBuffer | null) => void;
}

/** Load address and zero page for the relocator; omitted = $1000 / $FC. */
export type GtExportAddresses = { loadAddress?: number; zeroPage?: number };

/** Knob envelope of one flat SID 303 slot, as gt_set_live_envelope takes it. */
export interface Sid303LiveEnvelopeMessage {
  on: boolean; accent: boolean; depth: number; accentDepth: number; decayFrames: number; accentDecayFrames: number; fm: number; sweepDepth: number; sweepFrames: number;
}

export class GTUltraEngine {
  private context: AudioContext;
  private workletNode: AudioWorkletNode | null = null;
  private outputNode: GainNode;
  /** Public so views can wire additional callbacks after init */
  callbacks: GTUltraCallbacks;
  private readyResolve: (() => void) | null = null;
  private readyReject: ((err: unknown) => void) | null = null;
  private readyPromise!: Promise<void>;
  private startFailed = false;
  private disposed = false;
  /** The GoatTracker song (subtune) shown, played and edited: play, order reads and order writes use it (switchSubsong sets it). */
  song = 0;
  private songLoads = 0;
  private settledLoads = -1;

  /** The stores hold this song's instruments, tables and patterns: before that a slot that looks free may be the song's. */
  get songReady(): boolean {
    return this.settledLoads === this.songLoads;
  }

  /** Call when the read-back of the current song is requested: it has landed after the wait startGTUltraEngine uses. */
  settleSong(): void {
    const load = this.songLoads;
    setTimeout(() => { this.settledLoads = load; }, 500);
  }

  constructor(context: AudioContext, callbacks: GTUltraCallbacks = {}) {
    this.context = context;
    this.callbacks = callbacks;
    this.outputNode = context.createGain();
    this.newReadyPromise();
  }

  private newReadyPromise(): void {
    this.startFailed = false;
    this.readyPromise = new Promise((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
    });
    this.readyPromise.catch(() => { /* init() or onError reports it; whoever waits on ready gets it too */ });
  }

  /** Whoever waits on `ready` is told; the next init() starts again. No effect on an engine that is ready. */
  private failStart(err: unknown): void {
    this.startFailed = true;
    this.readyReject?.(err);
  }

  get output(): GainNode {
    return this.outputNode;
  }

  get ready(): Promise<void> {
    return this.readyPromise;
  }

  async init(sidModel: number = 0): Promise<void> {
    if (this.startFailed) {
      endWorklet(this.workletNode);
      this.workletNode = null;
      this.newReadyPromise();
    }
    try {
      await this.start(sidModel);
    } catch (err) {
      this.failStart(err);
      throw err;
    }
  }

  private async start(sidModel: number): Promise<void> {
    const baseUrl = import.meta.env.BASE_URL || '/';

    // Load worklet module (once per context)
    if (!workletLoaded.has(this.context)) {
      // Shared per-voice stream (oscilloscopes, channel meters), before the engine's own worklet
      await addWorkletModule(this.context, `${baseUrl}worklets/channel-stream.js`);
      // Isolation slots: slot state (channel-outputs.js) and the stem router (sidVoiceRoute)
      await addWorkletModule(this.context, `${baseUrl}worklets/channel-outputs.js`);
      await addWorkletModule(this.context, `${baseUrl}deepsid/SIDVoiceRouter.worklet.js`);
      await addWorkletModule(this.context, `${baseUrl}gtultra/GTUltra.worklet.js${CACHE_BUST}`);
      workletLoaded.add(this.context);
    }

    // Fetch WASM + JS (cached)
    if (!modulePromise) {
      modulePromise = (async () => {
        const [wasmResp, jsResp] = await Promise.all([
          fetch(`${baseUrl}gtultra/GTUltra.wasm${CACHE_BUST}`),
          fetch(`${baseUrl}gtultra/GTUltra.js${CACHE_BUST}`),
        ]);
        if (!wasmResp.ok) throw new Error(`Failed to load GTUltra.wasm: ${wasmResp.status}`);
        if (!jsResp.ok) throw new Error(`Failed to load GTUltra.js: ${jsResp.status}`);

        const [wasmBinary, jsCodeRaw] = await Promise.all([
          wasmResp.arrayBuffer(),
          jsResp.text(),
        ]);
        const jsCode = preprocessEmscriptenJS(jsCodeRaw, `${baseUrl}gtultra/`);
        return { wasmBinary, jsCode };
      })();
      modulePromise.catch(() => { modulePromise = null; }); // the next init() fetches again
    }

    const { wasmBinary, jsCode } = await modulePromise;

    // Create worklet node
    this.workletNode = new AudioWorkletNode(this.context, 'gtultra-processor', {
      // Output 0 = mix, outputs 1..4 = isolation slots (GTUltra.worklet.js routeStems)
      outputChannelCount: [2, 2, 2, 2, 2],
      numberOfOutputs: 5,
    });

    this.workletNode.port.onmessage = (e) => this.handleMessage(e.data);
    this.workletNode.connect(this.outputNode);

    // Every sample of every SID voice (worklets/channel-stream.js) feeds the
    // shared oscilloscope store, which the channel scopes and meters read.
    this.workletNode.port.postMessage({ type: 'enableOsc' });

    // Keepalive — ensures process() runs even when idle
    connectKeepalive(this.workletNode, this.context);

    // Copy the WASM binary so the cached modulePromise stays valid for re-init
    const wasmCopy = wasmBinary.slice(0);
    this.workletNode.port.postMessage(
      { type: 'init', wasmBinary: wasmCopy, jsCode, sidModel },
      [wasmCopy]
    );
  }

  private handleMessage(msg: Record<string, unknown>): void {
    switch (msg.type) {
      case 'ready':
        this.readyResolve?.();
        this.readyReject = null;
        this.callbacks.onReady?.();
        break;
      case 'error':
        if (this.readyReject) this.failStart(new Error(String(msg.error)));
        this.callbacks.onError?.(msg.error as string);
        break;
      case 'oscData':
        useOscilloscopeStore.getState().updateChannelData(
          msg.channels as Int16Array[], msg.frame as number, msg.sampleRate as number,
        );
        break;
      case 'songLoaded': {
        const n = msg.channelCount as number | undefined;
        if (msg.ok && n) useOscilloscopeStore.getState().setChipInfo(n, 0, Array.from({ length: n }, (_, i) => `CH${i + 1}`));
        this.callbacks.onSongLoaded?.(msg.ok as boolean, msg.channelCount as number | undefined, msg.engine as number | undefined, msg.multiplier as number | undefined);
        break;
      }
      case 'position':
        this.callbacks.onPosition?.(msg as unknown as GTUltraPosition);
        break;
      case 'knobCommands':
        this.callbacks.onKnobCommands?.(msg.data as Int32Array);
        break;
      case 'asid':
        this.callbacks.onAsidWrite?.(
          msg.chip as number,
          msg.reg as number,
          msg.value as number,
          (msg.tick as number) ?? 0,
          msg.tableType as 'wave' | 'pulse' | 'filter' | undefined,
          msg.tableIndex as number | undefined,
        );
        break;
      case 'songCleared':
        useGTUltraStore.setState({ chipEngine: 'sid' });   // gt_new_song starts on SID (D1)
        break;
      case 'patternData':
        this.callbacks.onPatternData?.(
          msg.pattern as number,
          msg.length as number,
          new Uint8Array(msg.data as ArrayBuffer)
        );
        break;
      case 'orderData':
        this.callbacks.onOrderData?.(
          msg.channel as number,
          new Uint8Array(msg.data as ArrayBuffer)
        );
        break;
      case 'instrumentData':
        this.callbacks.onInstrumentData?.(
          msg.instrument as number,
          new Uint8Array(msg.data as ArrayBuffer)
        );
        break;
      case 'tableData':
        this.callbacks.onTableData?.(
          msg.tableType as number,
          new Uint8Array(msg.left as ArrayBuffer),
          new Uint8Array(msg.right as ArrayBuffer)
        );
        break;
      case 'sidRegisters':
        this.callbacks.onSidRegisters?.(
          msg.sidIdx as number,
          new Uint8Array(msg.data as ArrayBuffer)
        );
        break;
      case 'songInfo':
        this.callbacks.onSongInfo?.(msg as unknown as GTUltraSongInfo);
        break;
      case 'sngData':
        this.callbacks.onSngData?.(msg.data as ArrayBuffer | null);
        break;
      case 'prgData':
        this.callbacks.onPrgData?.(msg.data as ArrayBuffer | null);
        break;
      case 'binData':
        this.callbacks.onBinData?.(msg.data as ArrayBuffer | null);
        break;
      case 'sidData':
        this.callbacks.onSidData?.(msg.data as ArrayBuffer | null);
        break;
    }
  }

  // ── Channel isolation (IsolationCapableEngine, ChannelRoutedEffects) ──
  // Channel c (chip c / 3, voice c % 3) is bit c of a slot mask.

  getWorkletNode(): AudioWorkletNode | null { return this.disposed ? null : this.workletNode; }

  getAudioContext(): AudioContext | null { return this.context; }

  isAvailable(): boolean { return this.getWorkletNode() !== null; }

  supportsIsolationSlots(): boolean { return this.getWorkletNode() !== null; }

  /** GoatTracker has no per-channel dub outputs; the dub bus taps the whole mix. */
  supportsDubSends(): boolean { return false; }

  maxIsolationSlots(): number { return 4; }

  addIsolation(slotIndex: number, channelMask: number): void {
    this.post({ type: 'addIsolation', slotIndex, channelMask });
  }

  removeIsolation(slotIndex: number): void {
    this.post({ type: 'removeIsolation', slotIndex });
  }

  private post(msg: Record<string, unknown>): void {
    this.workletNode?.port.postMessage(msg);
  }

  // --- Song I/O ---

  loadSong(data: ArrayBuffer): void {
    this.song = 0;
    this.songLoads++;
    this.post({ type: 'loadSng', data });
  }

  newSong(): void {
    this.song = 0;
    this.post({ type: 'newSong' });
  }

  // --- Playback ---

  play(songNum = this.song, fromPos = 0, fromRow = 0): void {
    holdMasterAwake(this, true); // GoatTracker has its own transport: nothing else keeps the master in the graph
    this.post({ type: 'play', songNum, fromPos, fromRow, latencyFrames: outputLatencyFrames(this.context) });
  }

  stop(): void {
    holdMasterAwake(this, false);
    this.post({ type: 'stop' });
    useOscilloscopeStore.getState().clear();
  }

  /** Bit c = channel c (chip*3 + voice) muted; the WASM keeps it across song loads. */
  setMuteMask(mask: number): void {
    this.post({ type: 'setMuteMask', mask: mask & 0xfff });
  }

  // --- Jam mode ---

  /**
   * Keyboard jam. Goes through GoatTracker's own jam routine (playtestnote): hard restart before the note when the
   * instrument asks for one, and a fixed key-on latency. gt_jam_note_on only queued the note for the free-running
   * TICK0 (0-5 frames late) with no gate-off, so the same key sounded different on every press.
   */
  jamNoteOn(channel: number, note: number, instrument: number, time?: number, slide = false): void {
    this.playTestNote(channel, note, instrument, time, slide);
  }

  jamNoteOff(channel: number, time?: number): void {
    this.releaseTestNote(channel, time);
  }

  /**
   * SID 303 knob under a held note (gt_live_filter): shift the sounding filter cutoff by cutoffDelta and set
   * the resonance nibble (-1 = keep) on the next frame for channels playing instruments firstInstr..firstInstr+3.
   * With record, also write GoatTracker command C / B into the current row; the pattern comes back as patternData.
   */
  liveFilter(firstInstr: number, cutoffDelta: number, resonance: number, record: boolean): void {
    this.post({ type: 'liveFilter', firstInstr, cutoffDelta, resonance, record });
  }

  /**
   * SID 303 voice knobs (gt_set_live_filter_offset): a persistent offset over the song's own filter on one SID
   * chip, so every SID 303 set playing there keeps its baked sweep and shifts with the knob. cutoffOffset is
   * added to the cutoff register (-255..255), resonanceOffset to the resonance nibble (-15..15). With record,
   * the heard value is also written as command C / B into the current row; the pattern comes back as patternData.
   * voice (SID3 only): 0..2 moves that voice's own filter; -1 (and always under SID) moves the whole chip.
   */
  setLiveFilterOffset(sid: number, cutoffOffset: number, resonanceOffset: number, record: boolean, voice = -1): void {
    this.post({ type: 'liveFilterOffset', sid, cutoffOffset, resonanceOffset, record, voice });
  }

  /**
   * Flat SID 303 set (gt_set_live_envelope): the 303 filter envelope of instrument slot `instr`, run by the player
   * per frame over the slot's one-row filter program. Depths in cutoff registers, decays in frames; command A on
   * the channel switches `accent` live. on = false hands the slot back to its filter table.
   */
  setLiveEnvelope(instr: number, env: Sid303LiveEnvelopeMessage): void {
    this.post({ type: 'liveEnvelope', instr, ...env });
  }

  /** SID 303 Tone knob (gt_set_live_tune): offset every voice on SID chip `sid` by `cents` at the frequency register. */
  setLiveTune(sid: number, cents: number): void {
    this.post({ type: 'liveTune', sid, cents });
  }

  /** SID 303 fake self-oscillation (gt_set_live_self_osc): a free voice on chip `sid` plays `wave` at the cutoff, sustain `level` 0..15. */
  setLiveSelfOsc(sid: number, level: number, wave: number): void {
    this.post({ type: 'liveSelfOsc', sid, level, wave });
  }

  /** Tracker pitch effects on jam voice `channel` (gt_set_voice_bend): its frequency at `mul` times the played note, no retrigger. */
  setVoiceBend(channel: number, mul: number): void {
    this.post({ type: 'voiceBend', channel, mul });
  }

  /** Drop jam notes already sent ahead that have not keyed yet. */
  cancelJamNotes(): void {
    this.post({ type: 'cancelNotes' });
  }

  /** Audio-clock time, for scheduling test notes ahead. */
  get currentTime(): number {
    return this.context.currentTime;
  }

  /**
   * Play a test note with proper instrument init (works even when stopped).
   * With a time, the worklet keys it at that audio-clock frame.
   */
  playTestNote(channel: number, note: number, instrument: number, time?: number, slide = false): void {
    wakeMaster(); // the GoatTracker keys come here directly, not through ToneEngine
    // slide: glide the channel's held jam note to this one (gt_play_test_note_slide), no new attack
    this.post({ type: 'playTestNote', channel, note, instrument, time, slide });
  }

  /** Release a test note, at `time` on the audio clock when given. */
  releaseTestNote(channel: number, time?: number): void {
    this.post({ type: 'releaseNote', channel, time });
  }

  // --- Configuration ---

  setSidModel(model: number): void {
    this.post({ type: 'setSidModel', model });
  }

  /** Player calls per frame: 1, 2, 4 ... (0 = 25 Hz); a running song keeps its row speed (gt_set_multiplier). */
  setMultiplier(multiplier: number): void {
    this.post({ type: 'setMultiplier', multiplier });
  }

  /** Sound chip core for the whole song: 0 = SID (reSID), 1 = SID3, 2 = DevilSID (gt_set_engine). */
  setEngine(engine: 0 | 1 | 2): void {
    this.post({ type: 'setEngine', engine });
  }

  /** DevilSID extension pages on/off; off makes engine 2 render exactly as SID3 (gt_devilsid_set_extensions). */
  setDevilsidExtensions(on: boolean): void {
    this.post({ type: 'setDevilsidExtensions', on });
  }

  /** DevilSID song patch: one extension-register write, saved in .sng block 0x9e (gt_devilsid_patch_set). */
  devilsidPatchSet(addr: number, value: number): void {
    this.post({ type: 'devilsidPatchSet', addr, value });
  }

  /** DevilSID note flags of one instrument (bit 7 303 slot, bit 0 accent, bit 1 slide; gt_devilsid_set_instr_flags). */
  devilsidSetInstrFlags(instr: number, flags: number): void {
    this.post({ type: 'devilsidSetInstrFlags', instr, flags });
  }

  setSidCount(count: number): void {
    this.post({ type: 'setSidCount', count });
  }

  enableAsid(enabled: boolean): void {
    this.post({ type: 'enableAsid', enabled });
  }

  // --- Data queries (async, responses come via callbacks) ---

  requestPatternData(pattern: number): void {
    this.post({ type: 'getPatternData', pattern });
  }

  requestOrderData(channel: number, song = this.song): void {
    this.post({ type: 'getOrderData', channel, song });
  }

  requestInstrumentData(instrument: number): void {
    this.post({ type: 'getInstrumentData', instrument });
  }

  requestTableData(tableType: number): void {
    this.post({ type: 'getTableData', tableType });
  }

  requestSidRegisters(sidIdx: number = 0): void {
    this.post({ type: 'getSidRegisters', sidIdx });
  }

  requestSongInfo(): void {
    this.post({ type: 'getSongInfo' });
  }

  // --- Editing ---

  setPatternCell(pattern: number, row: number, col: number, value: number): void {
    this.post({ type: 'setPatternCell', pattern, row, col, value });
  }

  setOrderEntry(channel: number, position: number, value: number): void {
    this.post({ type: 'setOrderEntry', song: this.song, channel, position, value });
  }

  setTableEntry(tableType: number, side: number, index: number, value: number): void {
    this.post({ type: 'setTableEntry', tableType, side, index, value });
  }

  undo(): void {
    this.post({ type: 'undo' });
  }

  redo(): void {
    this.post({ type: 'redo' });
  }

  /** Finalize pending edits into one undo step */
  checkpointUndo(): void {
    this.post({ type: 'checkpointUndo' });
  }

  // --- Structure Operations ---

  insertOrder(song: number, ch: number, pos: number, val: number): void {
    this.post({ type: 'insertOrder', song, ch, pos, val });
  }

  deleteOrder(song: number, ch: number, pos: number): void {
    this.post({ type: 'deleteOrder', song, ch, pos });
  }

  insertTableRow(tableType: number, pos: number): void {
    this.post({ type: 'insertTableRow', tableType, pos });
  }

  deleteTableRow(tableType: number, pos: number): void {
    this.post({ type: 'deleteTableRow', tableType, pos });
  }

  expandPattern(pat: number): void {
    this.post({ type: 'expandPattern', pat });
  }

  shrinkPattern(pat: number): void {
    this.post({ type: 'shrinkPattern', pat });
  }

  /** Set a pattern's row count (WASM clamps to 1..MAX_PATTROWS and records undo). */
  setPatternLength(pat: number, rows: number): void {
    this.post({ type: 'setPatternLength', pat, len: rows });
  }

  copyInstrument(src: number, dst: number): void {
    this.post({ type: 'copyInstrument', src, dst });
  }

  swapInstruments(a: number, b: number): void {
    this.post({ type: 'swapInstruments', a, b });
  }

  clearInstrument(inst: number): void {
    this.post({ type: 'clearInstrument', inst });
  }

  // --- Save/Export ---

  saveSng(): void {
    this.post({ type: 'saveSng' });
  }

  exportPrg(opts?: GtExportAddresses): void {
    this.post({ type: 'exportPrg', ...opts });
  }

  exportSid(opts?: GtExportAddresses): void {
    this.post({ type: 'exportSid', ...opts });
  }

  exportBin(opts?: GtExportAddresses): void {
    this.post({ type: 'exportBin', ...opts });
  }

  // --- Instrument editing ---

  setInstrumentName(instrument: number, name: string): void {
    this.post({ type: 'setInstrumentName', instrument, name });
  }

  /** Write one instrument's parameters into the engine (index 1-63). */
  pushInstrument(index: number, config: GTUltraConfig): void {
    this.setInstrumentAD(index, config.ad);
    this.setInstrumentSR(index, config.sr);
    this.setInstrumentFirstwave(index, config.firstwave);
    this.setInstrumentTablePtr(index, 0, config.wavePtr);   // wave
    this.setInstrumentTablePtr(index, 1, config.pulsePtr);  // pulse
    this.setInstrumentTablePtr(index, 2, config.filterPtr); // filter
    this.setInstrumentTablePtr(index, 3, config.speedPtr);  // speed
    this.setInstrumentVibdelay(index, config.vibdelay);
    this.setInstrumentGatetimer(index, config.gatetimer);
  }

  setInstrumentAD(instrument: number, value: number): void {
    this.post({ type: 'setInstrumentAD', instrument, value });
  }

  setInstrumentSR(instrument: number, value: number): void {
    this.post({ type: 'setInstrumentSR', instrument, value });
  }

  setInstrumentFirstwave(instrument: number, value: number): void {
    this.post({ type: 'setInstrumentFirstwave', instrument, value });
  }

  setInstrumentTablePtr(instrument: number, tableType: number, value: number): void {
    this.post({ type: 'setInstrumentTablePtr', instrument, tableType, value });
  }

  setInstrumentVibdelay(instrument: number, value: number): void {
    this.post({ type: 'setInstrumentVibdelay', instrument, value });
  }

  setInstrumentGatetimer(instrument: number, value: number): void {
    this.post({ type: 'setInstrumentGatetimer', instrument, value });
  }

  // --- Song metadata ---

  setSongName(name: string): void {
    this.post({ type: 'setSongName', name });
  }

  setAuthorName(name: string): void {
    this.post({ type: 'setAuthorName', name });
  }

  setCopyright(name: string): void {
    this.post({ type: 'setCopyright', name });
  }

  // --- Lifecycle ---

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    holdMasterAwake(this, false);
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'disableOsc' });
      useOscilloscopeStore.getState().clear();
      endWorklet(this.workletNode);
      this.workletNode = null;
    }
    this.outputNode.disconnect();
  }
}
