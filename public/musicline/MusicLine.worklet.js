/**
 * MusicLine.worklet.js — AudioWorklet processor for MusicLine Editor WASM replayer
 *
 * Song player mode: WASM renders at 28150 Hz (INTERNAL_RATE); worklet runs at
 * AudioContext sample rate (typically 48000 Hz). Linear interpolation resampling
 * bridges the two rates.
 *
 * Preview mode: single-note instrument audition, also resampled.
 */

/**
 * Linear-interpolation resample of one output block that plays every native
 * frame exactly once: frames rendered but not yet passed by the read position
 * are carried to the start of `win` for the next block, never dropped.
 *
 * rs:     { pos, carry } — read position into win, frames already held in win
 * win:    Float32Array, stereo interleaved, holds carry + this block's frames
 * render: (n) => Float32Array of up to n new stereo-interleaved native frames
 * Returns the number of new native frames rendered this block.
 */
function resampleBlock(rs, win, ratio, outL, outR, count, render) {
  // Frames the interpolation reads this block: last index plus its neighbour.
  const want = Math.floor(rs.pos + (count - 1) * ratio) + 2;
  let have = rs.carry;
  let rendered = 0;
  if (want > have) {
    const src = render(Math.min(want - have, (win.length >> 1) - have));
    rendered = src.length >> 1;
    win.set(src, have * 2);
    have += rendered;
  }
  if (have === 0) return 0;

  let pos = rs.pos;
  for (let i = 0; i < count; i++) {
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const i0 = Math.min(idx, have - 1) * 2;
    const i1 = Math.min(idx + 1, have - 1) * 2;
    outL[i] = win[i0]     + frac * (win[i1]     - win[i0]);
    outR[i] = win[i0 + 1] + frac * (win[i1 + 1] - win[i0 + 1]);
    pos += ratio;
  }

  const passed = Math.min(Math.floor(pos), have);
  win.copyWithin(0, passed * 2, have * 2);
  rs.carry = have - passed;
  rs.pos = pos - passed;
  return rendered;
}

class MusicLineProcessor extends AudioWorkletProcessor {
  constructor() {
    super();

    this.wasm = null;
    this.initialized = false;
    this.playing = false;
    this.songLoaded = false;
    this.previewing = false;

    // Resampling state — updated after WASM init via ml_get_sample_rate()
    this._srcRate = 28150;        // WASM native output rate (INTERNAL_RATE)
    this._dstRate = sampleRate;   // AudioContext rate (48000 Hz typically)
    this._songRs = { pos: 0, carry: 0 };    // song resampler state (see resampleBlock)
    this._previewRs = { pos: 0, carry: 0 }; // preview resampler state
    this._songWin = null;    // song resample window (JS side, holds carried frames)
    this._previewWin = null; // preview resample window

    // Position reporting (~66ms intervals, ~15fps — matches Hively)
    this._reportCounter = 0;
    this._reportInterval = Math.ceil(sampleRate * 0.066 / 128);

    // WASM heap pointers for audio buffers
    this._renderPtr = 0;     // song render buffer (stereo interleaved F32)
    this._renderFrames = 0;  // size of _renderPtr in frames
    this._previewPtr = 0;    // preview render buffer (stereo interleaved F32)
    this._previewFrames = 0; // size of _previewPtr in frames

    this._outs = globalThis.DevilboxChannelOutputs ? new globalThis.DevilboxChannelOutputs() : null;
    this._seeking = false;

    this.port.onmessage = (event) => {
      this.handleMessage(event.data);
    };
  }

  // --------------------------------------------------------------------------
  // Message handling
  // --------------------------------------------------------------------------

