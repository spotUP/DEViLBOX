/**
 * InStereo1.worklet.js — AudioWorklet processor for InStereo1 WASM replayer
 * Whole-song replayer with per-channel output for oscilloscope.
 */
class InStereo1Processor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.handle = 0;
    this.previewHandle = 0;   // a second copy of the module that plays keyboard notes, whether or not the song plays
    this.previewPtr = 0;      // mono buffer the preview renders into
    this.previewKey = null;   // the module bytes the preview copy was made from
    this.chPtrs = [0, 0, 0, 0];
    this.interleavedPtr = 0;
    this.interleavedBuf = null;
    this.initialized = false;
    this.playing = false;
    this.bufferSize = 128;
    this.framesPlayed = 0;    // frames the song rendered since it started: a swapped-in module catches up to here
    this.subsong = 0;
    this.muteMask = null;
    this.lastHeapBuffer = null;
    this.initializing = false;
    this.lastPosPattern = -1;
    this.lastPosRow = -1;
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
        if (!this.module) { this.port.postMessage({ type: 'error', message: 'InStereo 1 player not initialised' }); break; }
        try {
          if (this.handle) { this.module._is1_destroy(this.handle); this.handle = 0; }
          const uint8Data = new Uint8Array(data.moduleData);
          const wasmPtr = this.module._malloc(uint8Data.length);
          if (!wasmPtr) { this.port.postMessage({ type: 'error', message: 'malloc failed' }); return; }
          this.module.HEAPU8.set(uint8Data, wasmPtr);
          this.handle = this.module._is1_create(wasmPtr, uint8Data.length, sampleRate);
          this.module._free(wasmPtr);
          if (!this.handle) { this.port.postMessage({ type: 'error', message: 'is1_create failed (unsupported format)' }); return; }
          const subsongCount = this.module._is1_subsong_count(this.handle);
          if (typeof data.subsong === 'number' && data.subsong > 0) this.module._is1_select_subsong(this.handle, data.subsong);
          this.subsong = typeof data.subsong === 'number' ? data.subsong : 0;
          this.framesPlayed = 0;
          this.muteMask = null;
          this.playing = false;
          this.port.postMessage({ type: 'moduleLoaded', subsongCount, channels: 4 });
        } catch (error) { this.port.postMessage({ type: 'error', message: error.message }); }
        break;
      }
      case 'swapModule': this.swapModule(data.moduleData); break;
      case 'previewLoad': this.previewLoad(data.buffer); break;
      case 'noteOn': if (this.previewHandle) this.module._is1_preview_note(this.previewHandle, data.instrument, data.note); break;
      case 'noteOff': if (this.previewHandle) this.module._is1_preview_stop(this.previewHandle); break;
      case 'play': this.playing = true; if (this._outs && this.handle && this.module) this._outs.discardSeek((n) => this.module._is1_render_multi(this.handle, this.chPtrs[0], this.chPtrs[1], this.chPtrs[2], this.chPtrs[3], n), this.bufferSize); this.lastPosPattern = -1; this.lastPosRow = -1; break;
      case 'stop':
        this.playing = false;
        this.framesPlayed = 0;
        this.subsong = 0;
        if (this.handle) this.module._is1_select_subsong(this.handle, 0);
        this.port.postMessage({ type: 'stopped' });
        break;
      case 'pause': this.playing = !this.playing; break;
      case 'setSubsong': if (this.handle) { this.module._is1_select_subsong(this.handle, data.subsong); this.subsong = data.subsong; this.framesPlayed = 0; } break;
      case 'setChannelMask': this.muteMask = data.mask; if (this.handle) this.module._is1_set_channel_mask(this.handle, data.mask); break;
            case 'setInstrumentParam': {        if (this.handle && this.module._is1_set_instrument_param) {          var pLen = this.module.lengthBytesUTF8(data.param) + 1;          var pPtr = this.module._malloc(pLen);          this.module.stringToUTF8(data.param, pPtr, pLen);          this.module._is1_set_instrument_param(this.handle, data.instrument, pPtr, data.value);          this.module._free(pPtr);        }        break;      }      case 'dispose': this.cleanup(); break;
    }
  }

  /**
   * An edited module takes the place of the playing one without a restart. The new module is loaded as a second handle and run
   * silently for the frames already played, in the blocks they were played in (the replayer is deterministic); from there it is
   * the edited module played from the start, at the position the listener is at. The old handle is freed once the new one plays.
   */
  swapModule(moduleData) {
    if (!this.module || !moduleData) return;
    const bytes = new Uint8Array(moduleData);
    const ptr = this.module._malloc(bytes.length);
    if (!ptr) { this.port.postMessage({ type: 'error', message: 'malloc failed for module data' }); return; }
    this.module.HEAPU8.set(bytes, ptr);
    const handle = this.module._is1_create(ptr, bytes.length, sampleRate);
    this.module._free(ptr);
    if (!handle) { this.port.postMessage({ type: 'error', message: 'is1_create failed for the swapped module' }); return; }
    if (this.subsong > 0) this.module._is1_select_subsong(handle, this.subsong);
    if (this.muteMask !== null) this.module._is1_set_channel_mask(handle, this.muteMask);
    this.updateBufferViews();
    let left = this.framesPlayed;
    while (left > 0) {
      const n = Math.min(this.bufferSize, left);
      this.module._is1_render_multi(handle, this.chPtrs[0], this.chPtrs[1], this.chPtrs[2], this.chPtrs[3], n);
      left -= n;
    }
    if (this.handle) this.module._is1_destroy(this.handle);
    this.handle = handle;
    this.lastPosPattern = -1; this.lastPosRow = -1;
    this.port.postMessage({ type: 'moduleSwapped', frames: this.framesPlayed });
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
      if (jsCode && !globalThis.createInStereo1) {
        const wrappedCode = jsCode + '\nreturn createInStereo1;';
        const factory = new Function(wrappedCode);
        const result = factory();
        if (typeof result === 'function') globalThis.createInStereo1 = result;
        else { this.port.postMessage({ type: 'error', message: 'Failed to load JS module' }); return; }
      }
      if (typeof globalThis.createInStereo1 !== 'function') { this.port.postMessage({ type: 'error', message: 'createInStereo1 factory not available' }); return; }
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
      try { this.module = await globalThis.createInStereo1(config); } finally { WebAssembly.instantiate = origInstantiate; }
      if (!this.module.wasmMemory && capturedMemory) this.module.wasmMemory = capturedMemory;
      // Allocate interleaved stereo + 4 per-channel mono buffers
      const frameBytes = this.bufferSize * 4; // float32
      this.interleavedPtr = this.module._malloc(this.bufferSize * 2 * 4);
      for (let i = 0; i < 4; i++) this.chPtrs[i] = this.module._malloc(frameBytes);
      this.previewPtr = this.module._malloc(frameBytes);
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

  /** Make the preview copy of the module (the replayer plays the keys itself, apart from the song). */
  previewLoad(buffer) {
    if (!this.module || !buffer) return;
    if (this.previewKey === buffer && this.previewHandle) return;
    if (this.previewHandle) { this.module._is1_destroy(this.previewHandle); this.previewHandle = 0; }
    const bytes = new Uint8Array(buffer);
    const ptr = this.module._malloc(bytes.length);
    if (!ptr) return;
    this.module.HEAPU8.set(bytes, ptr);
    this.previewHandle = this.module._is1_create(ptr, bytes.length, sampleRate);
    this.module._free(ptr);
    this.previewKey = buffer;
    if (this.previewHandle) this.module._is1_preview_stop(this.previewHandle);
  }

  cleanup() {
    if (this.module && this.previewHandle) { this.module._is1_destroy(this.previewHandle); this.previewHandle = 0; this.previewKey = null; }
    if (this.module && this.handle) { this.module._is1_destroy(this.handle); this.handle = 0; }
    if (this.module) {
      if (this.interleavedPtr) { this.module._free(this.interleavedPtr); this.interleavedPtr = 0; }
      if (this.previewPtr) { this.module._free(this.previewPtr); this.previewPtr = 0; }
      for (let i = 0; i < 4; i++) { if (this.chPtrs[i]) { this.module._free(this.chPtrs[i]); this.chPtrs[i] = 0; } }
    }
    this.interleavedBuf = null; this.chBufs = null; this.module = null; this.initialized = false; this.playing = false; this.lastHeapBuffer = null;
  }

  /** Keyboard voice: the preview copy's channel 0, added to both sides (the song pans its channels hard). */
  addPreview(outputL, outputR, numSamples) {
    if (!this.previewHandle || !this.previewPtr) return;
    const m = this.module;
    m._is1_render_multi(this.previewHandle, this.previewPtr, 0, 0, 0, numSamples);
    const heap = m.HEAPF32 || new Float32Array(m.wasmMemory.buffer);
    const base = this.previewPtr >> 2;
    for (let i = 0; i < numSamples; i++) {
      const v = heap[base + i];
      outputL[i] += v;
      outputR[i] += v;
    }
  }

  process(inputs, outputs) {
    if (!this.initialized || !this.module) return true;
    const output = outputs[0];
    if (!output || output.length < 2) return true;
    const outputL = output[0], outputR = output[1];
    if (!outputL || !outputR) return true;
    const numSamples = Math.min(outputL.length, this.bufferSize);
    this.updateBufferViews();
    if (!this.chBufs) return true;
    const songPlays = this.handle && this.playing;
    if (!songPlays) {
      outputL.fill(0); outputR.fill(0);
      this.addPreview(outputL, outputR, numSamples);
      return true;
    }

    // Render per-channel
    const rendered = this.module._is1_render_multi(
      this.handle, this.chPtrs[0], this.chPtrs[1], this.chPtrs[2], this.chPtrs[3], numSamples);

    if (rendered > 0) {
      this.framesPlayed += rendered;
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

    // The replayer's own song position (the grid's pattern index) and row,
    // posted when either moves; the engine hands them to the pattern editor.
    if (this.module._is1_get_play_pattern) {
      const songPos = this.module._is1_get_play_pattern(this.handle);
      const row = this.module._is1_get_play_row(this.handle);
      if (songPos !== this.lastPosPattern || row !== this.lastPosRow) {
        this.lastPosPattern = songPos;
        this.lastPosRow = row;
        this.port.postMessage({ type: 'position', songPos, row });
      }
    }

    this.addPreview(outputL, outputR, rendered > 0 ? rendered : numSamples);
    if (this.module._is1_has_ended(this.handle)) this.port.postMessage({ type: 'songEnd' });
    return true;
  }
}
registerProcessor('instereo1-processor', InStereo1Processor);
