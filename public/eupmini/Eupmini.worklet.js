/**
 * Eupmini.worklet.js - AudioWorklet processor for EUP WASM player
 *
 * Supports FM Towns music (.eup) files.
 * The WASM eupmini_render() writes interleaved stereo (LRLRLR...) into a
 * single float buffer. We deinterleave into the WebAudio output channels.
 */

import { SongSwap } from '../shared/songSwap.js';

class EupminiProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.interleavedPtr = 0;
    this.interleavedBuf = null;
    this.initialized = false;
    this.bufferSize = 128;
    this.lastHeapBuffer = null;
    this.initializing = false;
    this.lastPosition = -1;
    this.playing = false;
    this.framesPlayed = 0; // frames rendered since the song started: a swapped-in song catches up to here
    this.mix = new Map();  // the listener's mutes and FM edits, newest last: an edited song opens with them

    this.songSwap = new SongSwap(this, {
      own: () => ({ module: null, interleavedPtr: 0, interleavedBuf: null, lastHeapBuffer: null, initialized: false, initializing: false }),
      instance: true, // the player is one global instance
      open: (p, data) => {
        if (!p.openSong(data)) return false;
        for (const m of p.mix.values()) p.applyMix(m);
        p.lastPosition = -1;
        return true;
      },
      render: (p, n) => p.module._eupmini_render(p.interleavedPtr, n),
      replay: ['stop', 'setChannelMute', 'setMuteMask', 'setFmSlotParam', 'setFmChParam'],
    });

    this.port.onmessage = (event) => {
      this.handleMessage(event.data);
    };
  }

  /** Opens a song with the banks its header names in this processor's player; false (and an error message) when it does not open. */
  openSong(data) {
    const fail = (message) => { this.port.postMessage({ type: 'error', message }); return false; };
    const m = this.module;
    const malloc = m._malloc || m.malloc;
    if (!malloc) return fail('malloc not available');
    const free = m._free || m.free;
    const put = (bytes) => {
      if (!bytes.length) return 0;
      const ptr = malloc(bytes.length);
      if (ptr) (m.HEAPU8 || new Uint8Array(m.wasmMemory.buffer)).set(bytes, ptr);
      return ptr;
    };
    const song = new Uint8Array(data.moduleData);
    const songPtr = put(song);
    if (!songPtr) return fail('malloc failed for module data');
    // The FMB / PMB banks the header names; the player copies them.
    const banks = [data.fmBank, data.pcmBank].map((bank) => {
      const bytes = new Uint8Array(bank || 0);
      const ptr = put(bytes);
      return [ptr, ptr ? bytes.length : 0];
    });
    const result = m._eupmini_init(songPtr, song.length, banks[0][0], banks[0][1], banks[1][0], banks[1][1]);
    if (free) for (const ptr of [songPtr, banks[0][0], banks[1][0]]) if (ptr) free(ptr);
    return result === 0 || fail('eupmini_init failed: ' + result);
  }

  /** Keeps a mix message for the songs that are swapped in later, and applies it. */
  setMix(data) {
    if (data.type === 'setMuteMask') for (const [key, m] of this.mix) if (m.type === 'setChannelMute') this.mix.delete(key);
    const key = [data.type, data.channel ?? data.inst, data.op, data.paramId].join();
    this.mix.delete(key);
    this.mix.set(key, data);
    if (this.module) this.applyMix(data);
  }

  applyMix(data) {
    const m = this.module;
    switch (data.type) {
      case 'setChannelMute': m._eupmini_set_channel_mute?.(data.channel, data.muted); break;
      case 'setMuteMask':
        // EUP has up to 32 tracks. Mute mask bit N = track N audible.
        for (let ch = 0; ch < 32; ch++) m._eupmini_set_channel_mute?.(ch, ((data.mask || 0) & (1 << ch)) === 0 ? 1 : 0);
        break;
      case 'setFmSlotParam': m._eupmini_set_fm_slot_param?.(data.inst, data.op, data.paramId, data.value); break;
      case 'setFmChParam': m._eupmini_set_fm_ch_param?.(data.inst, data.paramId, data.value); break;
    }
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
        if (this.module && typeof this.module._eupmini_init === 'function') {
          try {
            this.playing = false;
            if (!this.openSong(data)) return;
            this.playing = true; // the player sounds from the load on
            this.framesPlayed = 0;
            // The bank of the new song replaces the edited FM instruments; the mutes stay with the listener.
            for (const [key, m] of this.mix) if (m.type.startsWith('setFm')) this.mix.delete(key);
            this.lastPosition = -1;
            this.port.postMessage({ type: 'moduleLoaded' });
          } catch (error) {
            this.port.postMessage({ type: 'error', message: error.message });
          }
        }
        break;

      case 'swapModule':
        // A stopped song takes no swap: opening a song starts it, and the next play loads the edited module.
        if (this.module && this.playing) this.songSwap.swap(data);
        break;

      case 'stop':
        this.playing = false;
        this.framesPlayed = 0;
        if (this.module && typeof this.module._eupmini_stop === 'function') {
          this.module._eupmini_stop();
          this.port.postMessage({ type: 'stopped' });
        }
        break;

      case 'setChannelMute':
      case 'setMuteMask':
      case 'setFmSlotParam':
      case 'setFmChParam':
        this.setMix(data);
        break;

      case 'getFmInstrument': {
        if (!this.module || typeof this.module._eupmini_get_fm_instrument !== 'function') break;
        const m = this.module;
        const inst = data.inst;
        const malloc = m._malloc || m.malloc;
        const free = m._free || m.free;
        if (!malloc || !free) break;
        const ptr = malloc(40 * 4);
        m._eupmini_get_fm_instrument(inst, ptr);
        const heap32 = new Int32Array(m.wasmMemory.buffer);
        const base = ptr >> 2;
        const result = {
          inst,
          alg: heap32[base], fb: heap32[base + 1],
          panL: heap32[base + 2], panR: heap32[base + 3],
          slots: [],
        };
        for (let s = 0; s < 4; s++) {
          const sb = base + 4 + s * 9;
          result.slots.push({
            tl: heap32[sb], ar: heap32[sb + 1], dr: heap32[sb + 2],
            sr: heap32[sb + 3], rr: heap32[sb + 4], sl: heap32[sb + 5],
            mul: heap32[sb + 6], det: heap32[sb + 7], ks: heap32[sb + 8],
          });
        }
        free(ptr);
        this.port.postMessage({ type: 'fmInstrumentData', data: result });
        break;
      }

      case 'getNumFmInstruments': {
        if (!this.module || typeof this.module._eupmini_get_num_fm_instruments !== 'function') break;
        const count = this.module._eupmini_get_num_fm_instruments();
        this.port.postMessage({ type: 'numFmInstruments', count });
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

      if (jsCode && !globalThis.Eupmini) {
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

        const wrappedCode = jsCode + '\nreturn createEupmini;';
        const factory = new Function(wrappedCode);
        const result = factory();

        if (typeof result === 'function') {
          globalThis.Eupmini = result;
        } else {
          this.port.postMessage({ type: 'error', message: 'Failed to load JS module' });
          return;
        }
      }

      if (typeof globalThis.Eupmini !== 'function') {
        this.port.postMessage({ type: 'error', message: 'Eupmini factory not available' });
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
        this.module = await globalThis.Eupmini(config);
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
      }

      // The player renders at the context's rate, so the song keeps its pitch and tempo.
      this.module._eupmini_set_sample_rate(sampleRate);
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
    if (this.module && typeof this.module._eupmini_stop === 'function') {
      try { this.module._eupmini_stop(); } catch (e) {}
    }
    const free = this.module?._free || this.module?.free;
    if (free && this.interleavedPtr) { free(this.interleavedPtr); this.interleavedPtr = 0; }
    this.interleavedBuf = null;
    this.module = null;
    this.initialized = false;
    this.lastHeapBuffer = null;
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

    if (typeof this.module._eupmini_render === 'function') {
      this.updateBufferViews();
      if (this.interleavedBuf) {
        const rendered = this.module._eupmini_render(this.interleavedPtr, numSamples);
        const position = rendered > 0 ? this.module._eupmini_get_position() : -1;
        if (position >= 0 && position !== this.lastPosition) {
          this.lastPosition = position;
          this.port.postMessage({ type: 'position', songPos: position >> 16, row: position & 0xffff });
        }
        if (rendered > 0) {
          if (this.playing) this.framesPlayed += rendered;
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

registerProcessor('eupmini-processor', EupminiProcessor);
