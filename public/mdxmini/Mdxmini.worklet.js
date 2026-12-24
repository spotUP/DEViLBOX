/**
 * Mdxmini.worklet.js - AudioWorklet processor for mdxmini MDX player
 *
 * The WASM mdxmini_wasm_render() writes interleaved stereo float (LRLRLR...)
 * into a buffer. We deinterleave into the WebAudio output channels.
 */

import { SongSwap } from '../shared/songSwap.js';

class MdxminiProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.interleavedPtr = 0;
    this.interleavedBuf = null;
    this.initialized = false;
    this.bufferSize = 128;
    this.lastHeapBuffer = null;
    this.initializing = false;
    this.playing = false;
    this.framesPlayed = 0; // frames rendered since the song started: where an edited song has to come in
    this.muteMask = null; // the listener's mix, for the edited song of a swap
    this.grid = null; // { ticksPerRow, endTick, loopTick } of the pattern grid (mdxGridClock)
    this.lastPosted = -1;
    this.songSwap = new SongSwap(this, {
      own: () => ({ module: null, interleavedPtr: 0, interleavedBuf: null, lastHeapBuffer: null, grid: null }),
      instance: true, // the player is one global instance
      open: (p, data) => {
        p.grid = data.grid;
        return p.openSong(data.moduleData) && (!data.pdxData || p.openPdx(data.pdxData));
      },
      render: (p, n) => p.module._mdxmini_wasm_render(p.interleavedPtr, n),
      replay: ['stop', 'setMuteMask'],
    });

    this.port.onmessage = (event) => {
      this.handleMessage(event.data);
    };
  }

  /** Opens a song in this instance's player, from its start. Posts why when it does not open. The mixer's mask outlives it. */
  openSong(moduleData) {
    if (typeof this.module._mdxmini_wasm_stop === 'function') this.module._mdxmini_wasm_stop();
    this.module._mdxmini_wasm_init(Math.round(sampleRate));
    if (this.muteMask !== null) this.module._mdxmini_wasm_set_mute_mask(this.muteMask);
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
    const result = this.module._mdxmini_wasm_load(wasmPtr, bytes.length);
    if (free) free(wasmPtr);
    if (result !== 0) {
      this.port.postMessage({ type: 'error', message: 'mdxmini_wasm_load failed with code ' + result });
      return false;
    }
    // Set max loops to 2 for reasonable playback length
    if (typeof this.module._mdxmini_wasm_set_max_loop === 'function') this.module._mdxmini_wasm_set_max_loop(2);
    return true;
  }

  /** Gives the open song its PDX sample bank. */
  openPdx(pdxData) {
    const bytes = new Uint8Array(pdxData);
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
    const result = this.module._mdxmini_wasm_load_pdx(wasmPtr, bytes.length);
    if (free) free(wasmPtr);
    if (result !== 0) {
      this.port.postMessage({ type: 'error', message: 'mdxmini_wasm_load_pdx failed with code ' + result });
      return false;
    }
    return true;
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
        if (this.module && typeof this.module._mdxmini_wasm_init === 'function') {
          try {
            if (!this.openSong(data.moduleData)) return;
            this.framesPlayed = 0;
            this.grid = data.grid;
            this.lastPosted = -1;
            this.playing = true;
            this.port.postMessage({ type: 'moduleLoaded' });
          } catch (error) {
            this.port.postMessage({ type: 'error', message: error.message });
          }
        } else {
          // Answer every load: the engine waits for moduleLoaded or error before it reports loaded.
          this.port.postMessage({ type: 'error', message: 'Mdxmini player not initialised' });
        }
        break;

      case 'swapModule': // a stopped song takes no swap: the next play loads the edited song
        if (this.playing) this.songSwap.swap(data);
        break;

      case 'loadPdx':
        if (this.module && typeof this.module._mdxmini_wasm_load_pdx === 'function') {
          try {
            if (this.openPdx(data.pdxData)) this.port.postMessage({ type: 'pdxLoaded' });
          } catch (error) {
            this.port.postMessage({ type: 'error', message: error.message });
          }
        }
        break;

      case 'setMuteMask':
        // Bit N set = track N audible (0-7 FM, 8-15 PCM); DEViLBOX solo/mute.
        if (this.module && typeof this.module._mdxmini_wasm_set_mute_mask === 'function') {
          this.muteMask = data.mask >>> 0;
          this.module._mdxmini_wasm_set_mute_mask(this.muteMask);
        }
        break;

      case 'stop':
        if (this.module && typeof this.module._mdxmini_wasm_stop === 'function') {
          this.module._mdxmini_wasm_stop();
          this.playing = false;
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

  async initModule(sr, wasmBinary, jsCode) {
    this.initializing = true;
    try {
      this.cleanup();

      if (jsCode && !globalThis.Mdxmini) {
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

        const wrappedCode = jsCode + '\nreturn createMdxmini;';
        const factory = new Function(wrappedCode);
        const result = factory();

        if (typeof result === 'function') {
          globalThis.Mdxmini = result;
        } else {
          this.port.postMessage({ type: 'error', message: 'Failed to load JS module' });
          return;
        }
      }

      if (typeof globalThis.Mdxmini !== 'function') {
        this.port.postMessage({ type: 'error', message: 'Mdxmini factory not available' });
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
        this.module = await globalThis.Mdxmini(config);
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
    if (this.module && typeof this.module._mdxmini_wasm_stop === 'function') {
      try { this.module._mdxmini_wasm_stop(); } catch(e) { /* ignore */ }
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

  /** The player's tick on the grid. The grid is as long as the longest track; that track's loop is the grid's. */
  reportRow() {
    if (!this.grid) return;
    let tick = this.module._mdxmini_wasm_get_tick();
    const { ticksPerRow, endTick, loopTick } = this.grid;
    if (tick >= endTick) {
      if (loopTick < 0 || loopTick >= endTick) return; // the song is over
      tick = loopTick + (tick - endTick) % (endTick - loopTick);
    }
    if (tick < 0) return;
    const row = Math.floor(tick / ticksPerRow);
    this.postPosition(row >> 6, row & 63);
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

    if (typeof this.module._mdxmini_wasm_render === 'function') {
      this.updateBufferViews();
      if (this.interleavedBuf) {
        const rendered = this.module._mdxmini_wasm_render(this.interleavedPtr, numSamples);
        if (rendered > 0) {
          if (this.playing) {
            this.framesPlayed += rendered;
            this.reportRow();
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

registerProcessor('mdxmini-processor', MdxminiProcessor);
