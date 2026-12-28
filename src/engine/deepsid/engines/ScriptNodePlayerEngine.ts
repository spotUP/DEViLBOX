/**
 * ScriptNodePlayerEngine.ts
 *
 * Unified wrapper for all DeepSID WASM backends (WebSID, TinyRSID, WebSIDPlay).
 * These backends all work through ScriptNodePlayer from scriptprocessor_player.min.js.
 *
 * Architecture:
 *   BackendScript (e.g. backend_websid.js) → defines BackendAdapter class + loads WASM
 *   scriptprocessor_player.min.js → defines ScriptNodePlayer + base adapter classes
 *   ScriptNodePlayer.createInstance(adapter) → creates audio pipeline + window.player
 *   window.player.loadMusicFromURL(blobUrl, opts, onOk, onFail) → loads + plays SID data
 */

import { addWorkletModule } from '@engine/audio/loadOnce';
import { endWorklet } from '@engine/audio/endWorklet';
import { SidStemFifo } from '../sidStemFifo';
import type { SIDEngineType } from '../DeepSIDEngineManager';
import { BASIC_ROM, KERNAL_ROM, CHAR_ROM } from '../c64roms';
import { sidTraceStreamOfVoice } from '../sidTraceStream';

export interface ScriptNodePlayerConfig {
  chipModel?: '6581' | '8580';
  /** A model the user forced (SID Settings): applied after the load, over the one the backend reads from the header. */
  forceChipModel?: '6581' | '8580';
  /** A clock the user forced (SID Settings): the track restarts on it after the load. */
  forceClock?: 'PAL' | 'NTSC';
  /** ScriptProcessor buffer, frames (SID Settings; default 1024). */
  bufferSize?: number;
  sampleRate?: number;
}

export interface SIDVoiceState {
  frequency: number;
  pulseWidth: number;
  waveform: number;
  adsr: { attack: number; decay: number; sustain: number; release: number };
  gate: boolean;
}

// Backend adapter class lookup — each backend script defines a global class
const ADAPTER_CLASS_MAP: Record<string, string> = {
  websid: 'SIDBackendAdapter',
  tinyrsid: 'LegacySIDBackendAdapter',
  websidplay: 'SIDPlayBackendAdapter',
};

// WASM module state lookup — each backend script stores its Emscripten module in a global
const MODULE_STATE_MAP: Record<string, string> = {
  websid: 'spp_backend_state_SID',
  tinyrsid: 'spp_backend_state_LegacySID',
  websidplay: 'spp_backend_state_SIDPlay',
};

/** Main-thread work of a seek between two breaths of the page. */
const SEEK_SLICE_MS = 8;

/**
 * Unified engine wrapper for ScriptNodePlayer-based WASM backends
 */
export class ScriptNodePlayerEngine {
  private readonly sidData: Uint8Array;
  private readonly engineType: SIDEngineType;

  private player: any = null;
  private adapter: any = null;
  private playing = false;
  private subsong = 0;
  private numSubsongs = 1;
  /** The model SID Settings forces (null = the backend plays the header's). */
  private forcedChipModel: '6581' | '8580' | null = null;
  private readonly forcedClock: 'PAL' | 'NTSC' | null;
  private readonly bufferSize: number;
  private voiceMask = 0x1FF; // bitmask: bit N=1 → voice N enabled
  /** Emulated seconds per second heard (the Speed knob). */
  private varispeed = 1;
  /** The rate the backend renders at, read after each track start. */
  private sourceRate = 0;
  /** Renders the backend's next chunk and counts it (countRenderedFrames). */
  private render: (() => number) | null = null;
  /** Frames rendered since the track started, at sourceRate: how far the tune is. */
  private rendered = 0;
  /** A seek runs: the audio callback hears silence and leaves the emulator alone. */
  private silent = false;
  /** The user's pause. Their player also pauses itself when a tune falls silent, and a seek ends that one. */
  private pausedByUser = false;
  private seekCount = 0;
  private seeking: Promise<void> = Promise.resolve();
  private _originalOnaudioprocess: ((e: AudioProcessingEvent) => void) | null = null;
  /** Live channel isolation (websid): the wide producer, its router and the stem queue. */
  private voiceSplit: {
    router: AudioWorkletNode;
    fifo: SidStemFifo;
    masks: number[];
    stemsOn: boolean;
    restore: () => void;
  } | null = null;

