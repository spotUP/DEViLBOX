/**
 * SoundFx.worklet.js — AudioWorklet processor for SoundFx WASM replayer
 * Whole-song replayer with per-channel output for oscilloscope.
 */
import { SongSwap } from '../shared/songSwap.js';

class SoundFxProcessor extends AudioWorkletProcessor {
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
    // Position and per-channel level reports, every 8th process() call like the other replayers
    this.levelsPtr = 0;
    this.noteStartsPtr = 0;
    this.reportCounter = 0;
    // Per-channel dub sends + isolation slots (worklets/channel-outputs.js).
    this._outs = globalThis.DevilboxChannelOutputs ? new globalThis.DevilboxChannelOutputs() : null;
    this.framesPlayed = 0;    // frames the song rendered since it started: a swapped-in module catches up to here
    this.subsong = 0;
    this.muteMask = null;
    this.songSwap = new SongSwap(this, {
      own: () => ({ handle: 0 }),
      open: (p, data) => p.openEdited(data),
      render: (p, n) => p.module._sfx_render_multi(p.handle, p.chPtrs[0], p.chPtrs[1], p.chPtrs[2], p.chPtrs[3], n),
      close: (p) => { if (p.handle) { p.module._sfx_destroy(p.handle); p.handle = 0; } },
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
          this.port.postMessage({ type: 'error', message: 'SoundFx player not initialised' });
          break;
        }
        try {
          if (this.handle) { this.module._sfx_destroy(this.handle); this.handle = 0; }
          const uint8Data = new Uint8Array(data.moduleData);
          const wasmPtr = this.module._malloc(uint8Data.length);
          if (!wasmPtr) { this.port.postMessage({ type: 'error', message: 'malloc failed' }); return; }
          this.module.HEAPU8.set(uint8Data, wasmPtr);
          this.handle = this.module._sfx_create(wasmPtr, uint8Data.length, sampleRate);
          this.module._free(wasmPtr);
          if (!this.handle) { this.port.postMessage({ type: 'error', message: 'sfx_create failed (unsupported format)' }); return; }
          const subsongCount = this.module._sfx_subsong_count(this.handle);
          if (typeof data.subsong === 'number' && data.subsong > 0) this.module._sfx_select_subsong(this.handle, data.subsong);
          this.playing = false;
          this.framesPlayed = 0;
          this.subsong = data.subsong > 0 ? data.subsong : 0;
          this.muteMask = null;
          this.port.postMessage({ type: 'moduleLoaded', subsongCount, channels: 4 });
        } catch (error) { this.port.postMessage({ type: 'error', message: error.message }); }
        break;
      }
      case 'play': if (this.previewActive && this.handle && this.module._sfx_note_off) { this.module._sfx_note_off(this.handle); this.previewActive = false; } this.playing = true; if (this._outs && this.handle && this.module) this._outs.discardSeek((n) => { const got = this.module._sfx_render_multi(this.handle, this.chPtrs[0], this.chPtrs[1], this.chPtrs[2], this.chPtrs[3], n); if (got > 0) this.framesPlayed += got; return got; }, this.bufferSize); break;
      case 'swapModule': if (this.handle) this.songSwap.swap(data); break;
      case 'stop':
        this.playing = false;
        this.framesPlayed = 0;
        this.subsong = 0;
        if (this.handle) this.module._sfx_select_subsong(this.handle, 0);
        this.port.postMessage({ type: 'stopped' });
        break;
      case 'pause': this.playing = !this.playing; break;
      // Keyboard preview: same shape as the JamCracker worklet (voice 0, song tick held in C).
      case 'noteOn': if (this.handle && this.module._sfx_note_on) { this.module._sfx_note_on(this.handle, data.instrument, data.period, data.velocity); this.previewActive = true; } break;
      case 'noteOff': if (this.handle && this.module._sfx_note_off) { this.module._sfx_note_off(this.handle); this.previewActive = false; } break;
      case 'setSubsong': if (this.handle) { this.module._sfx_select_subsong(this.handle, data.subsong); this.subsong = data.subsong; this.framesPlayed = 0; } break;
      case 'setChannelMask': this.muteMask = data.mask; if (this.handle) this.module._sfx_set_channel_mask(this.handle, data.mask); break;
      case 'setCell': {        if (this.handle && this.module._sfx_set_cell) {          this.module._sfx_set_cell(this.handle, data.index, data.row, data.channel, data.note, data.instrument, data.effect, data.effectArg);        }        break;      }      case 'setInstrumentParam': {        if (this.handle && this.module._sfx_set_instrument_param) {          var pLen = this.module.lengthBytesUTF8(data.param) + 1;          var pPtr = this.module._malloc(pLen);          this.module.stringToUTF8(data.param, pPtr, pLen);          this.module._sfx_set_instrument_param(this.handle, data.instrument, pPtr, data.value);          this.module._free(pPtr);        }        break;      }            case 'getInstrumentParam': {
        if (!this.handle || !this.module) break;
        const m = this.module;
        const fn = m._sfx_get_instrument_param;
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
    this.handle = this.module._sfx_create(ptr, bytes.length, sampleRate);
    this.module._free(ptr);
    if (!this.handle) { this.port.postMessage({ type: 'error', message: 'swapModule: sfx_create failed' }); return false; }
    if (this.subsong > 0) this.module._sfx_select_subsong(this.handle, this.subsong);
    if (this.muteMask !== null) this.module._sfx_set_channel_mask(this.handle, this.muteMask);
    this.previewActive = false;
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
      if (jsCode && !globalThis.createSoundFx) {
        const wrappedCode = jsCode + '\nreturn createSoundFx;';
        const factory = new Function(wrappedCode);
        const result = factory();
        if (typeof result === 'function') globalThis.createSoundFx = result;
        else { this.port.postMessage({ type: 'error', message: 'Failed to load JS module' }); return; }
      }
      if (typeof globalThis.createSoundFx !== 'function') { this.port.postMessage({ type: 'error', message: 'createSoundFx factory not available' }); return; }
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
      try { this.module = await globalThis.createSoundFx(config); } finally { WebAssembly.instantiate = origInstantiate; }
      if (!this.module.wasmMemory && capturedMemory) this.module.wasmMemory = capturedMemory;
      // Allocate interleaved stereo + 4 per-channel mono buffers
      const frameBytes = this.bufferSize * 4; // float32
      this.interleavedPtr = this.module._malloc(this.bufferSize * 2 * 4);
      for (let i = 0; i < 4; i++) this.chPtrs[i] = this.module._malloc(frameBytes);
      this.levelsPtr = this.module._malloc(4 * 4);
      this.noteStartsPtr = this.module._malloc(4 * 4);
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
    if (this.module && this.handle) { this.module._sfx_destroy(this.handle); this.handle = 0; }
    if (this.module) {
      if (this.interleavedPtr) { this.module._free(this.interleavedPtr); this.interleavedPtr = 0; }
      for (let i = 0; i < 4; i++) { if (this.chPtrs[i]) { this.module._free(this.chPtrs[i]); this.chPtrs[i] = 0; } }
      if (this.levelsPtr) { this.module._free(this.levelsPtr); this.levelsPtr = 0; }
      if (this.noteStartsPtr) { this.module._free(this.noteStartsPtr); this.noteStartsPtr = 0; }
    }
    this.interleavedBuf = null; this.chBufs = null; this.module = null; this.initialized = false; this.playing = false; this.lastHeapBuffer = null;
  }

