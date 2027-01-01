/**
 * keyVoices.js - the keyboard voices of a whole-song replayer whose preview is a copy of the module cut down to
 * one note (`<prefix>_preview_note`). Each keyed instrument plays on a copy of its own, so a key of one instrument
 * leaves the held key of another alone. A copy keeps the module it was made from: with no song loaded, every
 * instrument is a one-instrument module of its own (configKeyboardCopy.ts).
 */
const KEY_VOICES = 4;   // as Paula; a fifth held instrument takes the oldest

export class KeyVoices {
  /** `prefix`: the replayer's C function prefix. `release`: its key-up; `tail`: the note sounds on after it. */
  constructor(module, prefix, rate, { release = 'preview_stop', tail = false } = {}) {
    this.fn = (name) => module[`_${prefix}_${name}`];
    this.module = module;
    this.rate = rate;
    this.release = release;
    this.tail = tail;
    this.voices = [];     // oldest key first: { key, handle, bytes, held }
    this.bytes = null;    // the module the next key plays
    this.song = undefined;     // of a one-instrument module: the song it was made in (load)
    this.pitches = new Map();  // key -> what its last copy left to glide from, where the replayer gives one (glide)
    this.params = new Map();   // edits of that module, for the copies still to be made
  }

  /**
   * `song`: given for a module made from one instrument, the song that instrument is in. While it stays the same, the module
   * is a later state of the same instruments, and a key glides from where the copy before it ended.
   */
  load(buffer, song) {
    if (!buffer || buffer === this.bytes) return;
    this.bytes = buffer;
    if (song === undefined || song !== this.song) this.pitches.clear();
    this.song = song;
    this.params.clear();
    this.drop((v) => !v.held);
  }

  /** 'get' / 'set' of what the next key glides from, in the replayer's own unit: a period or a note, 0 for none. */
  glide(access) {
    return this.fn(`preview_${access}_period`) ?? this.fn(`preview_${access}_note`);
  }

  drop(which) {
    this.voices = this.voices.filter((v) => {
      if (!which(v)) return true;
      if (v.song !== undefined && v.song === this.song) {
        const pitch = this.glide('get')?.(v.handle);
        if (pitch !== undefined) this.pitches.set(v.key, pitch);
      }
      this.fn('destroy')(v.handle);
      return false;
    });
  }

  /** `key`: whose voice it is (the instrument's id in the song); `instrument`: its number in the module. */
  noteOn(key, instrument, note) {
    if (!this.bytes) return;
    let v = this.voices.find((o) => o.key === key);
    if (!v && this.voices.length >= KEY_VOICES) v = this.voices.find((o) => !o.held) ?? this.voices[0];
    if (v && v.bytes !== this.bytes) { this.drop((o) => o === v); v = undefined; }
    if (v) {
      this.voices.splice(this.voices.indexOf(v), 1);
      // A copy taken from another instrument's key: that key is not the one before this.
      if (v.key !== key) this.glide('set')?.(v.handle, 0);
    } else {
      v = this.copy();
      if (v && this.pitches.has(key)) this.glide('set')(v.handle, this.pitches.get(key));
    }
    if (!v) return;
    v.key = key;
    v.held = true;
    this.voices.push(v);
    this.fn('preview_note')(v.handle, instrument, note);
  }

  /** Without `key`: every key. */
  noteOff(key) {
    for (const v of this.voices) {
      if (!v.held || (key !== undefined && v.key !== key)) continue;
      v.held = false;
      this.fn(this.release)(v.handle);
    }
  }

  copy() {
    const m = this.module, bytes = new Uint8Array(this.bytes);
    const ptr = m._malloc(bytes.length);
    if (!ptr) return null;
    m.HEAPU8.set(bytes, ptr);
    const handle = this.fn('create')(ptr, bytes.length, this.rate);
    m._free(ptr);
    if (!handle) return null;
    this.fn('preview_stop')(handle);
    for (const { instrument, param, value } of this.params.values()) this.setOn(handle, instrument, param, value);
    return { key: undefined, handle, bytes: this.bytes, song: this.song, held: false };
  }

  /** With `key`: that key's own copy only, whatever module it was made from. */
  setParam(instrument, param, value, key) {
    if (key === undefined) this.params.set(`${instrument}:${param}`, { instrument, param, value });
    for (const v of this.voices) if (key === undefined ? v.bytes === this.bytes : v.key === key) this.setOn(v.handle, instrument, param, value);
  }

  setOn(handle, instrument, param, value) {
    const m = this.module, length = m.lengthBytesUTF8(param) + 1, ptr = m._malloc(length);
    if (!ptr) return;
    m.stringToUTF8(param, ptr, length);
    this.fn('set_instrument_param')(handle, instrument, ptr, value);
    m._free(ptr);
  }

  /** Adds every voice (the copy's channel 0) to both sides: the song pans its channels hard. `ptr`: a mono buffer. */
  add(ptr, outputL, outputR, numSamples) {
    if (!ptr) return;
    const m = this.module;
    for (const v of this.voices) {
      if (!v.held && !this.tail) continue;
      this.fn('render_multi')(v.handle, ptr, 0, 0, 0, numSamples);
      const heap = m.HEAPF32 || new Float32Array(m.wasmMemory.buffer), base = ptr >> 2;
      for (let i = 0; i < numSamples; i++) {
        const s = heap[base + i];
        outputL[i] += s;
        outputR[i] += s;
      }
    }
  }
}