  constructor(
    sidData: Uint8Array,
    engineType: SIDEngineType,
    config: ScriptNodePlayerConfig = {},
  ) {
    this.sidData = sidData;
    this.engineType = engineType;
    this.forcedChipModel = config.forceChipModel ?? null;
    this.forcedClock = config.forceClock ?? null;
    this.bufferSize = config.bufferSize ?? 1024;
  }

  /**
   * Initialize the engine — creates backend adapter + ScriptNodePlayer
   */
  async init(_module: any): Promise<void> {
    const win = window as any;

    // Ensure WASM search path is set for all backends
    if (typeof win.WASM_SEARCH_PATH === 'undefined') {
      win.WASM_SEARCH_PATH = '/deepsid/';
    }

    // Wait for WASM module to be ready
    const stateKey = MODULE_STATE_MAP[this.engineType];
    if (stateKey) {
      await this.waitForWASM(win[stateKey]);
    }

    // Get the adapter class from the global scope.
    // Class declarations (ES6) don't auto-create window properties — the backend
    // scripts explicitly assign to window, but poll briefly as a safety net.
    const adapterClassName = ADAPTER_CLASS_MAP[this.engineType];
    if (!adapterClassName) {
      throw new Error(`No adapter class mapped for engine: ${this.engineType}`);
    }

    let AdapterClass = win[adapterClassName];
    if (!AdapterClass) {
      // Poll for up to 3 seconds in case of timing race
      for (let i = 0; i < 30 && !AdapterClass; i++) {
        await new Promise((r) => setTimeout(r, 100));
        AdapterClass = win[adapterClassName];
      }
    }
    if (!AdapterClass) {
      throw new Error(
        `Backend adapter class '${adapterClassName}' not found. ` +
        `Is backend script loaded?`,
      );
    }

    // Create backend adapter
    if (this.engineType === 'tinyrsid') {
      this.adapter = new AdapterClass(); // LegacySIDBackendAdapter takes no args
    } else {
      // SIDBackendAdapter and SIDPlayBackendAdapter take (basicROM, charROM, kernalROM, nextFrameCB, enableMd5)
      // WebSIDPlay (libsidplayfp) REQUIRES C64 ROMs to properly emulate the CPU and play real SID tunes.
      // Without ROMs, only direct SID register writes work (test beeps), not actual C64 player routines.
      this.adapter = new AdapterClass(BASIC_ROM, CHAR_ROM, KERNAL_ROM, undefined, false);
    }

    this.countRenderedFrames();

    // Create ScriptNodePlayer — this sets up the audio pipeline
    const ScriptNodePlayer = win.ScriptNodePlayer;
    if (!ScriptNodePlayer) {
      throw new Error('ScriptNodePlayer not found. Is scriptprocessor_player.min.js loaded?');
    }

    await this.createPlayer(ScriptNodePlayer);

    console.log(`[${this.engineType}] ScriptNodePlayer engine initialized`);
  }

  /** Every chunk the player asks for is counted; during a seek it gets silence instead of a chunk. */
  private countRenderedFrames(): void {
    const adapter = this.adapter;
    const compute = adapter.computeAudioSamples;
    const render = (): number => {
      const result: number = compute.call(adapter);
      if (result === 0) this.rendered += adapter.getAudioBufferLength();
      return result;
    };
    this.render = render;
    adapter.computeAudioSamples = (): number => {
      if (!this.silent) return render();
      // Their player pauses itself after 5 s of silence, the end of a tune to it: a seek's silence does not count.
      adapter._transformer.setSilenceTimeout(adapter._transformer._silenceTimeout);
      const mod = adapter.Module;
      const start = mod.ccall('emu_get_audio_buffer', 'number') >> 1;
      mod.HEAP16.fill(0, start, start + adapter.getAudioBufferLength() * adapter.getChannels());
      return 0;
    };
  }