  async handleMessage(data) {
    if (this._outs && this._outs.handleMessage(data)) return;
    switch (data.type) {
      case 'init':
        await this.initWasm(data.wasmBinary, data.jsCode);
        break;

      case 'load':
        this.loadSong(data.buffer);
        break;

      case 'play':
        this.playing = true;
        this._songRs = { pos: 0, carry: 0 };
        // InitTune resets every channel to on; keep the mixer's mask across it.
        if (this.muteMask !== undefined) this._applyMuteMask(this.muteMask);
        // Reset per-channel tracking
        if (this._prevChRows) this._prevChRows.fill(-1);
        if (this._prevChPos) this._prevChPos.fill(-1);
        // Start-at-position: replay ahead silently through process(), so the resampler phase is exactly where
        // playing from the top leaves it; reports and the channel stream are held back while seeking.
        if (this._outs && this.songLoaded && this._outs.seekFrames > 0) {
          const L = new Float32Array(128), R = new Float32Array(128);
          this._seeking = true;
          this._outs.discardSeek((n) => (this.process([], [[L.subarray(0, n), R.subarray(0, n)]]), this.playing ? n : 0), 128);
          this._seeking = false;
        }
        break;

      case 'pause':
        // Keeps the song loaded: 'stop' unloads it, so a pause that sent
        // 'stop' left the following resume playing nothing.
        this.playing = false;
        break;

      case 'stop':
        this.playing = false;
        this._songRs = { pos: 0, carry: 0 };
        if (this.wasm && this.songLoaded) {
          this.wasm._ml_stop();
          this.songLoaded = false;
        }
        break;

      case 'setLoop':
        this.loop = data.range || null;
        this._applyLoop();
        break;

      case 'set-subsong':
        if (this.wasm && this.songLoaded) {
          this.wasm._ml_set_subsong(data.subsong || 0);
          this._applyLoop();
          this._songRs = { pos: 0, carry: 0 };
        }
        break;

      case 'preview-load':
        this.loadPreview(data.buffer);
        break;

      case 'preview-note-on':
        if (this.wasm) {
          this.wasm._ml_preview_note_on(
            data.instIdx || 0,
            data.midiNote || 60,
            data.velocity || 100
          );
          this.previewing = true;
        }
        break;

      case 'preview-note-off':
        if (this.wasm) {
          this.wasm._ml_preview_note_off(data.instIdx || 0);
        }
        break;

      case 'preview-stop':
        if (this.wasm) {
          this.wasm._ml_preview_stop();
          this.previewing = false;
        }
        break;

      // Pattern data access — read/write forwarded to WASM bridge
      case 'get-pattern-data': {
        if (!this.wasm || !this.songLoaded) break;
        const { partIdx, requestId } = data;
        const rows = [];
        for (let r = 0; r < 128; r++) {
          const note = this.wasm._ml_get_part_note(partIdx, r);
          const inst = this.wasm._ml_get_part_inst(partIdx, r);
          const fx = [];
          for (let f = 0; f < 5; f++) {
            fx.push(this.wasm._ml_get_part_fx(partIdx, r, f));
          }
          rows.push({ note, inst, fx });
        }
        this.port.postMessage({ type: 'pattern-data', requestId, partIdx, rows });
        break;
      }

      case 'set-pattern-cell': {
        if (!this.wasm || !this.songLoaded) break;
        const { partIdx: pi, row: rw, note: nt, inst: ins, fx: fxArr } = data;
        if (nt !== undefined) this.wasm._ml_set_part_note(pi, rw, nt);
        if (ins !== undefined) this.wasm._ml_set_part_inst(pi, rw, ins);
        if (fxArr) {
          for (let f = 0; f < fxArr.length && f < 5; f++) {
            if (fxArr[f] !== undefined) this.wasm._ml_set_part_fx(pi, rw, f, fxArr[f]);
          }
        }
        break;
      }

      case 'get-song-info': {
        if (!this.wasm || !this.songLoaded) break;
        const numParts = this.wasm._ml_get_num_parts();
        const numChannels = this.wasm._ml_get_num_channels();
        const numInstruments = this.wasm._ml_get_num_instruments();
        this.port.postMessage({
          type: 'song-info',
          numParts,
          numChannels,
          numInstruments,
        });
        break;
      }

      // Instrument parameter access (offsets arrive in .mli file layout, see _structOff)
      case 'read-inst-all': {
        if (!this.wasm) break;
        const { instIdx, offsets, sizes } = data;
        const result = {};
        for (const [name, off] of Object.entries(offsets)) {
          const sz = sizes && sizes[name] === 2 ? 2 : 1;
          if (sz === 2) {
            result[name] = this.wasm._ml_read_inst_u16(instIdx, this._structOff(off));
          } else {
            result[name] = this.wasm._ml_read_inst_u8(instIdx, this._structOff(off));
          }
        }
        this.port.postMessage({ type: 'inst-all', instIdx, data: result });
        break;
      }

      case 'get-inst-offsets': {
        if (!this.wasm) break;
        const bufSize = 128;
        const ptr = this.wasm._malloc(bufSize * 4);
        const count = this.wasm._ml_dump_inst_offsets(ptr);
        const arr = [];
        for (let i = 0; i < count; i++) {
          arr.push(this.wasm.getValue(ptr + i * 4, 'i32'));
        }
        this.wasm._free(ptr);
        const instSizeof = this.wasm._ml_get_inst_sizeof();
        this.port.postMessage({ type: 'inst-offsets', offsets: arr, instSizeof });
        break;
      }

      case 'write-inst-field': {
        if (!this.wasm) break;
        const { instIdx: wi, offset: wo, size: ws, value: wv } = data;
        if (ws === 1) this.wasm._ml_write_inst_u8(wi, this._structOff(wo), wv);
        else if (ws === 2) this.wasm._ml_write_inst_u16(wi, this._structOff(wo), wv);
        break;
      }

      case 'set-effect-flag': {
        if (!this.wasm) break;
        this.wasm._ml_set_effect_flag(data.instIdx, data.fxIndex, data.value);
        break;
      }

      case 'setInstrumentParam': {
        if (!this.wasm) break;
        // Map string param names to (offset, size) for ml_write_inst_u8/u16
        var ML_PARAMS = {
          volume:[58,2], transpose:[60,1], slideSpeed:[61,1],
          atkLength:[64,2], atkSpeed:[66,2], atkVolume:[68,2],
          decLength:[70,2], decSpeed:[72,2], decVolume:[74,2],
          susLength:[76,2], susSpeed:[78,2], susVolume:[80,2],
          relLength:[82,2], relSpeed:[84,2], relVolume:[86,2],
          vibDir:[88,1], vibWaveNum:[89,1], vibSpeed:[90,2], vibDelay:[92,2],
          vibAtkSpd:[94,2], vibAttack:[96,2], vibDepth:[98,2],
          tremDir:[100,1], tremWaveNum:[101,1], tremSpeed:[102,2], tremDelay:[104,2],
          tremAtkSpd:[106,2], tremAttack:[108,2], tremDepth:[110,2],
          arpTable:[112,2], arpSpeed:[114,1], arpGroove:[115,1],
          trfWave0:[116,1], trfWave1:[117,1], trfWave2:[118,1], trfWave3:[119,1], trfWave4:[120,1],
          trfStart:[122,2], trfRepeat:[124,2], trfSpeed:[126,2], trfDelay:[128,2],
          trfAtkSpd:[130,2], trfAttack:[132,2],
        };
        var mp = ML_PARAMS[data.param];
        if (mp) {
          if (mp[1] === 1) this.wasm._ml_write_inst_u8(data.instrument, this._structOff(mp[0]), data.value);
          else this.wasm._ml_write_inst_u16(data.instrument, this._structOff(mp[0]), data.value);
        }
        break;
      }

      case 'get-inst-arp-config': {
        if (!this.wasm || !this.songLoaded) break;
        const { instIdx: iaci } = data;
        this.port.postMessage({
          type: 'inst-arp-config',
          instIdx: iaci,
          table: this.wasm._ml_get_inst_arp_table(iaci),
          speed: this.wasm._ml_get_inst_arp_speed(iaci),
          groove: this.wasm._ml_get_inst_arp_groove(iaci),
          numArps: this.wasm._ml_get_num_arps(),
        });
        break;
      }

      case 'get-arp-data': {
        if (!this.wasm || !this.songLoaded) break;
        const { arpIdx, requestId: arpReqId } = data;
        const length = this.wasm._ml_get_arp_length(arpIdx);
        const rows = [];
        for (let r = 0; r < length; r++) {
          rows.push({
            note:    this.wasm._ml_get_arp_entry(arpIdx, r, 0),
            smpl:    this.wasm._ml_get_arp_entry(arpIdx, r, 1),
            fx1:     this.wasm._ml_get_arp_entry(arpIdx, r, 2),
            param1:  this.wasm._ml_get_arp_entry(arpIdx, r, 3),
            fx2:     this.wasm._ml_get_arp_entry(arpIdx, r, 4),
            param2:  this.wasm._ml_get_arp_entry(arpIdx, r, 5),
          });
        }
        this.port.postMessage({ type: 'arp-data', requestId: arpReqId, arpIdx, length, rows });
        break;
      }

      case 'set-arp-entry': {
        if (!this.wasm || !this.songLoaded) break;
        const { arpIdx: ai, row: ar, fieldIdx: af, value: av } = data;
        this.wasm._ml_set_arp_entry(ai, ar, af, av);
        break;
      }

      case 'set-channel-on': {
        if (!this.wasm || !this.songLoaded) break;
        if (typeof this.wasm._ml_set_channel_on === 'function') {
          this.wasm._ml_set_channel_on(data.channel, data.on ? 1 : 0);
        }
        break;
      }

      case 'setMuteMask':
        this.muteMask = data.mask;
        this._applyMuteMask(data.mask);
        break;

      case 'get-channels-on': {
        if (!this.wasm || !this.songLoaded) break;
        const mask = this.wasm._ml_get_channels_on();
        this.port.postMessage({ type: 'channels-on', mask });
        break;
      }

      default:
        break;
    }
  }

