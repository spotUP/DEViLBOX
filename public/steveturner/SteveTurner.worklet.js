/**
 * SteveTurner.worklet.js - AudioWorklet processor for Steve Turner WASM replayer
 */
import { SongSwap } from '../shared/songSwap.js';

class SteveTurnerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.interleavedPtr = 0;
    this.interleavedBuf = null;
    this.initialized = false;
    this.bufferSize = 128;
    this.lastHeapBuffer = null;
    this.initializing = false;
    this.levelsPtr = 0;
    this.processCount = 0;
    this.muteMask = 0xFFFFFFFF;

    this._lastSongPos = -1;
    this._lastRow = -1;
    this._noteStartsPtr = 0;
    this.framesPlayed = 0; // frames the song has run since it started (not while paused): a swapped-in song catches up to here
    this.songRuns = false; // loaded and not paused
    this.subsong = null; // the subsong the listener chose
    this.instrumentParams = new Map(); // instrument edits made in the running replayer: a swapped-in song gets them too

    this.songSwap = new SongSwap(this, {
      own: () => ({ module: null, interleavedPtr: 0, interleavedBuf: null, lastHeapBuffer: null, levelsPtr: 0, _noteStartsPtr: 0, initializing: false, initialized: false }),
      instance: true, // the replayer is one global instance
      open: (p, data) => p.openSong(data.moduleData),
      render: (p, n) => p.module._player_render(p.interleavedPtr, n),
      replay: ['stop', 'pause', 'resume', 'setMuteMask', 'setChannelGain', 'setInstrumentParam'],
    });
    this.port.onmessage = (event) => {
      this.handleMessage(event.data);
    };
  }

  async handleMessage(data) {
    this.songSwap.note(data);
    if (data.type !== 'init' && !this.module && this.initializing) return;

    switch (data.type) {
      case 'init':
        await this.initModule(data.sampleRate, data.wasmBinary, data.jsCode);
        break;

      case 'loadModule':
        this.subsong = null;
        this.instrumentParams.clear();
        if (this.openSong(data.moduleData)) {
          this.framesPlayed = 0;
          this.songRuns = true;
          this._lastSongPos = -1;
          this._lastRow = -1;
          this.port.postMessage({ type: 'moduleLoaded' });
        }
        break;

      case 'swapModule':
        // A paused or stopped song takes no swap: the next play loads the edited module.
        if (this.songRuns) this.songSwap.swap(data);
        break;

      case 'stop':
        if (this.module && typeof this.module._player_stop === 'function') {
          this.module._player_stop();
          this.songRuns = false;
          this.port.postMessage({ type: 'stopped' });
        }
        break;

      case 'pause':
        if (this.module && typeof this.module._player_pause === 'function') {
          this.module._player_pause();
          this.songRuns = false;
        }
        break;

      case 'resume':
        if (this.module && typeof this.module._player_resume === 'function') {
          this.module._player_resume();
          this.songRuns = true;
        }
        break;

      case 'setSubsong':
        if (this.module && typeof this.module._player_set_subsong === 'function') {
          this.module._player_set_subsong(data.subsong);
          this.subsong = data.subsong;
          this.framesPlayed = 0;
          this.songRuns = true;
        }
        break;

      case 'setChannelGain':
        (this.channelGains ??= [])[data.channel] = data.gain;
        if (this.module && typeof this.module._player_set_channel_gain === 'function') {
          this.module._player_set_channel_gain(data.channel, data.gain);
        }
        break;

      case 'getInstrumentParam':
        if (this.module && typeof this.module._player_get_instrument_param === 'function') {
          const value = this.module._player_get_instrument_param(data.inst, data.paramId);
          this.port.postMessage({
            type: 'instrumentParam',
            inst: data.inst,
            paramId: data.paramId,
            value,
            requestId: data.requestId,
          });
        }
        break;

      case 'setInstrumentParam':
        if (this.module && typeof this.module._player_set_instrument_param === 'function') {
          this.module._player_set_instrument_param(data.inst, data.paramId, data.value);
          this.instrumentParams.set(`${data.inst}:${data.paramId}`, data);
        }
        break;

      case 'getNumInstruments':
        if (this.module && typeof this.module._player_get_num_instruments === 'function') {
          const count = this.module._player_get_num_instruments();
          this.port.postMessage({ type: 'numInstruments', count, requestId: data.requestId });
        }
        break;

      case 'noteOn':
        if (this.module && typeof this.module._player_note_on === 'function') {
          this.module._player_note_on(data.instrument, data.note, data.velocity ?? 127);
        }
        break;

      case 'noteOff':
        if (this.module && typeof this.module._player_note_off === 'function') {
          this.module._player_note_off();
        }
        break;

      case 'setMuteMask':
        this.muteMask = data.mask;
        this.applyMuteMask();
        break;

      case 'dispose':
        this.cleanup();
        break;
    }
  }

  /**
   * Opens a song in this processor's replayer, with the listener's subsong, mutes and instrument edits. False (and an
   * error message: the engine waits for an answer to every load) when it does not open.
   */
  openSong(moduleData) {
    const fail = (message) => { this.port.postMessage({ type: 'error', message }); return false; };
    if (!this.module || typeof this.module._player_load !== 'function') return fail('SteveTurner player not initialised');
    try {
      const bytes = new Uint8Array(moduleData);
      const malloc = this.module._malloc || this.module.malloc;
      if (!malloc) return fail('malloc not available');
      const ptr = malloc(bytes.length);
      if (!ptr) return fail('malloc failed');
      const free = this.module._free || this.module.free;
      const heapU8 = this.module.HEAPU8 || (this.module.wasmMemory && new Uint8Array(this.module.wasmMemory.buffer));
      if (heapU8) {
        heapU8.set(bytes, ptr);
        this.module._player_load(ptr, bytes.length);
      }
      if (free) free(ptr);
      if (!heapU8) return fail('HEAPU8 not available');
      if (this.subsong !== null) this.module._player_set_subsong(this.subsong);
      for (const { inst, paramId, value } of this.instrumentParams.values()) this.module._player_set_instrument_param(inst, paramId, value);
      this.applyMuteMask();
      return true;
    } catch (error) {
      return fail(error.message);
    }
  }

  async initModule(sampleRate, wasmBinary, jsCode) {
    this.initializing = true;
    try {
      this.cleanup();

      if (jsCode && !globalThis.SteveTurner) {
        if (typeof globalThis.document === 'undefined') {
          globalThis.document = {
            createElement: () => ({ relList: { supports: () => false }, tagName: 'DIV', rel: '', addEventListener: () => {}, removeEventListener: () => {} }),
            getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
            getElementsByTagName: () => [], head: { appendChild: () => {} },
            addEventListener: () => {}, removeEventListener: () => {}
          };
        }
        if (typeof globalThis.window === 'undefined') {
          globalThis.window = { addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => {}, customElements: { whenDefined: () => Promise.resolve() }, location: { href: '', pathname: '' } };
        }
        if (typeof globalThis.MutationObserver === 'undefined') {
          globalThis.MutationObserver = class { constructor() {} observe() {} disconnect() {} };
        }
        if (typeof globalThis.DOMParser === 'undefined') {
          globalThis.DOMParser = class { parseFromString() { return { querySelector: () => null, querySelectorAll: () => [] }; } };
        }
        if (typeof globalThis.URL === 'undefined') {
          globalThis.URL = class { constructor(path) { this.href = path; } };
        }

        const wrappedCode = jsCode + '\nreturn createSteveTurner;';
        const factory = new Function(wrappedCode);
        const result = factory();

        if (typeof result === 'function') {
          globalThis.SteveTurner = result;
        } else {
          this.port.postMessage({ type: 'error', message: 'Failed to load JS module' });
          return;
        }
      }

      if (typeof globalThis.SteveTurner !== 'function') {
        this.port.postMessage({ type: 'error', message: 'SteveTurner factory not available' });
        return;
      }

      let capturedMemory = null;
      const origInstantiate = WebAssembly.instantiate;
      WebAssembly.instantiate = async function(...args) {
        const result = await origInstantiate.apply(this, args);
        const instance = result.instance || result;
        if (instance.exports) {
          for (const value of Object.values(instance.exports)) {
            if (value instanceof WebAssembly.Memory) { capturedMemory = value; break; }
          }
        }
        return result;
      };

      const config = {};
      if (wasmBinary) config.wasmBinary = wasmBinary;

      try {
        this.module = await globalThis.SteveTurner(config);
      } finally {
        WebAssembly.instantiate = origInstantiate;
      }

      if (!this.module.wasmMemory && capturedMemory) {
        this.module.wasmMemory = capturedMemory;
      }

      const malloc = this.module._malloc || this.module.malloc;
      if (malloc) {
        this.interleavedPtr = malloc(this.bufferSize * 2 * 4);
        if (!this.interleavedPtr) {
          this.port.postMessage({ type: 'error', message: 'malloc failed for output buffer' });
          return;
        }
        this.levelsPtr = malloc(4 * 4);
      }

      if (typeof this.module._player_set_sample_rate === 'function') {
        this.module._player_set_sample_rate(sampleRate);
      }

      this.updateBufferViews();
      this.initialized = true;
      this.initializing = false;
      this.port.postMessage({ type: 'ready' });
    } catch (error) {
      this.initializing = false;
      this.port.postMessage({ type: 'error', message: error.message });
    }
  }

  updateBufferViews() {
    if (!this.module || !this.interleavedPtr) return;
    const heapF32 = this.module.HEAPF32 || (this.module.wasmMemory && new Float32Array(this.module.wasmMemory.buffer));
    if (!heapF32) return;
    if (this.lastHeapBuffer !== heapF32.buffer) {
      this.interleavedBuf = new Float32Array(heapF32.buffer, this.interleavedPtr, this.bufferSize * 2);
      this.lastHeapBuffer = heapF32.buffer;
    }
  }

  cleanup() {
    const free = this.module?._free || this.module?.free;
    if (free && this.interleavedPtr) { free(this.interleavedPtr); this.interleavedPtr = 0; }
    if (free && this.levelsPtr) { free(this.levelsPtr); this.levelsPtr = 0; }
    this.interleavedBuf = null;
    this.module = null;
    this.initialized = false;
    this.lastHeapBuffer = null;
  }
  /**
   * The mixer's mask is bit N SET = channel N AUDIBLE. The core's gain export
   * takes 1 = audible, 0 = silent, so the bit becomes the gain here, once.
   * Re-applied after every load: a fresh module starts with all channels on.
   */
  applyMuteMask() {
    if (!this.module || typeof this.module._player_set_channel_gain !== 'function') return;
    for (let ch = 0; ch < 4; ch++) {
      this.module._player_set_channel_gain(ch, (this.muteMask >>> ch) & 1 ? this.channelGains?.[ch] ?? 1 : 0);
    }
  }


  /** Posts the row the replayer plays when it changes; the grid follows it (NativeEngineRouting onPositionUpdate). */
  postPosition() {
    const row = this.module._player_get_play_row ? this.module._player_get_play_row() : -1;
    if (row < 0) return;
    const songPos = this.module._player_get_play_pos();
    if (songPos === this._lastSongPos && row === this._lastRow) return;
    this._lastSongPos = songPos;
    this._lastRow = row;
    this.port.postMessage({ type: 'position', songPos, row });
  }

  process(inputs, outputs, parameters) {
    this.songSwap.step();
    if (!this.initialized || !this.module) return true;
    const output = outputs[0];
    if (!output || output.length < 2) return true;
    const outputL = output[0];
    const outputR = output[1];
    if (!outputL || !outputR) return true;

    const numSamples = Math.min(outputL.length, this.bufferSize);

    if (typeof this.module._player_render === 'function') {
      this.updateBufferViews();
      if (this.interleavedBuf) {
        const rendered = this.module._player_render(this.interleavedPtr, numSamples);
        if (rendered > 0) {
          for (let i = 0; i < rendered; i++) {
            outputL[i] = this.interleavedBuf[i * 2];
            outputR[i] = this.interleavedBuf[i * 2 + 1];
          }
          if (this.songRuns) this.framesPlayed += rendered;
          this.postPosition();
        }
      }
    }

    if (++this.processCount >= 8 && this.levelsPtr && typeof this.module._player_get_channel_levels === 'function') {
      this.processCount = 0;
      this.module._player_get_channel_levels(this.levelsPtr);
      const heapF32 = this.module.HEAPF32 || (this.module.wasmMemory && new Float32Array(this.module.wasmMemory.buffer));
      if (heapF32) {
        const off = this.levelsPtr >> 2;
        // Cumulative note starts per voice (the replayer's own trigger_note)
        let noteStarts = null;
        if (typeof this.module._player_get_note_start_counts === 'function') {
          if (!this._noteStartsPtr) this._noteStartsPtr = (this.module._malloc || this.module.malloc)(4 * 4);
          this.module._player_get_note_start_counts(this._noteStartsPtr, 4);
          noteStarts = [];
          for (let i = 0; i < 4; i++) noteStarts.push(this.module.getValue(this._noteStartsPtr + i * 4, 'i32') >>> 0);
        }
        this.port.postMessage({ type: 'chLevels', levels: [heapF32[off], heapF32[off+1], heapF32[off+2], heapF32[off+3]], noteStarts, audioTime: currentTime });
      }
    }

    return true;
  }
}

registerProcessor('steveturner-processor', SteveTurnerProcessor);
