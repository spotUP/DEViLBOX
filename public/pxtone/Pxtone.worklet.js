/**
 * Pxtone.worklet.js - AudioWorklet processor for PxTone WASM player
 *
 * Supports PxTone Collage (.ptcop) and PxTone Tune (.pttune).
 * The WASM pxtone_render() writes interleaved stereo (LRLRLR...) into a
 * single float buffer. We deinterleave into the WebAudio output channels.
 */

class PxtoneProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.interleavedPtr = 0;
    this.interleavedBuf = null;
    this.initialized = false;
    this.bufferSize = 128;
    this.lastHeapBuffer = null;
    this.initializing = false;

    this.port.onmessage = (event) => {
      this.handleMessage(event.data);
    };
  }

  async handleMessage(data) {
    if (data.type !== 'init' && !this.module && this.initializing) {
      return;
    }

    switch (data.type) {
      case 'init':
        await this.initModule(data.sampleRate, data.wasmBinary, data.jsCode);
        break;

      case 'loadKeys': {
        // The song's instruments for single notes (noteOn / noteOff); the song itself does not play here.
        const m = this.module;
        const bytes = new Uint8Array(data.moduleData);
        const ptr = m ? m._malloc(bytes.length) : 0;
        if (!ptr) {
          this.port.postMessage({ type: 'error', message: 'Pxtone player not initialised' });
          break;
        }
        m.HEAPU8.set(bytes, ptr);
        const rc = m._pxtone_init_keys(ptr, bytes.length);
        m._free(ptr);
        this.numUnits = 0; // no scopes and no position from the keyboard voice
        if (rc !== 0) this.port.postMessage({ type: 'error', message: 'pxtone_init_keys failed: ' + rc });
        break;
      }

      case 'noteOn':
        this.module?._pxtone_note_on(data.instrument, data.note, data.velocity);
        break;

      case 'noteOff':
        this.module?._pxtone_note_off();
        break;

      case 'loadModule':
        if (this.module && typeof this.module._pxtone_init === 'function') {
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
            const result = this.module._pxtone_init(wasmPtr, uint8Data.length);
            const free = this.module._free || this.module.free;
            if (free) free(wasmPtr);

            if (result !== 0) {
              this.port.postMessage({ type: 'error', message: 'pxtone_init failed: ' + result });
              return;
            }

            const m = this.module;
            const numUnits = typeof m._pxtone_get_num_units === 'function' ? m._pxtone_get_num_units() : 0;
            const unitNames = [];
            if (typeof m._pxtone_get_unit_name === 'function') {
              for (let u = 0; u < numUnits; u++) {
                let ptr = m._pxtone_get_unit_name(u);
                let str = '';
                for (let c = m.HEAPU8[ptr]; c; c = m.HEAPU8[++ptr]) str += String.fromCharCode(c);
                unitNames.push(str);
              }
            }
            this.numUnits = numUnits;
            this._stream = null;
            this._posBlocks = 0;
            this.port.postMessage({ type: 'moduleLoaded', numUnits, unitNames });
          } catch (error) {
            this.port.postMessage({ type: 'error', message: error.message });
          }
        } else {
          // Answer every load: the engine waits for moduleLoaded or error before it reports loaded.
          this.port.postMessage({ type: 'error', message: 'Pxtone player not initialised' });
        }
        break;

      case 'stop':
        if (this.module && typeof this.module._pxtone_stop === 'function') {
          this.module._pxtone_stop();
          this._stream = null;
          this.port.postMessage({ type: 'stopped' });
        }
        break;

      case 'setMuteMask': {
        if (this.module && typeof this.module._pxtone_set_channel_gain === 'function') {
          const mask = data.mask || 0;
          const numUnits = typeof this.module._pxtone_get_num_units === 'function'
            ? this.module._pxtone_get_num_units() : 64;
          for (let ch = 0; ch < numUnits; ch++) {
            const muted = (mask & (1 << ch)) === 0;
            this.module._pxtone_set_channel_gain(ch, muted ? 0.0 : 1.0);
          }
        }
        break;
      }

      case 'setChannelGain':
        if (this.module && typeof this.module._pxtone_set_channel_gain === 'function') {
          this.module._pxtone_set_channel_gain(data.channel, data.gain);
        }
        break;

      case 'getEvents': {
        // Reply: flat Int32Array of (clock, unit, kind, value) in clock order, plus the beat clock.
        const m = this.module;
        if (!m || typeof m._pxtone_get_event_count !== 'function') {
          this.port.postMessage({ type: 'error', message: 'Pxtone player not initialised' });
          break;
        }
        const n = m._pxtone_get_event_count();
        const out = m._malloc(16);
        const flat = new Int32Array(n * 4);
        for (let i = 0; i < n; i++) {
          m._pxtone_get_event(i, out);
          flat.set(new Int32Array(m.HEAPU8.buffer, out, 4), i * 4);
        }
        m._free(out);
        this.port.postMessage({
          type: 'events', events: flat,
          beatClock: m._pxtone_get_beat_clock(), beatTempo: m._pxtone_get_beat_tempo(), beatNum: m._pxtone_get_beat_num(),
        }, [flat.buffer]);
        break;
      }

      case 'setEvents': {
        const m = this.module;
        if (!m || typeof m._pxtone_set_events !== 'function') {
          this.port.postMessage({ type: 'error', message: 'Pxtone player not initialised' });
          break;
        }
        const flat = new Int32Array(data.events);
        const ptr = m._malloc(Math.max(16, flat.byteLength));
        new Int32Array(m.HEAPU8.buffer, ptr, flat.length).set(flat);
        const added = m._pxtone_set_events(ptr, flat.length / 4);
        m._free(ptr);
        this.port.postMessage({ type: 'eventsSet', added });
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

      if (jsCode && !globalThis.Pxtone) {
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

        const wrappedCode = jsCode + '\nreturn createPxtone;';
        const factory = new Function(wrappedCode);
        const result = factory();

        if (typeof result === 'function') {
          globalThis.Pxtone = result;
        } else {
          this.port.postMessage({ type: 'error', message: 'Failed to load JS module' });
          return;
        }
      }

      if (typeof globalThis.Pxtone !== 'function') {
        this.port.postMessage({ type: 'error', message: 'Pxtone factory not available' });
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
        this.module = await globalThis.Pxtone(config);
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

      this.module._pxtone_set_sample_rate?.(sampleRate); // before the load: the core renders at this rate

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

  // Per-unit scope taps (also the VU feed) through the shared channel stream, plus the song clock at ~15 Hz.
  postScopes(rendered) {
    const m = this.module;
    if (!this.numUnits || typeof m._pxtone_get_scope !== 'function' || !globalThis.DevilboxChannelStream) return;
    this._stream ||= new globalThis.DevilboxChannelStream(this.port, sampleRate);
    const buf = (m.HEAPF32 || new Float32Array(m.wasmMemory.buffer)).buffer;
    const views = [];
    for (let u = 0; u < this.numUnits; u++) views.push(new Float32Array(buf, m._pxtone_get_scope(u), rendered));
    this._stream.writeFloat32(views, rendered);
    if (++this._posBlocks >= 25) {
      this._posBlocks = 0;
      this.port.postMessage({ type: 'position', clock: m._pxtone_get_now_clock(), beatClock: m._pxtone_get_beat_clock() });
    }
  }

  cleanup() {
    if (this.module && typeof this.module._pxtone_stop === 'function') {
      try { this.module._pxtone_stop(); } catch (e) {}
    }
    const free = this.module?._free || this.module?.free;
    if (free && this.interleavedPtr) { free(this.interleavedPtr); this.interleavedPtr = 0; }
    this.interleavedBuf = null;
    this.module = null;
    this.initialized = false;
    this.lastHeapBuffer = null;
  }

  process(inputs, outputs, parameters) {
    if (!this.initialized || !this.module) return true;
    const output = outputs[0];
    if (!output || output.length < 2) return true;
    const outputL = output[0];
    const outputR = output[1];
    if (!outputL || !outputR) return true;

    const numSamples = Math.min(outputL.length, this.bufferSize);

    if (typeof this.module._pxtone_render === 'function') {
      this.updateBufferViews();
      if (this.interleavedBuf) {
        const rendered = this.module._pxtone_render(this.interleavedPtr, numSamples);
        if (rendered > 0) {
          for (let i = 0; i < rendered; i++) {
            outputL[i] = this.interleavedBuf[i * 2];
            outputR[i] = this.interleavedBuf[i * 2 + 1];
          }
          this.postScopes(rendered);
        }
      }
    }
    return true;
  }
}

registerProcessor('pxtone-processor', PxtoneProcessor);
