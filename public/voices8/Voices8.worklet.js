/**
 * Voices8.worklet.js - AudioWorklet processor for the 8 Voices (Shining 1989) WASM replayer
 * (voices8-wasm/src/voices8.cpp, transcribed from the editor's 68k code). The engine mixes at
 * 15625 Hz and holds each sample to the context rate. No live edits yet (no poke export).
 */
const V8_CHANNELS = 8; // CHANNELS in voices8-wasm/src/voices8.cpp
// Paula hard pan: pair p (channels 2p, 2p+1) plays on AUDp; AUD0 + AUD3 left, AUD1 + AUD2 right.
const V8_SIDE = [0, 0, 1, 1, 1, 1, 0, 0];

class Voices8Processor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.songBytes = null;
    this.pokes = [];
    this.open = false;
    this.initialized = false;
    this.initializing = false;
    this.playing = false;
    this.outPtr = 0;
    this.outBuf = null;
    this.lastHeapBuffer = null;
    this.lastPos = -1;
    this.ended = false;
    // Per-channel dub sends + isolation slots (worklets/channel-outputs.js).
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
        await this.initWasm(data.wasmBinary, data.jsCode);
        break;
      case 'loadModule':
        if (!this.module) break;
        this.songBytes = new Uint8Array(data.moduleData);
        this.pokes = [];
        this.playing = false;
        if (this.openSong()) this.port.postMessage({ type: 'moduleLoaded', channels: this.module._voices8_channels(), durationMs: this.module._voices8_duration_ms() });
        break;
      case 'poke': {
        // Live edit: file offset of a 4-byte pattern cell (voices8_cell_offset). Kept for a reopen.
        if (!this.module || !this.songBytes) break;
        const bytes = new Uint8Array(data.bytes);
        this.pokes.push({ offset: data.offset, bytes });
        if (this.open) this.applyPoke(data.offset, bytes);
        break;
      }
      case 'swapModule': {
        // Instrument edit while playing: the edited song (it carries the grid's pokes too) replaces the
        // playing one's bytes; position and sounding voices play on (voices8_set_song).
        if (!this.module) break;
        this.songBytes = new Uint8Array(data.moduleData);
        this.pokes = [];
        if (!this.open) { this.openSong(); break; }
        const m = this.module;
        const ptr = m._malloc(this.songBytes.length);
        m.HEAPU8.set(this.songBytes, ptr);
        const ok = m._voices8_set_song(ptr, this.songBytes.length);
        m._free(ptr);
        if (!ok) this.port.postMessage({ type: 'error', message: 'voices8_set_song refused the edited song' });
        break;
      }
      case 'play': this.playing = true; this.lastPos = -1; if (this.ended) this.openSong(); if (this._outs && this.open && this.module) { this.updateBufferViews(); this._outs.discardSeek((n) => this.module._voices8_render_voices(this.outPtr, this.voicesPtr, n), 128); } break;
      case 'stop':
        this.playing = false;
        this.openSong();
        this.port.postMessage({ type: 'stopped' });
        break;
      case 'pause': this.playing = !this.playing; break;
      case 'dispose': this.cleanup(); break;
    }
  }

  openSong() {
    const m = this.module;
    if (!m || !this.songBytes) return false;
    if (this.open) { m._voices8_close(); this.open = false; }
    const ptr = m._malloc(this.songBytes.length);
    if (!ptr) { this.port.postMessage({ type: 'error', message: 'malloc failed' }); return false; }
    m.HEAPU8.set(this.songBytes, ptr);
    const ok = m._voices8_open(ptr, this.songBytes.length, sampleRate);
    m._free(ptr);
    if (!ok) { this.port.postMessage({ type: 'error', message: 'voices8_open: ' + m.UTF8ToString(m._voices8_error()) }); return false; }
    this.open = true;
    for (const p of this.pokes) this.applyPoke(p.offset, p.bytes);
    this.ended = false;
    this.lastPos = -1;
    return true;
  }

  applyPoke(offset, bytes) {
    const ptr = this.module._malloc(bytes.length);
    this.module.HEAPU8.set(bytes, ptr);
    if (this.module._voices8_poke) this.module._voices8_poke(offset, ptr, bytes.length);
    this.module._free(ptr);
  }

  async initWasm(wasmBinary, jsCode) {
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
      if (jsCode && !globalThis.createVoices8) {
        const factory = new Function(jsCode + '\nreturn createVoices8;');
        const result = factory();
        if (typeof result === 'function') globalThis.createVoices8 = result;
        else { this.port.postMessage({ type: 'error', message: 'Failed to load JS module' }); return; }
      }
      if (typeof globalThis.createVoices8 !== 'function') { this.port.postMessage({ type: 'error', message: 'createVoices8 factory not available' }); return; }
      const config = {};
      if (wasmBinary) config.wasmBinary = wasmBinary;
      this.module = await globalThis.createVoices8(config);
      this.outPtr = this.module._malloc(128 * 2 * 4);
      this.voicesPtr = this.module._malloc(V8_CHANNELS * 128 * 4);
      this.updateBufferViews();
      this.initialized = true;
      this.initializing = false;
      this.port.postMessage({ type: 'ready' });
    } catch (error) { this.initializing = false; this.port.postMessage({ type: 'error', message: error.message }); }
  }

  updateBufferViews() {
    if (!this.module || !this.outPtr) return;
    const heap = this.module.HEAPF32;
    if (this.lastHeapBuffer !== heap.buffer) {
      this.outBuf = new Float32Array(heap.buffer, this.outPtr, 128 * 2);
      this.voiceBufs = null; // re-made per render (stride = frames asked)
      this.lastHeapBuffer = heap.buffer;
    }
  }

  cleanup() {
    if (this.module && this.open) { this.module._voices8_close(); }
    if (this.module && this.outPtr) this.module._free(this.outPtr);
    if (this.module && this.voicesPtr) this.module._free(this.voicesPtr);
    this.voicesPtr = 0; this.voiceBufs = null;
    this.open = false; this.outPtr = 0; this.outBuf = null; this.module = null;
    this.initialized = false; this.playing = false; this.lastHeapBuffer = null;
  }

  process(inputs, outputs) {
    if (!this.initialized || !this.open || !this.playing) return true;
    const output = outputs[0];
    if (!output || output.length < 2) return true;
    const outputL = output[0], outputR = output[1];
    const n = Math.min(outputL.length, 128);
    // Stereo mix plus each channel's share of its Paula side (voices8_render_voices), stride n.
    const got = this.module._voices8_render_voices(this.outPtr, this.voicesPtr, n);
    this.updateBufferViews();
    for (let i = 0; i < got; i++) {
      outputL[i] = this.outBuf[2 * i];
      outputR[i] = this.outBuf[2 * i + 1];
    }
    const o = this._outs;
    if (o) {
      const heap = this.module.HEAPF32.buffer;
      if (!this.voiceBufs || this.voiceBufs[0].buffer !== heap || this.voiceBufs[0].length !== n) {
        this.voiceBufs = [];
        for (let c = 0; c < V8_CHANNELS; c++) this.voiceBufs[c] = new Float32Array(heap, this.voicesPtr + c * n * 4, n);
      }
      // A channel in an isolation slot leaves the main mix: its share is exactly what it added to its side.
      for (let c = 0; c < V8_CHANNELS; c++) {
        if (!o.isIsolated(c)) continue;
        const v = this.voiceBufs[c], side = V8_SIDE[c] ? outputR : outputL;
        for (let i = 0; i < got; i++) side[i] -= v[i];
      }
      o.write(outputs, this.voiceBufs, got, (c) => V8_SIDE[c], 1);
    }
    const pos = this.module._voices8_position();
    // pos = order position * 64 + row.
    if (pos !== this.lastPos) { this.lastPos = pos; this.port.postMessage({ type: 'position', songPos: pos >> 6, row: pos & 63 }); }
    if (got < n) { this.playing = false; this.ended = true; this.port.postMessage({ type: 'songEnd' }); }
    return true;
  }
}
registerProcessor('voices8-processor', Voices8Processor);