  // --------------------------------------------------------------------------
  // WASM initialization — mirrors Hively.worklet.js exactly
  // --------------------------------------------------------------------------

  /** .mli file-layout offset -> Inst struct offset. 58..61 = Volume/Transpose/SlideSpeed,
   *  64+ = Env..Loop, contiguous in both layouts (musicLineTemplatePreview.test.ts asserts it). */
  _structOff(off) {
    if (off >= 64) return this._instEnvOff + (off - 64);
    if (off >= 58 && off < 62) return this._instVolOff + (off - 58);
    return off;
  }

  async initWasm(wasmBinary, jsCode) {
    try {
      // Polyfill browser globals that Emscripten expects in a non-window context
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

      // Execute Emscripten JS via Function constructor
      // (import() is not available inside AudioWorklet processors)
      if (jsCode && !globalThis.createMusicLine) {
        const wrappedCode = jsCode + '\nreturn createMusicLine;';
        const factory = new Function(wrappedCode);
        const result = factory();
        if (typeof result === 'function') {
          globalThis.createMusicLine = result;
        }
      }

      if (!globalThis.createMusicLine) {
        throw new Error('createMusicLine factory not available');
      }

      // Instantiate WASM module
      this.wasm = await globalThis.createMusicLine({
        wasmBinary: wasmBinary,
      });

      // Initialize the song engine (pass AudioContext rate; WASM will still
      // output at INTERNAL_RATE = 28150 Hz internally)
      this.wasm._ml_init(Math.floor(sampleRate));

      // Query the actual native output rate from the WASM
      this._srcRate = this.wasm._ml_get_sample_rate(); // 28150

      // Pre-allocate a render buffer large enough for one block's worth of
      // source frames plus two guard frames for the interpolation look-ahead.
      // Worst case: ceil(128 * srcRate / dstRate) + 2
      const maxSrcFrames = Math.ceil(128 * this._srcRate / this._dstRate) + 4;
      const songBufBytes = maxSrcFrames * 2 * 4; // stereo F32
      this._renderPtr = this.wasm._malloc(songBufBytes);
      this._renderFrames = maxSrcFrames;

      // Allocate a separate buffer for preview (same size is fine)
      this._previewPtr = this.wasm._malloc(songBufBytes);
      this._previewFrames = maxSrcFrames;
      this._songWin = new Float32Array(maxSrcFrames * 2);
      this._previewWin = new Float32Array(maxSrcFrames * 2);

      // The editor and setInstrumentParam speak .mli file-layout offsets (Volume 58, Env 64...);
      // ml_read/write_inst address the in-memory Inst struct, laid out differently. Map once here.
      const offPtr = this.wasm._malloc(128 * 4);
      this.wasm._ml_dump_inst_offsets(offPtr);
      const offs = new Int32Array(this.wasm.HEAPU8.buffer, offPtr, 16);
      this._instVolOff = offs[6];
      this._instEnvOff = offs[14];
      this.wasm._free(offPtr);

      this.initialized = true;
      this.port.postMessage({ type: 'ready' });
    } catch (err) {
      console.error('[MusicLine Worklet] Init failed:', err);
      this.port.postMessage({ type: 'error', message: err.message || String(err) });
    }
  }

