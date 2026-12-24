/**
 * ProTrekkr.worklet.js - AudioWorklet processor for the ProTrekkr / NoiseTrekker (.ptk, .ntk) WASM
 * replayer (protrekkr-wasm/ptk_shim.cpp). The engine renders stereo at 44.1 kHz; the worklet resamples
 * when the context runs at another rate. The engine loops a song by itself: the end is only reported.
 */
class ProTrekkrProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.songBytes = null;
    this.open = false;
    this.initialized = false;
    this.initializing = false;
    this.playing = false;
    this.outPtr = 0;
    this.outBuf = null;
    this.lastHeapBuffer = null;
    this.lastTick = -1;
    this.passes = 0;   // song ends counted so far (ptk_ended)
    this.q = new Float32Array(1024);
    this.qlen = 0;
    this.frac = 0;
    // Keyboard preview: a second instance of the WASM module (the replayer's state is global), rendered apart from the song.
    this.wasmBinary = null;
    this.previewModule = null;
    this.previewReady = null;  // pending previewLoad: a key sent right after it waits for it
    this.previewOn = false;    // the instance holds the song's instruments
    this.previewPtr = 0;       // stereo frames the instance renders into
    this.pq = new Float32Array(1024);
    this.pqlen = 0;
    this.pfrac = 0;
    // Per-voice mono queues (aligned with q) and the per-quantum voice buffers handed to
    // worklets/channel-outputs.js (dub sends, isolation) and channel-stream.js (scopes, VU).
    this.voices = 0;
    this.muteMask = 0;   // muted tracks (bit c), applied before every render
    this.vq = [];
    this.chBufs = [];
    // Channel meters: each voice's peak since the last report, and the report cadence.
    this.peaks = new Float32Array(16);
    this.reportCounter = 0;
    this._outs = globalThis.DevilboxChannelOutputs ? new globalThis.DevilboxChannelOutputs() : null;
    this.port.onmessage = (event) => { this.handleMessage(event.data); };
  }

  async handleMessage(data) {
    if (this._outs && this._outs.handleMessage(data)) return;
    if (data.type === 'setMuteMask') { this.muteMask = data.mutedVoices >>> 0; return; }
    if (data.type !== 'init' && !this.module && this.initializing) return;
    switch (data.type) {
      case 'init':
        await this.initWasm(data.wasmBinary, data.jsCode);
        break;
      case 'loadModule':
        if (!this.module) { this.port.postMessage({ type: 'error', message: 'ProTrekkr player not initialised' }); break; }
        this.songBytes = new Uint8Array(data.moduleData);
        this.playing = false;
        if (this.openSong()) this.port.postMessage({ type: 'moduleLoaded', channels: this.voices, durationMs: this.module._ptk_duration_ms() });
        break;
      case 'play': this.playing = true; this.lastTick = -1; break;
      case 'stop':
        this.playing = false;
        this.rewind();
        this.port.postMessage({ type: 'stopped' });
        break;
      case 'seekToRow': this.seekToRow(data.songPos | 0, data.row | 0); break;
      case 'pause': this.playing = !this.playing; break;
      case 'previewLoad': this.previewReady = this.previewLoad(data.buffer); break;
      case 'noteOn':
        await this.previewReady;
        if (!this.previewOn) break;
        // The queue goes on: another instrument's key may be sounding in it.
        if (data.unit303 !== undefined) this.previewModule._ptk_key_on_303(data.unit303, data.note, data.volume);
        else this.previewModule._ptk_key_on(data.instrument - 1, data.note, data.volume);
        break;
      case 'noteOff':
        await this.previewReady;
        if (!this.previewOn) break;
        if (data.unit303 !== undefined) this.previewModule._ptk_key_off_303(data.unit303);
        else this.previewModule._ptk_key_off((data.instrument ?? 0) - 1);   // no instrument: every key
        break;
      case 'setCell': {
        // Live edit: the cell's 42 raw bytes; the shim keeps it across restart (song end, stop).
        if (!this.open) break;
        const m = this.module, ptr = m._malloc(42);
        if (!ptr) break;
        m.HEAPU8.set(data.bytes, ptr);
        m._ptk_set_cell(data.pattern, data.row, data.track, ptr);
        m._free(ptr);
        break;
      }
      case 'set303Step':
        if (this.open) this.module._ptk_303_set_step(data.unit, data.pattern, data.step, data.tone, data.flags >>> 0);
        break;
      case 'setField': {
        // Live edit: one song field by name (ptk_shim.cpp field table), e.g. a 303 knob; the shim keeps it across restart.
        // Both instances: the song and the keyboard preview voice.
        if (this.open) this.applyField(this.module, data);
        if (this.previewReady) await this.previewReady;
        if (this.previewOn) this.applyField(this.previewModule, data);
        break;
      }
      case 'set303Mute':
        if (this.open) this.module._ptk_303_set_mute(data.unit, data.on ? 1 : 0);
        break;
      case 'setActive':
        // Live edit: a track on/off at one position; the shim keeps it across restart.
        if (this.open) this.module._ptk_set_active(data.position, data.track, data.on ? 1 : 0);
        break;
      case 'setInstrumentParams': {
        // Live edit: parameters of one instrument slot by field name; heard from the next note,
        // the shim keeps them across restart. Both instances: the song and the keyboard preview voice.
        if (this.open) this.applyParams(this.module, data.instrument, data.params);
        if (this.previewReady) await this.previewReady;
        if (this.previewOn) this.applyParams(this.previewModule, data.instrument, data.params);
        break;
      }
      case 'dispose': this.cleanup(); break;
    }
  }

  /** Give the preview instance the song's instruments (made on the first call). */
  applyField(m, data) {
    if (!m.ptkFieldIds) {
      m.ptkFieldIds = new Map();
      for (let id = 0, n = m._ptk_field_count(); id < n; id++) m.ptkFieldIds.set(m.UTF8ToString(m._ptk_field_name(id)), id);
    }
    const id = m.ptkFieldIds.get(data.name);
    if (id !== undefined) m._ptk_set_field(id, data.index, data.value);
  }

  applyParams(m, instrument, params) {
    for (let id = 0, n = m._ptk_param_count(); id < n; id++) {
      const v = params[m.UTF8ToString(m._ptk_param_name(id))];
      if (typeof v === 'number') m._ptk_set_instrument_param(instrument, id, v | 0);
    }
    // Sample page keys: 'sample.<field>.<split>' (index inst*16+split) or 'sample.<field>' (index inst).
    // Same decode as protrekkrSampleKey in src/engine/protrekkr/protrekkrGridWasm.ts.
    if (!m._ptk_field_count) return;
    if (!m.ptkFieldIds) {
      m.ptkFieldIds = new Map();
      for (let id = 0, n = m._ptk_field_count(); id < n; id++) m.ptkFieldIds.set(m.UTF8ToString(m._ptk_field_name(id)), id);
    }
    for (const key in params) {
      const v = params[key];
      const k = typeof v === 'number' ? /^(sample\.[a-z][a-z0-9_]*)(?:\.(\d+))?$/.exec(key) : null;
      const id = k ? m.ptkFieldIds.get(k[1]) : undefined;
      if (id !== undefined) m._ptk_set_field(id, k[2] === undefined ? instrument : instrument * 16 + Number(k[2]), v);
    }
  }

  async previewLoad(buffer) {
    if (!this.module || !buffer) return;
    this.previewOn = false;
    if (!this.previewModule) {
      this.previewModule = await globalThis.createProTrekkr(this.wasmBinary ? { wasmBinary: this.wasmBinary } : {});
      this.previewPtr = this.previewModule._malloc(128 * 2 * 4);
    }
    const m = this.previewModule;
    const bytes = new Uint8Array(buffer);
    const ptr = m._malloc(bytes.length);
    if (!ptr) return;
    m.HEAPU8.set(bytes, ptr);
    this.previewOn = m._ptk_key_open(ptr, bytes.length) === 1;
    m._free(ptr);
    this.pqlen = 0; this.pfrac = 0;
  }

  /** Keyboard voice: the preview instance's sound, resampled and added to both sides. */
  addPreview(outputL, outputR, n) {
    if (!this.previewOn || !this.previewPtr) return;
    const m = this.previewModule;
    const ratio = 44100 / sampleRate;
    const need = Math.floor(this.pfrac + (n - 1) * ratio) + 2;
    while (this.pqlen < need) {
      const got = m._ptk_render(this.previewPtr, 128);
      if (got <= 0) return;
      if (this.pq.length < (this.pqlen + 128) * 2) {
        const bigger = new Float32Array((this.pqlen + 256) * 2);
        bigger.set(this.pq.subarray(0, this.pqlen * 2));
        this.pq = bigger;
      }
      const base = this.previewPtr >> 2;
      this.pq.set(m.HEAPF32.subarray(base, base + got * 2), this.pqlen * 2);
      this.pqlen += got;
    }
    for (let i = 0; i < n; i++) {
      const pos = this.pfrac + i * ratio;
      const j = Math.floor(pos);
      const t = pos - j;
      outputL[i] += this.pq[2 * j] * (1 - t) + this.pq[2 * j + 2] * t;
      outputR[i] += this.pq[2 * j + 1] * (1 - t) + this.pq[2 * j + 3] * t;
    }
    const end = this.pfrac + n * ratio;
    const used = Math.floor(end);
    this.pfrac = end - used;
    this.pq.copyWithin(0, used * 2, this.pqlen * 2);
    this.pqlen = Math.max(0, this.pqlen - used);
  }

  openSong() {
    const m = this.module;
    if (!m || !this.songBytes) return false;
    this.open = false;
    const ptr = m._malloc(this.songBytes.length);
    if (!ptr) { this.port.postMessage({ type: 'error', message: 'out of memory' }); return false; }
    m.HEAPU8.set(this.songBytes, ptr);
    const ok = m._ptk_open(ptr, this.songBytes.length);
    m._free(ptr);
    if (!ok) { this.port.postMessage({ type: 'error', message: m.UTF8ToString(m._ptk_error()) }); return false; }
    this.open = true;
    this.voices = m._ptk_tracks();
    this.vq = []; this.chBufs = [];
    for (let c = 0; c < this.voices; c++) { this.vq.push(new Float32Array(1024)); this.chBufs.push(new Float32Array(128)); }
    this.clearQueue();
    return true;
  }

  clearQueue() {
    this.qlen = 0; this.frac = 0; this.lastTick = -1;
    this.passes = this.module._ptk_ended();
  }

  /** Back to the song's first row. */
  rewind() {
    if (!this.open) return;
    this.open = this.module._ptk_restart() === 1;
    this.clearQueue();
  }

  /** Go to a row: the replayer can jump to a sequence position, so the rows before the wanted one are rendered unheard. */
  seekToRow(songPos, row) {
    this.rewind();
    if (!this.open) return;
    const m = this.module;
    m._ptk_mute(this.muteMask);
    m._ptk_seek(songPos);
    // The shown row follows the jump only with the next rendered row; stop when the position is left again
    // (a pattern break before the row) or after 60 s of sound.
    let arrived = false;
    for (let frames = 0; frames < 44100 * 60 && (songPos > 0 || row > 0); frames += 128) {
      m._ptk_render(this.outPtr, 128);
      const here = m._ptk_position() === songPos;
      if (here && m._ptk_row() >= row) break;
      if (arrived && !here) break;
      arrived = here;
    }
    this.clearQueue();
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
      if (jsCode && !globalThis.createProTrekkr) {
        const factory = new Function(jsCode + '\nreturn createProTrekkr;');
        const result = factory();
        if (typeof result === 'function') globalThis.createProTrekkr = result;
        else { this.port.postMessage({ type: 'error', message: 'Failed to load JS module' }); return; }
      }
      if (typeof globalThis.createProTrekkr !== 'function') { this.port.postMessage({ type: 'error', message: 'createProTrekkr factory not available' }); return; }
      const config = {};
      if (wasmBinary) config.wasmBinary = wasmBinary;
      this.module = await globalThis.createProTrekkr(config);
      this.wasmBinary = wasmBinary;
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
    if (this.module && this.outPtr) this.module._free(this.outPtr);
    this.previewModule = null; this.previewReady = null; this.previewOn = false; this.previewPtr = 0; this.pqlen = 0; this.pfrac = 0;
    this.open = false; this.outPtr = 0; this.outBuf = null; this.module = null;
    this.initialized = false; this.playing = false; this.lastHeapBuffer = null;
  }

  /** Pull engine frames (always 44.1 kHz) into the queue until it holds `need` frames. */
  fill(need) {
    const m = this.module;
    while (this.qlen < need) {
      const got = m._ptk_render(this.outPtr, 128);
      if (got <= 0) return;
      this.updateBufferViews();
      if (this.q.length < (this.qlen + 128) * 2) {
        const bigger = new Float32Array((this.qlen + 256) * 2);
        bigger.set(this.q.subarray(0, this.qlen * 2));
        this.q = bigger;
      }
      this.q.set(this.outBuf.subarray(0, got * 2), this.qlen * 2);
      for (let c = 0; c < this.voices; c++) {
        if (this.vq[c].length < this.qlen + 128) {
          const vb = new Float32Array(this.qlen + 256);
          vb.set(this.vq[c].subarray(0, this.qlen));
          this.vq[c] = vb;
        }
        const vp = m._ptk_track_buffer(c) >> 2;
        this.vq[c].set(m.HEAPF32.subarray(vp, vp + got), this.qlen);
      }
      this.qlen += got;
    }
  }

  process(inputs, outputs) {
    if (!this.initialized) return true;
    const output = outputs[0];
    if (!output || output.length < 2) return true;
    const outputL = output[0], outputR = output[1];
    const n = Math.min(outputL.length, 128);
    if (!this.open || !this.playing) {
      // The song is silent: only the keyboard voice sounds.
      if (this.previewOn) { outputL.fill(0); outputR.fill(0); this.addPreview(outputL, outputR, n); }
      return true;
    }
    // Linear resample from the engine's 44.1 kHz to the context rate.
    const ratio = 44100 / sampleRate;
    const need = Math.floor(this.frac + (n - 1) * ratio) + 2;
    const o = this._outs;
    this.module._ptk_mute(this.muteMask);
    // Tracks in isolation slots leave the C mix (replay.cpp); o.write below puts them in their slot outputs.
    this.module._ptk_isolate(o ? o.isolatedMask : 0);
    this.fill(need);
    if (this.qlen < need) return true;
    for (let i = 0; i < n; i++) {
      const pos = this.frac + i * ratio;
      const j = Math.floor(pos);
      const t = pos - j;
      outputL[i] = this.q[2 * j] * (1 - t) + this.q[2 * j + 2] * t;
      outputR[i] = this.q[2 * j + 1] * (1 - t) + this.q[2 * j + 3] * t;
      for (let c = 0; c < this.voices; c++) this.chBufs[c][i] = this.vq[c][j] * (1 - t) + this.vq[c][j + 1] * t;
    }
    // Every sample of each track, for the oscilloscopes, the level meters and the per-channel dub sends. A
    // track buffer is mono at its whole main-mix share, so a dub send (both sides) carries half of it.
    if (this.voices > 0) {
      if (o) o.write(outputs, this.chBufs, n, () => 0.5, 1, 0.5);
      if (globalThis.DevilboxChannelStream) {
        this._stream ||= new globalThis.DevilboxChannelStream(this.port, sampleRate);
        this._stream.writeFloat32(this.chBufs, n);
      }
    }
    // Channel meters every 8 quanta: each voice's peak and its note-start count, stamped with the
    // audio clock so the meter is held until the sound is heard. The counts make a quiet voice
    // (a soft lead, a slow attack) flash on every note, which a level rise alone can miss.
    for (let c = 0; c < this.voices; c++) {
      const b = this.chBufs[c];
      let p = this.peaks[c];
      for (let i = 0; i < n; i++) { const v = Math.abs(b[i]); if (v > p) p = v; }
      this.peaks[c] = p;
    }
    if (++this.reportCounter >= 8 && this.voices > 0) {
      this.reportCounter = 0;
      const levels = [], noteStarts = [];
      for (let c = 0; c < this.voices; c++) {
        levels.push(Math.min(1, this.peaks[c]));
        noteStarts.push(this.module._ptk_note_starts(c) >>> 0);
        this.peaks[c] = 0;
      }
      this.port.postMessage({ type: 'chLevels', levels, noteStarts, audioTime: currentTime });
    }
    this.addPreview(outputL, outputR, n);
    const end = this.frac + n * ratio;
    const used = Math.floor(end);
    this.frac = end - used;
    this.q.copyWithin(0, used * 2, this.qlen * 2);
    for (let c = 0; c < this.voices; c++) this.vq[c].copyWithin(0, used, this.qlen);
    this.qlen = Math.max(0, this.qlen - used);
    const songPos = this.module._ptk_position(), row = this.module._ptk_row();
    const tick = songPos * 128 + row;
    if (tick !== this.lastTick) { this.lastTick = tick; this.port.postMessage({ type: 'position', songPos, row }); }
    const passes = this.module._ptk_ended();
    if (passes !== this.passes) { this.passes = passes; this.port.postMessage({ type: 'songEnd' }); }
    return true;
  }
}
registerProcessor('protrekkr-processor', ProTrekkrProcessor);
