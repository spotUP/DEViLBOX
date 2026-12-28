/**
 * PumaTracker.worklet.js - AudioWorklet processor for PumaTracker WASM synth
 *
 * The WASM player_render() writes interleaved stereo (LRLRLR...) into a
 * single float buffer. We deinterleave into the WebAudio output channels.
 */

import { SongSwap } from '../shared/songSwap.js';

class PumaTrackerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.interleavedPtr = 0;
    this.interleavedBuf = null;
    this.initialized = false;
    this.bufferSize = 128;
    this.lastHeapBuffer = null;
    this.initializing = false;
    this.framesPlayed = 0;      // frames rendered since the song started: a swapped-in module catches up to here
    this.lastPosition = -1;     // last posted (order index << 8 | row)
    this.subsong = 0;
    this.levelsPtr = 0;
    this.levelsBuf = null;
    this.processCount = 0;
    this.muteMask = 0xFFFFFFFF;

    this.songSwap = new SongSwap(this, {
      own: () => ({ module: null, interleavedPtr: 0, levelsPtr: 0, _noteStartsPtr: 0 }),
      instance: true, // the player is one global instance
      open: (p, data) => p.openEdited(data),
      render: (p, n) => p.module._player_render(p.interleavedPtr, n),
      replay: ['stop', 'setSubsong', 'setChannelGain', 'setCell', 'setMuteMask'],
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
            this.framesPlayed = 0; this.lastPosition = -1;
            this.subsong = data.subsong > 0 ? data.subsong : 0;
            const free = this.module._free || this.module.free;
            if (free) free(wasmPtr);

            this.applyMuteMask();

            this.port.postMessage({ type: 'moduleLoaded' });
          } catch (error) {
            this.port.postMessage({ type: 'error', message: error.message });
          }
        } else {
          // Answer every load: the engine waits for moduleLoaded or error before it reports loaded.
          this.port.postMessage({ type: 'error', message: 'PumaTracker player not initialised' });
        }
        break;

      case 'swapModule':
        if (this.module) this.songSwap.swap(data);
        break;

      case 'seekFrames':
        // Start at a song position (registry startAt, the grid row's frame): run the loaded song silently up to there.
        this.discardFrames(Math.max(0, Math.floor(+data.frame) || 0) - this.framesPlayed);
        break;

      case 'stop':
        if (this.module && typeof this.module._player_stop === 'function') {
          this.framesPlayed = 0;
          this.module._player_stop();
          this.port.postMessage({ type: 'stopped' });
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

      case 'getNumPatterns':
        if (this.module && typeof this.module._player_get_num_patterns === 'function') {
          const count = this.module._player_get_num_patterns();
          this.port.postMessage({ type: 'numPatterns', count, requestId: data.requestId });
        }
        break;

      case 'getCell':
        if (this.module && typeof this.module._player_get_cell === 'function') {
          const packed = this.module._player_get_cell(data.patternIdx, data.row, data.channel);
          this.port.postMessage({
            type: 'cellData',
            patternIdx: data.patternIdx,
            row: data.row,
            channel: data.channel,
            noteX2: (packed >> 16) & 0xFF,
            instrEffect: (packed >> 8) & 0xFF,
            param: packed & 0xFF,
            requestId: data.requestId,
          });
        }
        break;

      case 'setCell':
        if (this.module && typeof this.module._player_set_cell === 'function') {
          this.module._player_set_cell(
            data.patternIdx, data.row, data.channel,
            data.noteX2, data.instrEffect, data.param
          );
        }
        break;

      case 'noteOn':
        if (this.module && typeof this.module._player_note_on === 'function') {
          this.module._player_note_on(data.instrument, data.note, data.velocity || 127);
        }
        break;

      case 'noteOff':
        if (this.module && typeof this.module._player_note_off === 'function') {
          this.module._player_note_off();
        }
        break;

      case 'getPatternData':
        if (this.module && typeof this.module._player_get_cell === 'function' &&
            typeof this.module._player_get_num_patterns === 'function') {
          const numPat = this.module._player_get_num_patterns();
          if (data.patternIdx >= 0 && data.patternIdx < numPat) {
            const cells = [];
            for (let row = 0; row < 32; row++) {
              const p = this.module._player_get_cell(data.patternIdx, row, 0);
              cells.push({
                noteX2: (p >> 16) & 0xFF,
                instrEffect: (p >> 8) & 0xFF,
                param: p & 0xFF,
              });
            }
            this.port.postMessage({
              type: 'patternData',
              patternIdx: data.patternIdx,
              cells,
              requestId: data.requestId,
            });
          }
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

      if (jsCode && !globalThis.Pumatracker) {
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

        const wrappedCode = jsCode + '\nreturn createPumatracker;';
        const factory = new Function(wrappedCode);
        const result = factory();

        if (typeof result === 'function') {
          globalThis.Pumatracker = result;
        } else {
          this.port.postMessage({ type: 'error', message: 'Failed to load JS module' });
          return;
        }
      }

      if (typeof globalThis.Pumatracker !== 'function') {
        this.port.postMessage({ type: 'error', message: 'Pumatracker factory not available' });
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
        this.module = await globalThis.Pumatracker(config);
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

      if (malloc) {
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

  /** Opens the edited song of a swap message with the listener's mix; SongSwap runs it silently up to the playing position. */
  openEdited(data) {
    if (typeof this.module._player_load !== 'function' || !data.moduleData) return false;
    const bytes = new Uint8Array(data.moduleData);
    const malloc = this.module._malloc || this.module.malloc;
    const free = this.module._free || this.module.free;
    const ptr = malloc(bytes.length);
    if (!ptr) { this.port.postMessage({ type: 'error', message: 'malloc failed for module data' }); return false; }
    (this.module.HEAPU8 || new Uint8Array(this.module.wasmMemory.buffer)).set(bytes, ptr);
    this.module._player_load(ptr, bytes.length);
    free(ptr);
    this.applyMuteMask();
    this.updateBufferViews();
    return true;
  }

  /** Render `frames` frames and throw them away (the replayer is deterministic, so this is a seek), in playback-sized blocks. */
  discardFrames(frames) {
    if (!this.module || typeof this.module._player_render !== 'function' || !this.interleavedPtr) return;
    this.updateBufferViews();
    for (let left = frames; left > 0;) {
      const n = Math.min(this.bufferSize, left);
      if (!(this.module._player_render(this.interleavedPtr, n) > 0)) break;
      this.framesPlayed += n;
      left -= n;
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
    if (free && this._noteStartsPtr) { free(this._noteStartsPtr); this._noteStartsPtr = 0; }
    this.interleavedBuf = null;
    this.levelsBuf = null;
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
        if (rendered > 0) this.framesPlayed += rendered;
        // The row the replayer plays, so the tracker cursor follows the engine, not a clock of its own.
        if (rendered > 0 && typeof this.module._player_get_position === 'function') {
          const at = this.module._player_get_position();
          if (at !== this.lastPosition) {
            this.lastPosition = at;
            this.port.postMessage({ type: 'position', position: at >> 8, row: at & 0xFF });
          }
        }
        if (rendered > 0) {
          for (let i = 0; i < rendered; i++) {
            outputL[i] = this.interleavedBuf[i * 2];
            outputR[i] = this.interleavedBuf[i * 2 + 1];
          }
        }
      }
    }

    if (++this.processCount >= 8 && this.levelsPtr && typeof this.module._player_get_channel_levels === 'function') {
      this.processCount = 0;
      this.module._player_get_channel_levels(this.levelsPtr);
      const heapF32 = this.module.HEAPF32 || (this.module.wasmMemory && new Float32Array(this.module.wasmMemory.buffer));
      if (heapF32) {
        const off = this.levelsPtr >> 2;
        // Cumulative note starts per channel (Paula's DMA off->on edges)
        let noteStarts = null;
        if (typeof this.module._player_get_note_start_counts === 'function') {
          if (!this._noteStartsPtr) this._noteStartsPtr = this.module._malloc(4 * 4);
          this.module._player_get_note_start_counts(this._noteStartsPtr, 4);
          const heapU8 = this.module.HEAPU8 || new Uint8Array(this.module.wasmMemory.buffer);
          noteStarts = Array.from(new Uint32Array(heapU8.buffer, this._noteStartsPtr, 4));
        }
        this.port.postMessage({ type: 'chLevels', levels: [heapF32[off], heapF32[off+1], heapF32[off+2], heapF32[off+3]], noteStarts, audioTime: currentTime });
      }
    }

    return true;
  }
}

registerProcessor('pumatracker-processor', PumaTrackerProcessor);