  process(inputs, outputs) {
    if (!this.previewActive) this.songSwap.step(); // a held key stops the song: its edit waits for the release
    if (!this.initialized || !this.module || !this.handle || (!this.playing && !this.previewActive)) return true;
    const output = outputs[0];
    if (!output || output.length < 2) return true;
    const outputL = output[0], outputR = output[1];
    if (!outputL || !outputR) return true;
    const numSamples = Math.min(outputL.length, this.bufferSize);
    this.updateBufferViews();
    if (!this.chBufs) return true;

    // Render per-channel
    const rendered = this.module._sfx_render_multi(
      this.handle, this.chPtrs[0], this.chPtrs[1], this.chPtrs[2], this.chPtrs[3], numSamples);

    if (rendered > 0) {
      if (!this.previewActive) this.framesPlayed += rendered;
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

    if (++this.reportCounter >= 8) {
      this.reportCounter = 0;
      const m = this.module;
      this.port.postMessage({
        type: 'position',
        songPos: m._sfx_get_song_pos(this.handle),
        row: m._sfx_get_row(this.handle),
        speed: m._sfx_get_speed(this.handle),
        tick: m._sfx_get_tick(this.handle),
      });
      // Peak per channel since the last report, plus cumulative sample starts (the Paula DMA edges)
      m._sfx_get_channel_levels(this.handle, this.levelsPtr);
      m._sfx_get_note_start_counts(this.handle, this.noteStartsPtr, 4);
      const off = this.levelsPtr >> 2;
      const noteStarts = Array.from(new Uint32Array(m.HEAPU8.buffer, this.noteStartsPtr, 4));
      this.port.postMessage({ type: 'chLevels', levels: [m.HEAPF32[off], m.HEAPF32[off + 1], m.HEAPF32[off + 2], m.HEAPF32[off + 3]], noteStarts, audioTime: currentTime });
    }

    if (this.module._sfx_has_ended(this.handle)) this.port.postMessage({ type: 'songEnd' });
    return true;
  }
}
registerProcessor('soundfx-processor', SoundFxProcessor);