  // --------------------------------------------------------------------------
  // Song loading
  // --------------------------------------------------------------------------

  _applyMuteMask(mask) {
    if (!this.wasm || !this.songLoaded || typeof this.wasm._ml_set_channel_on !== 'function') return;
    for (let ch = 0; ch < 8; ch++) {
      this.wasm._ml_set_channel_on(ch, (mask & (1 << ch)) !== 0 ? 1 : 0);
    }
  }

  /** Play Pattern: the replayer keeps every channel's tune position in loop.start..loop.end (ml_set_pattern_loop). */
  _applyLoop() {
    if (!this.wasm || !this.songLoaded || !this.wasm._ml_set_pattern_loop) return;
    const r = this.loop;
    this.wasm._ml_set_pattern_loop(r ? r.start : -1, r ? r.end : -1);
  }

  loadSong(buffer) {
    if (!this.wasm || !this.initialized) return;

    // Re-init the backend before loading — FreeMod() leaves stale ring buffer
    // state that LoadMod+InitTune don't reset. Fresh MlineBackend fixes this.
    this.wasm._ml_init(Math.floor(sampleRate));

    const data = new Uint8Array(buffer);
    const ptr = this.wasm._malloc(data.length);
    new Uint8Array(this.wasm.HEAPU8.buffer, ptr, data.length).set(data);

    const ok = this.wasm._ml_load(ptr, data.length);
    this.wasm._free(ptr);

    if (ok) {
      this.songLoaded = true;
      // A fresh module starts with every channel on: re-apply the mixer's mask.
      if (this.muteMask !== undefined) this._applyMuteMask(this.muteMask);
      this._applyLoop();   // and without the Play Pattern loop
      this.numChannels = this.wasm._ml_get_num_channels ? this.wasm._ml_get_num_channels() : 0;
      this.playing = false;
      this._songRs = { pos: 0, carry: 0 };

      // Pre-allocate per-channel buffers for position reporting (reused in process())
      this._prevChRows = new Array(this.numChannels).fill(-1);
      this._prevChPos = new Array(this.numChannels).fill(-1);
      this._channelRowsBuf = new Array(this.numChannels);
      this._channelPosBuf = new Array(this.numChannels);

      const title  = this.wasm.UTF8ToString(this.wasm._ml_get_title());
      const author = this.wasm.UTF8ToString(this.wasm._ml_get_author());
      const subsongs = this.wasm._ml_get_subsong_count();

      this.port.postMessage({
        type: 'loaded',
        numChannels: this.numChannels,
        title,
        author,
        subsongs,
      });
    } else {
      this.port.postMessage({ type: 'error', message: 'Failed to load MusicLine module' });
    }
  }

