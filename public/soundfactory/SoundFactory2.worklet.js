/**
 * SoundFactory2.worklet.js — AudioWorklet processor for SoundFactory2 WASM replayer
 * Whole-song replayer with per-channel output for oscilloscope.
 */
import { SongSwap } from '../shared/songSwap.js';

class SoundFactory2Processor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.handle = 0;
    this.chPtrs = [0, 0, 0, 0];
    this.interleavedPtr = 0;
    this.interleavedBuf = null;
    this.initialized = false;
    this.playing = false;
    this.bufferSize = 128;
    this.lastHeapBuffer = null;
    this.initializing = false;
    // Per-channel dub sends + isolation slots (worklets/channel-outputs.js).
    this._outs = globalThis.DevilboxChannelOutputs ? new globalThis.DevilboxChannelOutputs() : null;
    this.framesPlayed = 0;    // frames the song rendered since it started: a swapped-in module catches up to here
    this.subsong = 0;
    this.muteMask = null;
    this.startTick = 0; // the tick a start-at-position play began on
    this.songSwap = new SongSwap(this, {
      own: () => ({ handle: 0 }),
      open: (p, data) => p.openEdited(data),
      render: (p, n) => p.module._sf_render_multi(p.handle, p.chPtrs[0], p.chPtrs[1], p.chPtrs[2], p.chPtrs[3], n),
      close: (p) => { if (p.handle) { p.module._sf_destroy(p.handle); p.handle = 0; } },
      replay: ['setSubsong', 'setChannelMask', 'setInstrumentParam'],
    });
    this.port.onmessage = (event) => { this.handleMessage(event.data); };
  }

  async handleMessage(data) {
    this.songSwap.note(data);
    if (this._outs && this._outs.handleMessage(data)) return;
    if (data.type !== 'init' && !this.module && this.initializing) return;
    switch (data.type) {
      case 'init':
        await this.initWasm(data.sampleRate, data.wasmBinary, data.jsCode);
        break;
      case 'loadModule': {
        if (!this.module) {
          // Answer every load: the engine waits for moduleLoaded or error before it reports loaded.
          this.port.postMessage({ type: 'error', message: 'SoundFactory2 player not initialised' });
          break;
        }
        try {
          if (this.handle) { this.module._sf_destroy(this.handle); this.handle = 0; }
          this.rowStep = data.rowStep > 0 ? data.rowStep : 1;
          this.totalRows = data.totalRows > 0 ? data.totalRows : 0;
          this.loopRows = data.loopRows > 0 ? data.loopRows : 0;
          const uint8Data = new Uint8Array(data.moduleData);
          const wasmPtr = this.module._malloc(uint8Data.length);
          if (!wasmPtr) { this.port.postMessage({ type: 'error', message: 'malloc failed' }); return; }
          this.module.HEAPU8.set(uint8Data, wasmPtr);
          this.handle = this.module._sf_create(wasmPtr, uint8Data.length, sampleRate);
          this.module._free(wasmPtr);
          if (!this.handle) { this.port.postMessage({ type: 'error', message: 'sf_create failed (unsupported format)' }); return; }
          const subsongCount = this.module._sf_subsong_count(this.handle);
          if (typeof data.subsong === 'number' && data.subsong > 0) this.module._sf_select_subsong(this.handle, data.subsong);
          this.playing = false;
          this.framesPlayed = 0;
          this.subsong = data.subsong > 0 ? data.subsong : 0;
          this.muteMask = null;
          this.startTick = 0;
          this.port.postMessage({ type: 'moduleLoaded', subsongCount, channels: 4 });
        } catch (error) { this.port.postMessage({ type: 'error', message: error.message }); }
        break;
      }
      case 'seek':
        // Held until the next 'play' (a stopped song re-selects its subsong on stop, which would undo an early seek).
        this._seekTick = Math.max(0, Math.floor(data.tick) || 0);
        break;
      case 'play':
        // Start-at-position: the sequencer runs silently to the asked tick (C sf_seek_tick), then plays on from it.
        if (this._seekTick > 0 && this.handle && this.module._sf_seek_tick(this.handle, this._seekTick) >= 0) {
          this.startTick = this._seekTick; // an edited song starts from the same tick, then catches up the frames since
          this.framesPlayed = 0;
        }
        this._seekTick = 0;
        this.playing = true; this.keyHeld = false; if (this.handle) this.module._sf_key(this.handle, 0, 0); this._lastSongPos = -1; this._lastRow = -1; break;
      case 'swapModule': if (this.handle) this.songSwap.swap(data); break;
      case 'stop':
        this.playing = false;
        this.framesPlayed = 0;
        this.startTick = 0;
        if (this.handle) this.module._sf_select_subsong(this.handle, this.subsong); // rewinds the song that is open
        this.port.postMessage({ type: 'stopped' });
        break;
      case 'pause': this.playing = !this.playing; break;
      // Keyboard preview: voice 0 sounds the instrument (C sf_key) and the song waits until noteOff.
      case 'noteOn': if (this.handle) { this.module._sf_key(this.handle, data.instrument | 0, data.period | 0); this.keyHeld = true; } break;
      case 'noteOff': if (this.handle) this.module._sf_key(this.handle, 0, 0); this.keyHeld = false; break;
      case 'setSubsong': if (this.handle) { this.module._sf_select_subsong(this.handle, data.subsong); this.subsong = data.subsong; this.framesPlayed = 0; this.startTick = 0; } break;
      case 'setChannelMask': this.muteMask = data.mask; if (this.handle) this.module._sf_set_channel_mask(this.handle, data.mask); break;
      case 'setCell': {        if (this.handle && this.module._sf_set_cell) {          this.module._sf_set_cell(this.handle, data.index, data.row, data.channel, data.note, data.instrument, data.effect, data.effectArg);        }        break;      }      case 'setInstrumentParam': {        if (this.handle && this.module._sf_set_instrument_param_at_offset) {          var pLen = this.module.lengthBytesUTF8(data.param) + 1;          var pPtr = this.module._malloc(pLen);          this.module.stringToUTF8(data.param, pPtr, pLen);          this.module._sf_set_instrument_param_at_offset(this.handle, data.recordOffset, pPtr, data.value);          this.module._free(pPtr);        }        break;      }      case 'getInstrumentParam': {        if (this.handle && this.module._sf_get_instrument_param) {          var pLen = this.module.lengthBytesUTF8(data.param) + 1;          var pPtr = this.module._malloc(pLen);          this.module.stringToUTF8(data.param, pPtr, pLen);          var val = this.module._sf_get_instrument_param(this.handle, data.inst, pPtr);          this.module._free(pPtr);          this.port.postMessage({ type: 'instrumentParamValue', inst: data.inst, param: data.param, value: val });        }        break;      }      case 'dispose': this.cleanup(); break;
    }
  }

  /** Opens the edited song of a swap message with the listener's mix; SongSwap runs it silently up to the playing position. */
  openEdited(data) {
    if (!data.moduleData) return false;
    const bytes = new Uint8Array(data.moduleData);
    const ptr = this.module._malloc(bytes.length);
    if (!ptr) { this.port.postMessage({ type: 'error', message: 'malloc failed for module data' }); return false; }
    this.module.HEAPU8.set(bytes, ptr);
    this.handle = this.module._sf_create(ptr, bytes.length, sampleRate);
    this.module._free(ptr);
    if (!this.handle) { this.port.postMessage({ type: 'error', message: 'swapModule: sf_create failed' }); return false; }
    if (this.subsong > 0) this.module._sf_select_subsong(this.handle, this.subsong);
    if (this.muteMask !== null) this.module._sf_set_channel_mask(this.handle, this.muteMask);
    this.keyHeld = false;
    this.rowStep = data.rowStep > 0 ? data.rowStep : 1;
    this.totalRows = data.totalRows > 0 ? data.totalRows : 0;
    this.loopRows = data.loopRows > 0 ? data.loopRows : 0;
    if (this.startTick > 0) this.module._sf_seek_tick(this.handle, this.startTick);
    return true;
  }

  async initWasm(rate, wasmBinary, jsCode) {
    this.initializing = true;
    try {
      this.cleanup();
      if (!globalThis.self) globalThis.self = globalThis;
      if (typeof globalThis.importScripts === 'undefined') globalThis.importScripts = function() {};
      if (!globalThis.WorkerGlobalScope) globalThis.WorkerGlobalScope = true;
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
      if (typeof globalThis.MutationObserver === 'undefined') globalThis.MutationObserver = class { constructor() {} observe() {} disconnect() {} };
      if (typeof globalThis.DOMParser === 'undefined') globalThis.DOMParser = class { parseFromString() { return { querySelector: () => null, querySelectorAll: () => [] }; } };
      if (typeof globalThis.URL === 'undefined') globalThis.URL = class { constructor(path) { this.href = path; } };
      if (jsCode && !globalThis.createSoundFactory) {
        const wrappedCode = jsCode + '\nreturn createSoundFactory;';
        const factory = new Function(wrappedCode);
        const result = factory();
        if (typeof result === 'function') globalThis.createSoundFactory = result;
        else { this.port.postMessage({ type: 'error', message: 'Failed to load JS module' }); return; }
      }
      if (typeof globalThis.createSoundFactory !== 'function') { this.port.postMessage({ type: 'error', message: 'createSoundFactory factory not available' }); return; }
      let capturedMemory = null;
      const origInstantiate = WebAssembly.instantiate;
      WebAssembly.instantiate = async function(...args) {
        const result = await origInstantiate.apply(this, args);
        const instance = result.instance || result;
        if (instance.exports) { for (const value of Object.values(instance.exports)) { if (value instanceof WebAssembly.Memory) { capturedMemory = value; break; } } }
        return result;
      };
      const config = {};
      if (wasmBinary) config.wasmBinary = wasmBinary;
      try { this.module = await globalThis.createSoundFactory(config); } finally { WebAssembly.instantiate = origInstantiate; }
      if (!this.module.wasmMemory && capturedMemory) this.module.wasmMemory = capturedMemory;
      // Allocate interleaved stereo + 4 per-channel mono buffers
      const frameBytes = this.bufferSize * 4; // float32
      this.interleavedPtr = this.module._malloc(this.bufferSize * 2 * 4);
      for (let i = 0; i < 4; i++) this.chPtrs[i] = this.module._malloc(frameBytes);
      if (!this.interleavedPtr) { this.port.postMessage({ type: 'error', message: 'malloc failed for output buffer' }); return; }
      this.updateBufferViews();
      this.initialized = true;
      this.initializing = false;
      this.port.postMessage({ type: 'ready' });
    } catch (error) { this.initializing = false; this.port.postMessage({ type: 'error', message: error.message }); }
  }

  updateBufferViews() {
    if (!this.module || !this.interleavedPtr) return;
    const heapF32 = this.module.HEAPF32 || (this.module.wasmMemory && new Float32Array(this.module.wasmMemory.buffer));
    if (!heapF32) return;
    if (this.lastHeapBuffer !== heapF32.buffer) {
      this.interleavedBuf = new Float32Array(heapF32.buffer, this.interleavedPtr, this.bufferSize * 2);
      this.chBufs = [];
      for (let i = 0; i < 4; i++) {
        this.chBufs[i] = new Float32Array(heapF32.buffer, this.chPtrs[i], this.bufferSize);
      }
      this.lastHeapBuffer = heapF32.buffer;
    }
  }

  cleanup() {
    if (this.module && this.handle) { this.module._sf_destroy(this.handle); this.handle = 0; }
    if (this.module) {
      if (this.interleavedPtr) { this.module._free(this.interleavedPtr); this.interleavedPtr = 0; }
      for (let i = 0; i < 4; i++) { if (this.chPtrs[i]) { this.module._free(this.chPtrs[i]); this.chPtrs[i] = 0; } }
    }
    this.interleavedBuf = null; this.chBufs = null; this.module = null; this.initialized = false; this.playing = false; this.lastHeapBuffer = null;
  }

  process(inputs, outputs) {
    if (!this.keyHeld) this.songSwap.step(); // a held key stops the song: its edit waits for the release
    if (!this.initialized || !this.module || !this.handle || (!this.playing && !this.keyHeld)) return true;
    const output = outputs[0];
    if (!output || output.length < 2) return true;
    const outputL = output[0], outputR = output[1];
    if (!outputL || !outputR) return true;
    const numSamples = Math.min(outputL.length, this.bufferSize);
    this.updateBufferViews();
    if (!this.chBufs) return true;

    // Render per-channel
    const rendered = this.module._sf_render_multi(
      this.handle, this.chPtrs[0], this.chPtrs[1], this.chPtrs[2], this.chPtrs[3], numSamples);

    if (rendered > 0) {
      if (!this.keyHeld) this.framesPlayed += rendered;
      // Mix to stereo: channels 0,3 → left; channels 1,2 → right (Amiga panning)
      // A voice in an isolation slot leaves the mix; channel-outputs.js
      // carries it (and the per-channel dub sends).
      const o = this._outs;
      const k0 = o && o.isIsolated(0) ? 0 : 1, k1 = o && o.isIsolated(1) ? 0 : 1;
      const k2 = o && o.isIsolated(2) ? 0 : 1, k3 = o && o.isIsolated(3) ? 0 : 1;
      const b0 = this.chBufs[0], b1 = this.chBufs[1], b2 = this.chBufs[2], b3 = this.chBufs[3];
      for (let i = 0; i < rendered; i++) {
        outputL[i] = k0 * b0[i] + k3 * b3[i];
        outputR[i] = k1 * b1[i] + k2 * b2[i];
      }
      // Narrow the Amiga L/R toward mono per the stereo separation setting (worklets/channel-outputs.js).
      if (o) o.narrowStereo(outputL, outputR, rendered);

      // Every sample of each voice, for the oscilloscopes and the per-channel
      // role classifiers (worklets/channel-stream.js).
      if (o) o.write(outputs, this.chBufs, rendered, (ch) => (ch === 1 || ch === 2 ? 1 : 0));

      if (globalThis.DevilboxChannelStream) {
        this._stream ||= new globalThis.DevilboxChannelStream(this.port, sampleRate, 1024, 0.5) /* Paula voices at mix level, 0.5 full scale */;
        this._stream.writeFloat32(this.chBufs.slice(0, 4), rendered);
      }
    }

    // Playhead: the importer's grid is a fixed row clock of `rowStep` 50 Hz ticks per row in
    // patterns of 64 rows (soundFactoryGrid.ts), so the global row is floor(tick / rowStep); posted when it changes (the engine's onPositionUpdate).
    const playTick = this.module._sf_get_play_tick(this.handle);
    if (playTick >= 0) {
      let globalRow = Math.floor(playTick / (this.rowStep || 1));
      // Past the grid: round the song's loop (the same rule as lib/tracker/tickGridPosition loopRows), or hold the last row.
      if (this.totalRows > 0 && globalRow >= this.totalRows) {
        globalRow = this.loopRows > 0 ? this.totalRows - this.loopRows + (globalRow - this.totalRows) % this.loopRows : this.totalRows - 1;
      }
      const songPos = Math.floor(globalRow / 64), playRow = globalRow % 64;
      if (songPos !== this._lastSongPos || playRow !== this._lastRow) {
        this._lastSongPos = songPos; this._lastRow = playRow;
        this.port.postMessage({ type: 'position', songPos, row: playRow });
      }
    }
    if (this.module._sf_has_ended(this.handle)) this.port.postMessage({ type: 'songEnd' });
    return true;
  }
}
registerProcessor('soundfactory-processor', SoundFactory2Processor);
