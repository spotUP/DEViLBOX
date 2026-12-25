/**
 * ArtOfNoise.worklet.js - AudioWorklet processor for Art of Noise WASM engine
 *
 * The WASM player_render() writes interleaved stereo (LRLRLR...) into a
 * single float buffer. We deinterleave into the WebAudio output channels.
 */

import { SongSwap } from '../shared/songSwap.js';

class ArtOfNoiseProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.interleavedPtr = 0;
    this.interleavedBuf = null;
    this.initialized = false;
    this.bufferSize = 128;
    this.lastHeapBuffer = null;
    this.initializing = false;
    this.processCount = 0;
    this.muteMask = 0xFFFFFFFF;
    // Frames rendered since the module was loaded: the position an edited module is caught up to (replaceModule).
    this.framesPlayed = 0;
    this.subsong = 0;

    this.songSwap = new SongSwap(this, {
      own: () => ({ module: null, interleavedPtr: 0, _noteStartsPtr: 0 }),
      instance: true, // the player is one global instance
      open: (p, data) => p.openEdited(data),
      render: (p, n) => p.module._player_render(p.interleavedPtr, n),
      replay: ['stop', 'setSubsong', 'setChannelGain', 'setMuteMask', 'setInstrumentParam'],
    });

    this._lastSongPos = -1;
    this._lastRow = -1;
    this.port.onmessage = (event) => {
      this.handleMessage(event.data);
    };
  }

  async handleMessage(data) {
    this.songSwap.note(data);
    if (data.type !== 'init' && !this.module && this.initializing) {
      return;
    }

    switch (data.type) {
      case 'init':
        await this.initModule(data.sampleRate, data.wasmBinary, data.jsCode);
        break;

      case 'replaceModule':
        if (this.module) this.songSwap.swap(data);
        break;

      case 'loadModule':
        if (this.module && typeof this.module._player_load === 'function') {
          try {
            const uint8Data = new Uint8Array(data.moduleData);
            const malloc = this.module._malloc || this.module.malloc;
            if (!malloc) {
              this.port.postMessage({ type: 'error', message: 'malloc not available' });
              return;
            }

            const wasmPtr = malloc(uint8Data.length);
            if (!wasmPtr) {
              this.port.postMessage({ type: 'error', message: 'malloc failed for module data' });
              return;
            }

            const heapU8 = this.module.HEAPU8 || (this.module.wasmMemory && new Uint8Array(this.module.wasmMemory.buffer));
            if (!heapU8) {
              const free = this.module._free || this.module.free;
              if (free) free(wasmPtr);
              this.port.postMessage({ type: 'error', message: 'HEAPU8 not available' });
              return;
            }

            heapU8.set(uint8Data, wasmPtr);
            const ok = this.module._player_load(wasmPtr, uint8Data.length);
            const free = this.module._free || this.module.free;
            if (free) free(wasmPtr);

            if (ok) {
              this.framesPlayed = 0;
              this.subsong = 0;
              this._lastSongPos = -1;
              this._lastRow = -1;
              this.applyMuteMask();
              this.port.postMessage({ type: 'moduleLoaded' });
            } else {
              this.port.postMessage({ type: 'error', message: 'player_load returned 0' });
            }
          } catch (error) {
            this.port.postMessage({ type: 'error', message: error.message });
          }
        }
        break;

      case 'stop':
        if (this.module && typeof this.module._player_stop === 'function') {
          this.module._player_stop();
          this.framesPlayed = 0;
          this.port.postMessage({ type: 'stopped' });
        }
        break;

      case 'setSubsong':
        if (this.module && typeof this.module._player_set_subsong === 'function') {
          this.module._player_set_subsong(data.subsong);
          this.subsong = data.subsong;
          this.framesPlayed = 0;
        }
        break;

      case 'setChannelGain':
        if (this.module && typeof this.module._player_set_channel_gain === 'function') {
          this.module._player_set_channel_gain(data.channel, data.gain);
        }
        break;

      case 'setMuteMask':
        this.muteMask = data.mask;
        this.applyMuteMask();
        break;

      case 'getInstrumentParam': {
        if (!this.module || typeof this.module._player_get_instrument_param !== 'function') break;
        var m = this.module;
        var pLen = m.lengthBytesUTF8(data.param) + 1;
        var pPtr = m._malloc(pLen);
        m.stringToUTF8(data.param, pPtr, pLen);
        var val = m._player_get_instrument_param(data.inst, pPtr);
        m._free(pPtr);
        this.port.postMessage({ type: 'instrumentParamValue', inst: data.inst, param: data.param, value: val });
        break;
      }
      case 'setInstrumentParam': {
        if (!this.module || typeof this.module._player_set_instrument_param !== 'function') break;
        var m = this.module;
        var pLen = m.lengthBytesUTF8(data.param) + 1;
        var pPtr = m._malloc(pLen);
        m.stringToUTF8(data.param, pPtr, pLen);
        m._player_set_instrument_param(data.instrument ?? data.inst, pPtr, data.value);
        m._free(pPtr);
        break;
      }
      case 'getInstrumentCount': {
        if (!this.module || typeof this.module._player_get_instrument_count !== 'function') break;
        var count = this.module._player_get_instrument_count();
        this.port.postMessage({ type: 'instrumentCount', count: count });
        break;
      }
      case 'dispose':
        this.cleanup();
        break;
    }
  }

  async initModule(sampleRate, wasmBinary, jsCode) {
    this.initializing = true;
    try {
      this.cleanup();

      if (jsCode && !globalThis.ArtOfNoise) {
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

        const wrappedCode = jsCode + '\nreturn createArtOfNoise;';
        const factory = new Function(wrappedCode);
        const result = factory();

        if (typeof result === 'function') {
          globalThis.ArtOfNoise = result;
        } else {
          this.port.postMessage({ type: 'error', message: 'Failed to load JS module' });
          return;
        }
      }

      if (typeof globalThis.ArtOfNoise !== 'function') {
        this.port.postMessage({ type: 'error', message: 'ArtOfNoise factory not available' });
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
        this.module = await globalThis.ArtOfNoise(config);
      } finally {
        WebAssembly.instantiate = origInstantiate;
      }

      if (!this.module.wasmMemory && capturedMemory) {
        this.module.wasmMemory = capturedMemory;
      }

      // Allocate interleaved stereo buffer: frames * 2 channels * 4 bytes per float
      const malloc = this.module._malloc || this.module.malloc;
      if (malloc) {
        this.interleavedPtr = malloc(this.bufferSize * 2 * 4);
        if (!this.interleavedPtr) {
          this.port.postMessage({ type: 'error', message: 'malloc failed for output buffer' });
          return;
        }
      }

      // Set output sample rate
      if (typeof this.module._player_set_sample_rate === 'function') {
        this.module._player_set_sample_rate(sampleRate);
      }

      // Initialize the player
      if (typeof this.module._player_init === 'function') {
        this.module._player_init();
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
    for (let ch = 0; ch < 8; ch++) {
      this.module._player_set_channel_gain(ch, (this.muteMask >>> ch) & 1 ? 1 : 0);
    }
  }


  /** Opens the edited song of a swap message with the listener's mix; SongSwap runs it silently up to the playing position. */
  openEdited(data) {
    if (typeof this.module._player_load !== 'function' || !data.moduleData) return false;
    const bytes = new Uint8Array(data.moduleData);
    const malloc = this.module._malloc || this.module.malloc;
    const free = this.module._free || this.module.free;
    const ptr = malloc(bytes.length);
    if (!ptr) { this.port.postMessage({ type: 'error', message: 'malloc failed for module data' }); return false; }
    (this.module.HEAPU8 || new Uint8Array(this.module.wasmMemory.buffer)).set(bytes, ptr);
    const ok = this.module._player_load(ptr, bytes.length);
    free(ptr);
    if (!ok) { this.port.postMessage({ type: 'error', message: 'player_load returned 0' }); return false; }
    if (this.subsong > 0 && typeof this.module._player_set_subsong === 'function') this.module._player_set_subsong(this.subsong);
    this.applyMuteMask();
    this.updateBufferViews();
    return true;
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
    if (!this.initialized || !this.module) return true;
    this.songSwap.step();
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
        if (rendered > 0) this.framesPlayed += numSamples;
        if (rendered > 0) {
          for (let i = 0; i < rendered; i++) {
            outputL[i] = this.interleavedBuf[i * 2];
            outputR[i] = this.interleavedBuf[i * 2 + 1];
          }
          this.postPosition();
        }
      }
    }

    // Post per-channel levels every 8 process() calls (~21ms at 48kHz)
    // _player_get_channel_levels returns a pointer to float[16] (8ch × L+R)
    if (++this.processCount >= 8 && typeof this.module._player_get_channel_levels === 'function') {
      this.processCount = 0;
      const levelsPtr = this.module._player_get_channel_levels();
      if (levelsPtr) {
        const heapF32 = this.module.HEAPF32 || (this.module.wasmMemory && new Float32Array(this.module.wasmMemory.buffer));
        if (heapF32) {
          const off = levelsPtr >> 2;
          // Send up to 8 channels × 2 (L+R) = 16 floats
          const levels = [];
          for (let i = 0; i < 16; i++) levels.push(heapF32[off + i]);
          // Cumulative note starts per channel (the replayer's own trigger point)
          let noteStarts = null;
          if (typeof this.module._player_get_note_start_counts === 'function') {
            if (!this._noteStartsPtr) this._noteStartsPtr = this.module._malloc(8 * 4);
            this.module._player_get_note_start_counts(this._noteStartsPtr, 8);
            noteStarts = [];
            for (let i = 0; i < 8; i++) noteStarts.push(this.module.getValue(this._noteStartsPtr + i * 4, 'i32') >>> 0);
          }
          this.port.postMessage({ type: 'chLevels', levels, noteStarts, audioTime: currentTime });
        }
      }
    }

    return true;
  }
}

registerProcessor('artofnoise-processor', ArtOfNoiseProcessor);
