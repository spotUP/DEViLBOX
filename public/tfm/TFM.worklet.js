/**
 * TFM.worklet.js - AudioWorklet processor for TFM Music Maker (.tfe)
 *
 * tfm-wasm/: ZXTune's TFM Music Maker player driving two ymfm YM2203.
 * tfm_wasm_render() writes interleaved stereo float (LRLRLR...) into a
 * buffer; the worklet deinterleaves into the WebAudio output channels.
 */

import { SongSwap } from '../shared/songSwap.js';

class TFMProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.interleavedPtr = 0;
    this.interleavedBuf = null;
    this.chPtr = 0;          // 6 planar channel buffers of bufferSize floats
    this.chBufs = [];
    this.initialized = false;
    this.bufferSize = 128;
    this.lastHeapBuffer = null;
    this.initializing = false;
    this.playing = false;
    this.framesPlayed = 0; // frames rendered since the song started: where an edited song has to come in
    this.muteMask = null; // the listener's mix, for the edited song of a swap
    this.songSwap = new SongSwap(this, {
      own: () => ({ module: null, interleavedPtr: 0, interleavedBuf: null, lastHeapBuffer: null, chPtr: 0, chBufs: [] }),
      instance: true, // the player is one global instance
      open: (p, data) => p.openSong(data.moduleData),
      render: (p, n) => p.renderSong(n),
      replay: ['stop', 'setMuteMask'],
    });

    this.port.onmessage = (event) => {
      this.handleMessage(event.data);
    };
  }

  /** Opens a song in this instance's player, from its start. Posts why when it does not open. The mixer's mask outlives it. */
  openSong(moduleData) {
    if (typeof this.module._tfm_wasm_stop === 'function') this.module._tfm_wasm_stop();
    this.module._tfm_wasm_init(Math.round(sampleRate));
    if (this.muteMask !== null) this.module._tfm_wasm_set_mute_mask(this.muteMask);
    const bytes = new Uint8Array(moduleData);
    const malloc = this.module._malloc || this.module.malloc;
    const free = this.module._free || this.module.free;
    const wasmPtr = malloc ? malloc(bytes.length) : 0;
    if (!wasmPtr) {
      this.port.postMessage({ type: 'error', message: 'malloc failed for module data' });
      return false;
    }
    const heapU8 = this.module.HEAPU8 || (this.module.wasmMemory && new Uint8Array(this.module.wasmMemory.buffer));
    if (!heapU8) {
      if (free) free(wasmPtr);
      this.port.postMessage({ type: 'error', message: 'HEAPU8 not available' });
      return false;
    }
    heapU8.set(bytes, wasmPtr);
    const result = this.module._tfm_wasm_load(wasmPtr, bytes.length);
    if (free) free(wasmPtr);
    if (result !== 0) {
      this.port.postMessage({ type: 'error', message: 'tfm_wasm_load failed with code ' + result + (result === -2 ? ' (not a TFM Music Maker file)' : '') });
      return false;
    }
    this._lastSongPos = -1; this._lastRow = -1;
    return true;
  }

  /** Renders n frames into the wasm buffers: the mix, and the six channels when they have buffers. */
  renderSong(n) {
    return this.rendersChannels()
      ? this.module._tfm_wasm_render_channels(this.interleavedPtr, this.chPtr, n, this.bufferSize)
      : this.module._tfm_wasm_render(this.interleavedPtr, n);
  }

  rendersChannels() {
    return this.chBufs.length === 6 && typeof this.module._tfm_wasm_render_channels === 'function';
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

      case 'loadModule':
        this.playing = false;
        if (this.module && typeof this.module._tfm_wasm_init === 'function') {
          try {
            if (!this.openSong(data.moduleData)) return;
            this.framesPlayed = 0;
            this.playing = true;
            this.port.postMessage({ type: 'moduleLoaded' });
          } catch (error) {
            this.port.postMessage({ type: 'error', message: error.message });
          }
        } else {
          // Answer every load: the engine waits for moduleLoaded or error before it reports loaded.
          this.port.postMessage({ type: 'error', message: 'TFM player not initialised' });
        }
        break;

      case 'swapModule': // a stopped song takes no swap: the next play loads the edited song
        if (this.playing) this.songSwap.swap(data);
        break;

      case 'setMuteMask':
        // Bit N set = TFM channel N (0-5) audible; DEViLBOX solo/mute.
        if (this.module && typeof this.module._tfm_wasm_set_mute_mask === 'function') {
          this.muteMask = data.mask >>> 0;
          this.module._tfm_wasm_set_mute_mask(this.muteMask);
        }
        break;

      case 'stop':
        if (this.module && typeof this.module._tfm_wasm_stop === 'function') {
          this.module._tfm_wasm_stop();
          this.playing = false;
          this.framesPlayed = 0;
          this.port.postMessage({ type: 'stopped' });
        }
        break;

      case 'dispose':
        this.cleanup();
        break;
    }
  }

  async initModule(sr, wasmBinary, jsCode) {
    this.initializing = true;
    try {
      this.cleanup();

      if (jsCode && !globalThis.TFMFactory) {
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

        const wrappedCode = jsCode + '\nreturn createTFM;';
        const factory = new Function(wrappedCode);
        const result = factory();

        if (typeof result === 'function') {
          globalThis.TFMFactory = result;
        } else {
          this.port.postMessage({ type: 'error', message: 'Failed to load JS module' });
          return;
        }
      }

      if (typeof globalThis.TFMFactory !== 'function') {
        this.port.postMessage({ type: 'error', message: 'TFM factory not available' });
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
        this.module = await globalThis.TFMFactory(config);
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
        this.chPtr = malloc(this.bufferSize * 6 * 4);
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
      this.chBufs = this.chPtr
        ? Array.from({ length: 6 }, (_, c) => new Float32Array(heapF32.buffer, this.chPtr + c * this.bufferSize * 4, this.bufferSize))
        : [];
    }
  }

  cleanup() {
    if (this.module && typeof this.module._tfm_wasm_stop === 'function') {
      try { this.module._tfm_wasm_stop(); } catch(e) { /* ignore */ }
    }
    const free = this.module?._free || this.module?.free;
    if (free && this.interleavedPtr) { free(this.interleavedPtr); this.interleavedPtr = 0; }
    if (free && this.chPtr) { free(this.chPtr); this.chPtr = 0; }
    this.chBufs = [];
    this.interleavedBuf = null;
    this.module = null;
    this.initialized = false;
    this.lastHeapBuffer = null;
  }

  postPlayhead() {
    const m = this.module;
    if (typeof m._tfm_wasm_get_position !== 'function') return;
    const songPos = m._tfm_wasm_get_position();
    const row = m._tfm_wasm_get_line();
    if (songPos < 0 || row < 0) return;
    if (songPos === this._lastSongPos && row === this._lastRow) return;
    this._lastSongPos = songPos; this._lastRow = row;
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

    if (typeof this.module._tfm_wasm_render === 'function') {
      this.updateBufferViews();
      if (this.interleavedBuf) {
        const withChannels = this.rendersChannels();
        const rendered = this.renderSong(numSamples);
        if (rendered > 0) {
          if (this.playing) this.framesPlayed += rendered;
          // Every sample of each of the six FM channels, for the oscilloscopes
          // and the per-channel role classifiers (worklets/channel-stream.js).
          if (withChannels && globalThis.DevilboxChannelStream) {
            this._stream ||= new globalThis.DevilboxChannelStream(this.port, sampleRate);
            this._stream.writeFloat32(this.chBufs.map((b) => b.subarray(0, rendered)), rendered);
          }
          // Deinterleave LRLRLR... into separate L and R channels
          for (let i = 0; i < rendered; i++) {
            outputL[i] = this.interleavedBuf[i * 2];
            outputR[i] = this.interleavedBuf[i * 2 + 1];
          }
        }
      }
    }

    // Playhead: the order position and line the player is on, posted when they
    // change (the engine's onPositionUpdate; the grid is songPositions x rows).
    this.postPlayhead();
    return true;
  }
}

registerProcessor('tfm-processor', TFMProcessor);