  /**
   * Wait for the Emscripten WASM module to be ready
   */
  private waitForWASM(moduleState: any): Promise<void> {
    if (!moduleState) return Promise.resolve();
    if (!moduleState.notReady) return Promise.resolve();

    return new Promise((resolve, reject) => {
      let resolved = false;
      const origCallback = moduleState.adapterCallback;
      moduleState.adapterCallback = () => {
        if (origCallback) origCallback();
        if (!resolved) {
          resolved = true;
          resolve();
        }
      };
      setTimeout(() => {
        if (!resolved) {
          resolved = true;
          reject(new Error(`${this.engineType} WASM load timed out`));
        }
      }, 15000);
    });
  }

  /**
   * Create ScriptNodePlayer instance with our adapter
   */
  private async createPlayer(ScriptNodePlayer: any): Promise<void> {
    // Ensure WebAudio context exists (Chrome defers this, which can cause crashes)
    if (ScriptNodePlayer._setGlobalWebAudioCtx) {
      ScriptNodePlayer._setGlobalWebAudioCtx();
    }

    // Reduce ScriptProcessorNode buffer from default 2048 to 1024 samples.
    // 2048 samples @ 44.1kHz = ~46ms between emulator advances, causing
    // visibly jerky pattern scrolling. 1024 = ~23ms = smoother without underruns.
    // SID Settings' Audio Buffer Size overrides it.
    if (this.adapter?.setProcessorBufSize) {
      this.adapter.setProcessorBufSize(this.bufferSize);
    }

    // Use the Promise-based initialize API
    await ScriptNodePlayer.initialize(
      this.adapter,  // backendAdapter
      undefined,     // onTrackEnd
      [],            // preloadFiles
      false,         // spectrumEnabled
      undefined,     // externalTicker
    );

    this.player = ScriptNodePlayer.getInstance();
    if (!this.player) {
      throw new Error('ScriptNodePlayer failed to create player instance');
    }
  }

  /**
   * Start playback — feeds SID binary data directly to ScriptNodePlayer internals.
   *
   * Bypasses the blob URL + XHR pipeline entirely to avoid ScriptNodePlayer's
   * URL path mangling (mapToVirtualFilename replaces ':' with '{3]') which can
   * break Emscripten FS registration and filename-based format detection.
   *
   * Calls _prepareTrackForPlayback directly, which invokes:
   *   _loadMusicData → backend.loadMusicData → WASM emu_load_file
   */
  /** afterInit runs once the tune's init routine has run and before the first play frame renders (SF2 play-from-position pokes). */
  async play(_audioContext: AudioContext, outputNode?: AudioNode, afterInit?: () => void): Promise<void> {
    if (this.playing) return;
    if (!this.player) throw new Error('Player not initialized');

    // Ensure audio pipeline is set up (Chrome defers until user gesture)
    this.player._initByUserGesture();

    // Set the track-ready callback — createInstance leaves it undefined,
    // causing a TypeError in _initIfNeeded on first file load.
    if (!this.player._onTrackReadyToPlay) {
      this.player._onTrackReadyToPlay = () => {};
    }

    // Set volume to full — volume control is handled by C64SIDEngine's GainNode
    this.player.setVolume(1);

    // If an output node is provided, reroute ScriptNodePlayer's internal
    // gain node through it instead of going directly to audioContext.destination.
    if (outputNode && this.player._gainNode) {
      try {
        this.player._gainNode.disconnect();
        this.player._gainNode.connect(outputNode);
      } catch { /* disconnect may throw if not connected */ }
    }

    this.loadTrack();
    afterInit?.();
    this.playing = true;
    this.pausedByUser = false;
    console.log(`[${this.engineType}] Playback started, subsong:`, this.subsong,
      'isSongReady:', this.player._isSongReady,
      'isPaused:', this.player._isPaused,
      'ctxState:', (window as any)._gPlayerAudioCtx?.state);
  }