  // --------------------------------------------------------------------------
  // Preview loading
  // --------------------------------------------------------------------------

  loadPreview(buffer) {
    if (!this.wasm || !this.initialized) return;

    const data = new Uint8Array(buffer);
    const ptr = this.wasm._malloc(data.length);
    new Uint8Array(this.wasm.HEAPU8.buffer, ptr, data.length).set(data);

    const ok = this.wasm._ml_preview_load(ptr, data.length);
    this.wasm._free(ptr);

    if (!ok) {
      this.port.postMessage({ type: 'error', message: 'Failed to load preview module' });
    }
  }

  // Every native-rate sample of each channel this block played, for the
  // oscilloscopes and channel meters (worklets/channel-stream.js). Every frame
  // rendered is played exactly once (resampleBlock), so all are sent.
  // The WASM captures every channel, in 4-channel and 8-channel play mode alike.
  _writeChannelStream(used) {
    const n = this.wasm._ml_get_channel_capture_count ? this.wasm._ml_get_channel_capture_count() : 0;
    if (n <= 0 || !globalThis.DevilboxChannelStream) return;
    if (used <= 0) return;
    const heapF32 = this.wasm.HEAPF32;
    const views = [];
    for (let ch = 0; ch < n; ch++) {
      const ptr = this.wasm._ml_get_channel_buffer(ch);
      views.push(ptr ? heapF32.subarray(ptr >> 2, (ptr >> 2) + used) : new Float32Array(used));
    }
    this._stream ||= new globalThis.DevilboxChannelStream(this.port, this._srcRate);
    this._stream.writeFloat32(views, used);
  }

