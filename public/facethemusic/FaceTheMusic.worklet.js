/**
 * FaceTheMusic.worklet.js — AudioWorklet processor for FaceTheMusic WASM replayer
 * Whole-song replayer with per-channel output for oscilloscope.
 */
import { SongSwap } from '../shared/songSwap.js';

class FaceTheMusicProcessor extends AudioWorkletProcessor {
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
    this._lastSongPos = -1;
    this._lastRow = -1;
    this.framesPlayed = 0;    // frames the song rendered since it started: a swapped-in module catches up to here
    this.subsong = 0;
    this.muteMask = null;
    this.songSwap = new SongSwap(this, {
      own: () => ({ handle: 0 }),
      open: (p, data) => p.openEdited(data),
      render: (p, n) => p.renderVoices(n),
      close: (p) => { if (p.handle) { p.module._ftm_destroy(p.handle); p.handle = 0; } },
      replay: ['setSubsong', 'setChannelMask', 'setInstrumentParam'],
    });
    this.port.onmessage = (event) => { this.handleMessage(event.data); };
  }

  renderVoices(n) {
    return this.module._ftm_render_multi(this.handle, this.chPtrs[0], this.chPtrs[1], this.chPtrs[2], this.chPtrs[3], n);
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
        if (!this.module) break;
        try {
          if (this.handle) { this.module._ftm_destroy(this.handle); this.handle = 0; }
          const uint8Data = new Uint8Array(data.moduleData);
          const wasmPtr = this.module._malloc(uint8Data.length);
          if (!wasmPtr) { this.port.postMessage({ type: 'error', message: 'malloc failed' }); return; }
          this.module.HEAPU8.set(uint8Data, wasmPtr);
          this.handle = this.module._ftm_create(wasmPtr, uint8Data.length, sampleRate);
          this.module._free(wasmPtr);
          if (!this.handle) { this.port.postMessage({ type: 'error', message: 'ftm_create failed (unsupported format)' }); return; }
          const subsongCount = this.module._ftm_subsong_count(this.handle);
          if (typeof data.subsong === 'number' && data.subsong > 0) this.module._ftm_select_subsong(this.handle, data.subsong);
          this.playing = false;
          this.framesPlayed = 0;
          this.subsong = data.subsong > 0 ? data.subsong : 0;
          this.muteMask = null;
          this.port.postMessage({ type: 'moduleLoaded', subsongCount, channels: 4 });
        } catch (error) { this.port.postMessage({ type: 'error', message: error.message }); }
        break;
      }
      case 'play': this.playing = true; this._lastSongPos = -1; this._lastRow = -1; this.keyHeld = false; if (this.handle) this.module._ftm_key(this.handle, 0, 0); if (this._outs && this.handle && this.module) this._outs.discardSeek((n) => { const got = this.renderVoices(n); if (got > 0) this.framesPlayed += got; return got; }, this.bufferSize); break;
      case 'swapModule': if (this.handle) this.songSwap.swap(data); break;
      case 'stop':
        this.playing = false;
        this.framesPlayed = 0;
        this.subsong = 0;
        if (this.handle) this.module._ftm_select_subsong(this.handle, 0);
        this.port.postMessage({ type: 'stopped' });
        break;
      case 'pause': this.playing = !this.playing; break;
      // Keyboard preview: voice 0 sounds the sample (C ftm_key) and the song parse holds until noteOff.
      case 'noteOn': if (this.handle) { this.module._ftm_key(this.handle, data.instrument | 0, data.period | 0); this.keyHeld = true; } break;
      case 'noteOff': if (this.handle) this.module._ftm_key(this.handle, 0, 0); this.keyHeld = false; break;
      case 'setSubsong': if (this.handle) { this.module._ftm_select_subsong(this.handle, data.subsong); this.subsong = data.subsong; this.framesPlayed = 0; } break;
      case 'setChannelMask': this.muteMask = data.mask; if (this.handle) this.module._ftm_set_channel_mask(this.handle, data.mask); break;
      case 'setCell': {        if (this.handle && this.module._ftm_set_cell) {          this.module._ftm_set_cell(this.handle, data.channel, data.pattern * this.module._ftm_get_rows_per_measure(this.handle) + data.row, data.note, data.effect, data.arg);        }        break;      }      case 'setInstrumentParam': {        if (this.handle && this.module._ftm_set_instrument_param) {          var pLen = this.module.lengthBytesUTF8(data.param) + 1;          var pPtr = this.module._malloc(pLen);          this.module.stringToUTF8(data.param, pPtr, pLen);          this.module._ftm_set_instrument_param(this.handle, data.instrument, pPtr, data.value);          this.module._free(pPtr);        }        break;      }            case 'getInstrumentParam': {
        if (!this.handle || !this.module) break;
        const m = this.module;
        const fn = m._ftm_get_instrument_param;
        if (!fn) break;
        const nameBytes = (function(){ var e=new TextEncoder().encode(data.param); var b=new Uint8Array(e.length+1); b.set(e); return b; })();
        const ptr = m._malloc(nameBytes.length);
        new Uint8Array(m.wasmMemory.buffer).set(nameBytes, ptr);
        const val = fn(this.handle, data.inst, ptr);
        m._free(ptr);
        this.port.postMessage({ type: 'instrumentParamValue', inst: data.inst, param: data.param, value: val });
        break;
      }
      case 'dispose': this.cleanup(); break;
    }
  }

  /** Opens the edited song of a swap message with the listener's mix; SongSwap runs it silently up to the playing position. */
  openEdited(data) {
    if (!data.moduleData) return false;
    const bytes = new Uint8Array(data.moduleData);
    const ptr = this.module._malloc(bytes.length);
    if (!ptr) { this.port.postMessage({ type: 'error', message: 'malloc failed for module data' }); return false; }
    this.module.HEAPU8.set(bytes, ptr);
    this.handle = this.module._ftm_create(ptr, bytes.length, sampleRate);
    this.module._free(ptr);
    if (!this.handle) { this.port.postMessage({ type: 'error', message: 'swapModule: ftm_create failed' }); return false; }
    if (this.subsong > 0) this.module._ftm_select_subsong(this.handle, this.subsong);
    if (this.muteMask !== null) this.module._ftm_set_channel_mask(this.handle, this.muteMask);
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
      if (jsCode && !globalThis.createFaceTheMusic) {
        const wrappedCode = jsCode + '\nreturn createFaceTheMusic;';
        const factory = new Function(wrappedCode);
        const result = factory();
        if (typeof result === 'function') globalThis.createFaceTheMusic = result;
        else { this.port.postMessage({ type: 'error', message: 'Failed to load JS module' }); return; }
      }
      if (typeof globalThis.createFaceTheMusic !== 'function') { this.port.postMessage({ type: 'error', message: 'createFaceTheMusic factory not available' }); return; }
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
      try { this.module = await globalThis.createFaceTheMusic(config); } finally { WebAssembly.instantiate = origInstantiate; }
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
    if (this.module && this.handle) { this.module._ftm_destroy(this.handle); this.handle = 0; }
    if (this.module) {
      if (this.interleavedPtr) { this.module._free(this.interleavedPtr); this.interleavedPtr = 0; }
      for (let i = 0; i < 4; i++) { if (this.chPtrs[i]) { this.module._free(this.chPtrs[i]); this.chPtrs[i] = 0; } }
    }
    this.interleavedBuf = null; this.chBufs = null; this.module = null; this.initialized = false; this.playing = false; this.lastHeapBuffer = null;
  }

  /** Posts the row the replayer plays when it changes; the grid follows it (NativeEngineRouting onPositionUpdate). */
  postPosition() {
    const row = this.module._ftm_get_play_row ? this.module._ftm_get_play_row(this.handle) : -1;
    if (row < 0) return;
    const songPos = this.module._ftm_get_play_pos(this.handle);
    if (songPos === this._lastSongPos && row === this._lastRow) return;
    this._lastSongPos = songPos;
    this._lastRow = row;
    this.port.postMessage({ type: 'position', songPos, row });
  }

  process(inputs, outputs) {
    this.songSwap.step();
    if (!this.initialized || !this.module || !this.handle || (!this.playing && !this.keyHeld)) return true;
    const output = outputs[0];
    if (!output || output.length < 2) return true;
    const outputL = output[0], outputR = output[1];
    if (!outputL || !outputR) return true;
    const numSamples = Math.min(outputL.length, this.bufferSize);
    this.updateBufferViews();
    if (!this.chBufs) return true;

    // Render per-channel
    const rendered = this.renderVoices(numSamples);
    // A held key stops the song, so its frames are not song time.
    if (rendered > 0 && !this.keyHeld) this.framesPlayed += rendered;

    if (rendered > 0) {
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

    if (this.playing) this.postPosition();
    if (this.module._ftm_has_ended(this.handle)) this.port.postMessage({ type: 'songEnd' });
    return true;
  }
}
registerProcessor('facethemusic-processor', FaceTheMusicProcessor);
