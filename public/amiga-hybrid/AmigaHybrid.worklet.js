/**
 * AmigaHybrid.worklet.js - AudioWorklet processor for Amiga Hybrid songs (.hyb)
 *
 * amiga-hybrid-wasm/: the 68k core of the Amiga player on Musashi.
 * _hy_wasm_render() writes interleaved stereo float (LRLR...).
 *
 * loadModule with previewOnly holds the song still: only noteOn makes sound (the keyboard's node).
 */

const REFUSED = { '-2': 'the song is too large', '-3': 'the 68k player did not answer' };

class AmigaHybridProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.module = null;
    this.outPtr = 0;
    this.outBuf = null;
    this.bufferSize = 128;
    this.playing = false;
    this.preview = false;
    this.held = false;    // a preview key is down
    this.key = null;      // the last one
    this.quiet = 0;       // silent frames since the last sound of a preview
    this.lastOrder = -1;
    this.lastRow = -1;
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

  open(data) {
    const m = this.module;
    this.withFile(data, (ptr, length) => {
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
          this.open(data.moduleData);
          this.preview = !!data.previewOnly;
          if (this.preview) m._hy_wasm_set_pos(-1, 0);
          else this.playing = true;
          this.port.postMessage({ type: 'moduleLoaded' });
          break;
        case 'swapModule': // a stopped song takes no swap: the next play loads the edited song; the keyboard's node keeps its song
          if (!this.playing && !this.preview) break;
          // The same layout is written over the playing song, which plays on; another one is loaded and taken to the position.
          if (this.withFile(data.moduleData, (ptr, length) => m._hy_wasm_replace(ptr, length)) !== 0) {
            const order = m._hy_wasm_order(), row = m._hy_wasm_row();
            this.open(data.moduleData);
            if (this.preview) {
              m._hy_wasm_set_pos(-1, 0);
              if (this.held) m._hy_wasm_note_on(0, this.key.instrument, this.key.note, this.key.velocity);
            } else m._hy_wasm_set_pos(order, row);
          }
          this.port.postMessage({ type: 'moduleSwapped' });
          break;
        case 'setMuteMask': // bit N set = track N+1 audible; the wasm keeps it across loads
          m._hy_wasm_set_mute_mask(data.mask >>> 0);
          break;
        case 'noteOn':
          m._hy_wasm_note_on(0, data.instrument, data.note, data.velocity);
          this.key = data;
          this.held = this.playing = true;
          this.quiet = 0;
          break;
        case 'noteOff':
          this.held = false;
          m._hy_wasm_note_off(0);
          break;
        case 'stop':
          this.playing = false;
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
    if (!this.outPtr) throw new Error('malloc failed for the output buffer');
    this.port.postMessage({ type: 'ready' });
  }

  process(inputs, outputs) {
    const [left, right] = outputs[0] || [];
    if (!this.module || !this.playing || !left || !right) return true;
    const n = Math.min(left.length, this.bufferSize);
    const rendered = this.module._hy_wasm_render(this.outPtr, n);
    const heap = this.module.HEAPF32;
    if (!this.outBuf || this.outBuf.buffer !== heap.buffer) this.outBuf = new Float32Array(heap.buffer, this.outPtr, this.bufferSize * 2);
    let peak = 0;
    for (let i = 0; i < rendered; i++) {
      left[i] = this.outBuf[i * 2];
      right[i] = this.outBuf[i * 2 + 1];
      peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
    }
    if (rendered < n) { // the 68k player stopped answering
      this.playing = false;
      this.port.postMessage({ type: 'error', message: 'Amiga Hybrid: the 68k player stopped' });
      return true;
    }
    if (this.preview) {
      // An echo may be silent for a moment; after a second without sound the preview costs nothing.
      this.quiet = this.held || peak > 0.001 ? 0 : this.quiet + n;
      if (this.quiet > sampleRate) this.playing = false;
      return true;
    }
    const songPos = this.module._hy_wasm_order(), row = this.module._hy_wasm_row();
    if (songPos !== this.lastOrder || row !== this.lastRow) {
      this.lastOrder = songPos; this.lastRow = row;
      this.port.postMessage({ type: 'position', songPos, row });
    }
    return true;
  }
}

registerProcessor('amigahybrid-processor', AmigaHybridProcessor);
