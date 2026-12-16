/**
 * Sonix.worklet.js - AudioWorklet processor for Sonix WASM player
 *
 * Supports SNX, SMUS, and TINY Sonix music formats.
 * The WASM sonix_render() writes interleaved stereo (LRLRLR...) into a
 * single float buffer. We deinterleave into the WebAudio output channels.
 */

class SonixProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.interleavedPtr = 0;
    this.interleavedBuf = null;
    this.initialized = false;
    this.bufferSize = 128;
    this.lastHeapBuffer = null;
    this.initializing = false;
    this.muteMask = 0xFFFFFFFF;
    // Frames the playing song has rendered since it was opened: a swap catches the edited song up to it.
    this.playing = false;
    this.framesPlayed = 0;
    // Per-channel scope capture for the oscilloscope / VU meters.
    this.numChannels = 0;
    this.scopePtr = 0;        // WASM scratch buffer (2048 int16) for scope reads
    this.scopeCap = 2048;
    // Throttle scope posts: process() runs ~344x/s (128-sample quanta); the VU meters
    // and scopes only need ~60-80fps. Posting every block floods the main thread
    // (structured-clone of 4 Int16Arrays + oscilloscope store re-render) and spikes CPU.

    // Playback-position feedback: poll the driver's current grid row and post it so
    // the editor cursor follows the native audio instead of a free-running TS clock.
    // Same cadence as the scopes; only post when the row actually changed.
    this.posPostDivider = 4;
    // Per-channel peak levels for the tracker VU meters (same 'chLevels' feed as JamCracker).
    this.levelPeaks = [];
    this.levelsCounter = 0;
    this.posPostCounter = 0;
    this.lastPostedRow = -1;

    // Per-channel dub sends (worklets/channel-outputs.js). No isolation
    // slots: the C mixes the channels, so none can leave output 0 here.
    this._outs = globalThis.DevilboxChannelOutputs ? new globalThis.DevilboxChannelOutputs() : null;

    this.port.onmessage = (event) => {
      this.handleMessage(event.data);
    };
  }

  async handleMessage(data) {
    if (this._outs && this._outs.handleMessage(data)) return;
    if (data.type !== 'init' && !this.module && this.initializing) {
      return;
    }

    switch (data.type) {
      case 'init':
        await this.initModule(data.sampleRate, data.wasmBinary, data.jsCode);
        break;

      case 'loadModule':
        this.openSong(data, true);
        break;

      case 'swapModule':
        this.swapModule(data);
        break;

      case 'play':
        // Start-at-position: the song began at load, so discard only the frames still short of the seek target.
        if (this._outs && this.playing && this.module && this._outs.seekFrames > 0) {
          this.updateBufferViews();
          this._outs.seekFrames = Math.max(0, this._outs.seekFrames - this.framesPlayed);
          this._outs.discardSeek((n) => {
            const got = this.module._sonix_render(this.interleavedPtr, n);
            if (got > 0) this.framesPlayed += got;
            return got;
          }, this.bufferSize);
        }
        break;

      case 'setSynthParams':
        this.applySynthParams(data.params);
        break;

      case 'stop':
        if (this.module && typeof this.module._sonix_stop === 'function') {
          this.module._sonix_stop();
          this.playing = false;
          this.framesPlayed = 0;
          this.port.postMessage({ type: 'stopped' });
        }
        break;

      case 'setSoloChannel':
        this.soloChannel = data.channel;
        if (this.module && typeof this.module._sonix_set_solo_channel === 'function') {
          this.module._sonix_set_solo_channel(data.channel);
        }
        break;

      case 'setStereoMix':
        this.stereoMix = data.mix;
        if (this.module && typeof this.module._sonix_set_stereo_mix === 'function') {
          this.module._sonix_set_stereo_mix(data.mix);
        }
        break;

      case 'setMuteMask':
        this.muteMask = data.mask;
        if (this.module && typeof this.module._sonix_set_mute_mask === 'function') {
          this.module._sonix_set_mute_mask(data.mask >>> 0);
        }
        break;

      case 'dispose':
        this.cleanup();
        break;
    }
  }

  /**
   * Opens a song (module bytes + memfs sidecars + song path) and starts it. `announce` posts moduleLoaded and the synth
   * params (a load); a swap opens silently. False (error posted) when it does not open.
   */
  openSong(data, announce) {
    if (this.module && typeof this.module._sonix_init === 'function') {
      try {
        // Load sidecar instrument files into memfs first
        if (data.sidecarFiles && Array.isArray(data.sidecarFiles)) {
          if (typeof this.module._sonix_memfs_clear === 'function') {
            this.module._sonix_memfs_clear();
          }
          for (const file of data.sidecarFiles) {
            this.addMemfsFile(file.path, file.data);
          }
        }

        const uint8Data = new Uint8Array(data.moduleData);
        const malloc = this.module._malloc || this.module.malloc;
        if (!malloc) {
          this.port.postMessage({ type: 'error', message: 'malloc not available' });
          return false;
        }

        const wasmPtr = malloc(uint8Data.length);
        if (!wasmPtr) {
          this.port.postMessage({ type: 'error', message: 'malloc failed for module data' });
          return false;
        }

        const heapU8 = this.getHeapU8();
        if (!heapU8) {
          const free = this.module._free || this.module.free;
          if (free) free(wasmPtr);
          this.port.postMessage({ type: 'error', message: 'HEAPU8 not available' });
          return false;
        }

        heapU8.set(uint8Data, wasmPtr);
        const result = this.module._sonix_init(wasmPtr, uint8Data.length);
        const free = this.module._free || this.module.free;
        if (free) free(wasmPtr);

        if (result < 0) {
          const errStr = this.readCString(this.module._sonix_get_error());
          this.port.postMessage({ type: 'error', message: `sonix_init failed (${result}): ${errStr}` });
          return false;
        }

        // Load sidecar instruments if a song path was provided
        if (data.songPath && typeof this.module._sonix_load_instruments === 'function') {
          const pathPtr = this.allocCString(data.songPath);
          if (pathPtr) {
            this.module._sonix_load_instruments(pathPtr);
            if (free) free(pathPtr);
          }
        }

        // Start playback
        if (typeof this.module._sonix_start === 'function') {
          this.module._sonix_start();
        }

        // Gather metadata
        const meta = {
          format: this.readCString(this.module._sonix_get_format_name()),
          numChannels: this.module._sonix_get_num_channels(),
          numInstruments: this.module._sonix_get_num_instruments(),
          numSamples: this.module._sonix_get_num_samples(),
        };

        this.numChannels = meta.numChannels | 0;
        this.playing = true;
        this.framesPlayed = 0;
        if (!announce) return true;
        this.port.postMessage({ type: 'moduleLoaded', meta });
        // Read back the WASM-parsed synth params so the editor/store can mirror them.
        this.postSynthParams();
        return true;
      } catch (error) {
        this.port.postMessage({ type: 'error', message: error.message });
      }
    } else {
      // Answer every load: the engine waits for moduleLoaded or error before it reports loaded.
      this.port.postMessage({ type: 'error', message: 'Sonix player not initialised' });
    }
    return false;
  }

  /**
   * An edited song takes the place of the playing one without a restart (the 'engine-swap' route): the edited module and
   * sidecars are opened and run silently for the frames already played, in the blocks they were played in (the driver is
   * deterministic); from there it plays on at the position the listener is at. sonix_init resets the mix settings, so the
   * listener's are put back.
   * shortcut: the catch-up runs in one call (about 1 ms per second played), so an edit late in a long song can drop a few
   * audio quanta; upgrade to a sliced catch-up like Nuade.worklet.js if that is heard.
   */
  swapModule(data) {
    if (!this.playing || !this.module) return;
    const played = this.framesPlayed;
    if (!this.openSong(data, false)) return;
    if (typeof this.module._sonix_set_mute_mask === 'function') this.module._sonix_set_mute_mask(this.muteMask >>> 0);
    if (this.soloChannel !== undefined && typeof this.module._sonix_set_solo_channel === 'function') this.module._sonix_set_solo_channel(this.soloChannel);
    if (this.stereoMix !== undefined && typeof this.module._sonix_set_stereo_mix === 'function') this.module._sonix_set_stereo_mix(this.stereoMix);
    this.updateBufferViews();
    let left = played;
    while (left > 0) {
      const got = this.module._sonix_render(this.interleavedPtr, Math.min(this.bufferSize, left));
      if (got <= 0) break;
      left -= got;
    }
    this.framesPlayed = played - left;
    this.port.postMessage({ type: 'moduleSwapped', frames: this.framesPlayed });
  }

  addMemfsFile(path, dataArray) {
    if (!this.module || typeof this.module._sonix_memfs_add !== 'function') return;
    const uint8Data = new Uint8Array(dataArray);
    const malloc = this.module._malloc || this.module.malloc;
    const free = this.module._free || this.module.free;
    if (!malloc) return;

    const pathPtr = this.allocCString(path);
    if (!pathPtr) return;

    const dataPtr = malloc(uint8Data.length);
    if (!dataPtr) { if (free) free(pathPtr); return; }

    const heapU8 = this.getHeapU8();
    if (heapU8) {
      heapU8.set(uint8Data, dataPtr);
      this.module._sonix_memfs_add(pathPtr, dataPtr, uint8Data.length);
    }

    if (free) { free(dataPtr); free(pathPtr); }
  }

  // Read a 128-byte signed int8 array from the WASM via getFn(index, ptr).
  readInt8Array(getFn, i) {
    const ptr = this.module._malloc(128);
    if (!ptr) return null;
    getFn(i, ptr);
    const heap = this.getHeapU8();
    const out = new Array(128);
    for (let k = 0; k < 128; k++) { const b = heap[ptr + k]; out[k] = b < 128 ? b : b - 256; }
    this.module._free(ptr);
    return out;
  }

  // Write a 128-element signed array to the WASM via setFn(index, ptr).
  writeInt8Array(setFn, i, arr) {
    const ptr = this.module._malloc(128);
    if (!ptr) return;
    const heap = this.getHeapU8();
    for (let k = 0; k < 128; k++) heap[ptr + k] = (arr[k] | 0) & 0xff;
    setFn(i, ptr);
    this.module._free(ptr);
  }

  // Read every synth instrument's params from the WASM and post to the engine.
  postSynthParams() {
    const m = this.module;
    if (!m || typeof m._sonix_synth_is_synth !== 'function') return;
    const instruments = [];
    for (let i = 0; i < 64; i++) {
      if (!m._sonix_synth_is_synth(i)) continue;
      instruments.push({
        index: i,
        baseVol: m._sonix_synth_get_base_vol(i),
        portFlag: m._sonix_synth_get_port_flag(i),
        c2: m._sonix_synth_get_c2(i),
        c4: m._sonix_synth_get_c4(i),
        filterBase: m._sonix_synth_get_filter_base(i),
        filterRange: m._sonix_synth_get_filter_range(i),
        filterEnvSens: m._sonix_synth_get_filter_env_sens(i),
        envScanRate: m._sonix_synth_get_env_scan_rate(i),
        envLoopMode: m._sonix_synth_get_env_loop_mode(i),
        envDelayInit: m._sonix_synth_get_env_delay_init(i),
        envVolScale: m._sonix_synth_get_env_vol_scale(i),
        envPitchScale: m._sonix_synth_get_env_pitch_scale(i),
        slideRate: m._sonix_synth_get_slide_rate(i),
        wave: this.readInt8Array(m._sonix_synth_get_wave.bind(m), i),
        envTable: this.readInt8Array(m._sonix_synth_get_env_table.bind(m), i),
        lfoWave: this.readInt8Array(m._sonix_synth_get_lfo_wave.bind(m), i),
        egLevels: [0,1,2,3].map((j) => m._sonix_synth_get_eg_level(i, j)),
        egRates: [0,1,2,3].map((j) => m._sonix_synth_get_eg_rate(i, j)),
      });
    }
    this.port.postMessage({ type: 'synthParams', instruments });
  }

  // Push edited synth params back into the WASM (live edit; set_wave recomputes filter bank).
  applySynthParams(p) {
    const m = this.module;
    if (!m || !p || typeof m._sonix_synth_set_vol_params !== 'function') return;
    const i = p.index;
    m._sonix_synth_set_vol_params(i, p.baseVol | 0, p.portFlag | 0);
    m._sonix_synth_set_blend_params(i, p.c2 | 0, p.c4 | 0);
    m._sonix_synth_set_filter_params(i, p.filterBase | 0, p.filterRange | 0, p.filterEnvSens | 0);
    m._sonix_synth_set_env_params(i, p.envScanRate | 0, p.envLoopMode | 0, p.envDelayInit | 0, p.envVolScale | 0, p.envPitchScale | 0);
    m._sonix_synth_set_slide_rate(i, p.slideRate | 0);
    if (Array.isArray(p.wave)) this.writeInt8Array(m._sonix_synth_set_wave.bind(m), i, p.wave);
    if (Array.isArray(p.envTable)) this.writeInt8Array(m._sonix_synth_set_env_table.bind(m), i, p.envTable);
    if (Array.isArray(p.lfoWave)) this.writeInt8Array(m._sonix_synth_set_lfo_wave.bind(m), i, p.lfoWave);
    if (Array.isArray(p.egLevels)) p.egLevels.forEach((v, j) => m._sonix_synth_set_eg_level(i, j, v | 0));
    if (Array.isArray(p.egRates)) p.egRates.forEach((v, j) => m._sonix_synth_set_eg_rate(i, j, v | 0));
  }

  allocCString(str) {
    const malloc = this.module._malloc || this.module.malloc;
    if (!malloc) return 0;
    // AudioWorkletGlobalScope has no TextEncoder — encode UTF-8 by hand, else
    // "TextEncoder is not defined" throws and every memfs path / songPath is lost
    // (instruments never load → silence).
    const bytes = [];
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      if (c < 0x80) bytes.push(c);
      else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    bytes.push(0); // NUL terminator
    const ptr = malloc(bytes.length);
    if (!ptr) return 0;
    const heapU8 = this.getHeapU8();
    if (heapU8) heapU8.set(bytes, ptr);
    return ptr;
  }

  readCString(ptr) {
    if (!ptr) return '';
    const heapU8 = this.getHeapU8();
    if (!heapU8) return '';
    let end = ptr;
    while (heapU8[end] !== 0 && end < heapU8.length) end++;
    const bytes = heapU8.subarray(ptr, end);
    // Manual ASCII decode (TextDecoder not available in worklet)
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return s;
  }

  getHeapU8() {
    if (!this.module) return null;
    return this.module.HEAPU8 || (this.module.wasmMemory && new Uint8Array(this.module.wasmMemory.buffer));
  }

  async initModule(sampleRate, wasmBinary, jsCode) {
    this.initializing = true;
    try {
      this.cleanup();

      if (jsCode && !globalThis.createSonix) {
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

        const wrappedCode = jsCode + '\nreturn createSonix;';
        const factory = new Function(wrappedCode);
        const result = factory();

        if (typeof result === 'function') {
          globalThis.createSonix = result;
        } else {
          this.port.postMessage({ type: 'error', message: 'Failed to load Sonix JS module' });
          return;
        }
      }

      if (typeof globalThis.createSonix !== 'function') {
        this.port.postMessage({ type: 'error', message: 'createSonix factory not available' });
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
        this.module = await globalThis.createSonix(config);
      } finally {
        WebAssembly.instantiate = origInstantiate;
      }

      if (!this.module.wasmMemory && capturedMemory) {
        this.module.wasmMemory = capturedMemory;
      }

      // Allocate interleaved stereo buffer
      const malloc = this.module._malloc || this.module.malloc;
      if (malloc) {
        this.interleavedPtr = malloc(this.bufferSize * 2 * 4);
        if (!this.interleavedPtr) {
          this.port.postMessage({ type: 'error', message: 'malloc failed for output buffer' });
          return;
        }
        // Scratch buffer for per-channel scope reads (2048 int16).
        this.scopePtr = malloc(this.scopeCap * 2);
      }

      // Set sample rate
      if (typeof this.module._sonix_set_sample_rate === 'function') {
        this.module._sonix_set_sample_rate(sampleRate);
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
    if (this.module && typeof this.module._sonix_stop === 'function') {
      this.module._sonix_stop();
    }
    const free = this.module?._free || this.module?.free;
    if (free && this.interleavedPtr) { free(this.interleavedPtr); this.interleavedPtr = 0; }
    if (free && this.scopePtr) { free(this.scopePtr); this.scopePtr = 0; }
    this.interleavedBuf = null;
    this.module = null;
    this.initialized = false;
    this.lastHeapBuffer = null;
  }

  process(inputs, outputs, parameters) {
    if (!this.initialized || !this.module) return true;
    const output = outputs[0];
    if (!output || output.length < 2) return true;
    const outputL = output[0];
    const outputR = output[1];
    if (!outputL || !outputR) return true;

    const numSamples = Math.min(outputL.length, this.bufferSize);

    if (typeof this.module._sonix_render === 'function') {
      this.updateBufferViews();
      if (this.interleavedBuf) {
        // Channels in an isolation slot leave the C mix; the scope capture (the slot's source) keeps them.
        if (this._outs && this.module._sonix_set_isolate_mask) this.module._sonix_set_isolate_mask(this._outs.isolatedMask >>> 0);
        const rendered = this.module._sonix_render(this.interleavedPtr, numSamples);
        if (rendered > 0) {
          this.framesPlayed += rendered;
          for (let i = 0; i < rendered; i++) {
            outputL[i] = this.interleavedBuf[i * 2];
            outputR[i] = this.interleavedBuf[i * 2 + 1];
          }
          // Every render: the scope samples cover only the last render.
          this.postChannelScopes(outputs);
          if (++this.posPostCounter >= this.posPostDivider) {
            this.posPostCounter = 0;
            this.postDisplayRow();
          }
        }
      }
    }
    return true;
  }

  // Read the per-channel scope samples captured during the last _sonix_render()
  // and post them to the main thread for the oscilloscope / VU meters.
  postChannelScopes(outputs) {
    const m = this.module;
    if (!m || !this.scopePtr || this.numChannels <= 0) return;
    if (typeof m._sonix_get_scope_count !== 'function') return;

    const count = m._sonix_get_scope_count();
    if (count <= 0) return;
    const n = count > this.scopeCap ? this.scopeCap : count;

    const heapU8 = this.getHeapU8();
    if (!heapU8) return;
    const buffer = heapU8.buffer;

    // Peak of each channel's scope since the last post. The scope is on Paula's per-channel DAC scale (sonix.c
    // "s *= vol * 0.25f"): a full-scale wave at volume 64 peaks at 127 * 64 = 8128, so that is meter level 1,
    // the level the sibling Paula engines report as volume / 64.
    for (let ch = 0; ch < this.numChannels; ch++) {
      m._sonix_get_channel_scope(ch, this.scopePtr, n);
      const v = new Int16Array(buffer, this.scopePtr, n);
      let pk = this.levelPeaks[ch] || 0;
      for (let i = 0; i < n; i++) { const a = v[i] < 0 ? -v[i] : v[i]; if (a > pk) pk = a; }
      this.levelPeaks[ch] = pk;
    }
    if (++this.levelsCounter >= 8) {
      this.levelsCounter = 0;
      const levels = new Array(this.numChannels);
      for (let ch = 0; ch < this.numChannels; ch++) { levels[ch] = Math.min(1, (this.levelPeaks[ch] || 0) / 8128); this.levelPeaks[ch] = 0; }
      this.port.postMessage({ type: 'chLevels', levels, audioTime: currentTime });
    }

    if (!globalThis.DevilboxChannelStream && !this._outs) return;
    const views = new Array(this.numChannels);
    for (let ch = 0; ch < this.numChannels; ch++) {
      m._sonix_get_channel_scope(ch, this.scopePtr, n);
      // The stream copies before the next channel reuses scopePtr.
      views[ch] = new Int16Array(buffer, this.scopePtr, n).slice();
    }
    // Streamed per render into 1024-sample chunks for the oscilloscopes and
    // the per-channel role classifiers (worklets/channel-stream.js).
    if (globalThis.DevilboxChannelStream) {
      this._stream ||= new globalThis.DevilboxChannelStream(this.port, sampleRate);
      this._stream.writeInt16(views, n);
    }
    // Each channel's dub send. The scope holds the DAC-scaled sample × 32767
    // and the mix adds that sample × its pan (sonix.c snx_mix_frames), so
    // 1/32767 puts the send at the channel's level.
    if (this._outs && outputs) this._outs.write(outputs, views, n, (ch) => (ch === 1 || ch === 2 ? 1 : 0), 1 / 32767);
  }

  // Post the driver's current grid row so the main thread can drive the editor
  // cursor from the real playback position (see SonixEngine.onPositionUpdate).
  postDisplayRow() {
    const m = this.module;
    if (!m || typeof m._sonix_get_display_row !== 'function') return;
    const row = m._sonix_get_display_row();
    if (row === this.lastPostedRow) return;
    this.lastPostedRow = row;
    this.port.postMessage({ type: 'position', row });
  }
}

registerProcessor('sonix-processor', SonixProcessor);