  /** Load the tune from its file and start the subsong at its beginning, with the forced clock and model and the mutes. */
  private loadTrack(): void {
    // Create a standalone ArrayBuffer copy of the SID data
    const dataBuffer = this.sidData.buffer.slice(
      this.sidData.byteOffset,
      this.sidData.byteOffset + this.sidData.byteLength,
    );

    const filename = 'loaded.sid';

    // Pre-populate ScriptNodePlayer's internal file cache so that when the WASM
    // requests the file via _fileRequestCallback → _preloadFile, it finds it in
    // cache and returns immediately (with flag=false, no re-init callback).
    // Without this, _preloadFile triggers an XHR (404), then calls _initIfNeeded
    // which runs _loadMusicData (including teardown()) → corrupts emulator state.
    if (this.player._getCache) {
      const cacheData = new Uint8Array(dataBuffer);
      this.player._getCache().setFile(filename, cacheData);
      this.player._getCache().setFile('/' + filename, cacheData);
    }

    // WebSID traces each voice's output (emu_load_file reads this): the channel meters and scopes read it.
    if (this.engineType === 'websid') this.adapter?.enableScope?.(true);

    // websidplay: emu_load_file frees the previous SidTune while libsidplayfp's player still points at it, and the
    // emu_set_subsong that follows re-applies the config: when it differs from the last applied one (a forced model
    // or clock from the previous start), Player::config walks the freed tune and aborts (abort(3), every later start
    // silent). Put both overrides back to "from the tune" (-1) while that tune is still alive, so the config matches.
    if (this.engineType === 'websidplay') {
      this.adapter?.setSID6581?.(-1);
      this.adapter?.setNTSC?.(-1);
    }

    // Feed data directly: _prepareTrackForPlayback → _initIfNeeded → _loadMusicData → WASM
    const success = this.player._prepareTrackForPlayback(
      filename,
      dataBuffer,
      { track: this.subsong },
      () => {}, // onCompletion
      (err: any) => console.error(`[${this.engineType}] Track prep failed:`, err),
    );

    if (!success) {
      // Log diagnostic state
      console.error(`[${this.engineType}] _prepareTrackForPlayback returned false`, {
        isSongReady: this.player._isSongReady,
        isPaused: this.player._isPaused,
        sampleRate: this.player._sampleRate,
        ctxState: (window as any)._gPlayerAudioCtx?.state,
      });
      throw new Error(`[${this.engineType}] Failed to load SID data into WASM backend`);
    }

    this.startVarispeed();

    // A forced clock: WebSID's emu_set_ntsc makes it the tune's clock, the track restart sets CIA / VIC / SID up on it.
    if (this.forcedClock && this.adapter?.setNTSC) {
      this.adapter.setNTSC(this.forcedClock === 'NTSC' ? 1 : 0);
      this.adapter.Module?.ccall?.('emu_set_subsong', 'number', ['number'], [this.subsong]);
    }
    if (this.forcedChipModel) this.setChipModel(this.forcedChipModel);
    this.applyVoiceMask();
    this.rendered = 0;
  }

  /** Play the chip as this model from now on (WebSID emu_set_6581; the backend reads the header's on load). */
  setChipModel(model: '6581' | '8580'): void {
    this.forcedChipModel = model;
    this.adapter?.setSID6581?.(model === '6581' ? 1 : 0);
  }

  /**
   * Go to a time: a silent, fast run of the tune, from its start when the time has passed. The backends' own
   * emu_seek_position does nothing on websid (an empty function, third-party/websid/src/Adapter.cpp).
   * True when the run starts; the sound follows it (whenSeeked). False on tinyrsid or while nothing plays.
   */
  seek(timeSeconds: number): boolean {
    if (!this.render || !this.playing || this.sourceRate <= 0 || (this.engineType !== 'websid' && this.engineType !== 'websidplay')) return false;
    this.cancelSeek();
    this.seeking = this.runTo(Math.max(0, timeSeconds) * this.sourceRate, this.render, this.seekCount)
      .catch((err) => console.error(`[${this.engineType}] seek failed:`, err));
    return true;
  }

  /** Resolves when the last seek is done, or was cancelled by a stop, a new start or a newer seek. */
  whenSeeked(): Promise<void> { return this.seeking; }

  private cancelSeek(): void {
    this.seekCount++;
    this.silent = false;
  }

