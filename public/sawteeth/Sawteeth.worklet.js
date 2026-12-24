/**
 * Sawteeth.worklet.js - AudioWorklet processor for Sawteeth WASM replayer
 *
 * Plays .st files (Sawteeth synthesizer format).
 * WASM sawteeth_render() writes interleaved stereo (LRLRLR...) into a
 * single float buffer. We deinterleave into the WebAudio output channels.
 */

import { SongSwap } from '../shared/songSwap.js';

/** What resampleInto carries from one call to the next. */
const newResampler = () => ({ q: new Float32Array(1024), qlen: 0, frac: 0 });

class SawteethProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.interleavedPtr = 0;
    this.interleavedBuf = null;
    this.initialized = false;
    this.bufferSize = 128;
    this.lastHeapBuffer = null;
    this.initializing = false;
    this.playing = false;
    this.framesPlayed = 0; // frames rendered since the song started: where an edited song has to come in
    this.channelGains = new Map(); // the listener's mix, for the edited song of a swap
    this.previewModule = null; // see previewHost()
    this.previewPtr = 0;
    this.previewBuf = null;
    this.previewResamplers = []; // by voice handle; a voice has one from its creation to its end
    const silentL = new Float32Array(this.bufferSize), silentR = new Float32Array(this.bufferSize);
    this.grid = null; // { rowTicks, rows, restartRow } of the pattern grid; null = the song has none (keyboard preview)
    this.lastPosted = -1;
    this.songSwap = new SongSwap(this, {
      own: () => ({ module: null, interleavedPtr: 0, interleavedBuf: null, lastHeapBuffer: null, songResampler: null, tapPtrs: [], tapViews: null, tapHeap: null, grid: null }),
      instance: true, // the player is one global instance
      open: (p, data) => {
        if (!p.openSong(data.moduleData)) return false;
        p.grid = data.grid;
        for (const [ch, gain] of p.channelGains) p.module._sawteeth_set_channel_gain(ch, gain);
        return true;
      },
      render: (p, n) => p.renderSong(silentL, silentR, n),
      replay: ['stop', 'setMuteMask', 'setChannelGain', 'setParam', 'setAmpEnv', 'setFilterEnv', 'setStep'],
    });

    this.port.onmessage = (event) => {
      this.handleMessage(event.data);
    };
  }

  /** Opens a song in this instance's player, from its start. Posts why when it does not open. */
  openSong(moduleData) {
    if (!this.initSong(this.module, moduleData)) return false;
    this.songResampler = newResampler();
    this.setupChannelTaps(typeof this.module._sawteeth_get_num_channels === 'function' ? this.module._sawteeth_get_num_channels() : 0);
    return true;
  }

  initSong(m, moduleData) {
    const bytes = new Uint8Array(moduleData);
    const malloc = m._malloc || m.malloc;
    const free = m._free || m.free;
    const wasmPtr = malloc ? malloc(bytes.length) : 0;
    if (!wasmPtr) {
      this.port.postMessage({ type: 'error', message: 'malloc failed for module data' });
      return false;
    }
    const heapU8 = m.HEAPU8 || (m.wasmMemory && new Uint8Array(m.wasmMemory.buffer));
    if (!heapU8) {
      if (free) free(wasmPtr);
      this.port.postMessage({ type: 'error', message: 'HEAPU8 not available' });
      return false;
    }
    heapU8.set(bytes, wasmPtr);
    const result = m._sawteeth_init(wasmPtr, bytes.length);
    if (free) free(wasmPtr);
    if (result !== 0) {
      this.port.postMessage({ type: 'error', message: 'sawteeth_init failed: ' + result });
      return false;
    }
    return true;
  }

  setGain(ch, gain) {
    this.channelGains.set(ch, gain);
    this.module._sawteeth_set_channel_gain(ch, gain);
  }

  /**
   * The wasm instance that holds the keyboard preview voices. A swap exchanges the song's instance, and a typed note both
   * previews and swaps: the voices stay where they are. A voice owns its copy of the instrument, so a song opened in the
   * same instance does not disturb it.
   */
  previewHost() {
    if (!this.previewModule && this.module) {
      this.previewModule = this.module;
      this.previewPtr = (this.module._malloc || this.module.malloc)(this.bufferSize * 2 * 4);
      this.previewBuf = null;
    }
    return this.previewModule;
  }

  /** An instrument edit goes to the song and to the instance the preview voices copy their instruments from. */
  editInstrument(ins, apply) {
    const host = this.previewHost();
    if (!host) return;
    apply(this.module);
    if (host !== this.module) apply(host);
    this.resyncPreviews(ins);
  }

  setEnvelope(m, setter, { ins, times, levs }) {
    const malloc = m._malloc || m.malloc;
    const free = m._free || m.free;
    if (typeof m[setter] !== 'function' || !malloc || !free) return;
    const count = times.length;
    const tPtr = malloc(count);
    const lPtr = malloc(count);
    const heapU8 = m.HEAPU8 || new Uint8Array(m.wasmMemory.buffer);
    heapU8.set(times, tPtr);
    heapU8.set(levs, lPtr);
    m[setter](ins, tPtr, lPtr, count);
    free(tPtr); free(lPtr);
  }

  async handleMessage(data) {
    this.songSwap.note(data);
    if (data.type !== 'init' && !this.module && this.initializing) return;

    switch (data.type) {
      case 'init':
        this.previewModule = null;
        await this.initModule(data.sampleRate, data.wasmBinary, data.jsCode);
        break;

      case 'loadModule':
        this.playing = false;
        if (this.module && typeof this.module._sawteeth_init === 'function') {
          try {
            this.channelGains.clear(); // sawteeth_init opens every channel
            if (!this.openSong(data.moduleData)) return;
            // New preview voices copy this song's instruments, also when a swap has left them in the other instance.
            if (this.previewModule && this.previewModule !== this.module) this.initSong(this.previewModule, data.moduleData);

            // Loaded only so keyboard preview voices can copy instruments: do not play the song.
            // (sawteeth_stop would free the instruments the voices copy, so only skip rendering the song.)
            this.songSilent = !!data.previewOnly;
            this.framesPlayed = 0;
            this.grid = data.grid;
            this.lastPosted = -1;
            this.playing = !this.songSilent;

            const meta = {};
            if (typeof this.module._sawteeth_get_num_channels === 'function') {
              meta.channels = this.module._sawteeth_get_num_channels();
            }
            this.port.postMessage({ type: 'moduleLoaded', meta });
          } catch (error) {
            this.port.postMessage({ type: 'error', message: error.message });
          }
        } else {
          // Answer every load: the engine waits for moduleLoaded or error before it reports loaded.
          this.port.postMessage({ type: 'error', message: 'Sawteeth player not initialised' });
        }
        break;

      case 'swapModule': // a stopped song takes no swap: the next play loads the edited song
        if (this.playing) this.songSwap.swap(data);
        break;

      case 'stop':
        if (this.module && typeof this.module._sawteeth_stop === 'function') {
          this.module._sawteeth_stop();
          this.playing = false;
          this.framesPlayed = 0;
          this.lastPosted = -1;
          this.port.postMessage({ type: 'stopped' });
        }
        break;

      case 'setMuteMask': {
        if (this.module && typeof this.module._sawteeth_set_channel_gain === 'function') {
          const mask = data.mask || 0;
          const numCh = typeof this.module._sawteeth_get_num_channels === 'function'
            ? this.module._sawteeth_get_num_channels() : 12;
          for (let ch = 0; ch < numCh; ch++) {
            const muted = (mask & (1 << ch)) === 0;
            this.setGain(ch, muted ? 0.0 : 1.0);
          }
        }
        break;
      }

      case 'setChannelGain':
        if (this.module && typeof this.module._sawteeth_set_channel_gain === 'function') {
          this.setGain(data.channel, data.gain);
        }
        break;

      case 'setParam':
        this.editInstrument(data.ins, (m) => { if (typeof m._sawteeth_set_param === 'function') m._sawteeth_set_param(data.ins, data.paramId, data.value); });
        break;

      case 'getInstrument': {
        if (!this.module) break;
        const m = this.module;
        const idx = data.ins;
        const result = { ins: idx };

        // Scalar params
        if (typeof m._sawteeth_get_param === 'function') {
          result.filterMode = m._sawteeth_get_param(idx, 0);
          result.clipMode   = m._sawteeth_get_param(idx, 1);
          result.boost      = m._sawteeth_get_param(idx, 2);
          result.vibS       = m._sawteeth_get_param(idx, 3);
          result.vibD       = m._sawteeth_get_param(idx, 4);
          result.pwmS       = m._sawteeth_get_param(idx, 5);
          result.pwmD       = m._sawteeth_get_param(idx, 6);
          result.res        = m._sawteeth_get_param(idx, 7);
          result.sps        = m._sawteeth_get_param(idx, 8);
          result.len        = m._sawteeth_get_param(idx, 9);
          result.loop       = m._sawteeth_get_param(idx, 10);
        }

        // Amp envelope
        const ampPts = typeof m._sawteeth_get_amp_points === 'function' ? m._sawteeth_get_amp_points(idx) : 0;
        if (ampPts > 0) {
          const malloc = m._malloc || m.malloc;
          const free = m._free || m.free;
          if (malloc && free) {
            const tPtr = malloc(ampPts);
            const lPtr = malloc(ampPts);
            m._sawteeth_get_amp_env(idx, tPtr, lPtr, ampPts);
            const heapU8 = m.HEAPU8 || new Uint8Array(m.wasmMemory.buffer);
            result.ampEnv = [];
            for (let i = 0; i < ampPts; i++) {
              result.ampEnv.push({ time: heapU8[tPtr + i], lev: heapU8[lPtr + i] });
            }
            free(tPtr); free(lPtr);
          }
        }

        // Filter envelope
        const fltPts = typeof m._sawteeth_get_filter_points === 'function' ? m._sawteeth_get_filter_points(idx) : 0;
        if (fltPts > 0) {
          const malloc = m._malloc || m.malloc;
          const free = m._free || m.free;
          if (malloc && free) {
            const tPtr = malloc(fltPts);
            const lPtr = malloc(fltPts);
            m._sawteeth_get_filter_env(idx, tPtr, lPtr, fltPts);
            const heapU8 = m.HEAPU8 || new Uint8Array(m.wasmMemory.buffer);
            result.filterEnv = [];
            for (let i = 0; i < fltPts; i++) {
              result.filterEnv.push({ time: heapU8[tPtr + i], lev: heapU8[lPtr + i] });
            }
            free(tPtr); free(lPtr);
          }
        }

        // Steps (arpeggio/waveform sequence)
        const stepCount = typeof m._sawteeth_get_step_count === 'function' ? m._sawteeth_get_step_count(idx) : 0;
        if (stepCount > 0) {
          const malloc = m._malloc || m.malloc;
          const free = m._free || m.free;
          if (malloc && free) {
            const nPtr = malloc(stepCount);
            const wPtr = malloc(stepCount);
            const rPtr = malloc(stepCount);
            m._sawteeth_get_steps(idx, nPtr, wPtr, rPtr, stepCount);
            const heapU8 = m.HEAPU8 || new Uint8Array(m.wasmMemory.buffer);
            result.steps = [];
            for (let i = 0; i < stepCount; i++) {
              result.steps.push({
                note: heapU8[nPtr + i],
                wForm: heapU8[wPtr + i],
                relative: heapU8[rPtr + i] !== 0,
              });
            }
            free(nPtr); free(wPtr); free(rPtr);
          }
        }

        this.port.postMessage({ type: 'instrumentData', data: result });
        break;
      }

      case 'setAmpEnv':
        this.editInstrument(data.ins, (m) => this.setEnvelope(m, '_sawteeth_set_amp_env', data));
        break;

      case 'setFilterEnv':
        this.editInstrument(data.ins, (m) => this.setEnvelope(m, '_sawteeth_set_filter_env', data));
        break;

      case 'setStep':
        this.editInstrument(data.ins, (m) => {
          if (typeof m._sawteeth_set_step === 'function') m._sawteeth_set_step(data.ins, data.stepIdx, data.note, data.wForm, data.relative ? 1 : 0);
        });
        break;

      // Standalone preview voices (keyboard notes). Own state, own copy of the
      // instrument; run the replayer's instrument code, independent of the song.
      case 'createPlayer': {
        const m = this.previewHost();
        const handle = m && typeof m._sawteeth_preview_create === 'function'
          ? m._sawteeth_preview_create(data.ins | 0) : -1;
        if (handle >= 0) this.previewResamplers[handle] = newResampler();
        this.port.postMessage({ type: 'playerCreated', requestId: data.requestId, handle });
        break;
      }

      case 'noteOn':
        if (this.previewModule && typeof this.previewModule._sawteeth_preview_note_on === 'function') {
          this.previewModule._sawteeth_preview_note_on(data.handle, data.note | 0, data.velocity | 0);
        }
        break;

      case 'noteOff':
        if (this.previewModule && typeof this.previewModule._sawteeth_preview_note_off === 'function') {
          this.previewModule._sawteeth_preview_note_off(data.handle);
        }
        break;

      case 'destroyPlayer':
        if (this.previewModule && typeof this.previewModule._sawteeth_preview_free === 'function') {
          this.previewModule._sawteeth_preview_free(data.handle);
        }
        this.previewResamplers[data.handle] = undefined;
        break;

      case 'dispose':
        this.previewModule = null;
        this.cleanup();
        break;
    }
  }

  async initModule(sampleRate, wasmBinary, jsCode) {
    this.initializing = true;
    try {
      this.cleanup();

      if (jsCode && !globalThis.Sawteeth) {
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
        if (typeof globalThis.MutationObserver === 'undefined') {
          globalThis.MutationObserver = class { constructor() {} observe() {} disconnect() {} };
        }
        if (typeof globalThis.DOMParser === 'undefined') {
          globalThis.DOMParser = class { parseFromString() { return { querySelector: () => null, querySelectorAll: () => [] }; } };
        }
        if (typeof globalThis.URL === 'undefined') {
          globalThis.URL = class { constructor(path) { this.href = path; } };
        }

        const wrappedCode = jsCode + '\nreturn createSawteeth;';
        const factory = new Function(wrappedCode);
        const result = factory();

        if (typeof result === 'function') {
          globalThis.Sawteeth = result;
        } else {
          this.port.postMessage({ type: 'error', message: 'Failed to load JS module' });
          return;
        }
      }

      if (typeof globalThis.Sawteeth !== 'function') {
        this.port.postMessage({ type: 'error', message: 'Sawteeth factory not available' });
        return;
      }

      let capturedMemory = null;
      const origInstantiate = WebAssembly.instantiate;
      WebAssembly.instantiate = async function(...args) {
        const result = await origInstantiate.apply(this, args);
        const instance = result.instance || result;
        if (instance.exports) {
          for (const value of Object.values(instance.exports)) {
            if (value instanceof WebAssembly.Memory) { capturedMemory = value; break; }
          }
        }
        return result;
      };

      const config = {};
      if (wasmBinary) config.wasmBinary = wasmBinary;

      try {
        this.module = await globalThis.Sawteeth(config);
      } finally {
        WebAssembly.instantiate = origInstantiate;
      }

      if (!this.module.wasmMemory && capturedMemory) {
        this.module.wasmMemory = capturedMemory;
      }

      const malloc = this.module._malloc || this.module.malloc;
      if (malloc) {
        this.interleavedPtr = malloc(this.bufferSize * 2 * 4);
        if (!this.interleavedPtr) {
          this.port.postMessage({ type: 'error', message: 'malloc failed for output buffer' });
          return;
        }
      }

      if (typeof this.module._sawteeth_set_sample_rate === 'function') {
        this.module._sawteeth_set_sample_rate(sampleRate);
      }

      this.updateBufferViews();
      this.initialized = true;
      this.initializing = false;
      this.port.postMessage({ type: 'ready' });
    } catch (error) {
      this.initializing = false;
      this.port.postMessage({ type: 'error', message: error.message });
    }
  }

  /**
   * Per-channel scope taps: one float buffer per song channel in WASM memory that
   * sawteeth_render fills with that channel's samples (44100 Hz, before the
   * resampler), so the oscilloscopes read engine output and never re-render.
   */
  setupChannelTaps(numCh) {
    const m = this.module;
    if (!m || typeof m._sawteeth_set_channel_tap !== 'function') return;
    const malloc = m._malloc || m.malloc;
    this.releaseChannelTaps();
    for (let c = 0; c < numCh; c++) {
      const ptr = malloc(this.bufferSize * 4);
      if (!ptr) break;
      this.tapPtrs.push(ptr);
      m._sawteeth_set_channel_tap(c, ptr);
    }
  }

  /** Stream the channel samples of the last `frames` song frames (see worklets/channel-stream.js). */
  /** Clear the C taps, free the tap buffers from the module that allocated them, drop the views. */
  releaseChannelTaps() {
    const m = this.module;
    if (m) {
      if (typeof m._sawteeth_set_channel_tap === 'function') {
        for (let c = 0; c < 12; c++) m._sawteeth_set_channel_tap(c, 0);
      }
      const free = m._free || m.free;
      if (this.tapPtrs && free) for (const p of this.tapPtrs) free(p);
    }
    this.tapPtrs = [];
    this.tapViews = null;
    this.tapHeap = null;
  }

  streamChannelTaps(frames) {
    if (!this.tapPtrs || this.tapPtrs.length === 0 || !globalThis.DevilboxChannelStream) return;
    const heap = this.module.HEAPF32 || (this.module.wasmMemory && new Float32Array(this.module.wasmMemory.buffer));
    if (!heap) return;
    if (this.tapHeap !== heap.buffer) {
      this.tapViews = this.tapPtrs.map((ptr) => new Float32Array(heap.buffer, ptr, this.bufferSize));
      this.tapHeap = heap.buffer;
    }
    // The engine renders at 44100 Hz, so the scope data states 44100.
    this._stream ||= new globalThis.DevilboxChannelStream(this.port, 44100);
    this._stream.writeFloat32(this.tapViews, frames);
  }

  updateBufferViews() {
    if (!this.module || !this.interleavedPtr) return;
    const heapF32 = this.module.HEAPF32 || (this.module.wasmMemory && new Float32Array(this.module.wasmMemory.buffer));
    if (!heapF32) return;
    if (this.lastHeapBuffer !== heapF32.buffer) {
      this.interleavedBuf = new Float32Array(heapF32.buffer, this.interleavedPtr, this.bufferSize * 2);
      this.lastHeapBuffer = heapF32.buffer;
    }
  }

  cleanup() {
    this.releaseChannelTaps();
    if (this.module && typeof this.module._sawteeth_stop === 'function') {
      try { this.module._sawteeth_stop(); } catch (e) {}
    }
    const free = this.module?._free || this.module?.free;
    if (free && this.interleavedPtr) { free(this.interleavedPtr); this.interleavedPtr = 0; }
    this.interleavedBuf = null;
    this.module = null;
    this.initialized = false;
    this.lastHeapBuffer = null;
  }

  resyncPreviews(ins) {
    if (this.previewModule && typeof this.previewModule._sawteeth_preview_resync === 'function') {
      this.previewModule._sawteeth_preview_resync(ins);
    }
  }

  /**
   * Pull engine frames (44100 Hz, interleaved stereo in `buf`) through
   * `render` and write `n` linearly interpolated frames at the context rate.
   * Same scheme as Kdm.worklet.js. `render(frames)` fills `buf`; frames
   * it does not write stay zero.
   */
  resampleInto(state, buf, outL, outR, n, render) {
    const ratio = 44100 / sampleRate;
    const need = Math.floor(state.frac + (n - 1) * ratio) + 2;
    while (state.qlen < need) {
      const frames = Math.min(this.bufferSize, need - state.qlen);
      buf.fill(0);
      render(frames);
      if ((state.qlen + frames) * 2 > state.q.length) {
        const bigger = new Float32Array((state.qlen + frames) * 4);
        bigger.set(state.q.subarray(0, state.qlen * 2));
        state.q = bigger;
      }
      state.q.set(buf.subarray(0, frames * 2), state.qlen * 2);
      state.qlen += frames;
    }
    for (let i = 0; i < n; i++) {
      const pos = state.frac + i * ratio;
      const j = Math.floor(pos);
      const t = pos - j;
      outL[i] = state.q[2 * j] * (1 - t) + state.q[2 * j + 2] * t;
      outR[i] = state.q[2 * j + 1] * (1 - t) + state.q[2 * j + 3] * t;
    }
    const end = state.frac + n * ratio;
    const used = Math.floor(end);
    state.frac = end - used;
    state.q.copyWithin(0, used * 2, state.qlen * 2);
    state.qlen = Math.max(0, state.qlen - used);
  }

  /** n frames of the song at the context rate; `made` hears how many engine frames each pull gave. */
  renderSong(outL, outR, n, made) {
    this.updateBufferViews();
    this.songResampler ||= newResampler();
    this.resampleInto(this.songResampler, this.interleavedBuf, outL, outR, n, (frames) => {
      const written = this.module._sawteeth_render(this.interleavedPtr, frames);
      if (written > 0 && made) made(written);
    });
    return n;
  }

  /** Each preview voice on the output of its handle (outputs[1 + handle]), so every instrument keeps its own volume and effects. */
  renderPreviews(outputs, n) {
    const m = this.previewHost();
    if (!m || !this.previewPtr || typeof m._sawteeth_preview_render_voice !== 'function') return;
    const heapF32 = m.HEAPF32 || (m.wasmMemory && new Float32Array(m.wasmMemory.buffer));
    if (!heapF32) return;
    if (!this.previewBuf || this.previewBuf.buffer !== heapF32.buffer) {
      this.previewBuf = new Float32Array(heapF32.buffer, this.previewPtr, this.bufferSize * 2);
    }
    this.previewResamplers.forEach((resampler, voice) => {
      const out = outputs[1 + voice];
      if (!resampler || !out || out.length < 2) return;
      this.resampleInto(resampler, this.previewBuf, out[0], out[1], n, (frames) => m._sawteeth_preview_render_voice(voice, this.previewPtr, frames));
    });
  }

  /** Tell the main thread the replayer's own row, once per change; the pattern editor follows it. */
  postPosition(songPos, row) {
    const at = songPos * 65536 + row;
    if (at === this.lastPosted) return;
    this.lastPosted = at;
    this.port.postMessage({ type: 'position', songPos, row });
  }

  /** The player's tick on the grid: every row is rowTicks long, and after the last row the song goes on at restartRow. */
  reportRow() {
    if (!this.grid) return;
    const tick = this.module._sawteeth_get_tick();
    if (tick < 0) return;
    const { rowTicks, rows, restartRow } = this.grid;
    let row = Math.floor(tick / rowTicks);
    if (row >= rows) row = restartRow + (row - restartRow) % (rows - restartRow);
    this.postPosition(row >> 6, row & 63);
  }

  process(inputs, outputs, parameters) {
    this.songSwap.step();
    if (!this.initialized || !this.module) return true;
    const output = outputs[0];
    if (!output || output.length < 2) return true;
    const outputL = output[0];
    const outputR = output[1];
    if (!outputL || !outputR) return true;

    const numSamples = Math.min(outputL.length, this.bufferSize);

    if (typeof this.module._sawteeth_render === 'function') {
      this.updateBufferViews();
      if (this.interleavedBuf) {
        // The engine synthesises at 44100 Hz (one tick = spsPal samples at that rate,
        // every oscillator step is a fraction of 44100). Handing its samples to a
        // 48000 Hz context unchanged plays the song 8.8 % fast and 1.5 semitones
        // sharp, and the grid clock (20 ms ticks) leaves the audio behind. Resample
        // both outputs from 44100 Hz to the context rate.
        if (this.songSilent) { outputL.fill(0); outputR.fill(0); }
        else this.renderSong(outputL, outputR, numSamples, (written) => this.streamChannelTaps(written));
        if (this.playing) {
          this.framesPlayed += numSamples;
          this.reportRow();
        }
      }
    }
    // Keyboard preview voices leave on their own outputs (outputs[1] and up), so the
    // song output is never doubled by them.
    this.renderPreviews(outputs, numSamples);
    return true;
  }
}

registerProcessor('sawteeth-processor', SawteethProcessor);
