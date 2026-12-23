/**
 * Buz.worklet.js - AudioWorklet processor for the Buzzic 1 / Buzzic 2 WASM replayer.
 * Stereo 44.1 kHz output rendered by the engine (buz-wasm/src/buz_engine.cpp); the
 * context resamples when it runs at another rate. Subsong 0 is played.
 */
class BuzProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.songBytes = null;
    this.track = 0;
    this.open = false;
    this.initialized = false;
    this.initializing = false;
    this.muteMask = 0xffffffff; // bit N set = grid channel N audible
    this.playing = false;
    this.outPtr = 0;
    this.outBuf = null;
    this.lastHeapBuffer = null;
    this.lastTick = -1;
    this.ended = false;
    this.q = new Float32Array(1024);
    this.qlen = 0;
    this.frac = 0;
    this.drained = false;
    this.keyUsed = false;
    this.port.onmessage = (event) => { this.handleMessage(event.data); };
  }

  applyMuteMask() {
    if (this.module && typeof this.module._buz_set_mute_mask === 'function') {
      this.module._buz_set_mute_mask(this.muteMask);
    }
  }

  async handleMessage(data) {
    if (data.type === 'setMuteMask') {
      // Kept here too: a mask sent while the module is still loading is applied after init.
      this.muteMask = data.mask >>> 0;
      this.applyMuteMask();
      return;
    }
    if (data.type !== 'init' && !this.module && this.initializing) return;
    switch (data.type) {
      case 'init':
        await this.initWasm(data.wasmBinary, data.jsCode);
        break;
      case 'loadModule':
        if (!this.module) break;
        this.songBytes = new Uint8Array(data.moduleData);
        this.playing = false;
        if (this.openSong(0)) this.port.postMessage({ type: 'moduleLoaded', channels: 1, durationMs: this.module._buz_duration_ms(), kind: this.module._buz_kind() });
        break;
      case 'replaceModule': {
        // An edited song swapped in while it plays: reopen and fast-forward to the row.
        if (!this.module) break;
        const pos = this.open ? this.module._buz_row() : 0;
        this.songBytes = new Uint8Array(data.moduleData);
        this.openSong(this.playing ? pos : 0);
        break;
      }
      case 'play':
        this.playing = true; this.lastTick = -1;
        // A key froze the song: reopen it so play starts from the top.
        if (this.ended || this.keyUsed) { this.keyUsed = false; this.openSong(0); }
        break;
      case 'stop':
        this.playing = false;
        this.keyUsed = false;
        this.openSong(0);
        this.port.postMessage({ type: 'stopped' });
        break;
      case 'pause': this.playing = !this.playing; break;
      case 'noteOn':
        // Keyboard voice: buz_key renders one note of the instrument; the song stays frozen.
        if (this.open && this.module._buz_key(data.instrument, data.period) === 1) {
          this.keyUsed = true; this.playing = true; this.ended = false;
          this.qlen = 0; this.frac = 0; this.drained = false;
        }
        break;
      case 'noteOff':
        if (this.open && this.keyUsed) this.module._buz_key(0, 0);
        break;
      case 'getInstrumentCount':
        if (this.open) this.port.postMessage({ type: 'instrumentCount', count: this.module._buz_instrument_count() });
        break;
      case 'getInstrumentParam':
        // The key volume in percent; -1 (the song's own volume) reads as 100.
        if (this.open && data.param === 'volume') {
          const v = this.module._buz_get_key_volume(data.inst);
          this.port.postMessage({ type: 'instrumentParamValue', inst: data.inst, param: data.param, value: v < 0 ? 100 : v });
        }
        break;
      case 'setInstrumentParam':
        if (this.open && data.param === 'volume') this.module._buz_set_key_volume(data.instrument, data.value);
        break;
      case 'dispose': this.cleanup(); break;
    }
  }

  openSong(skipTicks) {
    const m = this.module;
    if (!m || !this.songBytes) return false;
    if (this.open) { m._buz_close(); this.open = false; }
    const ptr = m._malloc(this.songBytes.length);
    if (!ptr) { this.port.postMessage({ type: 'error', message: 'malloc failed' }); return false; }
    m.HEAPU8.set(this.songBytes, ptr);
    const ok = m._buz_open(ptr, this.songBytes.length);
    m._free(ptr);
    if (!ok) { this.port.postMessage({ type: 'error', message: 'buz_open: ' + m.UTF8ToString(m._buz_error()) }); return false; }
    this.open = true;
    this.ended = false;
    this.qlen = 0; this.frac = 0; this.drained = false;
    this.lastTick = -1;
    // Fast-forward: render and discard until the replayer is at the wanted song row.
    // outPtr holds 128 stereo frames: never ask for more (asking 400 wrote 2 KB past it per edit).
    while (skipTicks > 0 && m._buz_row() < skipTicks) {
      if (m._buz_render(this.outPtr, 128) === 0) break;
    }
    return true;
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
      if (jsCode && !globalThis.createBuz) {
        const factory = new Function(jsCode + '\nreturn createBuz;');
        const result = factory();
        if (typeof result === 'function') globalThis.createBuz = result;
        else { this.port.postMessage({ type: 'error', message: 'Failed to load JS module' }); return; }
      }
      if (typeof globalThis.createBuz !== 'function') { this.port.postMessage({ type: 'error', message: 'createBuz factory not available' }); return; }
      const config = {};
      if (wasmBinary) config.wasmBinary = wasmBinary;
      this.module = await globalThis.createBuz(config);
      this.applyMuteMask();
      this.outPtr = this.module._malloc(128 * 2 * 4);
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
      this.lastHeapBuffer = heap.buffer;
    }
  }

  cleanup() {
    if (this.module && this.open) { this.module._buz_close(); }
    if (this.module && this.outPtr) this.module._free(this.outPtr);
    this.open = false; this.outPtr = 0; this.outBuf = null; this.module = null;
    this.initialized = false; this.playing = false; this.lastHeapBuffer = null;
  }

  /** Pull engine frames (always 44.1 kHz) into the queue until it holds `need` frames. */
  fill(need) {
    const m = this.module;
    while (this.qlen < need && !this.drained) {
      const got = m._buz_render(this.outPtr, 128);
      this.updateBufferViews();
      if (this.q.length < (this.qlen + 128) * 2) {
        const bigger = new Float32Array((this.qlen + 256) * 2);
        bigger.set(this.q.subarray(0, this.qlen * 2));
        this.q = bigger;
      }
      this.q.set(this.outBuf.subarray(0, got * 2), this.qlen * 2);
      this.qlen += got;
      if (got < 128) this.drained = true;
    }
  }

  process(inputs, outputs) {
    if (!this.initialized || !this.open || !this.playing) return true;
    const output = outputs[0];
    if (!output || output.length < 2) return true;
    const outputL = output[0], outputR = output[1];
    const n = Math.min(outputL.length, 128);
    // Linear resample from the engine's 44.1 kHz to the context rate.
    const ratio = 44100 / sampleRate;
    const need = Math.floor(this.frac + (n - 1) * ratio) + 2;
    this.fill(need);
    let produced = 0;
    for (let i = 0; i < n; i++) {
      const pos = this.frac + i * ratio;
      const j = Math.floor(pos);
      if (j + 1 >= this.qlen && this.drained) break;
      const t = pos - j;
      outputL[i] = this.q[2 * j] * (1 - t) + this.q[2 * j + 2] * t;
      outputR[i] = this.q[2 * j + 1] * (1 - t) + this.q[2 * j + 3] * t;
      produced++;
    }
    const end = this.frac + produced * ratio;
    const used = Math.floor(end);
    this.frac = end - used;
    this.q.copyWithin(0, used * 2, this.qlen * 2);
    this.qlen = Math.max(0, this.qlen - used);
    if (this.keyUsed) return true;
    const pos = this.module._buz_row();
    // A block is 16 rows: songPos = block, row = row inside it (what NativeEngineRouting reads).
    if (pos !== this.lastTick) { this.lastTick = pos; this.port.postMessage({ type: 'position', songPos: Math.floor(pos / 16), row: pos % 16 }); }
    if (produced < n && !this.keyUsed) { this.playing = false; this.ended = true; this.port.postMessage({ type: 'songEnd' }); }
    return true;
  }
}
registerProcessor('buz-processor', BuzProcessor);