  private async runTo(frame: number, render: () => number, seek: number): Promise<void> {
    this.silent = true;
    try {
      if (frame < this.rendered) {
        this.loadTrack();
        if (this.pausedByUser) this.player.pause(); // a load starts the player
      } else if (!this.pausedByUser && this.player._isPaused) {
        this.player.resume();
      }
      let slice = performance.now();
      while (this.rendered < frame && render() === 0) {
        if (performance.now() - slice < SEEK_SLICE_MS) continue;
        await new Promise((r) => setTimeout(r, 0));
        if (seek !== this.seekCount) return;
        slice = performance.now();
      }
    } finally {
      if (seek === this.seekCount) {
        this.silent = false;
        this.adapter._transformer.resetBuffers(); // the rest of the chunk from before
        this.voiceSplit?.fifo.clear();
      }
    }
  }

  /**
   * Stop playback
   */
  stop(): void {
    this.cancelSeek();
    if (!this.playing || !this.player) return;
    this.player.pause();
    this.playing = false;
    console.log(`[${this.engineType}] Playback stopped`);
  }

  /**
   * Pause playback
   */
  pause(): void {
    this.pausedByUser = true;
    if (this.player) this.player.pause();
  }

  /**
   * Resume playback
   */
  resume(): void {
    this.pausedByUser = false;
    if (this.player) this.player.resume();
  }

  /**
   * Set subsong
   */
  setSubsong(subsong: number): void {
    if (subsong >= 0 && subsong < this.numSubsongs) {
      this.subsong = subsong;
      // Reload with new track if currently playing
      if (this.playing && this.player) {
        this.cancelSeek();
        this.loadTrack();
      }
    }
  }

  /**
   * Get current subsong
   */
  getSubsong(): number {
    return this.subsong;
  }

  /**
   * Get number of subsongs
   */
  getNumSubsongs(): number {
    return this.numSubsongs;
  }

  /**
   * Get voice state (reads SID registers via backend adapter)
   */
  getVoiceState(voice: number): SIDVoiceState | null {
    if (!this.adapter?.getRAM) return null;

    try {
      const baseAddr = 0xd400 + voice * 7;
      const freqLo = this.adapter.getRAM(baseAddr + 0);
      const freqHi = this.adapter.getRAM(baseAddr + 1);
      const pwLo = this.adapter.getRAM(baseAddr + 2);
      const pwHi = this.adapter.getRAM(baseAddr + 3);
      const control = this.adapter.getRAM(baseAddr + 4);
      const ad = this.adapter.getRAM(baseAddr + 5);
      const sr = this.adapter.getRAM(baseAddr + 6);

      return {
        frequency: freqLo | (freqHi << 8),
        pulseWidth: pwLo | ((pwHi & 0x0f) << 8),
        waveform: (control >> 4) & 0x0f,
        adsr: {
          attack: (ad >> 4) & 0x0f,
          decay: ad & 0x0f,
          sustain: (sr >> 4) & 0x0f,
          release: sr & 0x0f,
        },
        gate: (control & 0x01) !== 0,
      };
    } catch {
      return null;
    }
  }

  /**
   * Each voice's output over the chunk the emulator rendered last (WebSID trace
   * streams, Int16 full scale), song voice k at index k. Null on a backend
   * without voice traces.
   */
  readVoiceTraces(voices: number): Int16Array[] | null {
    // shortcut: WebSID only - tinyrsid / websidplay trace layouts are not mapped, map them when a song needs them.
    // Paused, the emulator renders nothing and the traces hold the last chunk.
    if (this.engineType !== 'websid' || !this.adapter?.Module || !this.playing || this.silent || this.player?._isPaused) return null;
    try {
      const mod = this.adapter.Module;
      const ptr = mod.ccall('emu_get_trace_streams', 'number');
      const len = mod.ccall('emu_get_audio_buffer_length', 'number');
      if (!ptr || len <= 0) return null;
      const table = ptr >> 2;
      const out: Int16Array[] = [];
      for (let v = 0; v < voices; v++) {
        const base = mod.HEAP32[table + sidTraceStreamOfVoice(v)] >> 1;
        if (!base) return null;
        out.push(mod.HEAP16.slice(base, base + len));
      }
      return out;
    } catch {
      return null;
    }
  }

