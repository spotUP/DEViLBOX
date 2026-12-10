/**
 * SoundMon.worklet.js — AudioWorklet processor for SoundMon WASM replayer
 * Whole-song replayer with per-channel output for oscilloscope.
 */
class SoundMonProcessor extends AudioWorkletProcessor {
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
        if (!this.module) {
          // Answer every load: the engine waits for moduleLoaded or error before it reports loaded.
          this.port.postMessage({ type: 'error', message: 'SoundMon player not initialised' });
          break;
        }
        try {
          if (this.handle) { this.module._sm_destroy(this.handle); this.handle = 0; }
          const uint8Data = new Uint8Array(data.moduleData);
          const wasmPtr = this.module._malloc(uint8Data.length);
          if (!wasmPtr) { this.port.postMessage({ type: 'error', message: 'malloc failed' }); return; }
          this.module.HEAPU8.set(uint8Data, wasmPtr);
          this.handle = this.module._sm_create(wasmPtr, uint8Data.length, sampleRate);
          this.module._free(wasmPtr);
          if (!this.handle) { this.port.postMessage({ type: 'error', message: 'sm_create failed (unsupported format)' }); return; }
          const subsongCount = this.module._sm_subsong_count(this.handle);
          if (typeof data.subsong === 'number' && data.subsong > 0) this.module._sm_select_subsong(this.handle, data.subsong);
          this.playing = false;
          // A keyboard copy (the song plays on another engine): only the preview voice sounds; play never starts it.
          this.keyboardOnly = !!data.keyboardOnly;
          this.port.postMessage({ type: 'moduleLoaded', subsongCount, channels: 4, keyboardOnly: this.keyboardOnly });
        } catch (error) { this.port.postMessage({ type: 'error', message: error.message }); }
        break;
      }
      case 'play': if (this.keyboardOnly) break; this.playing = true; if (this._outs && this.handle && this.module) this._outs.discardSeek((n) => this.module._sm_render_multi(this.handle, this.chPtrs[0], this.chPtrs[1], this.chPtrs[2], this.chPtrs[3], n), this.bufferSize); this._lastSongPos = -1; this._lastRow = -1; break;
      case 'stop':
        this.playing = false;
        if (this.handle) this.module._sm_select_subsong(this.handle, 0);
        this.port.postMessage({ type: 'stopped' });
        break;
      case 'pause': if (!this.keyboardOnly) this.playing = !this.playing; break;
      case 'setSubsong': if (this.handle) this.module._sm_select_subsong(this.handle, data.subsong); break;
      case 'setChannelMask': if (this.handle) this.module._sm_set_channel_mask(this.handle, data.mask); break;
      case 'setTrackCell': { if (this.handle && this.module._sm_set_cell) { this.module._sm_set_cell(this.handle, data.index, data.row, data.note, data.instrument, data.effect, data.effectArg); } break; }      case 'setInstrumentParam': {        if (this.handle && this.module._sm_set_instrument_param) {          var pLen = this.module.lengthBytesUTF8(data.param) + 1;          var pPtr = this.module._malloc(pLen);          this.module.stringToUTF8(data.param, pPtr, pLen);          this.module._sm_set_instrument_param(this.handle, data.instrument, pPtr, data.value);          this.module._free(pPtr);        }        break;      }      // Keyboard preview: the replayer's own fifth voice (sm_preview_note_on).
      case 'previewNoteOn':
        if (this.handle && this.module._sm_preview_note_on) {
          this.module._sm_preview_note_on(this.handle, data.instrument | 0, data.note | 0, typeof data.volume === 'number' ? data.volume | 0 : -1);
        }
        break;
      case 'previewNoteOff':
        if (this.handle && this.module._sm_preview_note_off) this.module._sm_preview_note_off(this.handle);
        break;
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
      if (jsCode && !globalThis.createSoundMon) {
        const wrappedCode = jsCode + '\nreturn createSoundMon;';
        const factory = new Function(wrappedCode);
        const result = factory();
        if (typeof result === 'function') globalThis.createSoundMon = result;
        else { this.port.postMessage({ type: 'error', message: 'Failed to load JS module' }); return; }
      }
      if (typeof globalThis.createSoundMon !== 'function') { this.port.postMessage({ type: 'error', message: 'createSoundMon factory not available' }); return; }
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
      try { this.module = await globalThis.createSoundMon(config); } finally { WebAssembly.instantiate = origInstantiate; }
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
    if (this.module && this.handle) { this.module._sm_destroy(this.handle); this.handle = 0; }
    if (this.module) {
      if (this.interleavedPtr) { this.module._free(this.interleavedPtr); this.interleavedPtr = 0; }
      for (let i = 0; i < 4; i++) { if (this.chPtrs[i]) { this.module._free(this.chPtrs[i]); this.chPtrs[i] = 0; } }
    }
    this.previewPtr = 0;
    this.interleavedBuf = null; this.chBufs = null; this.module = null; this.initialized = false; this.playing = false; this.lastHeapBuffer = null;
  }

  // The keyboard preview voice, added to the output (the song may be silent).
  mixPreview(outputL, outputR, numSamples) {
    const m = this.module;
    if (!this.handle || !m._sm_preview_active || !m._sm_preview_active(this.handle)) return;
    if (!this.previewPtr) this.previewPtr = m._malloc(this.bufferSize * 2 * 4);
    const heap = m.HEAPF32 || new Float32Array(m.wasmMemory.buffer);
    const lo = this.previewPtr >> 2;
    m._sm_render_preview(this.handle, this.previewPtr, this.previewPtr + this.bufferSize * 4, numSamples);
    const ro = lo + this.bufferSize;
    for (let i = 0; i < numSamples; i++) { outputL[i] += heap[lo + i]; outputR[i] += heap[ro + i]; }
  }

  process(inputs, outputs) {
    if (!this.initialized || !this.module || !this.handle) return true;
    if (!this.playing) {
      const out = outputs[0];
      if (out && out.length >= 2 && out[0] && out[1]) {
        out[0].fill(0); out[1].fill(0);
        this.mixPreview(out[0], out[1], Math.min(out[0].length, this.bufferSize));
      }
      return true;
    }
    const output = outputs[0];
    if (!output || output.length < 2) return true;
    const outputL = output[0], outputR = output[1];
    if (!outputL || !outputR) return true;
    const numSamples = Math.min(outputL.length, this.bufferSize);
    this.updateBufferViews();
    if (!this.chBufs) return true;

    // Render per-channel
    const rendered = this.module._sm_render_multi(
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

    this.mixPreview(outputL, outputR, numSamples);

    // Playhead: the step and row the music is on, posted when they change (the engine's
    // onPositionUpdate; the grid is songPositions x rows).
    const playRow = this.module._sm_get_play_row(this.handle);
    if (playRow >= 0) {
      const songPos = this.module._sm_get_play_step(this.handle);
      if (songPos !== this._lastSongPos || playRow !== this._lastRow) {
        this._lastSongPos = songPos; this._lastRow = playRow;
        this.port.postMessage({ type: 'position', songPos, row: playRow });
      }
    }
    if (this.module._sm_has_ended(this.handle)) this.port.postMessage({ type: 'songEnd' });
    return true;
  }
}
registerProcessor('soundmon-processor', SoundMonProcessor);
