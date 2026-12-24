/**
 * TFMX.worklet.js — AudioWorklet processor for TFMX WASM synth
 *
 * Architecture:
 *   - One instrument per handle; the main thread picks the handle (TFMXSynth)
 *     and the instrument's bytes stay here until destroyPlayer
 *   - An instrument takes a WASM player slot (tfmx_create_player, 16 in all)
 *     when a key plays it. Loading or stopping a song frees the slots, never
 *     the instruments; with all slots taken the one keyed longest ago gives way
 *   - Messages from main thread: init, destroyPlayer, resetPlayers,
 *     loadInstrument, noteOn, noteOff, setParam
 *   - Audio rendering: tfmx_render() per-player, mixed into stereo output
 *
 * Follows the SoundMon worklet pattern exactly (SoundMon → TFMX renaming).
 */

/**
 * Scale from a voice's Int16 scope sample to its level in the float main mix.
 * The scope holds sample × volume × 4 (LamePaulaMixer::scopeWrite, full
 * scale); the 16-bit mix tables divide each voice by voicesPerChannel (2 for
 * the 4 Paula voices, also 2 in 7V mode) before panning. Checked against the
 * real output in engineChannelOutputs.test.ts.
 */
const TFMX_VOICE_GAIN = 1 / (32768 * 2);

class TFMXProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.wasm        = null;
    this.ctx         = null;
    this.initialized = false;

    // Per WASM slot: { outPtrL, outPtrR }
    this.players = {};
    // handle -> { blob, slot } (slot -1: no player now), in the order they were last keyed
    this.instruments = new Map();

    // Per-voice dub sends (worklets/channel-outputs.js).
    this._outs = globalThis.DevilboxChannelOutputs ? new globalThis.DevilboxChannelOutputs() : null;

    this.port.onmessage = (event) => {
      this.handleMessage(event.data);
    };
  }

  async handleMessage(data) {
    if (this._outs && this._outs.handleMessage(data)) return;
    switch (data.type) {
      case 'init':
        await this.initWasm(data.sampleRate, data.wasmBinary, data.jsCode);
        break;

      case 'destroyPlayer':
        if (this.wasm && this.ctx) this.freeSlot(data.handle);
        this.instruments.delete(data.handle);
        break;

      case 'resetPlayers': {
        // Called on stop(): free all player slots without destroying the WASM context.
        if (!this.wasm || !this.ctx) break;
        this.freeAllSlots();
        this._modulePlaying = false;
        break;
      }

      case 'loadInstrument': {
        const ins = this.instruments.get(data.handle);
        const slot = ins ? ins.slot : -1;
        this.instruments.set(data.handle, { blob: new Uint8Array(data.buffer), slot });
        if (slot >= 0) this.uploadInstrument(data.handle);
        break;
      }

      case 'noteOn': {
        const slot = this.wasm && this.ctx ? this.slotForKey(data.handle) : -1;
        if (slot >= 0) this.wasm._tfmx_note_on(this.ctx, slot, data.note, data.velocity || 100);
        break;
      }

      case 'noteOff': {
        const slot = this.instruments.get(data.handle)?.slot ?? -1;
        if (slot >= 0) this.wasm._tfmx_note_off(this.ctx, slot);
        break;
      }

      // ── Keyboard decoder: the song's replayer with its sequencer off, a key starts a macro ──
      case 'keyLoad': {
        if (!this.wasm || !this.ctx || !this.wasm._tfmx_key_load) break;
        const mdat = new Uint8Array(data.mdatBuffer);
        const smpl = data.smplBuffer ? new Uint8Array(data.smplBuffer) : null;
        const mdatPtr = this.wasm._malloc(mdat.byteLength);
        this.wasm.HEAPU8.set(mdat, mdatPtr);
        let smplPtr = 0, smplLen = 0;
        if (smpl && smpl.byteLength > 0) {
          smplLen = smpl.byteLength;
          smplPtr = this.wasm._malloc(smplLen);
          this.wasm.HEAPU8.set(smpl, smplPtr);
        }
        const ret = this.wasm._tfmx_key_load(this.ctx, mdatPtr, mdat.byteLength, smplPtr, smplLen, data.subsong | 0);
        this.wasm._free(mdatPtr);
        if (smplPtr) this.wasm._free(smplPtr);
        this._keyLoaded = ret === 0;
        if (!this._keyOutL) {
          this._keyOutL = this.wasm._malloc(256 * 4);
          this._keyOutR = this.wasm._malloc(256 * 4);
        }
        if (ret !== 0) this.port.postMessage({ type: 'error', message: 'tfmx_key_load failed: ' + ret });
        break;
      }

      case 'keyNote':
        if (this._keyLoaded) this.wasm._tfmx_key_note(this.ctx, data.macroIdx | 0, data.note | 0, data.volume | 0, data.channel | 0);
        break;

      case 'keyOff':
        if (this._keyLoaded) this.wasm._tfmx_key_stop(this.ctx, data.release ? 1 : 0);
        break;

      // ── Full-module playback messages ────────────────────────────────────
      case 'loadModule': {
        if (!this.wasm || !this.ctx) { this.port.postMessage({ type: 'error', message: 'TFMX not initialised' }); break; }
        // The module takes slot 0, whichever instrument holds it
        this.freeAllSlots();
        const mdat = new Uint8Array(data.mdatBuffer);
        const smpl = data.smplBuffer ? new Uint8Array(data.smplBuffer) : null;
        const mdatPtr = this.wasm._malloc(mdat.byteLength);
        this.wasm.HEAPU8.set(mdat, mdatPtr);
        let smplPtr = 0, smplLen = 0;
        if (smpl && smpl.byteLength > 0) {
          smplLen = smpl.byteLength;
          smplPtr = this.wasm._malloc(smplLen);
          this.wasm.HEAPU8.set(smpl, smplPtr);
        }
        const ret = this.wasm._tfmx_load_module(this.ctx, mdatPtr, mdat.byteLength,
          smplPtr, smplLen, data.subsong || 0);
        this.wasm._free(mdatPtr);
        if (smplPtr) this.wasm._free(smplPtr);
        if (ret === 0) {
          // A new song starts with every voice audible; the mixer sends its
          // mask for the new song after this.
          this._voiceMutes = new Map();
          this._stream?.discontinue();
          this._moduleMode = true;
          this._modulePlaying = false;
          this._sampleRate = sampleRate;
          const voices = this.wasm._tfmx_module_voices(this.ctx);
          this._moduleVoices = voices;
          // The editor-grid channels, one scope each: TFMX tracks, else the voices.
          const scopeChannels = this.wasm._tfmx_module_scope_channels
            ? this.wasm._tfmx_module_scope_channels(this.ctx) : voices;
          this._scopeChannels = scopeChannels;
          const songs = this.wasm._tfmx_module_songs(this.ctx);
          const duration = this.wasm._tfmx_module_duration(this.ctx);
          this._moduleDuration = duration;
          this.port.postMessage({ type: 'moduleLoaded', voices, scopeChannels, songs, duration });
        } else {
          this.port.postMessage({ type: 'error', message: 'tfmx_load_module failed: ' + ret });
        }
        break;
      }

      case 'reloadModule': {
        // Re-runs tfmx_load_module with patched bytes — used by macro editor
        // for live preview after instrument edits.
        if (!this.wasm || !this.ctx) break;
        if (!this._moduleMode) this.freeAllSlots();   // no module yet: an instrument can hold its slot 0
        const wasPlaying = this._modulePlaying;
        this._modulePlaying = false;
        this.wasm._tfmx_module_stop(this.ctx);
        const mdat = new Uint8Array(data.mdatBuffer);
        const smpl = data.smplBuffer ? new Uint8Array(data.smplBuffer) : null;
        const mdatPtr = this.wasm._malloc(mdat.byteLength);
        this.wasm.HEAPU8.set(mdat, mdatPtr);
        let smplPtr = 0, smplLen = 0;
        if (smpl && smpl.byteLength > 0) {
          smplLen = smpl.byteLength;
          smplPtr = this.wasm._malloc(smplLen);
          this.wasm.HEAPU8.set(smpl, smplPtr);
        }
        // Reloading recreates the decoder: it would restart the song and
        // forget muted voices. A pattern edit must neither, so note the play
        // position first and restore both afterwards.
        const sr = this._sampleRate || sampleRate;
        const atMs = Math.floor((this.wasm._tfmx_get_samples_rendered(this.ctx) / sr) * 1000);
        const ret = this.wasm._tfmx_load_module(this.ctx, mdatPtr, mdat.byteLength,
          smplPtr, smplLen, data.subsong || 0);
        this.wasm._free(mdatPtr);
        if (smplPtr) this.wasm._free(smplPtr);
        if (ret === 0) {
          this._stream?.discontinue();
          if (atMs > 0) this.wasm._tfmx_module_seek(this.ctx, atMs);
          for (const [voice, mute] of this._voiceMutes || []) {
            this.wasm._tfmx_module_mute_voice(this.ctx, voice, mute ? 1 : 0);
          }
        }
        if (ret === 0 && wasPlaying) {
          this._modulePlaying = true;
        }
        this.port.postMessage({ type: 'moduleReloaded', ok: ret === 0 });
        break;
      }

      case 'modulePlay':
        this._modulePlaying = true;
        // Start at a song position: render and drop the frames up to the seekFrames target (render returns void).
        if (this._outs && this._moduleMode && this.wasm && this.ctx) {
          if (!this._moduleOutL) {
            this._moduleOutL = this.wasm._malloc(256 * 4);
            this._moduleOutR = this.wasm._malloc(256 * 4);
          }
          this._outs.discardSeek((n) => { this.wasm._tfmx_module_render(this.ctx, this._moduleOutL, this._moduleOutR, n); return n; }, 256);
        }
        break;

      case 'moduleStop':
        this._modulePlaying = false;
        if (this.wasm && this.ctx) {
          this.wasm._tfmx_module_stop(this.ctx);
        }
        break;

      case 'moduleMuteVoice':
        (this._voiceMutes ||= new Map()).set(data.voice, !!data.mute);
        if (this.wasm && this.ctx) {
          this.wasm._tfmx_module_mute_voice(this.ctx, data.voice, data.mute ? 1 : 0);
        }
        break;

      case 'modulePreviewMacro':
        // DEViLBOX extension — trigger an instrument macro on a chosen voice
        // for editor audition. The C side calls TFMXDecoder::previewMacro
        // which sets up the cmd struct and runs the regular noteCmd path,
        // so the next render tick produces audio for that voice.
        if (this.wasm && this.ctx && this.wasm._tfmx_module_preview_macro) {
          this.wasm._tfmx_module_preview_macro(
            this.ctx,
            data.macroIdx | 0,
            data.note | 0,
            data.volume | 0,
            data.channel | 0,
          );
        }
        break;

      case 'setParam':
        if (this.wasm && this.ctx) {
          const slot = this.instruments.get(data.handle)?.slot ?? -1;
          if (slot >= 0) this.wasm._tfmx_set_param(this.ctx, slot, data.paramId, data.value);
        }
        break;

      case 'setInstrumentParam': {
        // Write one byte of an instrument: into its kept bytes (layout: serializeTFMXConfig) and
        // into the player that sounds it now.
        // data.section: 0 = VolModSeq (after the sound sequences), 1 = SndModSeq
        // data.byteIdx: byte index within the section
        // data.value: byte value (0-255)
        const ins = this.instruments.get(data.handle);
        if (!ins) break;
        const sndBytes = new DataView(ins.blob.buffer).getUint32(0, true) * 64;
        const idx = data.byteIdx | 0;
        if (idx >= 0 && idx < (data.section === 0 ? 64 : sndBytes)) {
          ins.blob[12 + (data.section === 0 ? sndBytes : 0) + idx] = data.value;
        }
        if (ins.slot >= 0 && this.wasm._tfmx_set_instrument_param) {
          this.wasm._tfmx_set_instrument_param(this.ctx, ins.slot, data.section | 0, idx, data.value | 0);
        }
        break;
      }

      case 'dispose':
        if (this.wasm && this.ctx) {
          this.freeAllSlots();
          this.wasm._tfmx_dispose(this.ctx);
          this.ctx = null;
        }
        this.initialized = false;
        break;
    }
  }

  /** The WASM slot that plays instrument `handle`, taken now if it has none; -1: unknown instrument, or it does not load. */
  slotForKey(handle) {
    const ins = this.instruments.get(handle);
    if (!ins) return -1;
    this.instruments.delete(handle);
    this.instruments.set(handle, ins);   // keyed last
    if (ins.slot >= 0) return ins.slot;
    let slot = this.wasm._tfmx_create_player(this.ctx);
    if (slot < 0) {
      for (const [h, other] of this.instruments) if (other.slot >= 0) { this.freeSlot(h); break; }
      slot = this.wasm._tfmx_create_player(this.ctx);
    }
    if (slot < 0) return -1;
    const floatBytes = 256 * 4; // 128 samples × 2 channels × 4 bytes
    this.players[slot] = { outPtrL: this.wasm._malloc(floatBytes), outPtrR: this.wasm._malloc(floatBytes) };
    ins.slot = slot;
    if (!this.uploadInstrument(handle)) { this.freeSlot(handle); return -1; }
    return slot;
  }

  /** Put an instrument's bytes in the slot it holds. */
  uploadInstrument(handle) {
    const { blob, slot } = this.instruments.get(handle);
    const ptr = this.wasm._malloc(blob.length);
    this.wasm.HEAPU8.set(blob, ptr);
    const result = this.wasm._tfmx_load_instrument(this.ctx, slot, ptr, blob.length);
    this.wasm._free(ptr);
    if (result !== 0) this.port.postMessage({ type: 'error', message: `tfmx_load_instrument failed: ${result}` });
    return result === 0;
  }

  freeSlot(handle) {
    const ins = this.instruments.get(handle);
    if (!ins || ins.slot < 0) return;
    this.wasm._free(this.players[ins.slot].outPtrL);
    this.wasm._free(this.players[ins.slot].outPtrR);
    delete this.players[ins.slot];
    this.wasm._tfmx_destroy_player(this.ctx, ins.slot);
    ins.slot = -1;
  }

  freeAllSlots() {
    for (const handle of this.instruments.keys()) this.freeSlot(handle);
  }

  async initWasm(sr, wasmBinary, jsCode) {
    try {
      // Polyfill browser APIs for Emscripten in AudioWorklet context
      if (typeof globalThis.document === 'undefined') {
        globalThis.document = {
          createElement: () => ({
            setAttribute: () => {},
            appendChild:  () => {},
            style: {},
            addEventListener: () => {},
          }),
          head:            { appendChild: () => {} },
          body:            { appendChild: () => {} },
          createTextNode:  () => ({}),
          getElementById:  () => null,
          querySelector:   () => null,
        };
      }
      if (typeof globalThis.location === 'undefined') {
        globalThis.location = { href: '.', pathname: '/' };
      }
      if (typeof globalThis.performance === 'undefined') {
        globalThis.performance = { now: () => Date.now() };
      }

      // Load Emscripten factory via Function constructor (no import() in worklets)
      if (jsCode && !globalThis.createTFMX) {
        const wrappedCode = jsCode + '\nreturn createTFMX;';
        const factory = new Function(wrappedCode);
        const result  = factory();
        if (typeof result === 'function') {
          globalThis.createTFMX = result;
        }
      }

      if (!globalThis.createTFMX) {
        throw new Error('createTFMX factory not available');
      }

      // Instantiate WASM module with pre-fetched binary
      this.wasm = await globalThis.createTFMX({ wasmBinary });

      // Create the global synthesis context
      this.ctx = this.wasm._tfmx_init(Math.floor(sr));
      if (!this.ctx) {
        throw new Error('tfmx_init returned null');
      }

      this.initialized = true;
      this.port.postMessage({ type: 'ready' });
    } catch (err) {
      console.error('[TFMX Worklet] Init failed:', err);
      this.port.postMessage({ type: 'error', message: err.message || String(err) });
    }
  }

  process(_inputs, outputs, _parameters) {
    if (!this.initialized || !this.wasm || !this.ctx) return true;

    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const outputL   = output[0];
    const outputR   = output[1] || output[0];
    const numSamples = outputL.length;

    outputL.fill(0);
    outputR.fill(0);

    // Keyboard decoder (a key's macro, whether or not the song plays)
    if (this._keyLoaded) {
      this.wasm._tfmx_key_render(this.ctx, this._keyOutL, this._keyOutR, numSamples);
      const kF32 = this.wasm.HEAPF32;
      const kL = this._keyOutL >> 2, kR = this._keyOutR >> 2;
      for (let i = 0; i < numSamples; i++) {
        outputL[i] += kF32[kL + i];
        outputR[i] += kF32[kR + i];
      }
    }

    // Full-module playback (dedicated player slot 0)
    if (this._moduleMode && this._modulePlaying) {
      // Allocate output buffers for module render (reuse player 0's if available)
      if (!this._moduleOutL) {
        this._moduleOutL = this.wasm._malloc(256 * 4);
        this._moduleOutR = this.wasm._malloc(256 * 4);
      }
      // Voices in an isolation slot leave the C mix; the scope capture (the slot's source) keeps them.
      // The same for an instrument in a slot: the decoder filters its mix, so the notes are left out there, not subtracted here.
      if (this._outs && this._outs.instrumentsChanged) {
        const flags = this.wasm._tfmx_module_isolated_instruments(this.ctx);
        this._outs.fillTakenInstruments(new Uint8Array(this.wasm.HEAPU8.buffer, flags, 8 * 256));
      }
      if (this._outs && this.wasm._tfmx_module_isolate_voices) this.wasm._tfmx_module_isolate_voices(this.ctx, this._outs.isolatedMask | 0);
      this.wasm._tfmx_module_render(this.ctx, this._moduleOutL, this._moduleOutR, numSamples);
      const heapF32 = this.wasm.HEAPF32;
      const offL = this._moduleOutL >> 2;
      const offR = this._moduleOutR >> 2;
      for (let i = 0; i < numSamples; i++) {
        outputL[i] += heapF32[offL + i];
        outputR[i] += heapF32[offR + i];
      }

      // Every sample of each voice's own output, as each voice's dub send
      // (worklets/channel-outputs.js, outputs 5+v); and of each editor-grid
      // channel (a TFMX track: the voices its notes drive) for the
      // oscilloscopes and per-channel role classifiers (worklets/channel-stream.js).
      if (this.wasm._tfmx_module_scope && this._moduleVoices > 0) {
        const base = this.wasm._tfmx_module_scope(this.ctx) >> 1;
        const heap16 = new Int16Array(this.wasm.HEAPU8.buffer);
        const views = [];
        for (let v = 0; v < this._moduleVoices; v++) views.push(heap16.subarray(base + v * 128, base + v * 128 + numSamples));
        if (globalThis.DevilboxChannelStream) {
          let scopeViews = views;
          if (this.wasm._tfmx_module_channel_scope && this._scopeChannels > 0) {
            const cbase = this.wasm._tfmx_module_channel_scope(this.ctx) >> 1;
            scopeViews = [];
            for (let c = 0; c < this._scopeChannels; c++) scopeViews.push(heap16.subarray(cbase + c * 128, cbase + c * 128 + numSamples));
          }
          this._stream ||= new globalThis.DevilboxChannelStream(this.port, sampleRate);
          this._stream.writeInt16(scopeViews, numSamples);
        }
        if (this._outs) {
          let instruments;
          if (this._outs.needsInstruments) {
            const ibase = this.wasm._tfmx_module_scope_instruments(this.ctx);
            instruments = views.map((_view, v) => this.wasm.HEAPU8.subarray(ibase + v * 128, ibase + v * 128 + numSamples));
          }
          this._outs.write(outputs, views, numSamples, (v) => (v % 4 === 1 || v % 4 === 2 ? 1 : 0), TFMX_VOICE_GAIN, undefined, instruments);
        }
      }

      // Channel VU meters: each grid channel's level and note starts so far
      // (counted by the decoder per voice), posted at ~20 Hz and in any block where a
      // note started, so ChannelMeterFeed triggers on the real note-ons.
      if (this.wasm._tfmx_module_channel_note_starts && this._scopeChannels > 0) {
        const n = this._scopeChannels;
        const startsPtr = this.wasm._tfmx_module_channel_note_starts(this.ctx);
        const levelsPtr = this.wasm._tfmx_module_channel_levels(this.ctx);
        const starts = new Uint32Array(this.wasm.HEAPU8.buffer, startsPtr, n);
        if (!this._lastNoteStarts || this._lastNoteStarts.length !== n) this._lastNoteStarts = new Uint32Array(n);
        let changed = false;
        for (let c = 0; c < n; c++) if (starts[c] !== this._lastNoteStarts[c]) { changed = true; break; }
        this._meterCounter = (this._meterCounter || 0) + numSamples;
        if (changed || this._meterCounter >= (this._sampleRate || 44100) / 20) {
          this._meterCounter = 0;
          this._lastNoteStarts.set(starts);
          const levels = new Float32Array(this.wasm.HEAPU8.buffer, levelsPtr, n).slice();
          this.port.postMessage({ type: 'chLevels', levels, noteStarts: Array.from(starts), audioTime: currentTime });
        }
      }

      // Report the position every 1024 samples (~21 ms at 48 kHz). The
      // pattern editor moves on these reports, so they must come more often
      // than rows do: at every ~100 ms a Hippel row (~65 ms) was sometimes
      // skipped and the scroll felt loose.
      this._positionCounter = (this._positionCounter || 0) + numSamples;
      if (this._positionCounter >= 1024) {
        this._positionCounter -= 1024;
        const samplesRendered = this.wasm._tfmx_get_samples_rendered(this.ctx);
        const songEnd = this.wasm._tfmx_module_song_end(this.ctx);
        const sampleRate = this._sampleRate || 44100;
        const elapsedMs = Math.round((samplesRendered / sampleRate) * 1000);
        // Where voice 0 reads, for decoders that report it (Hippel): the track
        // step and the file offset of its next pattern byte.
        let step = -1, patternOffset = -1, wait = -1;
        if (this.wasm._tfmx_module_position) {
          if (!this._posPtr) this._posPtr = this.wasm._malloc(12);
          if (this.wasm._tfmx_module_position(this.ctx, this._posPtr)) {
            const pos = new Int32Array(this.wasm.HEAPU8.buffer, this._posPtr, 3);
            step = pos[0];
            patternOffset = pos[1];
            wait = pos[2];
          }
        }
        // Every track's command and wait (TFMX decoder; others return 0): [step, offset0, wait0, ...].
        // The grid columns follow these, so no column runs on a guessed clock.
        let tracks;
        if (this.wasm._tfmx_module_track_positions) {
          if (!this._tracksPtr) this._tracksPtr = this.wasm._malloc(68);
          const count = this.wasm._tfmx_module_track_positions(this.ctx, this._tracksPtr);
          if (count > 0) tracks = Array.from(new Int32Array(this.wasm.HEAPU8.buffer, this._tracksPtr, 1 + 2 * count));
        }
        // The decoder's pattern tick clock: how far the running tick has played (0..1) and its length.
        // The columns run on it between reports, stamped with the audio time of the last sample rendered.
        let tickPhase, tickSec;
        if (tracks && this.wasm._tfmx_module_tick_clock) {
          if (!this._tickPtr) this._tickPtr = this.wasm._malloc(8);
          if (this.wasm._tfmx_module_tick_clock(this.ctx, this._tickPtr)) {
            const tick = new Int32Array(this.wasm.HEAPU8.buffer, this._tickPtr, 2);
            tickPhase = tick[0] / 65536;
            tickSec = tick[1] / 256 / sampleRate;
          }
        }
        this.port.postMessage({ type: 'modulePosition', samplesRendered, elapsedMs, songEnd: songEnd !== 0, step, patternOffset, wait, tracks, tickPhase, tickSec, audioTime: currentTime + numSamples / sampleRate });

        // If song ended, notify main thread (even with loop_mode=1, some songs don't loop)
        if (songEnd !== 0) {
          this.port.postMessage({ type: 'songEnd' });
          this._modulePlaying = false;
        }
      }
      return true;
    }

    // Per-instrument synth playback
    const heapF32 = this.wasm.HEAPF32;

    for (const h of Object.keys(this.players)) {
      const hi   = parseInt(h);
      const ptrs = this.players[hi];
      if (!ptrs) continue;

      this.wasm._tfmx_render(this.ctx, hi, ptrs.outPtrL, ptrs.outPtrR, numSamples);

      const offL = ptrs.outPtrL >> 2;
      const offR = ptrs.outPtrR >> 2;

      for (let i = 0; i < numSamples; i++) {
        outputL[i] += heapF32[offL + i];
        outputR[i] += heapF32[offR + i];
      }
    }

    return true;
  }
}

registerProcessor('tfmx-processor', TFMXProcessor);
