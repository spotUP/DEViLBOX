/**
 * Aylet.worklet.js - AudioWorklet processor for aylet (ZX Spectrum .ay)
 *
 * aylet 0.5 compiled to wasm (aylet-wasm/, core in third-party/aylet-0.5).
 * aylet_wasm_render() writes interleaved stereo float (LRLRLR...) into a
 * buffer; the worklet deinterleaves into the WebAudio output channels.
 */

import { SongSwap } from '../shared/songSwap.js';

class AyletProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.interleavedPtr = 0;
    this.interleavedBuf = null;
    this.initialized = false;
    this.bufferSize = 128;
    this.lastHeapBuffer = null;
    this.initializing = false;
    this.loaded = false;        // a song is in the player (between a load and a stop)
    this.framesPlayed = 0;      // frames rendered since the song started: a swapped-in song catches up to here
    this.muteMask = null;
    this.lastPosted = -1;       // the row last told to the main thread

    this.songSwap = new SongSwap(this, {
      own: () => ({ module: null, interleavedPtr: 0, interleavedBuf: null, lastHeapBuffer: null, initialized: false }),
      instance: true, // aylet holds one song in globals
      open: (p, data) => p.openEdited(data),
      render: (p, n) => p.module._aylet_wasm_render(p.interleavedPtr, n),
      replay: ['stop', 'setMuteMask'],
    });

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

      case 'loadModule':
        if (this.module && typeof this.module._aylet_wasm_init === 'function') {
          try {
            // Stop any currently playing song
            if (typeof this.module._aylet_wasm_stop === 'function') {
              this.module._aylet_wasm_stop();
            }

            // Init engine at current sample rate
            this.module._aylet_wasm_init(Math.round(sampleRate));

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
            const track = typeof data.track === 'number' ? data.track : -1;
            const result = this.module._aylet_wasm_load(wasmPtr, uint8Data.length, track);
            const free = this.module._free || this.module.free;
            if (free) free(wasmPtr);

            this.loaded = result === 0;
            this.framesPlayed = 0;
            this.lastPosted = -1;
            if (result === 0) {
              this.port.postMessage({
                type: 'moduleLoaded',
                numTracks: this.module._aylet_wasm_get_num_tracks(),
                track: this.module._aylet_wasm_get_track(),
              });
            } else {
              this.port.postMessage({ type: 'error', message: 'aylet_wasm_load failed with code ' + result + (result === -2 ? ' (not a ZXAYEMUL file)' : '') });
            }
          } catch (error) {
            this.port.postMessage({ type: 'error', message: error.message });
          }
        }
        break;

      case 'swapModule':
        // After a stop there is no position to take over: the next play loads the edited song.
        if (this.module && this.loaded) this.songSwap.swap(data);
        break;

      case 'poke':
        // Live edit: [addr, value] pairs into the tune's Z80 memory (song data the tune's player reads).
        if (this.module && typeof this.module._aylet_wasm_poke === 'function') {
          for (const [addr, value] of data.bytes) this.module._aylet_wasm_poke(addr, value);
        }
        break;

      case 'setMuteMask':
        // Bit N set = AY channel N (A, B, C) audible; DEViLBOX solo/mute.
        if (this.module && typeof this.module._aylet_wasm_set_mute_mask === 'function') {
          this.muteMask = data.mask >>> 0;
          this.module._aylet_wasm_set_mute_mask(this.muteMask);
        }
        break;

      case 'stop':
        if (this.module && typeof this.module._aylet_wasm_stop === 'function') {
          this.module._aylet_wasm_stop();
          this.loaded = false;
          this.framesPlayed = 0;
          this.lastPosted = -1;
          this.port.postMessage({ type: 'stopped' });
        }
        break;

      case 'dispose':
        this.cleanup();
        break;
    }
  }

  /** Open the edited song of a swapModule message in this processor's own wasm (songSwap.js). */
  openEdited(data) {
    const m = this.module;
    const bytes = new Uint8Array(data.moduleData);
    const ptr = m._malloc(bytes.length);
    if (!ptr) return false;
    m._aylet_wasm_init(Math.round(sampleRate));
    (m.HEAPU8 || new Uint8Array(m.wasmMemory.buffer)).set(bytes, ptr);
    const result = m._aylet_wasm_load(ptr, bytes.length, typeof data.track === 'number' ? data.track : -1);
    m._free(ptr);
    if (result === 0 && this.muteMask !== null) m._aylet_wasm_set_mute_mask(this.muteMask);
    return result === 0;
  }

  async initModule(sr, wasmBinary, jsCode) {
    this.initializing = true;
    try {
      this.cleanup();

      if (jsCode && !globalThis.Aylet) {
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

        const wrappedCode = jsCode + '\nreturn createAylet;';
        const factory = new Function(wrappedCode);
        const result = factory();

        if (typeof result === 'function') {
          globalThis.Aylet = result;
        } else {
          this.port.postMessage({ type: 'error', message: 'Failed to load JS module' });
          return;
        }
      }

      if (typeof globalThis.Aylet !== 'function') {
        this.port.postMessage({ type: 'error', message: 'Aylet factory not available' });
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
        this.module = await globalThis.Aylet(config);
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
    if (this.module && typeof this.module._aylet_wasm_stop === 'function') {
      try { this.module._aylet_wasm_stop(); } catch(e) { /* ignore */ }
    }
    const free = this.module?._free || this.module?.free;
    if (free && this.interleavedPtr) { free(this.interleavedPtr); this.interleavedPtr = 0; }
    this.interleavedBuf = null;
    this.module = null;
    this.initialized = false;
    this.lastHeapBuffer = null;
  }

  /** Tell the main thread the replayer's own row, once per change; the pattern editor follows it. */
  postPosition(songPos, row) {
    const at = songPos * 65536 + row;
    if (at === this.lastPosted) return;
    this.lastPosted = at;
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

    if (typeof this.module._aylet_wasm_render === 'function') {
      this.updateBufferViews();
      if (this.interleavedBuf) {
        const rendered = this.module._aylet_wasm_render(this.interleavedPtr, numSamples);
        if (rendered > 0) {
          if (this.loaded) {
            this.framesPlayed += rendered;
            const at = this.module._aylet_wasm_get_position();
            if (at >= 0) this.postPosition(at >> 8, at & 255);
          }
          // Deinterleave LRLRLR... into separate L and R channels
          for (let i = 0; i < rendered; i++) {
            outputL[i] = this.interleavedBuf[i * 2];
            outputR[i] = this.interleavedBuf[i * 2 + 1];
          }
        }
      }
    }
    return true;
  }
}

registerProcessor('aylet-processor', AyletProcessor);
