/**
 * StoneTracker.worklet.js - AudioWorklet processor for StoneTracker (.spm + .sps)
 *
 * stonetracker-wasm/: the authors' StonePlayer_Hard.bin on Musashi's 68020
 * with a register-level Paula and CIA-B. st_wasm_render() writes interleaved
 * stereo float (LRLR...); the worklet deinterleaves into the outputs.
 */

import { SongSwap } from '../shared/songSwap.js';

class StoneTrackerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.interleavedPtr = 0;
    this.interleavedBuf = null;
    this.chPtr = 0;          // 8 planar per-track buffers of bufferSize floats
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
      open: (p, data) => p.openSong(data.moduleData, data.sampleData),
      render: (p, n) => p.renderSong(n),
      replay: ['stop', 'setMuteMask'],
    });

    this.port.onmessage = (event) => {
      this.handleMessage(event.data);
    };
  }

  /** Opens a song and its bank in this instance's player, from the start. Posts why when it does not open. The mixer's mask outlives it. */
  openSong(moduleData, sampleData) {
    this.module._st_wasm_stop();
    this.module._st_wasm_init(Math.round(sampleRate));
    if (this.muteMask !== null) this.module._st_wasm_set_mute_mask(this.muteMask);

    const song = new Uint8Array(moduleData);
    const bank = new Uint8Array(sampleData || new ArrayBuffer(0));
    if (bank.length === 0) {
      this.port.postMessage({ type: 'error', message: 'StoneTracker needs the SPS sample bank beside the SPM song' });
      return false;
    }
    const malloc = this.module._malloc;
    const free = this.module._free;
    const songPtr = malloc(song.length);
    const bankPtr = malloc(bank.length);
    if (!songPtr || !bankPtr) {
      if (songPtr) free(songPtr);
      if (bankPtr) free(bankPtr);
      this.port.postMessage({ type: 'error', message: 'malloc failed for module data' });
      return false;
    }
    this.module.HEAPU8.set(song, songPtr);
    this.module.HEAPU8.set(bank, bankPtr);
    const result = this.module._st_wasm_load(songPtr, song.length, bankPtr, bank.length);
    free(songPtr);
    free(bankPtr);
    if (result !== 0) {
      const why = { '-2': 'not a StoneTracker SPM song', '-3': 'not a StoneTracker SPS bank (or an unsupported packing)', '-4': 'the player refused the module', '-5': 'the 68k player crashed' }[String(result)] || '';
      this.port.postMessage({ type: 'error', message: 'st_wasm_load failed with code ' + result + (why ? ' (' + why + ')' : '') });
      return false;
    }
    this._lastSongPos = -1; this._lastRow = -1;
    return true;
  }

  /** Renders n frames into the wasm buffers: the mix, and the eight tracks when they have buffers. */
  renderSong(n) {
    return this.chBufs.length === 8
      ? this.module._st_wasm_render_channels(this.interleavedPtr, this.chPtr, n, this.bufferSize)
      : this.module._st_wasm_render(this.interleavedPtr, n);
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
        if (this.module && typeof this.module._st_wasm_load === 'function') {
          try {
            if (!this.openSong(data.moduleData, data.sampleData)) return;
            this.framesPlayed = 0;
            this.playing = true;
            this.port.postMessage({ type: 'moduleLoaded' });
          } catch (error) {
            this.port.postMessage({ type: 'error', message: error.message });
          }
        } else {
          // Answer every load: the engine waits for moduleLoaded or error before it reports loaded.
          this.port.postMessage({ type: 'error', message: 'StoneTracker player not initialised' });
        }
        break;

      case 'swapModule': // a stopped song takes no swap: the next play loads the edited song
        if (this.playing) this.songSwap.swap(data);
        break;

      case 'setMuteMask':
        // Bit N set = track N+1 (0-7) audible; DEViLBOX solo/mute.
        if (this.module && typeof this.module._st_wasm_set_mute_mask === 'function') {
          this.muteMask = data.mask >>> 0;
          this.module._st_wasm_set_mute_mask(this.muteMask);
        }
        break;

      case 'stop':
        if (this.module && typeof this.module._st_wasm_stop === 'function') {
          this.module._st_wasm_stop();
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

      if (jsCode && !globalThis.StoneTrackerFactory) {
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
        if (typeof globalThis.URL === 'undefined') {
          globalThis.URL = class { constructor(path) { this.href = path; } };
        }

        const factory = new Function(jsCode + '\nreturn createStoneTracker;');
        const result = factory();
        if (typeof result === 'function') {
          globalThis.StoneTrackerFactory = result;
        } else {
          this.port.postMessage({ type: 'error', message: 'Failed to load JS module' });
          return;
        }
      }

      if (typeof globalThis.StoneTrackerFactory !== 'function') {
        this.port.postMessage({ type: 'error', message: 'StoneTracker factory not available' });
        return;
      }

      const config = {};
      if (wasmBinary) config.wasmBinary = wasmBinary;
      this.module = await globalThis.StoneTrackerFactory(config);

      this.interleavedPtr = this.module._malloc(this.bufferSize * 2 * 4);
      if (!this.interleavedPtr) {
        this.port.postMessage({ type: 'error', message: 'malloc failed for output buffer' });
        return;
      }
      this.chPtr = this.module._malloc(this.bufferSize * 8 * 4);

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
    const heapF32 = this.module.HEAPF32;
    if (!heapF32) return;
    if (this.lastHeapBuffer !== heapF32.buffer) {
      this.interleavedBuf = new Float32Array(heapF32.buffer, this.interleavedPtr, this.bufferSize * 2);
      this.lastHeapBuffer = heapF32.buffer;
      this.chBufs = this.chPtr
        ? Array.from({ length: 8 }, (_, c) => new Float32Array(heapF32.buffer, this.chPtr + c * this.bufferSize * 4, this.bufferSize))
        : [];
    }
  }

  cleanup() {
    if (this.module && typeof this.module._st_wasm_stop === 'function') {
      try { this.module._st_wasm_stop(); } catch (e) { /* ignore */ }
    }
    if (this.module && this.interleavedPtr) { this.module._free(this.interleavedPtr); this.interleavedPtr = 0; }
    if (this.module && this.chPtr) { this.module._free(this.chPtr); this.chPtr = 0; }
    this.chBufs = [];
    this.interleavedBuf = null;
    this.module = null;
    this.initialized = false;
    this.lastHeapBuffer = null;
  }

  postPlayhead() {
    const m = this.module;
    if (typeof m._st_wasm_get_position !== 'function') return;
    const songPos = m._st_wasm_get_position();
    const row = m._st_wasm_get_line();
    if (songPos < 0 || row < 0) return;
    if (songPos === this._lastSongPos && row === this._lastRow) return;
    this._lastSongPos = songPos; this._lastRow = row;
    this.port.postMessage({ type: 'position', songPos, row });
  }

  process(inputs, outputs) {
    this.songSwap.step();
    if (!this.initialized || !this.module) return true;
    const output = outputs[0];
    if (!output || output.length < 2) return true;
    const outputL = output[0];
    const outputR = output[1];
    if (!outputL || !outputR) return true;

    const numSamples = Math.min(outputL.length, this.bufferSize);
    this.updateBufferViews();
    if (this.interleavedBuf) {
      const withChannels = this.chBufs.length === 8;
      const rendered = this.renderSong(numSamples);
      if (this.playing && rendered > 0) this.framesPlayed += rendered;
      // Every sample of each of the eight tracks, for the oscilloscopes, VU
      // meters and per-channel role classifiers (worklets/channel-stream.js).
      if (withChannels && rendered > 0 && globalThis.DevilboxChannelStream) {
        this._stream ||= new globalThis.DevilboxChannelStream(this.port, sampleRate);
        this._stream.writeFloat32(this.chBufs.map((b) => b.subarray(0, rendered)), rendered);
      }
      for (let i = 0; i < rendered; i++) {
        outputL[i] = this.interleavedBuf[i * 2];
        outputR[i] = this.interleavedBuf[i * 2 + 1];
      }
    }

    // Playhead: the order position and line the player is on, posted when they
    // change (the engine's onPositionUpdate; the grid is songPositions x rows).
    this.postPlayhead();
    return true;
  }
}

registerProcessor('stonetracker-processor', StoneTrackerProcessor);
