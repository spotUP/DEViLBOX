/**
 * SidMon1Replayer.worklet.js - AudioWorklet processor for SidMon 1.0 WASM song replayer
 * Follows the SteveTurner.worklet.js pattern exactly.
 */

class SidMon1ReplayerProcessor extends AudioWorkletProcessor {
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
    this.lastPosition = -1;
    this.framesPlayed = 0;      // frames rendered since load: the start-at-position seek subtracts them
    this._outs = globalThis.DevilboxChannelOutputs ? new globalThis.DevilboxChannelOutputs() : null;

    this.port.onmessage = (event) => {
      this.handleMessage(event.data);
    };
  }

  async handleMessage(data) {
    if (this._outs && this._outs.handleMessage(data)) return;
    if (data.type !== 'init' && !this.module && this.initializing) return;

    switch (data.type) {
      case 'init':
        await this.initModule(data.sampleRate, data.wasmBinary, data.jsCode);
        break;

      case 'loadModule':
        if (this.module && typeof this.module._player_load === 'function') {
          try {
            const uint8Data = new Uint8Array(data.moduleData);
            const malloc = this.module._malloc || this.module.malloc;
            if (!malloc) { this.port.postMessage({ type: 'error', message: 'malloc not available' }); return; }

            const wasmPtr = malloc(uint8Data.length);
            if (!wasmPtr) { this.port.postMessage({ type: 'error', message: 'malloc failed' }); return; }

            const heapU8 = this.module.HEAPU8 || (this.module.wasmMemory && new Uint8Array(this.module.wasmMemory.buffer));
            if (!heapU8) {
              const free = this.module._free || this.module.free;
              if (free) free(wasmPtr);
              this.port.postMessage({ type: 'error', message: 'HEAPU8 not available' });
              return;
            }

            heapU8.set(uint8Data, wasmPtr);
            // `player_load` returns 1 on success, 0 on parse failure (e.g. the
            // file's "SID-MON BY R.v.VLIET" marker is missing or offsets are
            // bogus). Previously we ignored the return value and posted
            // moduleLoaded regardless — consumers thought load succeeded,
            // silence detector eventually gave up.
            const loadOk = this.module._player_load(wasmPtr, uint8Data.length);
            const free = this.module._free || this.module.free;
            if (free) free(wasmPtr);

            if (!loadOk) {
              this.port.postMessage({ type: 'error', message: 'SidMon1 module parse failed — file is not a valid SM1 module (missing magic marker or bad offsets)' });
              return;
            }
            this.applyMuteMask();
            this.lastPosition = -1;
            this.framesPlayed = 0;
            this.port.postMessage({ type: 'moduleLoaded' });
          } catch (error) {
            this.port.postMessage({ type: 'error', message: error.message });
          }
        }
        break;

      case 'setRow':
        // Live grid edit: one pattern row, five raw module bytes.
        if (this.module && typeof this.module._player_set_row === 'function') {
          const malloc = this.module._malloc || this.module.malloc;
          const free = this.module._free || this.module.free;
          const ptr = malloc(5);
          if (ptr) {
            const heap = this.module.HEAPU8 || new Uint8Array(this.module.wasmMemory.buffer);
            heap.set(new Uint8Array(data.bytes), ptr);
            this.module._player_set_row(data.index, ptr);
            free(ptr);
          }
        }
        break;

      case 'stop':
        if (this.module && typeof this.module._player_stop === 'function') {
          this.module._player_stop();
          this.port.postMessage({ type: 'stopped' });
        }
        break;

      case 'pause':
        if (this.module && typeof this.module._player_pause === 'function') {
          this.module._player_pause();
        }
        break;

      case 'resume':
        if (this.module && typeof this.module._player_resume === 'function') {
          this.module._player_resume();
        }
        // Start-at-position: the song began at load, so discard only the frames still short of the seek target.
        if (this._outs && this.module && this._outs.seekFrames > 0) {
          this.updateBufferViews();
          this._outs.seekFrames = Math.max(0, this._outs.seekFrames - this.framesPlayed);
          this._outs.discardSeek((n) => {
            const got = this.module._player_render(this.interleavedPtr, n);
            if (got > 0) this.framesPlayed += got;
            return got;
          }, this.bufferSize);
        }
        break;

      case 'setSubsong':
        if (this.module && typeof this.module._player_set_subsong === 'function') {
          this.module._player_set_subsong(data.subsong);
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

  async initModule(sampleRate, wasmBinary, jsCode) {
    this.initializing = true;
    try {
      this.cleanup();

      if (jsCode && !globalThis.SidMon1Replayer) {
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

        const wrappedCode = jsCode + '\nreturn createSidMon1Replayer;';
        const factory = new Function(wrappedCode);
        const result = factory();

        if (typeof result === 'function') {
          globalThis.SidMon1Replayer = result;
        } else {
          this.port.postMessage({ type: 'error', message: 'Failed to load JS module' });
          return;
        }
      }

      if (typeof globalThis.SidMon1Replayer !== 'function') {
        this.port.postMessage({ type: 'error', message: 'SidMon1Replayer factory not available' });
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
        this.module = await globalThis.SidMon1Replayer(config);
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
        this.noteStartsPtr = malloc(4 * 4);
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
    if (free && this.noteStartsPtr) { free(this.noteStartsPtr); this.noteStartsPtr = 0; }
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


  process(inputs, outputs, parameters) {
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
          this.framesPlayed += rendered;
          for (let i = 0; i < rendered; i++) {
            outputL[i] = this.interleavedBuf[i * 2];
            outputR[i] = this.interleavedBuf[i * 2 + 1];
          }
        }
      }
    }

    // The playhead: the replayer's own step and row, posted when it moves.
    if (typeof this.module._player_get_position === 'function') {
      const packed = this.module._player_get_position();
      if (packed !== this.lastPosition) {
        this.lastPosition = packed;
        this.port.postMessage({ type: 'position', position: packed >> 16, row: packed & 0xffff });
      }
    }

    if (++this.processCount >= 8 && this.levelsPtr && typeof this.module._player_get_channel_levels === 'function') {
      this.processCount = 0;
      this.module._player_get_channel_levels(this.levelsPtr);
      const heapF32 = this.module.HEAPF32 || (this.module.wasmMemory && new Float32Array(this.module.wasmMemory.buffer));
      if (heapF32) {
        const off = this.levelsPtr >> 2;
        // Cumulative note starts per channel (Paula DMA off->on edges)
        let noteStarts = null;
        if (this.noteStartsPtr && typeof this.module._player_get_note_start_counts === 'function') {
          this.module._player_get_note_start_counts(this.noteStartsPtr, 4);
          noteStarts = Array.from(new Uint32Array((this.module.HEAPU8 || new Uint8Array(this.module.wasmMemory.buffer)).buffer, this.noteStartsPtr, 4));
        }
        this.port.postMessage({ type: 'chLevels', levels: [heapF32[off], heapF32[off+1], heapF32[off+2], heapF32[off+3]], noteStarts, audioTime: currentTime });
      }
    }

    return true;
  }
}

registerProcessor('sidmon1-replayer-processor', SidMon1ReplayerProcessor);
