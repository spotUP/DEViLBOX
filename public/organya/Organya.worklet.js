/**
 * Organya.worklet.js - AudioWorklet processor for Organya WASM player
 *
 * Supports Cave Story music (.org) files.
 * The WASM organya_render() writes interleaved stereo (LRLRLR...) into a
 * single float buffer. We deinterleave into the WebAudio output channels.
 */

class OrganyaProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.interleavedPtr = 0;
    this.interleavedBuf = null;
    this.initialized = false;
    this.bufferSize = 128;
    this.lastHeapBuffer = null;
    this.initializing = false;

    this.ticksPerRow = 1;       // position ticks of one grid row (organyaGrid.ts zoom)
    this.patterns = Infinity;   // grid patterns: the loop end can lie after the last event
    this._lastSongPos = -1;
    this._lastRow = -1;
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

      case 'loadSoundbank':
        if (this.module) {
          try {
            const sbData = new Uint8Array(data.soundbankData);
            const malloc = this.module._malloc || this.module.malloc;
            if (!malloc) { this.port.postMessage({ type: 'error', message: 'malloc not available for soundbank' }); break; }
            const sbPtr = malloc(sbData.length);
            if (!sbPtr) { this.port.postMessage({ type: 'error', message: 'malloc failed for soundbank' }); break; }
            const heapU8 = this.module.HEAPU8 || (this.module.wasmMemory && new Uint8Array(this.module.wasmMemory.buffer));
            if (heapU8) heapU8.set(sbData, sbPtr);
            const result = this.module._organya_load_soundbank(sbPtr, sbData.length);
            const free = this.module._free || this.module.free;
            if (free) free(sbPtr);
            this.port.postMessage({ type: result === 0 ? 'soundbankLoaded' : 'error', message: result !== 0 ? 'soundbank load failed: ' + result : undefined });
          } catch (error) {
            this.port.postMessage({ type: 'error', message: 'soundbank: ' + error.message });
          }
        }
        break;

      // replaceModule: an edited song swapped in while it plays. The core has no seek export, so the song
      // restarts from the top; the channel mask (reset by organya_init) is applied again.
      case 'replaceModule':
      case 'loadModule':
        if (this.module && typeof this.module._organya_init === 'function') {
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
            const result = this.module._organya_init(wasmPtr, uint8Data.length);
            const free = this.module._free || this.module.free;
            if (free) free(wasmPtr);

            if (result !== 0) {
              this.port.postMessage({ type: 'error', message: 'organya_init failed: ' + result });
              return;
            }

            // Get metadata
            const meta = {};
            if (typeof this.module._organya_get_tempo === 'function') {
              meta.tempo = this.module._organya_get_tempo();
            }
            if (typeof this.module._organya_get_num_channels === 'function') {
              meta.channels = this.module._organya_get_num_channels();
            }

            this.ticksPerRow = data.ticksPerRow || 1;
            this.patterns = data.patterns || Infinity;
            this._lastSongPos = -1;
            this._lastRow = -1;
            if (data.type === 'replaceModule' && this.muteMask !== undefined) this.applyMuteMask(this.muteMask);
            this.port.postMessage({ type: 'moduleLoaded', meta });
          } catch (error) {
            this.port.postMessage({ type: 'error', message: error.message });
          }
        } else {
          // Answer every load: the engine waits for moduleLoaded or error before it reports loaded.
          this.port.postMessage({ type: 'error', message: 'Organya player not initialised' });
        }
        break;

      case 'stop':
        if (this.module && typeof this.module._organya_stop === 'function') {
          this.module._organya_stop();
          this.port.postMessage({ type: 'stopped' });
        }
        break;

      case 'setMuteMask':
        this.muteMask = data.mask || 0;
        this.applyMuteMask(this.muteMask);
        break;

      case 'setChannelGain':
        if (this.module && typeof this.module._organya_set_channel_gain === 'function') {
          this.module._organya_set_channel_gain(data.channel, data.gain);
        }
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

      if (jsCode && !globalThis.Organya) {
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

        const wrappedCode = jsCode + '\nreturn createOrganya;';
        const factory = new Function(wrappedCode);
        const result = factory();

        if (typeof result === 'function') {
          globalThis.Organya = result;
        } else {
          this.port.postMessage({ type: 'error', message: 'Failed to load JS module' });
          return;
        }
      }

      if (typeof globalThis.Organya !== 'function') {
        this.port.postMessage({ type: 'error', message: 'Organya factory not available' });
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
        this.module = await globalThis.Organya(config);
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

      // Set sample rate
      if (typeof this.module._organya_set_sample_rate === 'function') {
        this.module._organya_set_sample_rate(sampleRate);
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

  applyMuteMask(mask) {
    if (this.module && typeof this.module._organya_set_channel_gain === 'function') {
      const numCh = typeof this.module._organya_get_num_channels === 'function'
        ? this.module._organya_get_num_channels() : 16;
      for (let ch = 0; ch < numCh; ch++) {
        const muted = (mask & (1 << ch)) === 0;
        this.module._organya_set_channel_gain(ch, muted ? 0.0 : 1.0);
      }
    }
  }

  cleanup() {
    if (this.module && typeof this.module._organya_stop === 'function') {
      try { this.module._organya_stop(); } catch (e) {}
    }
    const free = this.module?._free || this.module?.free;
    if (free && this.interleavedPtr) { free(this.interleavedPtr); this.interleavedPtr = 0; }
    this.interleavedBuf = null;
    this.module = null;
    this.initialized = false;
    this.lastHeapBuffer = null;
  }

  /** Posts the grid row the player is on when it changes; the grid follows it (NativeEngineRouting onPositionUpdate). */
  postPosition() {
    const ticks = this.module._organya_get_position ? this.module._organya_get_position() : -1;
    if (ticks < 0) return;
    const at = Math.floor(ticks / this.ticksPerRow);
    const songPos = Math.floor(at / 64), row = at % 64;
    if (songPos >= this.patterns || (songPos === this._lastSongPos && row === this._lastRow)) return;
    this._lastSongPos = songPos;
    this._lastRow = row;
    this.port.postMessage({ type: 'position', songPos, row });
  }

  process(inputs, outputs, parameters) {
    if (!this.initialized || !this.module) return true;
    const output = outputs[0];
    if (!output || output.length < 2) return true;
    const outputL = output[0];
    const outputR = output[1];
    if (!outputL || !outputR) return true;

    const numSamples = Math.min(outputL.length, this.bufferSize);

    if (typeof this.module._organya_render === 'function') {
      this.updateBufferViews();
      if (this.interleavedBuf) {
        const rendered = this.module._organya_render(this.interleavedPtr, numSamples);
        if (rendered > 0) {
          for (let i = 0; i < rendered; i++) {
            outputL[i] = this.interleavedBuf[i * 2];
            outputR[i] = this.interleavedBuf[i * 2 + 1];
          }
          this.postPosition();
        }
      }
    }
    return true;
  }
}

registerProcessor('organya-processor', OrganyaProcessor);
