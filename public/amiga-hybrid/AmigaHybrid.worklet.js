/**
 * AmigaHybrid.worklet.js - AudioWorklet processor for Amiga Hybrid songs (.hyb)
 *
 * amiga-hybrid-wasm/: the 68k core of the Amiga player on Musashi.
 * _hy_wasm_render() writes interleaved stereo float (LRLR...).
 *
 * Per track audio goes to the scopes and VU meters through worklets/channel-stream.js.
 *
 * loadModule with previewOnly holds the song still: only noteOn makes sound (the keyboard's node).
 */

const REFUSED = { '-2': 'the song is too large', '-3': 'the 68k player did not answer' };

const SCOPES = 32;      // SCOPES of amiga_hybrid_wasm.c
const LOAD_COUNTS = 58; // ints of _hy_wasm_load_counts

class AmigaHybridProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.outPtr = 0;
    this.outBuf = null;
    this.bufferSize = 128;
    this.playing = false;
    this.preview = false;
    this.keys = [];       // the preview key each track holds, null when it holds none
    this.keyCount = 0;
    this.quiet = 0;       // silent frames since the last sound of a preview
    this.span = null;     // lowest and highest sample of each side since then
    this.lastOrder = -1;
    this.lastRow = -1;
    this.stream = null;   // the scopes of the tracks
    this.views = [];      // one Int16Array per track in the wasm heap
    this.sinceLoad = 0;   // frames since the last 'load' message
    this.sumAt = -1;      // the block of the output checksum last sent, and whether it could be compared
    this.sumOther = -1;
    this.mask = 0xFFFFFFFF; // the mute mask: memory copied in brings its own
    this.port.onmessage = (event) => { this.handleMessage(event.data); };
  }

  /** Copies a file into the wasm heap while `use` runs. */
  withFile(data, use) {
    const bytes = new Uint8Array(data);
    const ptr = this.module._malloc(bytes.length);
    if (!ptr) throw new Error('malloc failed for the song');
    try {
      this.module.HEAPU8.set(bytes, ptr);
      return use(ptr, bytes.length);
    } finally {
      this.module._free(ptr);
    }
  }

  /** Takes the memory of a player that opened the song elsewhere (hybridBuild.ts). False: open it here. */
  adopt(build) {
    const PAGE = 65536, m = this.module;
    if (!build || build.sampleRate !== Math.round(sampleRate) || build.pages.length !== build.numbers.length * PAGE) return false;
    // The heap only grows through malloc; what is taken here is overwritten below.
    while (m.HEAPU8.length < build.heapBytes) if (!m._malloc(build.heapBytes - m.HEAPU8.length)) return false;
    m.HEAPU8.fill(0);
    build.numbers.forEach((n, i) => m.HEAPU8.set(build.pages.subarray(i * PAGE, (i + 1) * PAGE), n * PAGE));
    this.outPtr = build.outPtr;
    this.countPtr = build.countPtr;
    this.outBuf = null;
    m._hy_wasm_set_mute_mask(this.mask);
    return true;
  }

  open(data, build) {
    const m = this.module;
    if (!this.adopt(build)) this.withFile(data, (ptr, length) => {
      const result = m._hy_wasm_load(ptr, length, Math.round(sampleRate));
      if (result === 0) return;
      let why = REFUSED[String(result)];
      if (!why) {
        why = '';
        for (let at = m._hy_wasm_check(ptr, length); at && m.HEAPU8[at]; at++) why += String.fromCharCode(m.HEAPU8[at]);
      }
      throw new Error('Amiga Hybrid: ' + why);
    });
    this.lastOrder = this.lastRow = -1;
  }

  /** A song opened: its tracks for the scopes. A preview has none. */
  showTracks() {
    this.stream?.discontinue();
    this.views = [];
    this.sinceLoad = 0;
    this.sumAt = this.sumOther = -1;
    if (!this.preview) this.port.postMessage({ type: 'tracks', tracks: Math.min(SCOPES, this.module._hy_wasm_tracks()) });
  }

  /** The track of a key: the one its instrument holds, else a free one, else the one with the oldest key. */
  keyTrack(instrument) {
    let free = -1, oldest = 0;
    for (let t = 0; t < this.module._hy_wasm_tracks(); t++) {
      const key = this.keys[t];
      if (key?.instrument === instrument) return t;
      if (!key) { if (free < 0) free = t; }
      else if (key.age < (this.keys[oldest]?.age ?? Infinity)) oldest = t;
    }
    return free >= 0 ? free : oldest;
  }

  /** The song stands still: the cost meter has nothing to show. */
  endLoad() {
    if (!this.preview) this.port.postMessage({ type: 'load', counts: null });
  }

  /** Scopes and cost meter of the frames just made. */
  report(n) {
    const m = this.module, heap = m.HEAPU8.buffer;
    if (globalThis.DevilboxChannelStream) {
      this.stream ||= new globalThis.DevilboxChannelStream(this.port, sampleRate);
      if (!this.views.length || this.views[0].buffer !== heap) {
        this.views = Array.from({ length: Math.min(SCOPES, m._hy_wasm_tracks()) },
          (_, track) => new Int16Array(heap, m._hy_wasm_scope(track), this.bufferSize));
      }
      this.stream.writeInt16(this.views, n);
    }
    this.sinceLoad += n;
    if (this.sinceLoad < sampleRate / 2) return;
    this.sinceLoad = 0;
    m._hy_wasm_load_counts(this.countPtr);
    this.port.postMessage({ type: 'load', counts: Array.from(new Int32Array(heap, this.countPtr, LOAD_COUNTS)) });
    // The output checksum the wasm holds at every 256th block: sent when it changes, about every five seconds.
    const at = m._hy_wasm_sum(0) >>> 0, other = m._hy_wasm_sum(2);
    if (at === this.sumAt && other === this.sumOther) return;
    this.sumAt = at;
    this.sumOther = other;
    this.port.postMessage({ type: 'sum', block: at, sum: m._hy_wasm_sum(1) >>> 0, comparable: !other });
  }

  async handleMessage(data) {
    try {
      if (data.type === 'init') { await this.initModule(data.wasmBinary, data.jsCode); return; }
      if (data.type === 'dispose') { this.playing = false; this.module = null; this.outBuf = null; return; }
      if (!this.module) {
        // Answer every load: the engine waits for moduleLoaded or error before it reports loaded.
        if (data.type === 'loadModule') throw new Error('Amiga Hybrid player not initialised');
        return;
      }
      const m = this.module;
      switch (data.type) {
        case 'loadModule':
          this.playing = false;
          this.keys = [];
          this.open(data.moduleData, data.build);
          this.preview = !!data.previewOnly;
          if (this.preview) m._hy_wasm_set_pos(-1, 0);
          else this.playing = !data.held; // held: the player seeks first, then sends play
          this.showTracks();
          this.port.postMessage({ type: 'moduleLoaded' });
          break;
        case 'play': // a held song starts
          this.playing = true;
          break;
        case 'swapModule': // a stopped song takes no swap: the next play loads the edited song; the keyboard's node keeps its song
          if (!this.playing && !this.preview) break;
          // The same layout is written over the playing song, which plays on; another one is loaded and taken to the position.
          // `askBuild`: the engine has that one opened elsewhere and sends it again, and the old song plays on meanwhile.
          if (data.build || this.withFile(data.moduleData, (ptr, length) => m._hy_wasm_replace(ptr, length)) !== 0) {
            if (data.askBuild) { this.port.postMessage({ type: 'needsBuild', swap: data.askBuild }); break; }
            const order = m._hy_wasm_order(), row = m._hy_wasm_row();
            this.open(data.moduleData, data.build);
            if (this.preview) {
              m._hy_wasm_set_pos(-1, 0);
              this.keys.length = Math.min(this.keys.length, m._hy_wasm_tracks());
              this.keys.forEach((key, track) => { if (key) m._hy_wasm_note_on(track, key.instrument, key.note, key.velocity); });
            } else m._hy_wasm_set_pos(order, row);
            this.showTracks();
          }
          this.port.postMessage({ type: 'moduleSwapped' });
          break;
        case 'seekToRow': // play from the cursor
          m._hy_wasm_seek(data.songPos | 0, data.row | 0);
          this.lastOrder = this.lastRow = -1;
          this.stream?.discontinue();
          break;
        case 'setMuteMask': // bit N set = track N+1 audible; the wasm keeps it across loads
          this.mask = data.mask >>> 0;
          m._hy_wasm_set_mute_mask(this.mask);
          break;
        case 'noteOn': { // each keyed instrument on a track of its own
          const track = this.keyTrack(data.instrument);
          m._hy_wasm_note_on(track, data.instrument, data.note, data.velocity);
          this.keys[track] = { instrument: data.instrument, note: data.note, velocity: data.velocity, age: ++this.keyCount };
          this.playing = true;
          this.quiet = 0;
          this.span = null;
          break;
        }
        case 'noteOff': // without an instrument: every key
          this.keys.forEach((key, track) => {
            if (!key || (data.instrument !== undefined && key.instrument !== data.instrument)) return;
            m._hy_wasm_note_off(track);
            this.keys[track] = null;
          });
          break;
        case 'stop':
          this.playing = false;
          this.stream?.discontinue();
          this.endLoad();
          this.port.postMessage({ type: 'stopped' });
          break;
      }
    } catch (error) {
      this.playing = false;
      this.port.postMessage({ type: 'error', message: error.message });
    }
  }

  async initModule(wasmBinary, jsCode) {
    if (!globalThis.AmigaHybridFactory) {
      // What the emscripten glue asks of a browser page.
      if (typeof globalThis.document === 'undefined') globalThis.document = { currentScript: null };
      if (typeof globalThis.window === 'undefined') globalThis.window = { location: { href: '', pathname: '' } };
      if (typeof globalThis.URL === 'undefined') globalThis.URL = class { constructor(path) { this.href = path; } };
      globalThis.AmigaHybridFactory = new Function(jsCode + '\nreturn createAmigaHybrid;')();
    }
    this.module = await globalThis.AmigaHybridFactory({ wasmBinary });
    this.outPtr = this.module._malloc(this.bufferSize * 2 * 4);
    this.countPtr = this.module._malloc(LOAD_COUNTS * 4);
    if (!this.outPtr || !this.countPtr) throw new Error('malloc failed for the output buffer');
    this.port.postMessage({ type: 'ready' });
  }

  process(inputs, outputs) {
    const [left, right] = outputs[0] || [];
    if (!this.module || !this.playing || !left || !right) return true;
    const n = Math.min(left.length, this.bufferSize);
    const rendered = this.module._hy_wasm_render(this.outPtr, n);
    const heap = this.module.HEAPF32;
    if (!this.outBuf || this.outBuf.buffer !== heap.buffer) this.outBuf = new Float32Array(heap.buffer, this.outPtr, this.bufferSize * 2);
    for (let i = 0; i < rendered; i++) {
      left[i] = this.outBuf[i * 2];
      right[i] = this.outBuf[i * 2 + 1];
    }
    if (rendered < n) { // the 68k player stopped answering
      this.playing = false;
      this.endLoad();
      this.port.postMessage({ type: 'error', message: 'Amiga Hybrid: the 68k player stopped' });
      return true;
    }
    if (this.preview) {
      // An echo may be silent for a moment; after a second without sound the preview costs nothing.
      // Released voices leave a constant level beside zero (awake.hyb: -0.0011 for good), which is no sound and kept the
      // node rendering for ever: silence is a level that does not move, not a level of zero.
      const span = this.span ||= [Infinity, -Infinity, Infinity, -Infinity];
      for (let i = 0; i < rendered; i++) {
        if (left[i] < span[0]) span[0] = left[i];
        if (left[i] > span[1]) span[1] = left[i];
        if (right[i] < span[2]) span[2] = right[i];
        if (right[i] > span[3]) span[3] = right[i];
      }
      if (this.keys.some(Boolean) || span[1] - span[0] > 0.002 || span[3] - span[2] > 0.002) { this.quiet = 0; this.span = null; }
      else this.quiet += n;
      if (this.quiet > sampleRate) { this.playing = false; this.span = null; }
      return true;
    }
    this.report(n);
    const songPos = this.module._hy_wasm_order(), row = this.module._hy_wasm_row();
    if (songPos !== this.lastOrder || row !== this.lastRow) {
      this.lastOrder = songPos; this.lastRow = row;
      this.port.postMessage({ type: 'position', songPos, row });
    }
    return true;
  }
}

registerProcessor('amigahybrid-processor', AmigaHybridProcessor);
