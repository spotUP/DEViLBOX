/**
 * Monotone.worklet.js — AudioWorklet processor for Monotone WASM replayer
 * Mono PC-speaker output (same sample on both sides).
 */
const MT_TRACKS = 12; // MAX_CHANNELS in monotone-wasm/src/monotone.c

class MonotoneProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.handle = 0;
        this.interleavedPtr = 0;
    this.interleavedBuf = null;
    this.initialized = false;
    this.playing = false;
    this.bufferSize = 128;
    this.lastHeapBuffer = null;
    this.initializing = false;
    this.lastReport = -1;
    // Per-track dub sends + isolation slots (worklets/channel-outputs.js).
    this._outs = globalThis.DevilboxChannelOutputs ? new globalThis.DevilboxChannelOutputs() : null;
    this.voicesPtr = 0;
    this.voiceBufs = null;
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
        if (!this.module) { this.port.postMessage({ type: 'error', message: 'Monotone player not initialised' }); break; }
        try {
          if (this.handle) { this.module._mt_destroy(this.handle); this.handle = 0; }
          const uint8Data = new Uint8Array(data.moduleData);
          const wasmPtr = this.module._malloc(uint8Data.length);
          if (!wasmPtr) { this.port.postMessage({ type: 'error', message: 'malloc failed' }); return; }
          this.module.HEAPU8.set(uint8Data, wasmPtr);
          this.handle = this.module._mt_create(wasmPtr, uint8Data.length, sampleRate);
          this.module._free(wasmPtr);
          if (!this.handle) { this.port.postMessage({ type: 'error', message: 'mt_create failed (unsupported format)' }); return; }
          const subsongCount = 1;
          this.playing = false;
          this.port.postMessage({ type: 'moduleLoaded', subsongCount, channels: 1 });
        } catch (error) { this.port.postMessage({ type: 'error', message: error.message }); }
        break;
      }
      case 'replaceModule': {
        // An edited module's tracks swapped in while it plays; every voice keeps its row.
        if (!this.module || !this.handle) break;
        const bytes = new Uint8Array(data.moduleData);
        const ptr = this.module._malloc(bytes.length);
        if (!ptr) break;
        this.module.HEAPU8.set(bytes, ptr);
        if (!this.module._mt_replace_song(this.handle, ptr, bytes.length)) this.port.postMessage({ type: 'error', message: 'mt_replace_song refused the edited module' });
        this.module._free(ptr);
        break;
      }
      case 'play': this.playing = true; this.lastReport = -1; if (this._outs && this.handle && this.module) { this.updateBufferViews(); this._outs.discardSeek((n) => this.module._mt_render_voices(this.handle, this.interleavedPtr, this.voicesPtr, n), this.bufferSize); } break;
      case 'stop':
        this.playing = false;
        if (this.handle) this.module._mt_restart(this.handle);
        this.port.postMessage({ type: 'stopped' });
        break;
      case 'pause': this.playing = !this.playing; break;
      // Keyboard preview: the speaker sounds the key (C mt_key) and the song tick holds until noteOff.
      case 'noteOn': if (this.handle) { this.module._mt_key(this.handle, data.period | 0); this.keyHeld = true; } break;
      case 'noteOff': if (this.handle) this.module._mt_key(this.handle, 0); this.keyHeld = false; break;
      case 'setChannelMask': if (this.handle) this.module._mt_set_channel_mask(this.handle, data.mask); break;
      case 'setCell':
        // cell: the 16-bit MONOTONE cell word (note<<9 | effect<<6 | data)
        if (this.handle) this.module._mt_set_cell(this.handle, data.pattern, data.row, data.channel, data.cell);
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
      if (jsCode && !globalThis.createMonotone) {
        const wrappedCode = jsCode + '\nreturn createMonotone;';
        const factory = new Function(wrappedCode);
        const result = factory();
        if (typeof result === 'function') globalThis.createMonotone = result;
        else { this.port.postMessage({ type: 'error', message: 'Failed to load JS module' }); return; }
      }
      if (typeof globalThis.createMonotone !== 'function') { this.port.postMessage({ type: 'error', message: 'createMonotone factory not available' }); return; }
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
      try { this.module = await globalThis.createMonotone(config); } finally { WebAssembly.instantiate = origInstantiate; }
      if (!this.module.wasmMemory && capturedMemory) this.module.wasmMemory = capturedMemory;
      // Interleaved stereo output buffer (PC speaker is mono: same sample both sides)
      const frameBytes = this.bufferSize * 4; // float32
      this.interleavedPtr = this.module._malloc(this.bufferSize * 2 * 4);
      // Per-track share of the speaker (mt_render_voices): MAX_CHANNELS (12) mono buffers.
      this.voicesPtr = this.module._malloc(MT_TRACKS * frameBytes);
      if (!this.interleavedPtr || !this.voicesPtr) { this.port.postMessage({ type: 'error', message: 'malloc failed for output buffer' }); return; }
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
      this.voiceBufs = [];
      for (let t = 0; t < MT_TRACKS; t++) this.voiceBufs[t] = new Float32Array(heapF32.buffer, this.voicesPtr + t * this.bufferSize * 4, this.bufferSize);
      this.lastHeapBuffer = heapF32.buffer;
    }
  }

  cleanup() {
    if (this.module && this.handle) { this.module._mt_destroy(this.handle); this.handle = 0; }
    if (this.module) {
      if (this.interleavedPtr) { this.module._free(this.interleavedPtr); this.interleavedPtr = 0; }
      if (this.voicesPtr) { this.module._free(this.voicesPtr); this.voicesPtr = 0; }
    }
    this.interleavedBuf = null; this.voiceBufs = null; this.module = null; this.initialized = false; this.playing = false; this.lastHeapBuffer = null;
  }

  process(inputs, outputs) {
    if (!this.initialized || !this.module || !this.handle || (!this.playing && !this.keyHeld)) return true;
    const output = outputs[0];
    if (!output || output.length < 2) return true;
    const outputL = output[0], outputR = output[1];
    if (!outputL || !outputR) return true;
    const numSamples = Math.min(outputL.length, this.bufferSize);
    this.updateBufferViews();
    if (!this.interleavedBuf) return true;

    // Speaker mono into the first half of the interleaved buffer, each track's share into its voice buffer.
    const rendered = this.module._mt_render_voices(this.handle, this.interleavedPtr, this.voicesPtr, numSamples);
    const mono = this.interleavedBuf, o = this._outs;
    for (let i = 0; i < rendered; i++) { outputL[i] = mono[i]; outputR[i] = mono[i]; }
    if (o && this.voiceBufs) {
      // A track in an isolation slot leaves the speaker mix (its share is exactly the samples it sounded).
      for (let t = 0; t < MT_TRACKS; t++) {
        if (!o.isIsolated(t)) continue;
        const v = this.voiceBufs[t];
        for (let i = 0; i < rendered; i++) { outputL[i] -= v[i]; outputR[i] -= v[i]; }
      }
      // Centre (0.5 per side) at gain 2 = the main mix level on both sides; dub sends are mono already.
      o.write(outputs, this.voiceBufs, rendered, () => 0.5, 2, 1);
    }

    // The row the voices last read: song position and the row within it, the
    // player's own counters (act_get_position / act_get_row), reported when
    // they change.
    const position = this.module._mt_get_position(this.handle);
    const row = this.module._mt_get_row(this.handle);
    const key = position * 65536 + row;
    if (key !== this.lastReport) {
      this.lastReport = key;
      this.port.postMessage({ type: 'position', position, row });
    }

    if (this.module._mt_has_ended(this.handle)) this.port.postMessage({ type: 'songEnd' });
    return true;
  }
}
registerProcessor('monotone-processor', MonotoneProcessor);
