/**
 * Cinter4.worklet.js - AudioWorklet processor for Cinter4 WASM synth
 *
 * The WASM player_render() writes interleaved stereo (LRLRLR...) into a
 * single float buffer. We deinterleave into the WebAudio output channels.
 */

class Cinter4Processor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.interleavedPtr = 0;
    this.interleavedBuf = null;
    this.initialized = false;
    this.bufferSize = 128;
    this.lastHeapBuffer = null;
    this.initializing = false;
    // Stereo separation 0..1 (1 = full Amiga hard L/R, 0 = mono). DEViLBOX narrows
    // the hard Amiga LRRL panning; default 25% matches useSettingsStore.
    this.stereoSep = 0.25;

    // Per-channel dub sends (worklets/channel-outputs.js), read from the Paula
    // scope ring into these each render; isolated channels leave the C mix (player_set_isolate_mask).
    this._outs = globalThis.DevilboxChannelOutputs ? new globalThis.DevilboxChannelOutputs() : null;
    this._voices = [0, 1, 2, 3].map(() => new Float32Array(128));

    this.port.onmessage = (event) => {
      this.handleMessage(event.data);
    };
  }

  async handleMessage(data) {
    if (this._outs && this._outs.handleMessage(data)) return;
    if (data.type !== 'init' && !this.module && this.initializing) {
      return;
    }

    switch (data.type) {
      case 'init':
        await this.initModule(data.sampleRate, data.wasmBinary, data.jsCode);
        break;

      case 'loadRaw':
        // Raw (non-Cinter) sample PCM for songs with raw instruments. MUST be
        // loaded BEFORE loadModule — CinterMakeInstruments reads it at synth time.
        if (this.module && typeof this.module._player_load_raw === 'function') {
          try {
            const raw = new Uint8Array(data.rawData);
            const malloc = this.module._malloc || this.module.malloc;
            const free = this.module._free || this.module.free;
            if (malloc && raw.length > 0) {
              const ptr = malloc(raw.length);
              const heapU8 = this.module.HEAPU8 || (this.module.wasmMemory && new Uint8Array(this.module.wasmMemory.buffer));
              if (ptr && heapU8) {
                heapU8.set(raw, ptr);
                this.module._player_load_raw(ptr, raw.length, data.offset || 0);
              }
              if (free && ptr) free(ptr);
            }
            this.port.postMessage({ type: 'rawLoaded' });
          } catch (error) {
            this.port.postMessage({ type: 'error', message: error.message });
          }
        }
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
            this.module._player_load(wasmPtr, uint8Data.length);
            const free = this.module._free || this.module.free;
            if (free) free(wasmPtr);

            this.playing = true; // gate process() — start rendering this module
            this.port.postMessage({ type: 'moduleLoaded' });
          } catch (error) {
            this.port.postMessage({ type: 'error', message: error.message });
          }
        }
        break;

      case 'stop':
        // Gate process() FIRST so rendering halts immediately — otherwise the worklet
        // keeps calling _player_render after stop, and a re-play stacks a 2nd playback
        // on top of this one (the replay-doubling bug).
        this.playing = false;
        if (this.module && typeof this.module._player_stop === 'function') {
          this.module._player_stop();
          this.port.postMessage({ type: 'stopped' });
        }
        break;

      case 'seek':
        // Jump to a 50 Hz tick (Play Pattern / mid-song start). The player is linear,
        // so this replays the sequencer to the target tick, then resumes rendering.
        if (this.module && typeof this.module._player_seek === 'function') {
          this.module._player_seek((data.tick | 0) < 0 ? 0 : (data.tick | 0));
          this.playing = true;
          this.port.postMessage({ type: 'sought' });
        }
        break;

      case 'setChannelGain':
        // Per-channel mute/solo (isolation UI): gain 0 = mute, 1 = play.
        if (this.module && typeof this.module._player_set_channel_gain === 'function') {
          this.module._player_set_channel_gain(data.channel | 0, +data.gain);
        }
        break;

      case 'setStereoSeparation':
        // 0-100 (%) from the DEViLBOX setting → 0..1 narrowing factor.
        this.stereoSep = Math.max(0, Math.min(1, (+data.value) / 100));
        break;

      case 'dispose':
        this.cleanup();
        break;
    }
  }

  async initModule(sampleRate, wasmBinary, jsCode) {
    this.initializing = true;
    try {
      this.cleanup();

      if (jsCode && !globalThis.Cinter4) {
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

        const wrappedCode = jsCode + '\nreturn createCinter4;';
        const factory = new Function(wrappedCode);
        const result = factory();

        if (typeof result === 'function') {
          globalThis.Cinter4 = result;
        } else {
          this.port.postMessage({ type: 'error', message: 'Failed to load JS module' });
          return;
        }
      }

      if (typeof globalThis.Cinter4 !== 'function') {
        this.port.postMessage({ type: 'error', message: 'Cinter4 factory not available' });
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
        this.module = await globalThis.Cinter4(config);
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

      if (typeof this.module._player_set_sample_rate === 'function') {
        this.module._player_set_sample_rate(sampleRate);
      } else if (typeof this.module._player_init === 'function') {
        this.module._player_init(sampleRate);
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

  process(inputs, outputs, parameters) {
    if (!this.initialized || !this.module || !this.playing) return true;
    const output = outputs[0];
    if (!output || output.length < 2) return true;
    const outputL = output[0];
    const outputR = output[1];
    if (!outputL || !outputR) return true;

    const numSamples = Math.min(outputL.length, this.bufferSize);

    if (typeof this.module._player_render === 'function') {
      this.updateBufferViews();
      if (this.interleavedBuf) {
        // Channels in an isolation slot leave the C mix; the scope ring (the slot's source) keeps them.
        if (this._outs && this.module._player_set_isolate_mask) this.module._player_set_isolate_mask(this._outs.isolatedMask >>> 0);
        const rendered = this.module._player_render(this.interleavedPtr, numSamples);
        if (rendered > 0) {
          // Narrow the hard Amiga L/R panning toward mono per the DEViLBOX stereo
          // separation setting (mid/side): sep 1 = full Amiga, 0 = mono.
          const sep = this.stereoSep;
          for (let i = 0; i < rendered; i++) {
            const L = this.interleavedBuf[i * 2];
            const R = this.interleavedBuf[i * 2 + 1];
            const mid = (L + R) * 0.5;
            const side = (L - R) * 0.5 * sep;
            outputL[i] = mid + side;
            outputR[i] = mid - side;
          }
        }
        // Every sample of the 4 Paula channels, for the oscilloscopes and the
        // per-channel role classifiers (worklets/channel-stream.js). The C
        // side keeps the newest SCOPE_LEN samples in a ring; read this
        // render's worth from it each render.
        const fresh = rendered > 0 ? rendered : numSamples;
        const H16 = this.module.HEAP16;
        if (globalThis.DevilboxChannelStream && H16 && typeof this.module._paula_scope_ptr === 'function') {
          this._stream ||= new globalThis.DevilboxChannelStream(this.port, sampleRate);
          const len = this.module._paula_scope_len();
          const pos = this.module._paula_scope_pos();
          const n = Math.min(fresh, len);
          if (n < fresh) this._stream.discontinue();
          const bases = [0, 1, 2, 3].map((ch) => this.module._paula_scope_ptr(ch) >> 1);
          // pos is the next write index: the newest n samples end just before it.
          this._stream.write(4, n, (ch, i) => H16[bases[ch] + ((pos - n + i + len) & (len - 1))] / 32768);
        }
        // Each channel's dub send: the ring holds the channel × 32767 and the
        // mix adds it × 0.5 on its side (paula_soft.c paula_render).
        if (this._outs && H16 && typeof this.module._paula_scope_ptr === 'function') {
          const len = this.module._paula_scope_len();
          const pos = this.module._paula_scope_pos();
          const n = Math.min(fresh, len, 128);
          for (let ch = 0; ch < 4; ch++) {
            const base = this.module._paula_scope_ptr(ch) >> 1;
            const v = this._voices[ch];
            for (let i = 0; i < n; i++) v[i] = H16[base + ((pos - n + i + len) & (len - 1))];
          }
          this._outs.write(outputs, this._voices, n, (ch) => (ch === 1 || ch === 2 ? 1 : 0), 0.5 / 32767);
        }
        this.scopeAccum = (this.scopeAccum || 0) + fresh;
        if (this.scopeAccum >= 768) {
          this.scopeAccum = 0;
          // Report the WASM's real 50 Hz tick so the pattern scroll follows the
          // audio (not the tracker scheduler), about 60 times a second.
          if (typeof this.module._player_get_tick === 'function') {
            this.port.postMessage({ type: 'position', tick: this.module._player_get_tick() });
          }
        }
      }
    }

    return true;
  }
}

registerProcessor('cinter4-processor', Cinter4Processor);
