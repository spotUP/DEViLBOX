/**
 * Hively.worklet.js - AudioWorklet processor for HivelyTracker WASM replayer
 *
 * Song player mode: produces ~960 samples/frame at 50Hz, ring-buffered
 * for 128-sample AudioWorklet blocks.
 */

import { TimedEventQueue } from '../shared/timedEventQueue.js';

class HivelyProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.wasm = null;
    this.initialized = false;
    this.playing = false;
    this.tuneLoaded = false;
    this.looping = true;
    // Instrument notes scheduled ahead wait here until their frame (public/shared/timedEventQueue.js)
    this.noteEvents = new TimedEventQueue();

    // Ring buffer for bridging 960-sample frames to 128-sample blocks
    this.ringSize = 8192;
    this.ringL = new Float32Array(this.ringSize);
    this.ringR = new Float32Array(this.ringSize);
    this.ringWritePos = 0;
    this.ringReadPos = 0;
    this.ringAvailable = 0;

    // Playback rate, as a fraction of normal speed.
    //
    // The ring used to be drained one stored sample per output sample, which
    // pins playback to 1.0x. Reading it at a FRACTIONAL rate with linear
    // interpolation slows the song and drops its pitch together, which is what
    // a tape reel actually does — `transportTapeStop` had this for LibOpenMPT
    // only and apologised with a toast on every other format.
    //
    // `rateTarget` is what the main thread asked for; `rateFactor` chases it
    // one block at a time so a step change does not click.
    this.rateFactor = 1.0;
    this.rateTarget = 1.0;
    // Tempo scale: ticks this much faster, pitch untouched (the replayer's
    // samples per tick, hively_set_tempo_scale). The tracker pitch slider
    // under Key Lock. Kept here so a value sent before init still applies.
    this.tempoScale = 1.0;
    // Sub-sample read position, kept separately so rounding never accumulates
    // into a drift at 1.0x.
    this.ringReadFrac = 0;

    // Per-channel gain state (1.0 = full volume, 0.0 = muted).
    // Persisted so gains survive song loops — hvl_InitSubsong resets ht_ChannelGain
    // to 256 on every loop, which would un-mute any channels the user muted.
    this.channelGains = new Float32Array(16).fill(1.0);

    // Per-channel isolation ring buffers (4 slots max)
    this.isolationSlots = [null, null, null, null];
    this.isoRings = [null, null, null, null]; // { ringL, ringR, ringWritePos, ringReadPos, ringAvailable }
    this.savedChannelGains = null; // saved gains during isolation render
    // Per-channel dub-send state — lazily allocated ring buffers mirror
    // isoRings. Indices match MAX_DUB_CHANNELS in ChannelRoutedEffects.ts.
    this.dubChannelEnabled = new Array(32).fill(false);
    // Why the main mix went quiet the moment the first dub tap opened.
    //
    // Opening a tap flips this processor from the fast path (one combined
    // decode) to the split path (tick, then one render per pass). Reported
    // 2026-09-21: "as the first effect fires the ahx goes silent". These count
    // what each path actually produced, so the next read says whether the main
    // render stopped returning samples or the ring stopped being drained.
    this.renderStats = {
      fastFrames: 0, fastSamples: 0,
      splitFrames: 0, mainSamples: 0, mainZeroReturns: 0,
      dubPasses: 0, dubSamples: 0,
      mainRingWrites: 0, mainRingFull: 0,
      lastMainSamples: 0, lastMainPeak: 0,
    };
    this.dubRings = new Array(32).fill(null);

    // Per-channel oscilloscope
    this.oscEnabled = false;
    this.oscNumChannels = 0;

    // WASM float buffers for decode output
    this.decodePtrL = 0;
    this.decodePtrR = 0;
    this.frameSamples = 960; // default for 48kHz

    // Position reporting
    this.reportCounter = 0;
    this.reportInterval = 8; // every ~8 process() calls (~23ms at 128 samples)

    this.port.onmessage = (event) => {
      this.handleMessage(event.data);
    };
  }

  async handleMessage(data) {
    switch (data.type) {
      case 'init':
        await this.initWasm(data.sampleRate, data.wasmBinary, data.jsCode);
        break;

      case 'loadTune':
        this.subsong = 0;
        this.loadTune(data.buffer, data.defStereo || 2);
        break;

      case 'freeTune':
        this.freeTune();
        break;

      case 'initSubsong':
        if (this.wasm && this.tuneLoaded) {
          this.subsong = data.nr || 0;
          this.wasm._hively_init_subsong(this.subsong);
          this._reapplyChannelGains();
          this.resetRingBuffer();
        }
        break;

      // Transport start at a grid row: re-init the subsong, then decode and discard ticks until the replayer's own
      // position and row reach the target (hvl has no seek; setPosition edits the position table).
      case 'seekTo':
        this.seekToRow(data.position, data.row);
        break;

      case 'play':
        this.playing = true;
        break;

      case 'stop':
        this.playing = false;
        this.resetRingBuffer();
        break;

      case 'pause':
        this.playing = false;
        break;

      case 'setLooping':
        this.looping = data.value !== false;
        break;

      case 'dispose':
        this.freeTune();
        this.destroyAllPlayers();
        this.playing = false;
        this.initialized = false;
        break;

      // ── Standalone Instrument Player Messages ──

      case 'createPlayer': {
        // Every request gets one 'playerCreated' answer, -1 for failure: the synth waits for it.
        if (!this.wasm) { this.port.postMessage({ type: 'playerCreated', handle: -1 }); break; }
        const h = this.wasm._hively_create_player(Math.floor(sampleRate));
        this.port.postMessage({ type: 'debug', msg: 'createPlayer handle=' + h + ' sr=' + Math.floor(sampleRate) });
        if (h >= 0) {
          if (!this.playerOutPtrs) {
            this.playerOutPtrs = {};
          }
          // Allocate float buffers for this player (128 samples L+R)
          const floatBytes = 128 * 4;
          this.playerOutPtrs[h] = {
            l: this.wasm._malloc(floatBytes),
            r: this.wasm._malloc(floatBytes),
          };
        } else {
          this.port.postMessage({ type: 'debug', msg: 'hively_create_player failed (max players reached)' });
        }
        this.port.postMessage({ type: 'playerCreated', handle: h });
        break;
      }

      case 'destroyPlayer': {
        if (!this.wasm) break;
        const h = data.handle;
        this.noteEvents.cancelFrom(-Infinity, (e) => e.handle === h);
        if (this.playerOutPtrs && this.playerOutPtrs[h]) {
          this.wasm._free(this.playerOutPtrs[h].l);
          this.wasm._free(this.playerOutPtrs[h].r);
          delete this.playerOutPtrs[h];
        }
        this.wasm._hively_destroy_player(h);
        break;
      }

      case 'setInstrument': {
        if (!this.wasm) break;
        const insData = new Uint8Array(data.buffer);
        const ptr = this.wasm._malloc(insData.length);
        const heap = new Uint8Array(this.wasm.HEAPU8.buffer, ptr, insData.length);
        heap.set(insData);
        this.wasm._hively_player_set_instrument(data.handle, ptr, insData.length);
        this.wasm._free(ptr);
        break;
      }

      case 'noteOn':
      case 'noteOff':
        // Queued by `time`; the handle is chosen by the synth, so a queued noteOff reaches its noteOn's player
        if (this.noteEvents.push(data, currentTime)) this.applyNoteEvent(data);
        break;

      case 'cancelNotes':
        this.noteEvents.cancelFrom(-Infinity);
        break;

      // Playback speed as a fraction of normal. Pitch follows tempo, because
      // the ring is resampled rather than time-stretched — a tape reel, not a
      // DAW. Clamped: 0 would never advance the read position and 4x outruns
      // what the decoder can refill.
      case 'setRateFactor': {
        const v = Number(data.value);
        this.rateTarget = Number.isFinite(v) ? Math.min(4, Math.max(0.02, v)) : 1.0;
        break;
      }

      // Tempo only, pitch untouched: the replayer's tick length is scaled
      // (hively_set_tempo_scale clamps to 0.25..4). Lossless, no resampling.
      case 'setTempoScale': {
        const v = Number(data.value);
        this.tempoScale = Number.isFinite(v) && v > 0 ? v : 1.0;
        if (this.wasm && this.wasm._hively_set_tempo_scale) this.wasm._hively_set_tempo_scale(this.tempoScale);
        break;
      }

      case 'setChannelGain':
        if (data.channel >= 0 && data.channel < 16) {
          this.channelGains[data.channel] = data.gain;
        }
        if (this.wasm && typeof this.wasm._hively_set_channel_gain === 'function') {
          this.wasm._hively_set_channel_gain(data.channel, data.gain);
        }
        break;

      case 'setVoiceParam':
        if (this.wasm && typeof this.wasm._hively_set_voice_param === 'function') {
          this.wasm._hively_set_voice_param(data.channel, data.paramId, data.value);
        }
        break;

      case 'setMuteMask':
        this.muteMask = data.mask;
        for (let ch = 0; ch < 16; ch++) {
          this.channelGains[ch] = (data.mask & (1 << ch)) !== 0 ? 1.0 : 0.0;
        }
        if (this.wasm && typeof this.wasm._hively_set_channel_gain === 'function') {
          for (let ch = 0; ch < 16; ch++) {
            this.wasm._hively_set_channel_gain(ch, this.channelGains[ch]);
          }
        }
        break;

      // --- Per-channel effect isolation ---
      case 'addIsolation': {
        const { slotIndex, channelMask } = data;
        if (slotIndex >= 0 && slotIndex < 4) {
          this.isolationSlots[slotIndex] = { channelMask };
          this.isoRings[slotIndex] = {
            ringL: new Float32Array(this.ringSize),
            ringR: new Float32Array(this.ringSize),
            ringWritePos: 0, ringReadPos: 0, ringAvailable: 0,
          };
          this.port.postMessage({ type: 'isolationReady', slotIndex, channelMask });
        }
        break;
      }

      case 'removeIsolation': {
        if (data.slotIndex >= 0 && data.slotIndex < 4) {
          this.isolationSlots[data.slotIndex] = null;
          this.isoRings[data.slotIndex] = null;
        }
        break;
      }

      case 'diagIsolation': {
        const activeSlots = this.isolationSlots
          .map((s, i) => s ? { slot: i, mask: '0x' + s.channelMask.toString(16) } : null)
          .filter(Boolean);
        this.port.postMessage({ type: 'diagIsolation', slots: activeSlots });
        break;
      }

      // --- Per-channel dub sends — 32-slot array, lazily allocated. One extra
      //     render pass per active channel with that channel soloed via
      //     _hively_set_channel_gain; samples land in output[5+ch].
      case 'dubChannelEnable': {
        const ch = data.channel ?? data.val?.channel;
        if (typeof ch === 'number' && ch >= 0 && ch < 32) {
          this.dubChannelEnabled[ch] = true;
          if (!this.dubRings[ch]) {
            this.dubRings[ch] = {
              ringL: new Float32Array(this.ringSize),
              ringR: new Float32Array(this.ringSize),
              ringWritePos: 0, ringReadPos: 0, ringAvailable: 0,
            };
          }
        }
        break;
      }
      case 'dubChannelDisable': {
        const ch = data.channel ?? data.val?.channel;
        if (typeof ch === 'number' && ch >= 0 && ch < 32) {
          this.dubChannelEnabled[ch] = false;
          this.dubRings[ch] = null;
        }
        break;
      }
      case 'dubChannelDisableAll': {
        for (let i = 0; i < 32; i++) {
          this.dubChannelEnabled[i] = false;
          this.dubRings[i] = null;
        }
        break;
      }
      case 'diagDub': {
        const active = [];
        for (let i = 0; i < 32; i++) if (this.dubChannelEnabled[i]) active.push(i);
        this.port.postMessage({
          type: 'diagDub',
          dubChannelEnabled: [...this.dubChannelEnabled],
          activeChannels: active,
          activeCount: active.length,
          wasmChannels: this.wasm?._hively_get_channels ? this.wasm._hively_get_channels() : null,
          renderStats: { ...this.renderStats, ringAvailable: this.ringAvailable },
          // Isolation slots, because they are the other writer of channel
          // gains — and in the split path an isolated channel is muted OUT of
          // the main mix. On a 4-channel AHX that is most of the music.
          isolationSlots: this.isolationSlots.map(s => (s ? s.channelMask : null)),
          isolatedBits: this.isolationSlots.reduce((m, s) => m | (s ? s.channelMask : 0), 0),
          channelGains: Array.from(this.channelGains.slice(0, 8)),
        });
        break;
      }

      case 'enableOsc': {
        const nc = this.wasm?._hively_get_channels ? this.wasm._hively_get_channels() : 4;
        this.oscEnabled = true;
        this.oscNumChannels = nc;
        // Nothing was streamed while disabled: never join across that.
        this._stream?.discontinue();
        break;
      }

      case 'disableOsc':
        this.oscEnabled = false;
        this.oscNumChannels = 0;
        break;

      case 'setTrackStep':
        if (this.wasm) {
          this.wasm._hively_set_track_step(
            data.trackIdx, data.stepIdx,
            data.note, data.instrument,
            data.fx, data.fxParam,
            data.fxb, data.fxbParam
          );
        }
        break;

      case 'setPosition':
        if (this.wasm) {
          this.wasm._hively_set_position(data.position, data.channel, data.track, data.transpose);
        }
        break;
    }
  }

  async initWasm(sr, wasmBinary, jsCode) {
    try {
      // Polyfill document for Emscripten in worker context
      if (typeof globalThis.document === 'undefined') {
        globalThis.document = {
          createElement: () => ({
            setAttribute: () => {},
            appendChild: () => {},
            style: {},
            addEventListener: () => {},
          }),
          head: { appendChild: () => {} },
          body: { appendChild: () => {} },
          createTextNode: () => ({}),
          getElementById: () => null,
          querySelector: () => null,
        };
      }
      if (typeof globalThis.location === 'undefined') {
        globalThis.location = { href: '.', pathname: '/' };
      }
      if (typeof globalThis.performance === 'undefined') {
        globalThis.performance = { now: () => Date.now() };
      }

      // Execute Emscripten JS via Function constructor (can't use import() in worklets)
      if (jsCode && !globalThis.createHively) {
        const wrappedCode = jsCode + '\nreturn createHively;';
        const factory = new Function(wrappedCode);
        const result = factory();
        if (typeof result === 'function') {
          globalThis.createHively = result;
        }
      }

      if (!globalThis.createHively) {
        throw new Error('createHively factory not available');
      }

      // Instantiate WASM module
      this.wasm = await globalThis.createHively({
        wasmBinary: wasmBinary,
      });

      // Initialize replayer
      this.wasm._hively_init(Math.floor(sr));

      if (this.wasm._hively_set_tempo_scale) this.wasm._hively_set_tempo_scale(this.tempoScale);

      // Allocate decode buffers in WASM heap. A slowed tempo makes a frame
      // longer than the nominal sr/50, so they hold the longest one.
      this.frameSamples = Math.floor(sr / 50);
      const maxFrame = this.wasm._hively_get_max_frame_samples
        ? this.wasm._hively_get_max_frame_samples()
        : this.frameSamples;
      const floatBytes = maxFrame * 4;
      this.decodePtrL = this.wasm._malloc(floatBytes);
      this.decodePtrR = this.wasm._malloc(floatBytes);

      this.initialized = true;
      this.port.postMessage({ type: 'ready' });
    } catch (err) {
      console.error('[Hively Worklet] Init failed:', err);
      this.port.postMessage({ type: 'error', message: err.message || String(err) });
    }
  }

  loadTune(buffer, defStereo) {
    if (!this.wasm || !this.initialized) return;

    // The tune does NOT own the instrument players, so loading one must not
    // destroy them. It used to ("clean up players from previous loads"), and
    // the players it swept away belonged to the HivelySynth instances the
    // SAME song load had just created: the synths kept their handles, and
    // the next live note hit a player the worklet no longer had —
    // `noteOn handle=0 ... players=[]`, silent, 2026-09-23. Each synth
    // destroys its own player in dispose(); 'dispose' below sweeps the rest.

    // Copy tune data to WASM heap
    const data = new Uint8Array(buffer);
    const ptr = this.wasm._malloc(data.length);
    const heap = new Uint8Array(this.wasm.HEAPU8.buffer, ptr, data.length);
    heap.set(data);

    const ok = this.wasm._hively_load_tune(ptr, data.length, defStereo);
    this.wasm._free(ptr);

    if (ok) {
      this.tuneLoaded = true;
      this.resetRingBuffer();

      const meta = {
        type: 'tuneLoaded',
        name: this.wasm.UTF8ToString(this.wasm._hively_get_name()),
        channels: this.wasm._hively_get_channels(),
        positions: this.wasm._hively_get_positions(),
        trackLength: this.wasm._hively_get_track_length(),
        subsongs: this.wasm._hively_get_subsongs(),
        speedMultiplier: this.wasm._hively_get_speed_multiplier(),
        restart: this.wasm._hively_get_restart(),
        mixGain: this.wasm._hively_get_mixgain(),
        stereoMode: this.wasm._hively_get_stereo_mode(),
        version: this.wasm._hively_get_version(),
      };
      this.port.postMessage(meta);
    } else {
      this.port.postMessage({ type: 'error', message: 'Failed to load HVL/AHX tune' });
    }
  }

  freeTune() {
    if (this.wasm && this.tuneLoaded) {
      this.wasm._hively_free_tune();
      this.tuneLoaded = false;
      this.playing = false;
      this.resetRingBuffer();
    }
  }

  /**
   * Read an isolation or dub ring with the main ring's read pattern. These rings
   * are filled frame for frame with the main one, so read at 1x while the tune
   * plays at a scratch / tape-stop / slider rate they starved or piled up: the
   * channel-routed master effects and dub sends played out of time with the mix
   * (AHX scratch, 2026-12-09).
   */
  readSideRing(ring, outL, outR, count, fracs, steps) {
    const size = this.ringSize;
    let consumed = 0;
    for (let i = 0; i < count; i++) {
      if (ring.ringAvailable - consumed < 2) break;
      const a = ring.ringReadPos;
      const b = (a + 1) % size;
      const f = fracs[i];
      outL[i] = ring.ringL[a] + (ring.ringL[b] - ring.ringL[a]) * f;
      outR[i] = ring.ringR[a] + (ring.ringR[b] - ring.ringR[a]) * f;
      const step = Math.min(steps[i], ring.ringAvailable - consumed - 1);
      ring.ringReadPos = (a + step) % size;
      consumed += step;
    }
    ring.ringAvailable -= consumed;
  }

  seekToRow(position, row) {
    const w = this.wasm;
    if (!w || !this.tuneLoaded) return;
    w._hively_init_subsong(this.subsong || 0);
    this._reapplyChannelGains();
    this.resetRingBuffer();
    // Cap: about an hour of 50 Hz ticks, so a target the song never reaches cannot hang the audio thread.
    for (let i = 0; i < 180000; i++) {
      if (w._hively_get_position() === position && w._hively_get_row() === row) break;
      if (w._hively_is_song_end()) break;
      if (w._hively_decode_frame(this.decodePtrL, this.decodePtrR) <= 0) break;
    }
  }

  resetRingBuffer() {
    this.ringWritePos = 0;
    this.ringReadPos = 0;
    this.ringAvailable = 0;
    // The sub-sample position belongs to the ring; leaving it behind would
    // start the next tune a fraction of a sample out.
    this.ringReadFrac = 0;
    this.reportedRow = null;
  }

  _reapplyChannelGains() {
    if (!this.wasm || typeof this.wasm._hively_set_channel_gain !== 'function') return;
    for (let ch = 0; ch < 16; ch++) {
      this.wasm._hively_set_channel_gain(ch, this.channelGains[ch] === 0 ? 0.0 : 1.0);
    }
  }

  destroyAllPlayers() {
    if (!this.wasm || !this.playerOutPtrs) return;
    for (const h of Object.keys(this.playerOutPtrs)) {
      const hi = parseInt(h);
      this.wasm._free(this.playerOutPtrs[hi].l);
      this.wasm._free(this.playerOutPtrs[hi].r);
      this.wasm._hively_destroy_player(hi);
    }
    this.playerOutPtrs = {};
  }

  /** The replayer steps to its next row at the end of a frame, so the row read here is the one the next frame starts:
   *  it leaves the ring after what the ring still holds. */
  _reportRowStart() {
    const position = this.wasm._hively_get_position();
    const row = this.wasm._hively_get_row();
    const at = this.reportedRow;
    if (at && at.position === position && at.row === row) return;
    this.reportedRow = {
      type: 'position', position, row, speed: this.wasm._hively_get_speed(),
      audioTime: currentTime + this.ringAvailable / (this.rateFactor * sampleRate),
    };
    this.port.postMessage(this.reportedRow);
  }

  decodeAndFillRing() {
    if (!this.wasm || !this.tuneLoaded) return;

    // Check for song end
    if (this.wasm._hively_is_song_end()) {
      if (this.looping) {
        this.wasm._hively_init_subsong(0);
        // hvl_InitSubsong resets ht_ChannelGain[i]=256 — re-apply user mutes
        this._reapplyChannelGains();
      } else {
        this.playing = false;
        this.port.postMessage({ type: 'songEnd' });
        return;
      }
    }

    this._reportRowStart();

    const hasIsolation = this.isolationSlots.some(s => s !== null);
    const hasDub = this.dubChannelEnabled && this.dubChannelEnabled.some(Boolean);
    const hasSplitApi = typeof this.wasm._hively_tick_frame === 'function';
    const needsSplit = hasIsolation || hasDub || this.oscEnabled;

    if (!needsSplit || !hasSplitApi) {
      // Fast path: no isolation or oscilloscope, use combined decode.
      // Binary mute only — volume is applied by the ToneEngine channel gain.
      if (this.wasm._hively_set_channel_gain) {
        const nc = this.wasm._hively_get_channels ? this.wasm._hively_get_channels() : 4;
        for (let c = 0; c < nc; c++) {
          this.wasm._hively_set_channel_gain(c, this.channelGains[c] === 0 ? 0.0 : 1.0);
        }
      }
      const samples = this.wasm._hively_decode_frame(this.decodePtrL, this.decodePtrR);
      if (samples <= 0) return;
      this.renderStats.fastFrames++;
      this.renderStats.fastSamples += samples;
      this._writeToMainRing(samples);
      return;
    }

    // --- Isolation path: tick once, render N times with different gains ---
    const numChannels = this.wasm._hively_get_channels ? this.wasm._hively_get_channels() : 4;

    // Build combined isolation mask
    let isolatedBits = 0;
    for (let s = 0; s < 4; s++) {
      if (this.isolationSlots[s]) isolatedBits |= this.isolationSlots[s].channelMask;
    }

    // 1. Tick the sequencer (advances song state, does NOT render audio)
    this.wasm._hively_tick_frame();

    // 2. Save voice positions (so we can re-render with different masks)
    this.wasm._hively_save_voice_positions();

    // 3. Save current channel gains
    if (!this.savedChannelGains) this.savedChannelGains = new Float32Array(16);
    // We don't have a getter — assume 1.0 for all unmuted channels, 0 for muted
    // The gains are set to isolate channels below

    // 4. Render main output (with isolated channels muted).
    // Use binary mute: 0.0 if channelGains[ch]===0 (user-muted), else 1.0.
    // The ToneEngine's downstream channel gain node handles volume attenuation —
    // applying channelGains directly here would double-apply the volume.
    for (let ch = 0; ch < numChannels; ch++) {
      const isolatedOut = (isolatedBits & (1 << ch)) !== 0;
      const muted = isolatedOut || this.channelGains[ch] === 0;
      this.wasm._hively_set_channel_gain(ch, muted ? 0.0 : 1.0);
    }
    const samples = this.wasm._hively_render_frame(this.decodePtrL, this.decodePtrR);
    this.renderStats.splitFrames++;
    if (samples <= 0) {
      // The early return here also skips every dub pass below, so one silent
      // main render silences the whole frame.
      this.renderStats.mainZeroReturns++;
      return;
    }
    this.renderStats.mainSamples += samples;
    this.renderStats.lastMainSamples = samples;
    {
      // Peak of what the main render produced. Distinguishes "returned samples
      // that are all zero" from "returned no samples" — the two look identical
      // at the speakers and have different causes.
      const heap = this.wasm.HEAPF32;
      const oL = this.decodePtrL >> 2;
      let peak = 0;
      for (let i = 0; i < samples; i += 8) {
        const v = heap[oL + i] < 0 ? -heap[oL + i] : heap[oL + i];
        if (v > peak) peak = v;
      }
      this.renderStats.lastMainPeak = peak;
    }
    this._writeToMainRing(samples);

    // 5. Render each isolation slot
    for (let s = 0; s < 4; s++) {
      const slot = this.isolationSlots[s];
      const ring = this.isoRings[s];
      if (!slot || !ring) continue;

      // Restore voice positions for re-render
      this.wasm._hively_restore_voice_positions();

      // Set gains: only channels in this slot's mask are audible, and a
      // user-muted channel stays muted here too (the slot reaches the mix).
      for (let ch = 0; ch < numChannels; ch++) {
        const shouldPlay = (slot.channelMask & (1 << ch)) !== 0 && this.channelGains[ch] !== 0;
        this.wasm._hively_set_channel_gain(ch, shouldPlay ? 1.0 : 0.0);
      }

      const isoSamples = this.wasm._hively_render_frame(this.decodePtrL, this.decodePtrR);
      if (isoSamples > 0) {
        const heapF32 = this.wasm.HEAPF32;
        const offsetL = this.decodePtrL >> 2;
        const offsetR = this.decodePtrR >> 2;
        for (let i = 0; i < isoSamples; i++) {
          if (ring.ringAvailable >= this.ringSize) break;
          ring.ringL[ring.ringWritePos] = heapF32[offsetL + i];
          ring.ringR[ring.ringWritePos] = heapF32[offsetR + i];
          ring.ringWritePos = (ring.ringWritePos + 1) % this.ringSize;
          ring.ringAvailable++;
        }
      }
    }

    // 6a. Per-channel dub sends — one re-render pass per active dub channel.
    //     Solo target channel (all others gain=0), render into dubRings[ch].
    if (hasDub) {
      for (let ch = 0; ch < 32; ch++) {
        if (!this.dubChannelEnabled[ch]) continue;
        if (ch >= numChannels) continue;  // HVL only has numChannels active
        const ring = this.dubRings[ch];
        if (!ring) continue;

        this.wasm._hively_restore_voice_positions();
        // A user-muted (or not soloed) channel feeds no dub send, as in the
        // slot pass above: the dub bus reaches the mix (Nuade does the same).
        const dubAudible = this.channelGains[ch] !== 0;
        for (let c = 0; c < numChannels; c++) {
          this.wasm._hively_set_channel_gain(c, c === ch && dubAudible ? 1.0 : 0.0);
        }
        const dubSamples = this.wasm._hively_render_frame(this.decodePtrL, this.decodePtrR);
        this.renderStats.dubPasses++;
        this.renderStats.dubSamples += dubSamples > 0 ? dubSamples : 0;
        if (dubSamples > 0) {
          const heapF32 = this.wasm.HEAPF32;
          const offL = this.decodePtrL >> 2;
          const offR = this.decodePtrR >> 2;
          for (let i = 0; i < dubSamples; i++) {
            if (ring.ringAvailable >= this.ringSize) break;
            ring.ringL[ring.ringWritePos] = heapF32[offL + i];
            ring.ringR[ring.ringWritePos] = heapF32[offR + i];
            ring.ringWritePos = (ring.ringWritePos + 1) % this.ringSize;
            ring.ringAvailable++;
          }
        }
      }
    }

    // 6. Per-channel audio: re-render this frame with one channel audible at
    // a time, and stream every sample (worklets/channel-stream.js) for the
    // oscilloscopes and the per-channel role classifiers.
    if (this.oscEnabled && globalThis.DevilboxChannelStream) {
      const nc = this.oscNumChannels;
      const views = [];
      let n = Infinity;
      for (let ch = 0; ch < nc; ch++) {
        this.wasm._hively_restore_voice_positions();
        for (let c = 0; c < numChannels; c++) {
          this.wasm._hively_set_channel_gain(c, c === ch ? 1.0 : 0.0);
        }
        const oscSamples = this.wasm._hively_render_frame(this.decodePtrL, this.decodePtrR);
        const heapF32 = this.wasm.HEAPF32;
        const offL = this.decodePtrL >> 2;
        const offR = this.decodePtrR >> 2;
        const mono = new Float32Array(Math.max(0, oscSamples));
        for (let i = 0; i < mono.length; i++) mono[i] = (heapF32[offL + i] + heapF32[offR + i]) * 0.5;
        views.push(mono);
        n = Math.min(n, mono.length);
      }
      this._stream ||= new globalThis.DevilboxChannelStream(this.port, sampleRate);
      if (n > 0 && n !== Infinity) this._stream.writeFloat32(views, n);
    }

    // 7. Restore all channel gains to unity
    for (let ch = 0; ch < numChannels; ch++) {
      this.wasm._hively_set_channel_gain(ch, 1.0);
    }
  }

  /** Write decoded samples from WASM heap to main ring buffer */
  _writeToMainRing(samples) {
    const heapF32 = this.wasm.HEAPF32;
    const offsetL = this.decodePtrL >> 2;
    const offsetR = this.decodePtrR >> 2;
    for (let i = 0; i < samples; i++) {
      if (this.ringAvailable >= this.ringSize) { this.renderStats.mainRingFull++; break; }
      this.ringL[this.ringWritePos] = heapF32[offsetL + i];
      this.ringR[this.ringWritePos] = heapF32[offsetR + i];
      this.ringWritePos = (this.ringWritePos + 1) % this.ringSize;
      this.ringAvailable++;
      this.renderStats.mainRingWrites++;
    }
  }

  applyNoteEvent(ev) {
    if (!this.wasm) return;
    if (ev.type === 'noteOn') {
      this.port.postMessage({ type: 'debug', msg: 'noteOn handle=' + ev.handle + ' note=' + ev.note + ' vel=' + (ev.velocity || 127) + ' players=' + JSON.stringify(this.playerOutPtrs ? Object.keys(this.playerOutPtrs) : null) });
      this.wasm._hively_player_note_on(ev.handle, ev.note, ev.velocity || 127);
    } else {
      this.wasm._hively_player_note_off(ev.handle);
    }
  }

  renderPlayers(instL, instR, start, len) {
    for (const h of Object.keys(this.playerOutPtrs || {})) {
      const hi = parseInt(h);
      const ptrs = this.playerOutPtrs[hi];
      if (!ptrs) continue;

      // Re-read HEAPF32 in case render caused memory growth
      const currentHeap = this.wasm.HEAPF32;
      const n = this.wasm._hively_player_render(hi, ptrs.l, ptrs.r, len);
      // Re-read again after render (malloc inside render may grow heap)
      const heapAfter = this.wasm.HEAPF32;
      if (n > 0) {
        const offL = ptrs.l >> 2;
        const offR = ptrs.r >> 2;
        let maxSample = 0;
        for (let i = 0; i < n; i++) {
          const sL = heapAfter[offL + i];
          const sR = heapAfter[offR + i];
          instL[start + i] += sL;
          instR[start + i] += sR;
          const abs = Math.abs(sL) + Math.abs(sR);
          if (abs > maxSample) maxSample = abs;
        }
        // No heartbeat here. A once-a-second 'render player=0 ... max=0'
        // debug post ran for the life of every instrument player, idle or
        // not, and reached the console as a warning — hundreds of lines in
        // every log the owner pasted on 2026-09-23. createPlayer and noteOn
        // still announce themselves; those are events.
        void maxSample; void currentHeap;
      }
    }
  }

  process(inputs, outputs, parameters) {
    if (!this.initialized) return true;

    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const outputL = output[0];
    const outputR = output[1] || output[0];
    const numSamples = outputL.length;

    // Start silent — song playback and standalone players add into this
    outputL.fill(0);
    outputR.fill(0);

    // ── Song playback (ring-buffer decode) ──
    if (this.playing && this.tuneLoaded) {
      // Chase the requested rate over one block. 0.08 per block at 128 samples
      // is ~50ms to cross the full range — under a click, over a zipper.
      if (this.rateFactor !== this.rateTarget) {
        const delta = this.rateTarget - this.rateFactor;
        const step = 0.08;
        this.rateFactor = Math.abs(delta) <= step ? this.rateTarget : this.rateFactor + Math.sign(delta) * step;
      }
      const rate = this.rateFactor;

      // A block at rate R consumes R stored samples per output sample, plus
      // one for the interpolation partner. Refilling by `numSamples` alone
      // would starve the ring whenever R > 1.
      const needed = Math.ceil(numSamples * rate) + 2;
      while (this.ringAvailable < needed + this.frameSamples) {
        const prevAvailable = this.ringAvailable;
        this.decodeAndFillRing();
        // Break if no progress (song ended or error)
        if (this.ringAvailable === prevAvailable) break;
      }

      // Add ring buffer samples into output, reading at `rate` with linear
      // interpolation between neighbouring stored samples.
      // The read pattern (frac + step per output sample) is kept, so the isolation
      // and dub rings, written frame for frame with this one, are read at the same rate.
      if (!this.readFracs || this.readFracs.length < numSamples) {
        this.readFracs = new Float32Array(numSamples);
        this.readSteps = new Uint32Array(numSamples);
      }
      const fracs = this.readFracs;
      const steps = this.readSteps;
      let consumed = 0;
      let readCount = 0;
      for (let i = 0; i < numSamples; i++) {
        // One whole sample must remain beyond the one being read, because the
        // interpolation needs its neighbour.
        if (this.ringAvailable - consumed < 2) break;
        const a = this.ringReadPos;
        const b = (a + 1) % this.ringSize;
        const f = this.ringReadFrac;
        outputL[i] = this.ringL[a] + (this.ringL[b] - this.ringL[a]) * f;
        outputR[i] = this.ringR[a] + (this.ringR[b] - this.ringR[a]) * f;
        fracs[i] = f;
        steps[i] = 0;
        readCount = i + 1;

        this.ringReadFrac += rate;
        const whole = Math.floor(this.ringReadFrac);
        if (whole > 0) {
          this.ringReadFrac -= whole;
          // Never step past what the ring actually holds.
          const step = Math.min(whole, this.ringAvailable - consumed - 1);
          this.ringReadPos = (this.ringReadPos + step) % this.ringSize;
          consumed += step;
          steps[i] = step;
        }
      }
      this.ringAvailable -= consumed;

      // ── Isolation slot outputs ──
      for (let s = 0; s < 4; s++) {
        const ring = this.isoRings[s];
        if (!ring || !this.isolationSlots[s]) continue;
        const slotOutput = outputs[s + 1];
        if (!slotOutput || slotOutput.length === 0) continue;
        const slotL = slotOutput[0];
        const slotR = slotOutput[1] || slotOutput[0];
        slotL.fill(0);
        slotR.fill(0);
        this.readSideRing(ring, slotL, slotR, readCount, fracs, steps);
      }

      // ── Dub-send outputs (one per active dub channel) ──
      const DUB_OUTPUT_BASE = 5;
      for (let ch = 0; ch < 32; ch++) {
        if (!this.dubChannelEnabled[ch]) continue;
        const ring = this.dubRings[ch];
        if (!ring) continue;
        const slotOutput = outputs[DUB_OUTPUT_BASE + ch];
        if (!slotOutput || slotOutput.length === 0) continue;
        const slotL = slotOutput[0];
        const slotR = slotOutput[1] || slotOutput[0];
        slotL.fill(0);
        slotR.fill(0);
        this.readSideRing(ring, slotL, slotR, readCount, fracs, steps);
      }
    }

    // ── Mix in standalone instrument players ──
    //
    // Into their OWN output, not the tune's. Output [0] is the tune, and the
    // host mutes it on transport stop (NativeEngineRouting zeroes every
    // engine's output gain "to prevent audio leaking"). The players are
    // instruments — a live key, a controller pad — and were summed into [0],
    // so every live Hively note after a stop was rendered and never heard
    // (2026-09-23, measured silent at the master with `players=["0"]`).
    // The engine wires [INSTRUMENT_OUTPUT] to `instrumentOutput`, which the
    // HivelySynth instances feed from and which nothing mutes.
    const INSTRUMENT_OUTPUT = 37;
    const instOut = outputs[INSTRUMENT_OUTPUT];
    const instL = instOut && instOut[0] ? instOut[0] : null;
    const instR = instOut ? (instOut[1] || instOut[0]) : null;
    if (instL) { instL.fill(0); instR.fill(0); }
    if (this.wasm && instL) {
      // Render in segments so a queued note keys at its own frame, not at the block start
      let done = 0;
      while (done < numSamples) {
        const now = currentTime + done / sampleRate;
        this.noteEvents.drain(now, (ev) => this.applyNoteEvent(ev));
        const at = this.noteEvents.nextOffset(now, numSamples - done, sampleRate);
        const len = at > 0 ? at : numSamples - done;
        this.renderPlayers(instL, instR, done, len);
        done += len;
      }
    }

    // Report position periodically
    this.reportCounter++;
    if (this.reportCounter >= this.reportInterval) {
      this.reportCounter = 0;
      if (this.tuneLoaded) {
        this.port.postMessage(this.playing && this.reportedRow ? this.reportedRow : {
          type: 'position',
          position: this.wasm._hively_get_position(),
          row: this.wasm._hively_get_row(),
          speed: this.wasm._hively_get_speed(),
        });
      }
    }

    return true;
  }
}

registerProcessor('hively-processor', HivelyProcessor);
