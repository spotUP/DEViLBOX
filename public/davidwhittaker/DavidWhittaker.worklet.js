/**
 * DavidWhittaker.worklet.js — AudioWorklet processor for DavidWhittaker WASM replayer
 * Whole-song replayer with per-channel output for oscilloscope.
 */
import { SongSwap } from '../shared/songSwap.js';

class DavidWhittakerProcessor extends AudioWorkletProcessor {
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
    this.framesPlayed = 0;      // frames the song has rendered since it last started: a swapped-in module catches up to here
    this.channelMask = null;
    this.loopStartTick = -1;    // Play Pattern loop in processed ticks (setLoop), -1 = none
    this.loopEndTick = -1;
    this.lastPlayedTicks = -1;  // the processed-tick count last seen after a render
    this.latencyFrames = 0;     // frames from the render to the ear (the shared output latency, audioLatency.ts): a tick is reported when it is HEARD
    this.seekGen = 0;           // stamped on every playTick: the engine drops reports from before its latest seek
    this.tickQueue = [];        // ticks reached but not yet heard: { ticks, played (framesPlayed at the tick), frame (context frame) }
    this.lastHeapBuffer = null;
    this.initializing = false;
    // Per-channel dub sends + isolation slots (worklets/channel-outputs.js).
    this._outs = globalThis.DevilboxChannelOutputs ? new globalThis.DevilboxChannelOutputs() : null;
    this.songSwap = new SongSwap(this, {
      own: () => ({ handle: 0 }),
      open: (p, data) => p.openEdited(data),
      render: (p, n) => p.module._dw_render_multi(p.handle, p.chPtrs[0], p.chPtrs[1], p.chPtrs[2], p.chPtrs[3], n),
      close: (p) => { if (p.handle) { p.module._dw_destroy(p.handle); p.handle = 0; } },
      replay: ['setSubsong', 'setChannelMask', 'setCell', 'setInstrumentParam'],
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
        if (!this.module) { this.port.postMessage({ type: 'error', message: 'DavidWhittaker not initialised' }); break; }
        try {
          if (this.handle) { this.module._dw_destroy(this.handle); this.handle = 0; }
          const uint8Data = new Uint8Array(data.moduleData);
          const wasmPtr = this.module._malloc(uint8Data.length);
          if (!wasmPtr) { this.port.postMessage({ type: 'error', message: 'malloc failed' }); return; }
          this.module.HEAPU8.set(uint8Data, wasmPtr);
          this.handle = this.module._dw_create(wasmPtr, uint8Data.length, sampleRate);
          this.module._free(wasmPtr);
          if (!this.handle) { this.port.postMessage({ type: 'error', message: 'dw_create failed (unsupported format)' }); return; }
          const subsongCount = this.module._dw_subsong_count(this.handle);
          // The tune the song's grid shows; stop returns to it, never to tune 0.
          this.subsong = typeof data.subsong === 'number' && data.subsong > 0 ? data.subsong : 0;
          if (this.subsong > 0) this.module._dw_select_subsong(this.handle, this.subsong);
          this.playing = false;
          this.framesPlayed = 0;
          this.port.postMessage({ type: 'moduleLoaded', subsongCount, channels: 4 });
        } catch (error) { this.port.postMessage({ type: 'error', message: error.message }); }
        break;
      }
      case 'seekTicks': this.seekTicks(data.ticks, data.gen); break;
      case 'setLoop': this.setLoop(data.startTick, data.endTick); break;
      case 'previewLoad': this.previewLoad(data.buffer); break;
      case 'noteOn': this.previewNoteOn(data.sample, data.period, data.envelope, data.arpeggio, data.own); break;
      case 'noteOff': if (this.previewHandle) this.module._dw_preview_stop(this.previewHandle); break;
      case 'play':
        this.playing = true; this.lastPlayedTicks = -1; this.tickQueue.length = 0;
        this.latencyFrames = Number.isFinite(data.latencyFrames) && data.latencyFrames > 0 ? data.latencyFrames : 0;
        break;
      case 'stop':
        this.playing = false;
        if (this.handle) this.module._dw_select_subsong(this.handle, this.subsong || 0);
        this.framesPlayed = 0;
        this.lastPlayedTicks = -1;
        this.tickQueue.length = 0;
        this.port.postMessage({ type: 'stopped' });
        break;
      case 'pause': this.playing = !this.playing; break;
      case 'setSubsong': if (this.handle) { this.subsong = data.subsong; this.module._dw_select_subsong(this.handle, data.subsong); } break;
      case 'setChannelMask': this.channelMask = data.mask; if (this.handle) this.module._dw_set_channel_mask(this.handle, data.mask); break;
      case 'swapModule': if (this.handle) this.songSwap.swap(data); break;
      case 'setCell': {        if (this.handle && this.module._dw_set_cell) {          this.module._dw_set_cell(this.handle, data.index, data.row, data.channel, data.note, data.instrument, data.effect, data.effectArg);        }        break;      }      case 'setInstrumentParam': {        if (this.module && this.module._dw_set_instrument_param && (this.handle || this.previewHandle)) {          var pLen = this.module.lengthBytesUTF8(data.param) + 1;          var pPtr = this.module._malloc(pLen);          this.module.stringToUTF8(data.param, pPtr, pLen);          /* the keyboard copy too, so an edit is heard on the next key */          if (this.handle) this.module._dw_set_instrument_param(this.handle, data.instrument, pPtr, data.value);          if (this.previewHandle) this.module._dw_set_instrument_param(this.previewHandle, data.instrument, pPtr, data.value);          this.module._free(pPtr);        }        break;      }      case 'dispose': this.cleanup(); break;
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
      if (jsCode && !globalThis.createDavidWhittaker) {
        const wrappedCode = jsCode + '\nreturn createDavidWhittaker;';
        const factory = new Function(wrappedCode);
        const result = factory();
        if (typeof result === 'function') globalThis.createDavidWhittaker = result;
        else { this.port.postMessage({ type: 'error', message: 'Failed to load JS module' }); return; }
      }
      if (typeof globalThis.createDavidWhittaker !== 'function') { this.port.postMessage({ type: 'error', message: 'createDavidWhittaker factory not available' }); return; }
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
      try { this.module = await globalThis.createDavidWhittaker(config); } finally { WebAssembly.instantiate = origInstantiate; }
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

  /** Opens the edited song of a swap message with the listener's mix; SongSwap runs it silently up to the playing position. */
  openEdited(data) {
    if (!data.moduleData) return false;
    const bytes = new Uint8Array(data.moduleData);
    const ptr = this.module._malloc(bytes.length);
    if (!ptr) { this.port.postMessage({ type: 'error', message: 'malloc failed for module data' }); return false; }
    this.module.HEAPU8.set(bytes, ptr);
    this.handle = this.module._dw_create(ptr, bytes.length, sampleRate);
    this.module._free(ptr);
    if (!this.handle) { this.port.postMessage({ type: 'error', message: 'swapModule: dw_create failed' }); return false; }
    const tune = typeof data.subsong === 'number' && data.subsong > 0 ? data.subsong : (this.subsong || 0);
    if (tune > 0) this.module._dw_select_subsong(this.handle, tune);
    if (this.channelMask !== null) this.module._dw_set_channel_mask(this.handle, this.channelMask);
    this.previewKey = null; // the keyboard copy is made anew from the edited song
    return true;
  }

  /**
   * Play Pattern: jump the song to processed tick `ticks` without sounding anything (dw_seek_ticks runs the replayer silently
   * to it, restarting the tune when it is already past). The played-frame count follows, so a later swapModule catches up to
   * the same place, and the ticks not yet heard from before the jump are dropped.
   */
  seekTicks(ticks, gen) {
    if (!this.module || !this.handle || typeof this.module._dw_seek_ticks !== 'function') return;
    if (this.module._dw_played_ticks(this.handle) > ticks) this.framesPlayed = 0;
    this.framesPlayed += this.module._dw_seek_ticks(this.handle, ticks);
    this.tickQueue.length = 0;
    this.lastPlayedTicks = -1;
    this.seekGen = gen | 0;
    this.port.postMessage({ type: 'seeked', ticks: this.module._dw_played_ticks(this.handle), gen: this.seekGen });
  }

  /**
   * Render `n` frames of the song. With a Play Pattern loop set (setLoop) the loop is enforced HERE, on the render position: a
   * position below the loop start or at its end is first run silently to the start (Play Pattern on a later pattern, a stop);
   * from the loop's last tick on the replayer is stepped one frame at a time, and the first frame that belongs to tick
   * `loopEndTick` (the next pattern) is never kept; the replayer is run silently back to `loopStartTick` (dw_seek_ticks) and the
   * rest of the block renders from there. The main thread cannot do this: it only learns a tick one output latency after it
   * rendered, by which time the next pattern is already audible.
   */
  renderLooped(n) {
    const m = this.module, h = this.handle;
    const render = (off, count) => m._dw_render_multi(h, this.chPtrs[0] + off * 4, this.chPtrs[1] + off * 4, this.chPtrs[2] + off * 4, this.chPtrs[3] + off * 4, count);
    if (this.loopEndTick < 0 || typeof m._dw_played_ticks !== 'function' || typeof m._dw_seek_ticks !== 'function') return render(0, n);
    let done = 0;
    while (done < n) {
      const at = m._dw_played_ticks(h);
      if (at < this.loopStartTick || at >= this.loopEndTick) {
        // Outside the loop (Play Pattern started below it, or a stop rewound the tune): run silently to its start first.
        this.wrapToLoopStart();
        continue;
      }
      if (at < this.loopEndTick - 1) {
        const got = render(done, n - done);
        if (got <= 0) break;
        done += got;
        continue;
      }
      // On the loop's last tick: frame by frame.
      const before = m._dw_played_ticks(h);
      const got = render(done, 1);
      if (got <= 0) break;
      if (m._dw_played_ticks(h) >= this.loopEndTick && before < this.loopEndTick) {
        // That frame started the next pattern: drop it, wrap, and render it again from the loop start.
        this.wrapToLoopStart();
        continue;
      }
      done += got;
    }
    return done;
  }

  /** Run the replayer silently to the loop's first tick and drop the ticks not yet heard from before it. */
  wrapToLoopStart() {
    const m = this.module, h = this.handle;
    if (m._dw_played_ticks(h) > this.loopStartTick) this.framesPlayed = 0;
    this.framesPlayed += m._dw_seek_ticks(h, this.loopStartTick);
    this.tickQueue.length = 0;
    this.lastPlayedTicks = -1;
    this.port.postMessage({ type: 'looped', ticks: m._dw_played_ticks(h) });
  }

  /** Play Pattern loop in processed ticks (null clears it): the worklet wraps at render time (renderLooped). */
  setLoop(startTick, endTick) {
    const ok = Number.isFinite(startTick) && Number.isFinite(endTick) && endTick > startTick && startTick >= 0;
    this.loopStartTick = ok ? startTick : -1;
    this.loopEndTick = ok ? endTick : -1;
  }

  /** Make the preview copy of the module (the replayer plays the keys itself, apart from the song). */
  previewLoad(buffer) {
    if (!this.module || !buffer) return;
    if (this.previewKey === buffer && this.previewHandle) return;
    if (this.previewHandle) { this.module._dw_destroy(this.previewHandle); this.previewHandle = 0; }
    const bytes = new Uint8Array(buffer);
    const ptr = this.module._malloc(bytes.length);
    if (!ptr) return;
    this.module.HEAPU8.set(bytes, ptr);
    this.previewHandle = this.module._dw_create(ptr, bytes.length, sampleRate);
    this.module._free(ptr);
    this.previewKey = buffer;
    if (this.previewHandle) { this.module._dw_preview_scan(this.previewHandle); this.module._dw_preview_stop(this.previewHandle); }
  }

  /** One key: `sample` at the note byte that sounds Paula period `period` (the grid note's period; dw_preview_key). */
  previewNoteOn(sample, period, envelope, arpeggio, own) {
    if (!this.module || !this.previewHandle) return;
    const ok = own ? this.previewOwnKey(sample, period, own) : this.module._dw_preview_key(this.previewHandle, sample, period, envelope === undefined ? -1 : envelope, arpeggio === undefined ? -1 : arpeggio);
    if (!ok) console.warn(`[DavidWhittaker] sample ${sample} has no note byte for period ${period}`);
  }

  /** One key of an instrument with its own values and no song (dw_preview_own_key copies both step lists). */
  previewOwnKey(sample, period, own) {
    const m = this.module, volumes = own.volumes, offsets = own.offsets;
    const ptr = m._malloc(volumes.length + offsets.length + 1);
    if (!ptr) return 0;
    new Int8Array(m.HEAPU8.buffer).set([...volumes, ...offsets], ptr);
    const ok = m._dw_preview_own_key(this.previewHandle, sample, period, own.volume, own.tune, own.vibratoSpeed, own.vibratoDepth,
      ptr, volumes.length, ptr + volumes.length, offsets.length);
    m._free(ptr);
    return ok;
  }

  cleanup() {
    if (this.module && this.previewHandle) { this.module._dw_destroy(this.previewHandle); this.previewHandle = 0; this.previewKey = null; }
    if (this.module && this.handle) { this.module._dw_destroy(this.handle); this.handle = 0; }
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
    m._dw_render_multi(this.previewHandle, this.previewPtr, 0, 0, 0, numSamples);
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
    this.songSwap.step();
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
    const rendered = this.renderLooped(numSamples);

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

    // Playhead: the replayer's own processed-tick count (davidwhittaker.c dw_played_ticks). The engine maps it onto the grid's
    // row clock (DavidWhittakerEngine.ts), so the cursor is the player's position, not a second clock. A tick is posted when it
    // is HEARD: the frames played minus the output latency has reached it (the Nuade worklet's latencyFrames pattern), so the
    // cursor is on the row at the ear, not the row the render is ahead on. `frame` is the context frame the tick rendered at.
    // After swapModule the new handle has run the frames already played, so the count continues from where it was.
    if (typeof this.module._dw_played_ticks === 'function') {
      const ticks = this.module._dw_played_ticks(this.handle);
      if (ticks !== this.lastPlayedTicks) {
        this.lastPlayedTicks = ticks;
        const blockStart = typeof currentFrame === 'number' ? currentFrame : this.framesPlayed;
        this.tickQueue.push({ ticks, played: this.framesPlayed, frame: blockStart + Math.max(0, rendered) });
      }
      const heard = this.framesPlayed - this.latencyFrames;
      let due = null;
      while (this.tickQueue.length > 0 && this.tickQueue[0].played <= heard) due = this.tickQueue.shift();
      if (due) this.port.postMessage({ type: 'playTick', ticks: due.ticks, frame: due.frame, gen: this.seekGen });
    }

    this.addPreview(outputL, outputR, rendered > 0 ? rendered : numSamples);
    if (this.module._dw_has_ended(this.handle)) this.port.postMessage({ type: 'songEnd' });
    return true;
  }
}
registerProcessor('davidwhittaker-processor', DavidWhittakerProcessor);
