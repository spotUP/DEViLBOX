/**
 * RonKlaren.worklet.js — AudioWorklet processor for RonKlaren WASM replayer
 * Whole-song replayer with per-channel output for oscilloscope.
 */
class RonKlarenProcessor extends AudioWorkletProcessor {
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
    this.port.onmessage = (event) => { this.handleMessage(event.data); };
  }

  async handleMessage(data) {
    if (this._outs && this._outs.handleMessage(data)) return;
    if (data.type !== 'init' && !this.module && this.initializing) return;
    switch (data.type) {
      case 'init':
        await this.initWasm(data.sampleRate, data.wasmBinary, data.jsCode);
        break;
      case 'loadModule': {
        if (!this.module) break;
        try {
          if (this.handle) { this.module._rk_destroy(this.handle); this.handle = 0; }
          const uint8Data = new Uint8Array(data.moduleData);
          const wasmPtr = this.module._malloc(uint8Data.length);
          if (!wasmPtr) { this.port.postMessage({ type: 'error', message: 'malloc failed' }); return; }
          this.module.HEAPU8.set(uint8Data, wasmPtr);
          this.handle = this.module._rk_create(wasmPtr, uint8Data.length, sampleRate);
          this.module._free(wasmPtr);
          if (!this.handle) { this.port.postMessage({ type: 'error', message: 'rk_create failed (unsupported format)' }); return; }
          const subsongCount = this.module._rk_subsong_count(this.handle);
          this.subsong = typeof data.subsong === 'number' && data.subsong > 0 ? data.subsong : 0;
          if (this.subsong) this.module._rk_select_subsong(this.handle, this.subsong);
          this.playing = false;
          this.keyUsed = false;
          this.port.postMessage({ type: 'moduleLoaded', subsongCount, channels: 4 });
        } catch (error) { this.port.postMessage({ type: 'error', message: error.message }); }
        break;
      }
      case 'play':
        // A key froze the song: restart it from its top.
        if (this.keyUsed && this.handle) { this.keyUsed = false; this.module._rk_select_subsong(this.handle, this.subsong || 0); }
        this.playing = true; if (this._outs && this.handle && this.module) this._outs.discardSeek((n) => this.module._rk_render_multi(this.handle, this.chPtrs[0], this.chPtrs[1], this.chPtrs[2], this.chPtrs[3], n), this.bufferSize); break;
      case 'stop':
        this.playing = false;
        this.keyUsed = false;
        if (this.handle) this.module._rk_select_subsong(this.handle, 0);
        this.port.postMessage({ type: 'stopped' });
        break;
      case 'pause': this.playing = !this.playing; break;
      case 'setSubsong': if (this.handle) { this.subsong = data.subsong; this.keyUsed = false; this.module._rk_select_subsong(this.handle, data.subsong); } break;
      case 'noteOn':
        // Keyboard (rk_key, a voice per 0-based instrument, Amiga period): the first key freezes the song.
        if (this.handle && this.module._rk_key(this.handle, data.instrument, data.period) === 1) { this.keyUsed = true; this.playing = true; }
        break;
      case 'noteOff':
        if (this.handle && this.keyUsed) this.module._rk_key(this.handle, data.instrument ?? -1, 0); // no instrument: every key
        break;
      case 'getInstrumentCount':
        if (this.handle) this.port.postMessage({ type: 'instrumentCount', count: this.module._rk_get_instrument_count(this.handle) });
        break;
      case 'getInstrumentParam': {
        if (!this.handle) break;
        const len = this.module.lengthBytesUTF8(data.param) + 1;
        const ptr = this.module._malloc(len);
        this.module.stringToUTF8(data.param, ptr, len);
        this.port.postMessage({ type: 'instrumentParamValue', inst: data.inst, param: data.param, value: this.module._rk_get_instrument_param(this.handle, data.inst, ptr) });
        this.module._free(ptr);
        break;
      }
      case 'setChannelMask': if (this.handle) this.module._rk_set_channel_mask(this.handle, data.mask); break;
      case 'setCell': {        if (this.handle && this.module._rk_set_cell) {          this.module._rk_set_cell(this.handle, data.position, data.channel, data.offset, data.note);        }        break;      }      case 'setTrackByte': {        if (this.handle && this.module._rk_set_track_byte) {          this.module._rk_set_track_byte(this.handle, data.offset, data.value);        }        break;      }      case 'setInstrumentParam': {        if (this.handle && this.module._rk_set_instrument_param) {          var pLen = this.module.lengthBytesUTF8(data.param) + 1;          var pPtr = this.module._malloc(pLen);          this.module.stringToUTF8(data.param, pPtr, pLen);          this.module._rk_set_instrument_param(this.handle, data.instrument, pPtr, data.value);          this.module._free(pPtr);        }        break;      }      case 'dispose': this.cleanup(); break;
    }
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
      if (jsCode && !globalThis.createRonKlaren) {
        const wrappedCode = jsCode + '\nreturn createRonKlaren;';
        const factory = new Function(wrappedCode);
        const result = factory();
        if (typeof result === 'function') globalThis.createRonKlaren = result;
        else { this.port.postMessage({ type: 'error', message: 'Failed to load JS module' }); return; }
      }
      if (typeof globalThis.createRonKlaren !== 'function') { this.port.postMessage({ type: 'error', message: 'createRonKlaren factory not available' }); return; }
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
      try { this.module = await globalThis.createRonKlaren(config); } finally { WebAssembly.instantiate = origInstantiate; }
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
    if (this.module && this.handle) { this.module._rk_destroy(this.handle); this.handle = 0; }
    if (this.module) {
      if (this.interleavedPtr) { this.module._free(this.interleavedPtr); this.interleavedPtr = 0; }
      for (let i = 0; i < 4; i++) { if (this.chPtrs[i]) { this.module._free(this.chPtrs[i]); this.chPtrs[i] = 0; } }
    }
    this.interleavedBuf = null; this.chBufs = null; this.module = null; this.initialized = false; this.playing = false; this.lastHeapBuffer = null;
  }

  process(inputs, outputs) {
    if (!this.initialized || !this.module || !this.handle || !this.playing) return true;
    const output = outputs[0];
    if (!output || output.length < 2) return true;
    const outputL = output[0], outputR = output[1];
    if (!outputL || !outputR) return true;
    const numSamples = Math.min(outputL.length, this.bufferSize);
    this.updateBufferViews();
    if (!this.chBufs) return true;

    // Render per-channel
    const rendered = this.module._rk_render_multi(
      this.handle, this.chPtrs[0], this.chPtrs[1], this.chPtrs[2], this.chPtrs[3], numSamples);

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

    // The replayer's song tick count for the grid follow (RonKlarenEngine maps it to a grid row,
    // src/lib/tracker/tickGridPosition.ts): the playhead runs on the audio clock, not the TS scheduler.
    if (!this.keyUsed) {
      const ticks = this.module._rk_tick_count(this.handle) >>> 0;
      if (ticks !== this.lastTicks) { this.lastTicks = ticks; this.port.postMessage({ type: 'position', ticks }); }
    }
    if (!this.keyUsed && this.module._rk_has_ended(this.handle)) this.port.postMessage({ type: 'songEnd' });
    return true;
  }
}
registerProcessor('ronklaren-processor', RonKlarenProcessor);
