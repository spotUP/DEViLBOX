/**
 * SoundControl.worklet.js — AudioWorklet processor for SoundControl WASM replayer
 * Whole-song replayer with per-channel output for oscilloscope.
 */
class SoundControlProcessor extends AudioWorkletProcessor {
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
    this.noteStartsPtr = 0; this.postedStarts = [0, 0, 0, 0]; this.peaks = [0, 0, 0, 0]; this.levelCounter = 0;
    this.framesPlayed = 0; this.postedTick = -1;      // frames the song has rendered since it last started: a swapped-in module catches up to here
    this.channelMask = null;
    this.subsong = 0;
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
        if (!this.module) {
          // Answer every load: the engine waits for moduleLoaded or error before it reports loaded.
          this.port.postMessage({ type: 'error', message: 'SoundControl player not initialised' });
          break;
        }
        try {
          if (this.handle) { this.module._sc_destroy(this.handle); this.handle = 0; }
          const uint8Data = new Uint8Array(data.moduleData);
          const wasmPtr = this.module._malloc(uint8Data.length);
          if (!wasmPtr) { this.port.postMessage({ type: 'error', message: 'malloc failed' }); return; }
          this.module.HEAPU8.set(uint8Data, wasmPtr);
          this.handle = this.module._sc_create(wasmPtr, uint8Data.length, sampleRate);
          this.module._free(wasmPtr);
          if (!this.handle) { this.port.postMessage({ type: 'error', message: 'sc_create failed (unsupported format)' }); return; }
          const subsongCount = this.module._sc_subsong_count(this.handle);
          if (typeof data.subsong === 'number' && data.subsong > 0) this.module._sc_select_subsong(this.handle, data.subsong);
          this.playing = false;
          this.framesPlayed = 0; this.postedTick = -1;
          this.subsong = typeof data.subsong === 'number' && data.subsong > 0 ? data.subsong : 0;
          this.port.postMessage({ type: 'moduleLoaded', subsongCount, channels: 4 });
        } catch (error) { this.port.postMessage({ type: 'error', message: error.message }); }
        break;
      }
      case 'play': this.playing = true; this.keyHeld = false; if (this.handle) this.module._sc_key(this.handle, 0, -1); if (this._outs && this.handle && this.module) this._outs.discardSeek((n) => this.module._sc_render_multi(this.handle, this.chPtrs[0], this.chPtrs[1], this.chPtrs[2], this.chPtrs[3], n), this.bufferSize); break;
      case 'stop':
        this.playing = false;
        if (this.handle) this.module._sc_select_subsong(this.handle, this.subsong || 0);
        this.framesPlayed = 0; this.postedTick = -1;
        this.port.postMessage({ type: 'stopped' });
        break;
      case 'pause': this.playing = !this.playing; break;
      // Keyboard preview: voice 0 plays the instrument (C sc_key) and the song holds; noteOff starts the
      // envelope release and rendering goes on until the C side reports the key voice done.
      case 'noteOn': if (this.handle) { this.keyHeld = this.module._sc_key(this.handle, data.instrument | 0, data.period | 0) !== 0; } break;
      case 'noteOff': if (this.handle) this.module._sc_key(this.handle, 0, 0); break;
      case 'setSubsong': if (this.handle) this.module._sc_select_subsong(this.handle, data.subsong); break;
      case 'setChannelMask': this.channelMask = data.mask; if (this.handle) this.module._sc_set_channel_mask(this.handle, data.mask); break;
      case 'swapModule': this.swapModule(data.moduleData, data.subsong); break;
      case 'setCell': {        if (this.handle && this.module._sc_set_cell) {          this.module._sc_set_cell(this.handle, data.index, data.row, data.channel, data.note, data.instrument, data.effect, data.effectArg);        }        break;      }      case 'setInstrumentParam': {        if (this.handle && this.module._sc_set_instrument_param) {          var pLen = this.module.lengthBytesUTF8(data.param) + 1;          var pPtr = this.module._malloc(pLen);          this.module.stringToUTF8(data.param, pPtr, pLen);          this.module._sc_set_instrument_param(this.handle, data.instrument, pPtr, data.value);          this.module._free(pPtr);        }        break;      }            case 'getInstrumentParam': {
        if (!this.handle || !this.module) break;
        const m = this.module;
        const fn = m._sc_get_instrument_param;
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
      if (jsCode && !globalThis.createSoundControl) {
        const wrappedCode = jsCode + '\nreturn createSoundControl;';
        const factory = new Function(wrappedCode);
        const result = factory();
        if (typeof result === 'function') globalThis.createSoundControl = result;
        else { this.port.postMessage({ type: 'error', message: 'Failed to load JS module' }); return; }
      }
      if (typeof globalThis.createSoundControl !== 'function') { this.port.postMessage({ type: 'error', message: 'createSoundControl factory not available' }); return; }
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
      try { this.module = await globalThis.createSoundControl(config); } finally { WebAssembly.instantiate = origInstantiate; }
      if (!this.module.wasmMemory && capturedMemory) this.module.wasmMemory = capturedMemory;
      // Allocate interleaved stereo + 4 per-channel mono buffers
      const frameBytes = this.bufferSize * 4; // float32
      this.interleavedPtr = this.module._malloc(this.bufferSize * 2 * 4);
      for (let i = 0; i < 4; i++) this.chPtrs[i] = this.module._malloc(frameBytes);
      this.noteStartsPtr = this.module._malloc(16);
      if (!this.interleavedPtr) { this.port.postMessage({ type: 'error', message: 'malloc failed for output buffer' }); return; }
      this.updateBufferViews();
      this.initialized = true;
      this.initializing = false;
      this.port.postMessage({ type: 'ready' });
    } catch (error) { this.initializing = false; this.port.postMessage({ type: 'error', message: error.message }); }
  }

  /**
   * An edited module takes the place of the playing one without a restart (G24). The replayer is deterministic, so the new
   * module is run silently for the frames the song has already played, in the blocks it was played in; from there it is the
   * edited module played from the start, at the position the listener is at. The old handle plays until the swap, so the
   * output never goes silent; the catch-up costs one render of the song so far.
   */
  swapModule(moduleData, subsong) {
    if (!this.module || !this.handle || !moduleData) return;
    const bytes = new Uint8Array(moduleData);
    const ptr = this.module._malloc(bytes.length);
    if (!ptr) { this.port.postMessage({ type: 'error', message: 'malloc failed' }); return; }
    this.module.HEAPU8.set(bytes, ptr);
    const fresh = this.module._sc_create(ptr, bytes.length, sampleRate);
    this.module._free(ptr);
    if (!fresh) { this.port.postMessage({ type: 'error', message: 'swapModule: sc_create failed' }); return; }
    const tune = typeof subsong === 'number' && subsong > 0 ? subsong : (this.subsong || 0);
    if (tune > 0) this.module._sc_select_subsong(fresh, tune);
    if (this.channelMask !== null) this.module._sc_set_channel_mask(fresh, this.channelMask);
    let left = this.framesPlayed;
    while (left > 0) {
      const n = Math.min(this.bufferSize, left);
      this.module._sc_render_multi(fresh, this.chPtrs[0], this.chPtrs[1], this.chPtrs[2], this.chPtrs[3], n);
      left -= n;
    }
    const old = this.handle;
    this.handle = fresh;
    this.module._sc_destroy(old);
    this.port.postMessage({ type: 'moduleSwapped', frames: this.framesPlayed });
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
    if (this.module && this.handle) { this.module._sc_destroy(this.handle); this.handle = 0; }
    if (this.module) {
      if (this.interleavedPtr) { this.module._free(this.interleavedPtr); this.interleavedPtr = 0; }
      for (let i = 0; i < 4; i++) { if (this.chPtrs[i]) { this.module._free(this.chPtrs[i]); this.chPtrs[i] = 0; } }
      if (this.noteStartsPtr) { this.module._free(this.noteStartsPtr); this.noteStartsPtr = 0; }
    }
    this.interleavedBuf = null; this.chBufs = null; this.module = null; this.initialized = false; this.playing = false; this.lastHeapBuffer = null;
  }

  process(inputs, outputs) {
    if (!this.initialized || !this.module || !this.handle) return true;
    if (!this.playing && this.keyHeld && !this.module._sc_key_active(this.handle)) this.keyHeld = false;
    if (!this.playing && !this.keyHeld) return true;
    const output = outputs[0];
    if (!output || output.length < 2) return true;
    const outputL = output[0], outputR = output[1];
    if (!outputL || !outputR) return true;
    const numSamples = Math.min(outputL.length, this.bufferSize);
    this.updateBufferViews();
    if (!this.chBufs) return true;

    // Render per-channel
    const rendered = this.module._sc_render_multi(
      this.handle, this.chPtrs[0], this.chPtrs[1], this.chPtrs[2], this.chPtrs[3], numSamples);

    if (rendered > 0) {
      this.framesPlayed += rendered;
      // The song's clock for the playhead: one post per 50 Hz player tick, stamped with the block's audio time.
      const tick = Math.floor(this.framesPlayed / (sampleRate / 50));
      if (tick !== this.postedTick) { this.postedTick = tick; this.port.postMessage({ type: 'position', frames: this.framesPlayed, audioTime: currentTime }); }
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

      // Channel meters: peak level per voice and the replayer's cumulative note starts, stamped with
      // the block's audio time. Posted on the block a note starts (the meters and the AV sync probe
      // place it to within one 128-frame block of its tick) and every 8 blocks for the levels.
      for (let c = 0; c < 4; c++) { const b = this.chBufs[c]; let p = this.peaks[c]; for (let i = 0; i < rendered; i++) { const v = Math.abs(b[i]); if (v > p) p = v; } this.peaks[c] = p; }
      if (this.noteStartsPtr) {
        this.module._sc_get_note_start_counts(this.handle, this.noteStartsPtr, 4);
        const noteStarts = Array.from(new Uint32Array(this.module.HEAPU8.buffer, this.noteStartsPtr, 4));
        const started = noteStarts.some((n, c) => n !== this.postedStarts[c]);
        if (started || ++this.levelCounter >= 8) {
          this.levelCounter = 0;
          this.postedStarts = noteStarts;
          // Voices mix at 0.5 full scale: report 0..1.
          this.port.postMessage({ type: 'chLevels', levels: this.peaks.map((p) => Math.min(1, p * 2)), noteStarts, audioTime: currentTime });
          this.peaks = [0, 0, 0, 0];
        }
      }

      // Every sample of each voice, for the oscilloscopes and the per-channel
      // role classifiers (worklets/channel-stream.js).
      if (o) o.write(outputs, this.chBufs, rendered, (ch) => (ch === 1 || ch === 2 ? 1 : 0));

      if (globalThis.DevilboxChannelStream) {
        this._stream ||= new globalThis.DevilboxChannelStream(this.port, sampleRate, 1024, 0.5) /* Paula voices at mix level, 0.5 full scale */;
        this._stream.writeFloat32(this.chBufs.slice(0, 4), rendered);
      }
    }

    if (this.module._sc_has_ended(this.handle)) this.port.postMessage({ type: 'songEnd' });
    return true;
  }
}
registerProcessor('soundcontrol-processor', SoundControlProcessor);