  /** The ScriptProcessor buffer, frames: how far the last rendered chunk runs ahead of the output. */
  getBufferFrames(): number {
    return this.bufferSize;
  }

  /**
   * Read a byte from emulated C64 RAM.
   * Only works with backends that expose getRAM (websid, tinyrsid).
   */
  readRAM(address: number): number | null {
    if (!this.adapter?.getRAM) return null;
    try {
      return this.adapter.getRAM(address) & 0xFF;
    } catch {
      return null;
    }
  }

  /**
   * Write a byte to emulated C64 RAM.
   * Only works with websid backend (has setRAM).
   */
  writeRAM(address: number, value: number): boolean {
    if (!this.adapter?.setRAM) return false;
    try {
      this.adapter.setRAM(address, value & 0xFF);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Read a block of bytes from emulated C64 RAM.
   */
  readRAMBlock(address: number, length: number): Uint8Array | null {
    if (!this.adapter?.getRAM) return null;
    try {
      const data = new Uint8Array(length);
      for (let i = 0; i < length; i++) {
        data[i] = this.adapter.getRAM(address + i) & 0xFF;
      }
      return data;
    } catch {
      return null;
    }
  }

  /**
   * Write a block of bytes to emulated C64 RAM.
   */
  writeRAMBlock(address: number, data: Uint8Array): boolean {
    if (!this.adapter?.setRAM) return false;
    try {
      for (let i = 0; i < data.length; i++) {
        this.adapter.setRAM(address + i, data[i] & 0xFF);
      }
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Check if this engine supports memory read access.
   */
  hasReadAccess(): boolean {
    return !!this.adapter?.getRAM;
  }

  /**
   * Check if this engine supports memory write access.
   */
  hasWriteAccess(): boolean {
    return !!this.adapter?.setRAM;
  }

  /**
   * Set playback speed
   */
  setSpeed(_multiplier: number): void {
    // ScriptNodePlayer doesn't expose speed control directly
  }

  /**
   * Play faster or slower as a tape does, tempo and pitch together: the player's resampler is told that the backend
   * renders at a higher or lower rate than it does.
   */
  setVarispeed(speed: number): void {
    this.varispeed = speed;
    // Set directly: the player's own resetSampleRate drops what is buffered, a click on every knob step.
    if (this.sourceRate > 0) this.adapter._transformer._inputSampleRate = this.sourceRate * speed;
  }

  /** Every track start sets the resampler back to the backend's own rate. */
  private startVarispeed(): void {
    this.sourceRate = this.adapter?._transformer?._inputSampleRate ?? 0;
    this.setVarispeed(this.varispeed);
  }

  /**
   * Mute/unmute a voice — tinyrsid adapter has enableVoices(mask)
   */
  setVoiceMask(voice: number, muted: boolean): void {
    if (muted) {
      this.voiceMask &= ~(1 << voice);
    } else {
      this.voiceMask |= (1 << voice);
    }
    this.applyVoiceMask();
  }

  /** The voice mask on the backend: tinyrsid's enableVoices(mask), WebSID's enableVoice(chip, voice, on). */
  private applyVoiceMask(): void {
    if (this.adapter?.enableVoices) {
      this.adapter.enableVoices(this.voiceMask);
    } else if (this.adapter?.enableVoice) {
      for (let v = 0; v < 9; v++) this.adapter.enableVoice(Math.floor(v / 3), v % 3, (this.voiceMask >> v) & 1);
    }
  }

  /**
   * Get metadata from backend
   */
  getMetadata(): any {
    if (!this.player) return null;
    const info = this.player.getSongInfo?.() ?? {};
    // Update subsong count if available
    if (info.songs) this.numSubsongs = info.songs;
    return info;
  }

  /**
   * Check if playing
   */
  isActive(): boolean {
    return this.playing;
  }

  /**
   * Cleanup
   */
  dispose(): void {
    this.stop();
    this.removeVoiceSplit();
    this.removeAfterProcessCallback();
    // Call WASM _emu_teardown to reset emulator state for reuse.
    // The spp_backend_state_* globals ARE the Emscripten Modules.
    const stateKey = MODULE_STATE_MAP[this.engineType];
    if (stateKey) {
      try {
        const mod = (window as any)[stateKey];
        if (mod?._emu_teardown) mod._emu_teardown();
      } catch { /* ignore */ }
    }
    this.player = null;
    this.adapter = null;
  }

  /**
   * Set the 6581 filter curve parameters. Only supported by the WebSID backend
   * (`this.engineType === 'websid'`). No-op on tinyrsid/websidplay.
   *
   * Parameter order matches WebSID's `setFilterConfig6581(base, max, steepness,
   * x_offset, distort, distortOffset, distortScale, distortThreshold, kink)`.
   */
  setFilterConfig6581(
    minimum: number, maximum: number, steepness: number, xOffset: number,
    kink: number, distortion: number, distOffset: number, distScale: number,
    distThreshold: number,
  ): void {
    try {
      this.adapter?.setFilterConfig6581?.(
        minimum, maximum, steepness, xOffset,
        distortion, distOffset, distScale, distThreshold, kink,
      );
    } catch { /* adapter not ready or backend doesn't support it */ }
  }

  /**
   * Install a callback that fires immediately after each ScriptProcessorNode
   * audio buffer fill. The C64 emulator advances inside onaudioprocess, so
   * reading RAM in this callback gives the freshest possible position data
   * — no polling jitter.
   */
  setAfterProcessCallback(cb: () => void): void {
    this.removeAfterProcessCallback();

    // Wrap the ScriptProcessorNode's onaudioprocess to call our callback after
    const node = this.player?._producerNode;
    if (node && node.onaudioprocess) {
      this._originalOnaudioprocess = node.onaudioprocess;
      const original = this._originalOnaudioprocess!;
      node.onaudioprocess = (e: AudioProcessingEvent) => {
        original(e);
        cb();
      };
    } else {
      console.warn('[ScriptNodePlayerEngine] setAfterProcessCallback: _producerNode not available, position updates will not work');
    }
  }

  /**
   * Split the voices out for channel isolation (websid only). The stereo
   * producer node is swapped for one with a stereo stem channel per voice
   * beside the mix, feeding public/deepsid/SIDVoiceRouter.worklet.js, whose
   * output 0 goes on to the player's gain node. Stems are switched on only
   * while a voice is isolated. Returns the router, or null when not possible.
   * shortcut: at most 15 voices (a ScriptProcessor has 32 channels), and the
   * stems assume the emulator renders at the context rate (the player's
   * resampler copies 1:1 then); upgrade if a resampled websid path appears.
   */
  async installVoiceSplit(ctx: AudioContext, voices: number): Promise<AudioWorkletNode | null> {
    if (this.voiceSplit) return this.voiceSplit.router;
    const player = this.player;
    const adapter = this.adapter;
    const mod = adapter?.Module;
    const old: ScriptProcessorNode | null = player?._producerNode ?? null;
    if (this.engineType !== 'websid' || !old?.onaudioprocess || !ctx.audioWorklet || typeof mod?._emu_enable_stems !== 'function') return null;
    const base = import.meta.env.BASE_URL ?? '/';
    try {
      await addWorkletModule(ctx, `${base}worklets/channel-outputs.js`);
      await addWorkletModule(ctx, `${base}deepsid/SIDVoiceRouter.worklet.js`);
    } catch (err) {
      console.warn('[ScriptNodePlayerEngine] voice router unavailable:', err);
      return null;
    }
    if (player._producerNode !== old) return null; // torn down while loading
    const v = Math.min(voices, 15);
    const width = 2 + 2 * v;
    const fifo = new SidStemFifo(2 * v);
    const router = new AudioWorkletNode(ctx, 'sid-voice-router', {
      numberOfInputs: 1, numberOfOutputs: 5, outputChannelCount: [2, 2, 2, 2, 2],
      channelCount: width, channelCountMode: 'explicit', channelInterpretation: 'discrete',
      processorOptions: { voices: v },
    });
    const split = { router, fifo, masks: [0, 0, 0, 0], stemsOn: false, restore: () => {} };

    // Queue each chunk's stems as the emulator renders it.
    const compute = adapter.computeAudioSamples;
    adapter.computeAudioSamples = (...args: unknown[]) => {
      const r = compute.apply(adapter, args);
      if (split.stemsOn && !this.silent) {
        let table = mod._emu_get_stem_buffers() >> 2;
        if (!table) { mod._emu_enable_stems(1); table = mod._emu_get_stem_buffers() >> 2; } // a load switches them off
        const frames = adapter.getAudioBufferLength();
        if (table) {
          const heap16: Int16Array = mod.HEAP16;
          const bases = Array.from({ length: v }, (_, k) => (mod.HEAP32 as Int32Array)[table + k] >> 1);
          // As many stem frames as the player's resampler makes of the mix (the same number at speed 1).
          const { _sampleRate: heard = 1, _inputSampleRate: rendered = 1 } = adapter._transformer ?? {};
          const out = Math.round(frames * heard / rendered);
          fifo.push(out, (ch, i) => heap16[bases[ch >> 1] + Math.floor(i * frames / out) * 2 + (ch & 1)] / 32768);
        }
      }
      return r;
    };
    split.restore = () => { adapter.computeAudioSamples = compute; };

    // The wide producer: the player fills the mix channels, the stems fill the rest.
    const fill = old.onaudioprocess;
    const node = ctx.createScriptProcessor(old.bufferSize, 0, width);
    let stemOut: Float32Array<ArrayBuffer>[] = [];
    node.onaudioprocess = (e: AudioProcessingEvent) => {
      fill.call(old, e);
      const n = e.outputBuffer.length;
      if (stemOut[0]?.length !== n) stemOut = Array.from({ length: 2 * v }, () => new Float32Array(n));
      fifo.take(stemOut, n, adapter._transformer?._numberOfSamplesToRender ?? 0);
      for (let ch = 0; ch < 2 * v; ch++) e.outputBuffer.copyToChannel(stemOut[ch], 2 + ch);
    };
    old.onaudioprocess = null;
    try { old.disconnect(); } catch { /* not connected */ }
    node.connect(router);
    router.connect(player._gainNode);
    player._producerNode = node;
    split.restore = () => {
      adapter.computeAudioSamples = compute;
      node.onaudioprocess = null;
      try { node.disconnect(); } catch { /* not connected */ }
      if (player._producerNode === node) {
        old.onaudioprocess = fill;
        old.connect(player._gainNode);
        player._producerNode = old;
      }
    };
    this.voiceSplit = split;
    return router;
  }

  getVoiceRouter(): AudioWorkletNode | null {
    return this.voiceSplit?.router ?? null;
  }

  /** Isolation slot `slot` takes the voices in `mask` (0 = free); stems run while any slot is set. */
  setIsolation(slot: number, mask: number): void {
    const split = this.voiceSplit;
    if (!split || slot < 0 || slot >= split.masks.length) return;
    split.masks[slot] = mask >>> 0;
    const on = split.masks.some((m) => m !== 0);
    if (on !== split.stemsOn) {
      split.fifo.clear();
      split.stemsOn = on;
      try { this.adapter?.Module?._emu_enable_stems(on ? 1 : 0); } catch { /* emulator gone */ }
    }
    split.router.port.postMessage(mask ? { type: 'addIsolation', slotIndex: slot, channelMask: mask >>> 0 } : { type: 'removeIsolation', slotIndex: slot });
  }

  private removeVoiceSplit(): void {
    const split = this.voiceSplit;
    if (!split) return;
    this.voiceSplit = null;
    split.restore();
    try { this.adapter?.Module?._emu_enable_stems(0); } catch { /* emulator gone */ }
    endWorklet(split.router);
  }

  removeAfterProcessCallback(): void {
    if (this._originalOnaudioprocess && this.player?._producerNode) {
      this.player._producerNode.onaudioprocess = this._originalOnaudioprocess;
    }
    this._originalOnaudioprocess = null;
  }
}
