/**
 * Nuade.worklet.js - AudioWorklet processor for nuade (emoon/nuade: native C ports of the UADE players, compiled with
 * our shim nuade-wasm/src/nuade_wasm.c into Nuade.wasm). Protocol: src/engine/nuade/nuadeProtocol.ts.
 *
 * nw_render() mixes the stereo output and fills one mono buffer per voice. The voice buffers feed the per-channel dub
 * sends and isolation slots (worklets/channel-outputs.js) and the scopes (worklets/channel-stream.js). A voice that is
 * muted or isolated leaves the main mix inside the shim (nw_set_mute_mask); its buffer stays full out of the shim, and a
 * muted one is kept off the isolation slots and dub sends, drawn flat on its scope and read as silence on its meter here.
 *
 * A row clip (src/engine/rowPreview, worklets/row-clip.js) is a grid row rendered elsewhere by a private instance of the
 * player; while the song is not playing it comes out through the same emit() playback uses.
 */

const MAX_VOICES = 64;
const QUANTUM = 128;
// Varispeed (setRate): the fastest rate, and the song frames one quantum reads at it (plus the 2 held frames).
const VS_MAX_RATE = 4;
const VS_SRC_MAX = QUANTUM * VS_MAX_RATE + 3;
const SNAPSHOT_WORDS = 10 + 32 * 5;
// How long the keyboard voice keeps rendering after key up: the envelope release of a Medley instrument runs out well
// inside it.
const KEY_RELEASE_FRAMES = 3 * 48000;
// nuade_mixer.c gives each voice NUADE_HEADROOM * 0.5 of the mix, so a full-scale voice peaks at 0.5. The voice
// buffers stay at that level (isolation slots and dub sends sum them); the meters and scopes show them at full height.
const VOICE_FULL_SCALE = 0.5;
const VU_EVERY = 16; // quanta between vu messages: about 23 Hz at 48 kHz
// An edited module is caught up to the playing position at most this long per render quantum (128 frames = 2.67 ms
// at 48 kHz), see stepNext.
const CATCH_UP_MS_PER_QUANTUM = 0.75;
const CATCH_UP_MIN_FRAMES = 1024;
const CATCH_UP_MAX_FRAMES = 4 * 48000;
// The Play Pattern loop copy may take up to this long per quantum when the loop end would come before it stands at the
// loop start (stepLoop): it is re-rendered from the song start every pass, so a short loop far into a long song needs
// more than CATCH_UP_MS_PER_QUANTUM. Past this the quantum would overrun and the wrap comes late instead.
const LOOP_DEADLINE_MS_PER_QUANTUM = 2;
const now = () => (globalThis.performance && typeof globalThis.performance.now === 'function' ? globalThis.performance.now() : Date.now());

class NuadeProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.outPtr = 0;      // interleaved stereo, QUANTUM frames
    this.voicePtr = 0;    // MAX_VOICES planar buffers of QUANTUM floats
    this.panPtr = 0;      // MAX_VOICES floats
    this.snapPtr = 0;     // SNAPSHOT_WORDS int32
    this.vuPtr = 0;       // MAX_VOICES floats
    this.outBuf = null;
    this.voiceBufs = [];
    // Per voice, the instrument number each rendered frame plays; written only while an isolation slot is limited to
    // instruments (channel-outputs.js needsInstruments).
    this.instBufs = Array.from({ length: MAX_VOICES }, () => new Int32Array(QUANTUM).fill(-1));
    this.lastHeapBuffer = null;
    this.initialized = false;
    this.initializing = false;
    this.loaded = false;
    this.playing = false;
    this.songEndSent = false;
    this.voices = 0;
    this.subsong = 0;
    this.userMask = 0xFFFFFFFF;
    this.appliedMask = -1;
    this.latencyFrames = 0;
    this.fileName = 'song';
    this.lastRowKey = '';
    this.quanta = 0;
    // The edited module being caught up to the playing position (see swap / stepNext), null when none.
    this.next = null;
    // The newest edited module that arrived meanwhile, { bytes, t0 }: its catch-up starts when `next` has taken over.
    this.waiting = null;
    // Play Pattern loop (setLoopFrames): frames [startFrame, endFrame) of the playing song repeat. A second copy of the
    // module (the next song, as for an edit) is rendered forward to startFrame ahead of time and takes over sample for
    // sample at endFrame (stepLoop / process). `ready`: that copy stands at startFrame.
    this.loop = null;
    this.patch = null;       // the bytes last written into the playing song in place (replaceModule), null none
    this.moduleBytes = null; // the module as playing now (load / swap), what the loop copy opens
    this.savedFrame = -1;    // where the playing song's own state was last saved (nw_song_save), -1 none
    // Measured cost of rendering forward without output, ms per frame (starts at 1 ms per second of song).
    this.catchUpMsPerFrame = 1 / 48000;
    this._outs = globalThis.DevilboxChannelOutputs ? new globalThis.DevilboxChannelOutputs() : null;
    // The row preview's clip player, and the per-voice peak of the clip since the last vu post.
    this.clip = globalThis.DevilboxRowClip ? new globalThis.DevilboxRowClip(this.port, sampleRate) : null;
    this.clipPeaks = [];
    this.clipQuanta = 0;
    // The keyboard voice (nw_key_*): the module it plays, whether it is open, and the frames it still renders.
    this.rate = 1;   // varispeed, song frames per output frame (setRate)
    this.vs = null;  // its resampler state while the rate is not 1 (renderVarispeed)
    this.key = null;
    this.keyOpen = false;
    this.keyFrames = 0;
    this.port.onmessage = (event) => { this.handleMessage(event.data); };
  }

  async handleMessage(data) {
    // nuade separates in its own mixer, so the setting goes to nw_set_separation (0..1) and never to the shared
    // channel-outputs helper: that helper claims 'setStereoSeparation' for its narrowStereo(), which this worklet
    // does not run, and the mixer would stay at full width.
    if (data.type !== 'setStereoSeparation' && this._outs && this._outs.handleMessage(data)) return;
    if (data.type !== 'init' && !this.module && this.initializing) return;
    switch (data.type) {
      case 'init':
        await this.initModule(data.wasmBinary, data.jsCode, data.sampleRate);
        break;
      case 'loadModule':
        this.dropHeld();
        if (this.clip) this.clip.drop();
        this.load(data);
        break;
      case 'playRowClip':
        // The song playing already sounds the grid: a clip would double it (plan D1).
        if (this.clip && !this.playing && data.clip) { this.clipPeaks = []; this.clip.play(data.clip); }
        break;
      case 'play':
        if (this.clip) this.clip.drop();
        if (typeof data.latencyFrames === 'number') this.latencyFrames = Math.max(0, data.latencyFrames | 0);
        this.playing = this.loaded;
        break;
      case 'pause':
        this.playing = false;
        break;
      case 'stop':
        this.dropHeld();
        this.playing = false;
        // Rewind: the next play starts the subsong from its beginning.
        if (this.module && this.loaded) this.module._nw_start(this.subsong);
        this.songEndSent = false;
        this.lastRowKey = '';
        this.port.postMessage({ type: 'stopped' });
        break;
      case 'setMuteMask':
        this.userMask = data.mask >>> 0;
        break;
      case 'setSubsong':
        if (this.clip) this.clip.drop();
        this.port.postMessage({ type: 'subsongStarted', index: this.startSubsong(data.index | 0) });
        break;
      case 'setLoopFrames': {
        const l = data.loop;
        this.loop = l && l.endFrame > l.startFrame && l.startFrame >= 0
          ? { startFrame: Math.floor(l.startFrame), endFrame: Math.floor(l.endFrame), opened: false, ready: false } : null;
        if (!this.next && this.module) this.module._nw_next_close(); // a loop copy of an earlier range
        // Play Pattern seeks to the loop start before the range arrives: the state saved there is the first pass's.
        if (this.loop && this.savedFrame === this.loop.startFrame) this.loop.ready = true;
        break;
      }
      case 'seek':
        this.dropHeld();
        if (this.module && this.loaded) {
          const frame = Math.max(0, Math.floor(Number(data.frame) || 0));
          // Play Pattern from a row past the loop start: save the state at the loop start on the way (the seek renders
          // through it anyway), so the first pass wraps with no loop copy; the rest of the seek runs on from there.
          const start = Math.floor(Number(data.loopStart));
          const via = start >= 0 && start < frame ? start : frame;
          this.module._nw_seek(via);
          // A Play Pattern start: the range may arrive later with this frame as its start (setLoopFrames).
          if (this.module._nw_position() === via) this.saveSong();
          if (via !== frame) this.module._nw_seek(frame);
        }
        break;
      case 'swapModule':
        this.swap(data.bytes);
        break;
      case 'setStereoSeparation':
        if (this.module) this.module._nw_set_separation(Math.max(0, Math.min(1, Number(data.value) / 100)));
        break;
      case 'setRate': {
        const r = Number(data.rate);
        this.rate = Number.isFinite(r) ? Math.min(VS_MAX_RATE, Math.max(0.001, r)) : 1;
        break;
      }
      case 'requestState':
        this.readState(data.offset | 0, data.len | 0);
        break;
      case 'cellWrite':
        this.writeCell(data);
        break;
      case 'instrumentWrite':
        if (this.module && this.loaded) {
          this.port.postMessage({ type: 'writeResult', op: 'instrument', status: this.module._nw_instrument_write(data.instrument | 0, data.param | 0, data.value | 0) });
        }
        break;
      case 'keyLoad':
        this.key = { bytes: data.bytes, playerId: data.playerId, fileName: data.fileName };
        this.openKey();
        break;
      case 'keyOn':
        if (!this.keyOpen) this.openKey();
        if (this.keyOpen && this.module._nw_key_on(data.instrument | 0, data.sounding | 0)) this.keyFrames = Infinity;
        break;
      case 'keyOff':
        if (this.keyOpen) {
          this.module._nw_key_off();
          if (this.keyFrames > KEY_RELEASE_FRAMES) this.keyFrames = KEY_RELEASE_FRAMES;
        }
        break;
      case 'dispose':
        if (this.clip) this.clip.drop();
        this.cleanup();
        break;
    }
  }

  writeBytes(bytes, zeroTerminate) {
    const m = this.module;
    const ptr = m._malloc(bytes.length + (zeroTerminate ? 1 : 0) || 1);
    if (!ptr) return 0;
    m.HEAPU8.set(bytes, ptr);
    if (zeroTerminate) m.HEAPU8[ptr + bytes.length] = 0;
    return ptr;
  }

  cstr(text) { return this.writeBytes(new TextEncoder().encode(text), true); }

  /** Start subsong `index` (0-based); returns it, or -1 outside the range. */
  startSubsong(index) {
    const m = this.module;
    if (!m || !this.loaded || index < 0 || index >= m._nw_subsong_count()) return -1;
    if (!m._nw_start(index)) return -1;
    if (this.next) m._nw_next_start(index);
    this.subsong = index;
    this.songEndSent = false;
    this.lastRowKey = '';
    return index;
  }

  openModule(bytes, playerId, fileName) {
    const m = this.module;
    const data = new Uint8Array(bytes);
    const ptr = this.writeBytes(data, false);
    const name = this.cstr(fileName || 'song');
    const id = this.cstr(playerId || '');
    const r = m._nw_open(ptr, data.length, name, id);
    m._free(ptr); m._free(name); m._free(id);
    if (r !== 0) throw new Error('nuade open failed (' + r + '): ' + m.UTF8ToString(m._nw_last_error()));
  }

  /** Opens the keyboard voice on the module of the last keyLoad (the playing song is not touched). */
  openKey() {
    const m = this.module;
    this.keyOpen = false;
    this.keyFrames = 0;
    if (!m || !this.key || typeof m._nw_key_open !== 'function') return;
    const data = new Uint8Array(this.key.bytes);
    const ptr = this.writeBytes(data, false);
    const name = this.cstr(this.key.fileName || 'song');
    const id = this.cstr(this.key.playerId || '');
    const r = m._nw_key_open(ptr, data.length, name, id, 0);
    m._free(ptr); m._free(name); m._free(id);
    if (r !== 0) {
      this.port.postMessage({ type: 'error', message: 'nuade keyboard open failed (' + r + '): ' + m.UTF8ToString(m._nw_last_error()) });
      return;
    }
    this.keyOpen = true;
  }

  /** Adds the keyboard voice into the main output while a key sounds or its release runs out. */
  mixKey(output) {
    if (!this.keyOpen || this.keyFrames <= 0 || !output || output.length < 2) return;
    const m = this.module;
    const n = Math.min(output[0].length, QUANTUM);
    this.updateBufferViews();
    if (!this.keyBuf || this.keyBuf.buffer !== m.HEAPF32.buffer) {
      if (!this.keyPtr) this.keyPtr = m._malloc(QUANTUM * 2 * 4);
      if (!this.keyPtr) return;
      this.keyBuf = new Float32Array(m.HEAPF32.buffer, this.keyPtr, QUANTUM * 2);
    }
    const rendered = m._nw_key_render(this.keyPtr, n);
    if (this.keyBuf.buffer !== m.HEAPF32.buffer) this.keyBuf = new Float32Array(m.HEAPF32.buffer, this.keyPtr, QUANTUM * 2);
    const l = output[0], r = output[1], b = this.keyBuf;
    for (let i = 0; i < rendered; i++) { l[i] += b[2 * i]; r[i] += b[2 * i + 1]; }
    this.keyFrames -= n;
  }

  load(data) {
    const m = this.module;
    if (!m) return;
    try {
      this.loaded = false;
      this.playing = false;
      this.next = null; // nw_close drops the next song too
      this.waiting = null;
      this.loop = null;   // and the loop copy; the host sends the range again after a load
      this.savedFrame = -1;
      this.patch = null;
      this.moduleBytes = new Uint8Array(data.bytes);
      this.songEndSent = false;
      this.lastRowKey = '';
      m._nw_close();
      m._nw_init(Math.round(sampleRate));
      m._nw_clear_files();
      for (const f of data.companions || []) {
        const name = this.cstr(f.name);
        const bytes = new Uint8Array(f.data);
        const ptr = this.writeBytes(bytes, false);
        if (name && ptr) m._nw_add_file(name, ptr, bytes.length);
        if (name) m._free(name);
        if (ptr) m._free(ptr);
      }
      this.fileName = data.fileName;
      this.openModule(data.bytes, data.playerId, data.fileName);
      this.voices = Math.min(m._nw_voice_count(), MAX_VOICES);
      const subsongs = m._nw_subsong_count();
      const def = m._nw_default_subsong();
      const wanted = typeof data.subsong === 'number' && data.subsong >= 0 && data.subsong < subsongs ? data.subsong : def;
      if (!m._nw_start(wanted)) throw new Error('nuade start failed for subsong ' + wanted);
      this.subsong = wanted;
      this.appliedMask = -1;
      this.loaded = true;
      if (this.key) this.openKey();
      const meta = {};
      for (const key of ['title', 'artist', 'format', 'tool', 'message']) {
        const k = this.cstr(key);
        const v = m.UTF8ToString(m._nw_meta(k));
        m._free(k);
        if (v) meta[key] = v;
      }
      const instruments = [];
      for (let i = 0, n = m._nw_instrument_count(); i < n; i++) {
        instruments.push({ index: m._nw_instrument_index(i), name: m.UTF8ToString(m._nw_instrument_name(i)) });
      }
      this.port.postMessage({
        type: 'moduleLoaded',
        voices: this.voices, subsongs, defaultSubsong: def, startedSubsong: wanted,
        playerId: m.UTF8ToString(m._nw_player_id()), playerName: m.UTF8ToString(m._nw_player_name()),
        meta, instruments, caps: m._nw_caps(),
      });
    } catch (error) {
      this.port.postMessage({ type: 'error', message: error.message });
    }
  }

  /** Write an edited module of the same size and layout into the playing song: no reload, heard at the next tick. False
   *  when it does not fit or the player has no in-place edit (nw_module_replace). */
  replaceModule(data) {
    const m = this.module;
    const ptr = this.writeBytes(data, false);
    const done = m._nw_module_replace(ptr, data.length) === 1;
    m._free(ptr);
    return done;
  }

  /**
   * The edited module while it plays. An edit that keeps the layout is written in place (replaceModule), else the
   * edited module is opened and caught up. nuade has no copy of a player's state: the edited module reaches the played frame
   * only by rendering forward to it without output (about 1 ms per second already played). That runs here as the next
   * song (nw_next_*), a bounded slice per render quantum (stepNext), while the playing module keeps playing; at the
   * frame where both stand the next song takes over, so the output continues sample for sample. An edit that
   * arrives during a catch-up waits for it, and only the newest one is kept: if it replaced the next song, edits sent
   * closer together than the catch-up takes would never be heard until they stop.
   */
  swap(bytes, t0 = Date.now()) {
    const m = this.module;
    if (!m || !this.loaded || !bytes) return;
    if (this.next) { this.waiting = { bytes, t0 }; return; }
    try {
      const data = new Uint8Array(bytes);
      this.moduleBytes = data;
      if (this.replaceModule(data)) {
        this.patch = data;
        this.port.postMessage({ type: 'swapDone', ms: Date.now() - t0 });
        return;
      }
      // nw_loop_open below replaces the loop copy; the playing song still wraps to the state it saved itself.
      if (this.loop) { this.loop.opened = false; this.loop.ready = this.savedFrame === this.loop.startFrame; }
      const ptr = this.writeBytes(data, false);
      const name = this.cstr(this.fileName || 'song');
      const id = this.cstr(m.UTF8ToString(m._nw_player_id())); // the same player; the companions stay in the file table
      // Opened in an arena like the loop copy, so the edited song's own state can be saved at a loop start too.
      const r = m._nw_loop_open(ptr, data.length, name, id, this.subsong);
      m._free(ptr); m._free(name); m._free(id);
      if (r !== 0) {
        this.next = null;
        throw new Error('nuade open failed (' + r + '): ' + m.UTF8ToString(m._nw_last_error()));
      }
      this.next = { t0, quanta: 0, frames: 0, ms: 0, saved: -1 };
    } catch (error) {
      this.port.postMessage({ type: 'error', message: 'swapModule: ' + error.message });
    }
  }

  /** One slice of the next song's catch-up; hands over when it stands at the playing song's frame. */
  stepNext() {
    const m = this.module, next = this.next;
    if (!next) { this.stepLoop(); return; }
    const L = this.loop;
    const pos = m._nw_position();
    const before = m._nw_next_position();
    // While Play Pattern loops, the edited song saves its own state at the loop start on the way: it wraps from there.
    const saving = L && next.saved !== L.startFrame && before < L.startFrame && pos > L.startFrame;
    const target = saving ? L.startFrame : pos;
    // The playing song wrapped behind an edited one with no saved state: it comes to it, a step back would start over.
    if (L && target < before && before < L.endFrame && target >= L.startFrame) return;
    const frames = Math.max(CATCH_UP_MIN_FRAMES, Math.min(CATCH_UP_MAX_FRAMES,
      Math.floor(CATCH_UP_MS_PER_QUANTUM / this.catchUpMsPerFrame)));
    const t = now();
    const at = m._nw_next_advance(target, frames);
    next.ms += now() - t;
    next.frames += Math.abs(at - before);
    next.quanta++;
    // The rate this machine renders forward at, once the slices add up to a measurable time.
    if (next.ms >= 5 && next.frames > 0) this.catchUpMsPerFrame = next.ms / next.frames;
    if (saving && at === target) { if (m._nw_loop_save()) next.saved = at; return; }
    // Handed over at the same frame, or where the edited module ends when it ends before it (nothing more to reach).
    if (at === target || (at === before && at < target) || at < 0) {
      this.commitNext();
    }
  }

  /** The edited song takes over with the state it saved at the loop start, if any; the newest waiting edit follows it. */
  commitNext() {
    const m = this.module, next = this.next, L = this.loop;
    m._nw_next_commit();
    this.next = null;
    this.patch = null; // the edited song was opened with its own bytes
    this.savedFrame = next.saved;
    if (L) { L.opened = false; L.ready = this.savedFrame === L.startFrame; }
    this.voices = Math.min(m._nw_voice_count(), MAX_VOICES);
    this.appliedMask = -1;
    this.port.postMessage({ type: 'swapDone', ms: Date.now() - next.t0 });
    const waiting = this.waiting;
    this.waiting = null;
    if (waiting) this.swap(waiting.bytes, waiting.t0);
  }

  /** One slice of rendering the loop copy forward to the loop start (the next song while no edit uses it). */
  stepLoop() {
    const m = this.module, L = this.loop;
    if (!L || L.ready || !this.moduleBytes) return;
    if (!L.opened) {
      const ptr = this.writeBytes(this.moduleBytes, false);
      const name = this.cstr(this.fileName || 'song');
      const id = this.cstr(m.UTF8ToString(m._nw_player_id()));
      const r = m._nw_loop_open(ptr, this.moduleBytes.length, name, id, this.subsong);
      m._free(ptr); m._free(name); m._free(id);
      if (r !== 0) { this.loop = null; this.port.postMessage({ type: 'error', message: 'loop copy open failed (' + r + ')' }); return; }
      L.opened = true;
    }
    const before = m._nw_next_position();
    let frames = Math.max(CATCH_UP_MIN_FRAMES, Math.min(CATCH_UP_MAX_FRAMES,
      Math.floor(CATCH_UP_MS_PER_QUANTUM / this.catchUpMsPerFrame)));
    const pos = this.playing ? m._nw_position() : -1;
    if (pos >= L.startFrame && pos < L.endFrame) {
      // Pace to the deadline: stand at the loop start by the quantum that crosses the loop end.
      const quantaLeft = Math.max(1, Math.floor((L.endFrame - pos) / QUANTUM));
      const need = Math.ceil((L.startFrame - before) / quantaLeft);
      frames = Math.max(frames, Math.min(need, Math.floor(LOOP_DEADLINE_MS_PER_QUANTUM / this.catchUpMsPerFrame)));
    }
    const t = now();
    const at = m._nw_next_advance(L.startFrame, frames);
    const ms = now() - t, done = Math.abs(at - before);
    L.ms = (L.ms || 0) + ms; L.frames = (L.frames || 0) + done;
    if (L.ms >= 5 && L.frames > 0) { this.catchUpMsPerFrame = L.ms / L.frames; L.ms = L.frames = 0; }
    // Saved at the loop start, every later pass puts this state back in place (no render from the song start).
    if (at === L.startFrame) { m._nw_loop_save(); L.ready = true; }
    else if (at <= before) { m._nw_next_close(); this.loop = null; } // the song ends before the loop start
  }

  /** Save the playing song's own state where it stands; when that is the loop start, the loop is ready with no copy. */
  saveSong() {
    const m = this.module, L = this.loop;
    this.savedFrame = m._nw_song_save() ? m._nw_position() : -1;
    if (L && this.savedFrame === L.startFrame) {
      if (!this.next) m._nw_next_close(); // a loop copy still rendering towards the start is not needed
      L.opened = false;
      L.ready = true;
    }
  }

  /** The playing song jumps to startFrame: the loop copy is committed, or its state saved at the loop start is put
   *  back. Without a saved state a fresh copy is prepared for the next pass. While an edit catches up it takes over here
   *  when it has passed the loop start, else the playing song goes round again. */
  commitLoop() {
    const m = this.module;
    if (this.next) {
      if (this.next.saved === this.loop.startFrame) this.commitNext();
      m._nw_song_restore();
      if (this.patch) this.replaceModule(this.patch);
      this.appliedMask = -1;
      this.songEndSent = false;
      return;
    }
    const r = m._nw_loop_wrap();
    if (this.patch) this.replaceModule(this.patch); // the saved state and the loop copy may hold the bytes before the edit
    this.voices = Math.min(m._nw_voice_count(), MAX_VOICES);
    this.appliedMask = -1;
    this.songEndSent = false;
    this.savedFrame = r === 2 ? this.loop.startFrame : -1;
    if (r !== 2) this.loop.opened = this.loop.ready = false;
  }

  writeCell(data) {
    const m = this.module;
    if (!m || !this.loaded) return;
    const values = Int32Array.from(data.values || []);
    const ptr = m._malloc(values.length * 4 || 4);
    new Int32Array(m.HEAPU8.buffer, ptr, values.length).set(values);
    const status = m._nw_cell_write(data.pattern | 0, data.row | 0, data.channel | 0, ptr, values.length);
    m._free(ptr);
    this.port.postMessage({ type: 'writeResult', op: 'cell', status });
  }

  readState(offset, len) {
    const m = this.module;
    if (!m || !this.loaded || len <= 0 || len > 65536) return;
    const ptr = m._malloc(len);
    const got = m._nw_state_read(offset, len, ptr);
    if (got === len) {
      this.port.postMessage({ type: 'state', offset, bytes: m.HEAPU8.slice(ptr, ptr + len).buffer });
    } else {
      this.port.postMessage({ type: 'error', message: 'requestState: ' + len + ' bytes at ' + offset + ' are outside the player state' });
    }
    m._free(ptr);
  }

  async initModule(wasmBinary, jsCode, rate) {
    this.initializing = true;
    try {
      this.cleanup();
      if (jsCode && !globalThis.NuadeFactory) {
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
        if (typeof globalThis.URL === 'undefined') {
          globalThis.URL = class { constructor(path) { this.href = path; } };
        }
        const factory = new Function(jsCode + '\nreturn createNuade;');
        const result = factory();
        if (typeof result !== 'function') {
          this.port.postMessage({ type: 'error', message: 'Failed to load JS module' });
          return;
        }
        globalThis.NuadeFactory = result;
      }
      if (typeof globalThis.NuadeFactory !== 'function') {
        this.port.postMessage({ type: 'error', message: 'Nuade factory not available' });
        return;
      }
      const config = {};
      if (wasmBinary) config.wasmBinary = wasmBinary;
      this.module = await globalThis.NuadeFactory(config);
      const m = this.module;
      m._nw_init(Math.round(rate || sampleRate));
      this.outPtr = m._malloc(QUANTUM * 2 * 4);
      this.voicePtr = m._malloc(MAX_VOICES * QUANTUM * 4);
      this.panPtr = m._malloc(MAX_VOICES * 4);
      this.snapPtr = m._malloc(SNAPSHOT_WORDS * 4);
      this.vuPtr = m._malloc(MAX_VOICES * 4);
      if (!this.outPtr || !this.voicePtr || !this.panPtr || !this.snapPtr || !this.vuPtr) {
        this.port.postMessage({ type: 'error', message: 'malloc failed for output buffers' });
        return;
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
    if (!this.module || !this.outPtr) return;
    const heapF32 = this.module.HEAPF32;
    if (!heapF32 || this.lastHeapBuffer === heapF32.buffer) return;
    this.outBuf = new Float32Array(heapF32.buffer, this.outPtr, QUANTUM * 2);
    this.voiceBufs = Array.from({ length: MAX_VOICES }, (_, v) =>
      new Float32Array(heapF32.buffer, this.voicePtr + v * QUANTUM * 4, QUANTUM));
    this.lastHeapBuffer = heapF32.buffer;
  }

  cleanup() {
    if (this.module) {
      try { this.module._nw_close(); } catch (e) { /* ignore */ }
      if (this.keyPtr) { this.module._free(this.keyPtr); this.keyPtr = 0; this.keyBuf = null; }
      this.keyOpen = false;
      for (const p of [this.outPtr, this.voicePtr, this.panPtr, this.snapPtr, this.vuPtr]) if (p) this.module._free(p);
    }
    this.outPtr = this.voicePtr = this.panPtr = this.snapPtr = this.vuPtr = 0;
    this.outBuf = null;
    this.voiceBufs = [];
    this.module = null;
    this.initialized = false;
    this.loaded = false;
    this.playing = false;
    this.next = null;
    this.waiting = null;
    this.lastHeapBuffer = null;
  }

  /** Post the position (and what each voice plays) at the frame being heard, when its row changed. */
  postPosition() {
    const m = this.module;
    const heard = Math.max(0, m._nw_position() - this.latencyFrames);
    if (!m._nw_snapshot(heard, this.snapPtr)) return;
    const w = new Int32Array(m.HEAPU8.buffer, this.snapPtr, SNAPSHOT_WORDS);
    const key = w[1] + ':' + w[2] + ':' + w[3] + ':' + w[4];
    if (key === this.lastRowKey) return;
    this.lastRowKey = key;
    const f = new Float32Array(m.HEAPU8.buffer, this.snapPtr, SNAPSHOT_WORDS);
    const voices = [];
    for (let v = 0; v < w[7]; v++) {
      const i = 10 + v * 5;
      voices.push({ note: w[i], instrument: w[i + 1], volume: f[i + 2], pan: f[i + 3], active: w[i + 4] === 1 });
    }
    this.port.postMessage({
      type: 'position', frame: heard, order: w[1], pattern: w[2], row: w[3], tick: w[4], speed: w[5], tempo: w[6], voices,
    });
  }

  /** A muted (or not soloed) voice reads silence on its meter, like every other engine; its scope draws flat too. */
  maskedLevels(levels) {
    const mask = this.userMask >>> 0;
    for (let v = 0; v < levels.length; v++) levels[v] = v < 32 && !((mask >>> v) & 1) ? 0 : Math.min(1, levels[v] / VOICE_FULL_SCALE);
    return levels;
  }

  postVu() {
    const m = this.module;
    const n = m._nw_vu(this.vuPtr, this.voices);
    const levels = Array.from(new Float32Array(m.HEAPU8.buffer, this.vuPtr, n));
    this.port.postMessage({ type: 'vu', levels: this.maskedLevels(levels), audioTime: currentTime });
  }

  /**
   * One quantum to the outputs: the main mix, each voice to the isolation slots and dub sends (where the mixer put it),
   * every voice to the scope stream. `stereo` is interleaved, `voices` one mono buffer per voice, `pans` each voice's
   * pan in the mix; `rendered` frames of the `n` the host asked for are real, the rest is silence. Playback and the
   * row clip both come through here; `instruments` (playback only) = the instrument number of each frame per voice.
   */
  emit(output, outputs, stereo, voices, pans, n, rendered, instruments = null) {
    const outL = output[0], outR = output[1];
    for (let i = 0; i < rendered; i++) {
      outL[i] = stereo[i * 2];
      outR[i] = stereo[i * 2 + 1];
    }
    for (let i = rendered; i < n; i++) { outL[i] = 0; outR[i] = 0; }
    const o = this._outs;
    if (o && rendered > 0) {
      // Each voice sits where the mixer put it: side = (1 + pan) / 2, at its level in the mix. A voice the mixer muted
      // (mute or another channel's solo) feeds no isolation slot and no dub send: its buffer stays full for the scopes,
      // so it is left out here, or a solo is undone for every channel an effect isolates.
      const audible = voices.map((b, v) => (v >= 32 || (this.userMask >>> v) & 1 ? b : null));
      o.write(outputs, audible, rendered, (ch) => (1 + (pans[ch] || 0)) / 2, 1, 1, instruments);
    }
    // Every sample of each voice, for the oscilloscopes and per-channel role classifiers (worklets/channel-stream.js).
    if (globalThis.DevilboxChannelStream && rendered > 0) {
      this._stream ||= new globalThis.DevilboxChannelStream(this.port, sampleRate, 1024, VOICE_FULL_SCALE);
      // A muted (or not soloed) voice draws flat on its scope, from the same mask as its meter (postVu).
      const um = this.userMask >>> 0;
      const flat = um === 0xFFFFFFFF ? voices : voices.map((b, v) => (v < 32 && !((um >>> v) & 1) ? new Float32Array(rendered) : b));
      this._stream.writeFloat32(flat, rendered);
    }
  }

  /** The next quantum of the sounding row clip, through emit(); its voices' peaks go out as meter levels. */
  processClip(output, outputs) {
    const n = Math.min(output[0].length, QUANTUM);
    const q = this.clip.pull(n);
    if (!q) return;
    const voices = q.voices.map((b) => b.subarray(0, q.n));
    this.emit(output, outputs, q.stereo, voices, q.pans || [], n, q.n);
    for (let v = 0; v < voices.length; v++) {
      let peak = this.clipPeaks[v] || 0;
      for (let i = 0; i < q.n; i++) { const a = Math.abs(voices[v][i]); if (a > peak) peak = a; }
      this.clipPeaks[v] = peak;
    }
    if ((++this.clipQuanta % VU_EVERY) === 0 || !this.clip.active) {
      this.port.postMessage({ type: 'vu', levels: this.maskedLevels(this.clipPeaks.slice()), audioTime: currentTime });
      this.clipPeaks = [];
    }
    // The clip is its own stretch of audio: its scope samples go out now and are not joined to what follows.
    if (!this.clip.active && this._stream) { this._stream.flush(); this._stream.discontinue(); }
  }

  /** Render `frames` song frames at offset `at` of outPtr / voicePtr; which instrument each voice plays when a slot asks. */
  renderPart(at, frames) {
    const got = this.module._nw_render(this.outPtr + at * 8, this.voicePtr + at * 4, frames, QUANTUM);
    if (got > 0 && this._outs && this._outs.needsInstruments) this.readInstruments(at, got);
    return got;
  }

  /** The player's instrument number on each voice at song frame `frame` (nw_snapshot, the last tick before it), -1 for none. */
  instrumentsAt(frame) {
    const m = this.module;
    const out = new Int32Array(this.voices).fill(-1);
    if (!m._nw_snapshot(frame, this.snapPtr)) return out;
    const w = new Int32Array(m.HEAPU8.buffer, this.snapPtr, SNAPSHOT_WORDS);
    for (let v = 0; v < Math.min(this.voices, w[7]); v++) out[v] = w[10 + v * 5 + 1];
    return out;
  }

  /**
   * Fill instBufs[voice][at .. at + got) for the frames just rendered. A tick can start inside them: where the first and
   * the last frame differ the change is searched by halves, so each frame gets the instrument of its own tick.
   */
  readInstruments(at, got) {
    const start = this.module._nw_position() - got;
    const fill = (from, to, first, last) => {
      if (to - from > 1 && first.some((id, v) => id !== last[v])) {
        const mid = (from + to) >> 1;
        fill(from, mid, first, this.instrumentsAt(start + mid - 1));
        fill(mid, to, this.instrumentsAt(start + mid), last);
        return;
      }
      for (let v = 0; v < this.voices; v++) this.instBufs[v].fill(first[v], at + from, at + to);
    };
    fill(0, got, this.instrumentsAt(start), this.instrumentsAt(start + got - 1));
  }

  /**
   * Renders up to n (<= QUANTUM) song frames into outPtr / voicePtr, with the Play Pattern loop's save and wrap (song
   * frames: a varispeed reads the song through this). Returns the frames rendered.
   */
  renderSong(n, mask) {
    const m = this.module;
    let rendered;
    const L = this.loop;
    const wraps = L && (L.ready || (this.next && this.next.saved === L.startFrame));
    const pos = wraps ? m._nw_position() : -1;
    const cross = L && !wraps ? m._nw_position() : -1;
    if (pos >= 0 && (pos < L.startFrame || pos >= L.endFrame)) {
      this.commitLoop(); // outside the range (Play Pattern while the song plays elsewhere): jump in now
      rendered = this.renderPart(0, n);
    } else if (cross >= 0 && cross <= L.startFrame && cross + n > L.startFrame) {
      // The playing song reaches the loop start inside this quantum: save its state there (the first pass's wrap).
      const a = cross < L.startFrame ? this.renderPart(0, L.startFrame - cross) : 0;
      if (cross + a === L.startFrame) this.saveSong();
      rendered = a + this.renderPart(a, n - a);
    } else if (pos >= 0 && pos + n > L.endFrame) {
      // The loop end falls inside this quantum: render up to it, hand over, render the rest from the loop start.
      const k = L.endFrame - pos;
      const a = this.renderPart(0, k);
      this.commitLoop();
      if (mask !== this.appliedMask) { m._nw_set_mute_mask(mask | 0); this.appliedMask = mask; }
      rendered = a + this.renderPart(a, n - a);
    } else {
      rendered = this.renderPart(0, n);
    }
    return rendered;
  }

  /** A jump (seek, stop, load): the frames the varispeed held belong to the old place. */
  dropHeld() {
    if (this.vs) { this.vs.held = 0; this.vs.frac = 0; }
  }

  /**
   * Varispeed (setRate): n output frames from n * rate song frames, linear interpolation. `vs.held` frames rendered
   * past the read point (at most 2) carry to the next quantum with the fractional position `vs.frac`.
   */
  renderVarispeed(n, mask) {
    const rate = this.rate;
    const V = this.voices;
    const vs = this.vs ||= {
      frac: 0, held: 0,
      src: new Float32Array(VS_SRC_MAX * 2), srcV: Array.from({ length: MAX_VOICES }, () => new Float32Array(VS_SRC_MAX)),
      out: new Float32Array(QUANTUM * 2), outV: Array.from({ length: MAX_VOICES }, () => new Float32Array(QUANTUM)),
      srcI: Array.from({ length: MAX_VOICES }, () => new Int32Array(VS_SRC_MAX).fill(-1)), outI: Array.from({ length: MAX_VOICES }, () => new Int32Array(QUANTUM)),
    };
    const end = vs.frac + n * rate;
    const need = Math.max(Math.floor(vs.frac + (n - 1) * rate) + 1, Math.floor(end)) + 1;
    let avail = vs.held;
    const instruments = this._outs && this._outs.needsInstruments;
    while (avail < need) {
      const got = this.renderSong(Math.min(QUANTUM, need - avail), mask);
      if (got <= 0) break;
      vs.src.set(this.outBuf.subarray(0, got * 2), avail * 2);
      for (let v = 0; v < V; v++) vs.srcV[v].set(this.voiceBufs[v].subarray(0, got), avail);
      if (instruments) for (let v = 0; v < V; v++) vs.srcI[v].set(this.instBufs[v].subarray(0, got), avail);
      avail += got;
    }
    let outN = 0;
    for (; outN < n; outN++) {
      const t = vs.frac + outN * rate;
      const j = Math.floor(t);
      if (j >= avail) break;
      const k = j + 1 < avail ? j + 1 : j;
      const f = t - j;
      vs.out[outN * 2] = vs.src[j * 2] + (vs.src[k * 2] - vs.src[j * 2]) * f;
      vs.out[outN * 2 + 1] = vs.src[j * 2 + 1] + (vs.src[k * 2 + 1] - vs.src[j * 2 + 1]) * f;
      for (let v = 0; v < V; v++) { const b = vs.srcV[v]; vs.outV[v][outN] = b[j] + (b[k] - b[j]) * f; }
      if (instruments) for (let v = 0; v < V; v++) vs.outI[v][outN] = vs.srcI[v][j];
    }
    const adv = Math.min(Math.floor(end), avail);
    vs.held = avail - adv;
    vs.frac = end - Math.floor(end);
    vs.src.copyWithin(0, adv * 2, avail * 2);
    for (let v = 0; v < V; v++) vs.srcV[v].copyWithin(0, adv, avail);
    if (instruments) for (let v = 0; v < V; v++) vs.srcI[v].copyWithin(0, adv, avail);
    return outN;
  }

  process(inputs, outputs) {
    if (!this.playing && this.clip && this.clip.active) {
      const out = outputs[0];
      if (out && out.length >= 2) this.processClip(out, outputs);
      if (this.module && this.loaded) this.stepNext();
      if (this.initialized) this.mixKey(out);
      return true;
    }
    if (!this.initialized || !this.module) return true;
    if (!this.loaded || !this.playing) { this.mixKey(outputs[0]); if (this.loaded) this.stepNext(); return true; }
    const output = outputs[0];
    if (!output || output.length < 2) return true;
    const m = this.module;
    const n = Math.min(output[0].length, QUANTUM);
    this.updateBufferViews();
    if (!this.outBuf) return true;
    const o = this._outs;
    // A voice in an isolation slot leaves the main mix like a muted one.
    const mask = (o && o.isolatedMask ? this.userMask & ~o.isolatedMask : this.userMask) >>> 0;
    if (mask !== this.appliedMask) { m._nw_set_mute_mask(mask | 0); this.appliedMask = mask; }
    // Varispeed until the rate is back at exactly 1; then the song renders straight to the output again (the frames
    // the resampler held, at most 2, are dropped).
    if (this.rate === 1) this.vs = null;
    const rendered = this.rate !== 1 ? this.renderVarispeed(n, mask) : this.renderSong(n, mask);
    const stereo = this.vs ? this.vs.out : this.outBuf;
    const voices = (this.vs ? this.vs.outV : this.voiceBufs).slice(0, this.voices).map((b) => b.subarray(0, rendered));
    m._nw_pans(this.panPtr, this.voices);
    const pans = new Float32Array(m.HEAPU8.buffer, this.panPtr, Math.max(1, this.voices));
    this.emit(output, outputs, stereo, voices, pans, n, rendered, this.vs ? this.vs.outI : this.instBufs);
    this.mixKey(output);
    if (rendered > 0) this.postPosition();
    if ((++this.quanta % VU_EVERY) === 0) this.postVu();
    if (!this.songEndSent && (m._nw_last_flags() & 2)) {
      this.songEndSent = true;
      this.port.postMessage({ type: 'songEnd' });
    }
    this.stepNext();
    return true;
  }
}

registerProcessor('nuade-processor', NuadeProcessor);