  // --------------------------------------------------------------------------
  // process() — called every 128 samples by the Web Audio engine
  // --------------------------------------------------------------------------

  process(inputs, outputs, parameters) {
    if (!this.initialized) return true;

    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const outL = output[0];
    const outR = output[1] || output[0];
    const numOut = outL.length; // always 128

    outL.fill(0);
    outR.fill(0);

    // ── Song playback ──────────────────────────────────────────────────────
    if (this.playing && this.songLoaded) {
      const ratio = this._srcRate / this._dstRate;
      let framesWritten = -1; // -1: carry covered the block, no render call
      const rendered = resampleBlock(this._songRs, this._songWin, ratio, outL, outR, numOut, (n) => {
        framesWritten = this.wasm._ml_render(this._renderPtr, n);
        const off = this._renderPtr >> 2;
        return this.wasm.HEAPF32.subarray(off, off + Math.max(framesWritten, 0) * 2);
      });
      if (rendered > 0 && !this._seeking) this._writeChannelStream(rendered);

      if (framesWritten === 0 || this.wasm._ml_is_finished()) {
        // Song ended — emit event, stop playing, then fall through so the
        // rest of process() can still output silence and report position.
        this.port.postMessage({ type: 'ended' });
        this.playing = false;
        this._songRs = { pos: 0, carry: 0 };
      }
    }

    // ── Instrument preview ─────────────────────────────────────────────────
    if (this.previewing) {
      const ratio = this._srcRate / this._dstRate;
      // Mix preview into output (additive); its resampler state is independent.
      const tmpL = new Float32Array(numOut);
      const tmpR = new Float32Array(numOut);
      const rendered = resampleBlock(this._previewRs, this._previewWin, ratio, tmpL, tmpR, numOut, (n) => {
        const fw = this.wasm._ml_preview_render(this._previewPtr, n);
        const off = this._previewPtr >> 2;
        return this.wasm.HEAPF32.subarray(off, off + Math.max(fw, 0) * 2);
      });
      if (rendered > 0 || this._previewRs.carry > 0) {
        for (let i = 0; i < numOut; i++) {
          outL[i] += tmpL[i];
          outR[i] += tmpR[i];
        }
      }
    }

    // ── Position reporting (on row change, not timer) ───────────────────────
    // Report whenever ANY channel's row or position changes. This gives
    // tick-accurate updates for smooth per-channel scrolling instead of
    // jumping N rows at fixed poll intervals.
    if (this.songLoaded && !this._seeking) {
      const numCh = this.numChannels || 0;
      let changed = false;

      if (!this._prevChRows || this._prevChRows.length !== numCh) {
        this._prevChRows = new Array(numCh).fill(-1);
        this._prevChPos = new Array(numCh).fill(-1);
        this._channelRowsBuf = new Array(numCh);
        this._channelPosBuf = new Array(numCh);
      }

      const channelRows = this._channelRowsBuf;
      const channelPositions = this._channelPosBuf;
      for (let ch = 0; ch < numCh; ch++) {
        channelRows[ch] = this.wasm._ml_get_channel_row(ch);
        channelPositions[ch] = this.wasm._ml_get_channel_position(ch);
        if (channelRows[ch] !== this._prevChRows[ch] || channelPositions[ch] !== this._prevChPos[ch]) {
          changed = true;
        }
      }

      if (changed) {
        for (let ch = 0; ch < numCh; ch++) {
          this._prevChRows[ch] = channelRows[ch];
          this._prevChPos[ch] = channelPositions[ch];
        }
        this.port.postMessage({
          type: 'position',
          position: this.wasm._ml_get_position(),
          row:      this.wasm._ml_get_row(),
          speed:    this.wasm._ml_get_speed(),
          channelRows: channelRows.slice(),
          channelPositions: channelPositions.slice(),
          audioTime: currentTime,
        });
      }
    }

    return true;
  }
}

registerProcessor('musicline-processor', MusicLineProcessor);
