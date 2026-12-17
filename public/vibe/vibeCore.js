/**
 * vibeCore.js - one instance of a VIBE SDK firmware (SDK 31, host protocol 7), as plain JavaScript so the same code
 * runs in the AudioWorklet (VibeHost.worklet.js), the firmware build's smoke test (tools/vibe-build-firmwares.ts) and
 * the unit test. ABI: vibe-wasm/sdk/sdk/src/vibe_sdk.c (VIBE_EXPORT lines). The firmware exports its own shared memory.
 * Store: ops 0-5 (read, write, size, delete, list, read at) on an in-memory file map the instrument saves.
 * Media (vibe.h "media (SDK 13)"): ops 6-9 and 15 serve one read-only source, MEDIA_SOURCE, holding the files the user
 * loaded (addMedia); writing (10-12), drops (13) and the device, scale and key ops (14, 16-18) answer -1 (older host).
 * vibe_host_request: VIBE_REQ_AUDIO_INPUT switches IN 1 / IN 2 on (feedInput fills them); every request goes to onRequest.
 * Transport: transport() (the tracker) and MIDI clock / START / CONTINUE / STOP send VIBE_EV_TRANSPORT and fill vibe_wasm_transport.
 * Design: thoughts/shared/research/vibe-host-request-design-2026-12-17.md.
 */

export const VIBE_EV = {
  PAD: 1, KEY: 2, BUTTON: 3, ENCODER: 4, MIDI: 5, PEDAL: 6, CLOCK: 7, TRANSPORT: 8, NOTE: 9, PARAM: 10,
  TOUCH: 16, FADER: 17, SAVE: 18,
};
export const VIBE_SCREEN_W = 480;
export const VIBE_SCREEN_H = 320;
export const VIBE_MAX_BLOCK = 256;
export const VIBE_BUTTON_COUNT = 25;
/** vibe.h enum vibe_button: VIBE_BTN_PLAY */
export const VIBE_BTN_PLAY = 23;
/** vibe.h VB_X1 (SDK 19): a device's extra buttons VB_X1 .. VB_X1 + 15; the faceplate's knob pushes 1-4, A, B = X1-X6 */
export const VIBE_BTN_X1 = 64;
/** armPlay waits this long after the transport start: drumtonic drops a Play press 128 frames after it 1 time in 10, never
 *  one 256 frames or more after it (measured over 1200 start times at 44.1 and 48 kHz) */
export const VIBE_ARM_PLAY_FRAMES = 1024;
export const VIBE_ENCODER_COUNT = 7;
export const VIBE_PAD_COUNT = 16;
export const VIBE_KEY_COUNT = 25;
/** the rate every firmware runs at here; the core resamples to the context rate (plan section 7: 44.1 kHz) */
export const VIBE_RATE = 48000;
/** MIDI note to keybed key: key 0 = note 48 (C3), 25 keys; notes outside fold in by octaves */
export function keyOf(note) { let k = note - 48; while (k < 0) k += 12; while (k >= VIBE_KEY_COUNT) k -= 12; return k; }
/** vibe.h vibe_request() ids */
export const VIBE_REQ = { FIRMWARE_MENU: 1, AUDIO_INPUT: 2, RESTART: 3, SPOTIFY: 4, STREAM_OFF: 5 };
/** VIBE_EV_MEDIA (12) and its id VIBE_MEDIA_EV_SOURCES (0) */
export const VIBE_EV_MEDIA = 12;
/** the key of the one media source this host offers: the files the user loaded */
export const MEDIA_SOURCE = 'files';
/** input FIFO (context-rate frames) and how far reads trail the writes, so the read-ahead of render() never underruns */
const IN_RING = 16384, IN_LAG = 384;

// No TextDecoder/TextEncoder in AudioWorkletGlobalScope (Chrome): decode and encode UTF-8 by hand,
// same as FurnaceDispatch.worklet.js. A top-level `new TextDecoder()` kept the worklet from registering.
const utf8 = {
  decode(bytes) {
    let raw = '';
    for (let i = 0; i < bytes.length; i++) raw += String.fromCharCode(bytes[i]);
    try { return decodeURIComponent(escape(raw)); } catch { return raw; } // not valid UTF-8: keep Latin-1
  },
};
function utf8Encode(text) {
  const raw = unescape(encodeURIComponent(text));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export class VibeCore {
  /**
   * @param {WebAssembly.Module | BufferSource} wasm
   * @param {{ files?: Map<string, Uint8Array>, log?: (s: string) => void, outRate?: number,
   *   onRequest?: (what: number | 'media' | 'media-add') => void, noteInput?: 'midi' | 'keys', armPlay?: boolean }} [opts]
   */
  static async create(wasm, opts = {}) {
    const core = new VibeCore(opts);
    const imports = { env: {
      vibe_host_log: (p, n) => core.log(core.str(p, n)),
      vibe_host_request: (what) => core.request(what),
      vibe_host_store: (op, np, nl, dp, len) => core.store(op, np, nl, dp, len),
    } };
    const inst = wasm instanceof WebAssembly.Module
      ? await WebAssembly.instantiate(wasm, imports)
      : (await WebAssembly.instantiate(wasm, imports)).instance;
    core.x = inst.exports;
    core.x.vibe_wasm_init(VIBE_RATE);
    core.ioPtr = core.x.vibe_wasm_io();
    return core;
  }

  constructor({ files, log, outRate, onRequest, noteInput, armPlay } = {}) {
    this.onRequest = onRequest ?? (() => {});
    // 'keys': a keybed-only firmware (no MIDI note handling); notes go in as VIBE_EV_KEY (src/engine/vibe/vibeFirmwareFlags.json)
    this.noteInput = noteInput ?? 'midi';
    /** @type {Map<string, Uint8Array>} media files by name, under MEDIA_SOURCE */
    this.media = new Map();
    this.mediaAsked = false;
    // IN 1 / IN 2: off until the firmware sends VIBE_REQ_AUDIO_INPUT; a ring of context-rate frames, read at 48 kHz
    this.inputOn = false;
    this.inL = new Float32Array(IN_RING);
    this.inR = new Float32Array(IN_RING);
    this.inW = 0;
    this.inPos = 0;
    /** @type {Map<string, Uint8Array>} */
    this.files = files ?? new Map();
    this.log = log ?? (() => {});
    this.outRate = outRate ?? VIBE_RATE;
    // resampler: firmware frames waiting to be read, and the read position between frame `pos` and `pos + 1`
    this.bufL = new Float32Array(VIBE_MAX_BLOCK + 2);
    this.bufR = new Float32Array(VIBE_MAX_BLOCK + 2);
    this.have = 0;
    this.pos = 0;
    // host transport (VIBE_EV_TRANSPORT, vibe_wasm_transport): the tracker's play / BPM or a MIDI clock, last writer wins
    this.tr = { playing: false, bpm: 0, beat: 0, clockAt: -1, clockBpm: 0, ticks: 0, startedAt: 0 };
    this.frames = 0;
    // armPlay (vibeFirmwareFlags.json, drumtonic): sounds only with its Play button on AND the transport playing; Play is
    // pressed once, VIBE_ARM_PLAY_FRAMES after the first transport start (sooner = no sound, measured); later starts need
    // no press. A Play the user presses first turns it on already, so armPlay is dropped (a second press turns it off)
    this.armPlay = !!armPlay;
  }

  get u8() { return new Uint8Array(this.x.memory.buffer); }
  get dv() { return new DataView(this.x.memory.buffer); }
    str(p, n) { return p ? utf8.decode(this.u8.slice(p, p + n)) : ''; }
  cstr(p) { if (!p) return ''; const m = this.u8; let e = p; while (m[e]) e++; return utf8.decode(m.slice(p, e)); }

  store(op, np, nl, dp, len) {
    const name = this.str(np, nl), f = this.files.get(name), m = this.u8;
    switch (op) {
      case 0: { if (!f) return -1; const n = Math.min(len, f.length); m.set(f.subarray(0, n), dp); return n; }
      case 1: this.files.set(name, m.slice(dp, dp + len)); return 0;
      case 2: return f ? f.length : -1;
      case 3: return this.files.delete(name) ? 0 : -1;
      case 4: {
        let n = 0; const out = [];
        for (const k of [...this.files.keys()].sort()) { const b = utf8Encode(k + '\n'); if (n + b.length > len) break; out.push(b); n += b.length; }
        let at = dp; for (const b of out) { m.set(b, at); at += b.length; }
        return n;
      }
      case 5: {
        if (!f) return -1;
        const off = this.dv.getUint32(dp, true), n = Math.max(0, Math.min(len, f.length - off));
        if (n) m.set(f.subarray(off, off + n), dp);
        return n;
      }
      default: return this.mediaOp(op, name, dp, len);
    }
  }

  /** vibe_host_request(what): the firmware asks the host for something (vibe.h VIBE_REQ_*) */
  request(what) {
    if (what === VIBE_REQ.AUDIO_INPUT) this.inputOn = true;
    this.onRequest(what);
  }

  /** a file the user loaded, as "<MEDIA_SOURCE>/<name>"; tells the firmware its source changed */
  addMedia(name, bytes) {
    this.media.set(name.replace(/[\\/\x00-\x1f\x7f]/g, '_').slice(0, 255) || 'file', bytes);
    if (this.mediaAsked) this.event(VIBE_EV_MEDIA, 0, 1, 1);
  }

  /** media ops 6-15 (vibe_sdk.c "media (SDK 13)"); name is the path the SDK checked */
  mediaOp(op, path, dp, len) {
    const m = this.u8, dv = this.dv;
    const put = (text) => { const b = utf8Encode(text); if (b.length > len) return -1; m.set(b, dp); return b.length; };
    const file = path.startsWith(MEDIA_SOURCE + '/') ? this.media.get(path.slice(MEDIA_SOURCE.length + 1)) : undefined;
    switch (op) {
      case 6: // sources: "<key>\t<flags>\t<label>\n"
        if (!this.mediaAsked) { this.mediaAsked = true; this.onRequest('media'); }
        return Math.max(0, put(`${MEDIA_SOURCE}\t\tLoaded files\n`));
      case 7: { // list: skip in the data's first 4 bytes; whole lines "f\t<bytes>\t<name>\n"
        if (path !== MEDIA_SOURCE) return -1;
        const skip = dv.getUint32(dp, true);
        let n = 0;
        for (const [k, v] of [...this.media].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).slice(skip)) {
          const b = utf8Encode(`f\t${v.length}\t${k}\n`);
          if (n + b.length > len) break;
          m.set(b, dp + n); n += b.length;
        }
        return n;
      }
      case 8: // stat: u64 bytes, i64 mtime; 1 file, 2 folder
        if (path === MEDIA_SOURCE) return 2;
        if (!file) return -1;
        if (len >= 16) { dv.setBigUint64(dp, BigInt(file.length), true); dv.setBigInt64(dp + 8, 0n, true); }
        return 1;
      case 9: { // read: the offset in the data's first 8 bytes
        if (!file) return -1;
        const off = Number(dv.getBigUint64(dp, true)), n = Math.max(0, Math.min(len, file.length - off));
        if (n) m.set(file.subarray(off, off + n), dp);
        return n;
      }
      case 15: // add a source: ask 0 = may it be offered (yes), 1 = let the user pick files now
        if (len) this.onRequest('media-add');
        return 1;
      default: return -1;
    }
  }

  /** context-rate input frames for IN 1 / IN 2 (b = a for mono) */
  feedInput(a, b, n) {
    for (let i = 0; i < n; i++) { const w = (this.inW + i) & (IN_RING - 1); this.inL[w] = a[i]; this.inR[w] = (b ?? a)[i]; }
    this.inW += n;
  }

  /** `frames` firmware frames of input at 48 kHz into io.in / io.in2, read IN_LAG frames behind the writes */
  fillInput(frames) {
    const io = new Float32Array(this.x.memory.buffer, this.ioPtr, VIBE_MAX_BLOCK * 4);
    const step = this.outRate / VIBE_RATE;
    if (this.inPos > this.inW - 2 || this.inPos < this.inW - IN_RING / 2) this.inPos = Math.max(0, this.inW - IN_LAG);
    for (let i = 0; i < frames; i++) {
      const p = this.inPos, k = Math.floor(p), t = p - k;
      const a = k & (IN_RING - 1), b = (k + 1) & (IN_RING - 1);
      const ok = k + 1 < this.inW;
      io[i] = ok ? this.inL[a] + (this.inL[b] - this.inL[a]) * t : 0;
      io[VIBE_MAX_BLOCK * 3 + i] = ok ? this.inR[a] + (this.inR[b] - this.inR[a]) * t : 0;
      this.inPos += step;
    }
  }

  event(type, id, down, value = 0, midi = 0) {
    if (type === VIBE_EV.BUTTON && id === VIBE_BTN_PLAY) this.armPlay = false;
    // vibe.h vibe_extras_own (SDK 19): a firmware that does not own the extra buttons VB_X1.. gets X1-X4 as pads 1-4
    // (down / up, as hit) and nothing for the rest, so a knob push does something in every firmware
    if (type === VIBE_EV.BUTTON && id >= VIBE_BTN_X1 && id < VIBE_BTN_X1 + 16 && !this.ownsExtras()) {
      if (id >= VIBE_BTN_X1 + 4) return;
      type = VIBE_EV.PAD; id -= VIBE_BTN_X1; value = down ? 1 : 0;
    }
    this.x.vibe_wasm_event(type, id, down ? 1 : 0, value, midi);
  }
  /** vibe_wasm_extras (SDK 19): 1 = the firmware called vibe_extras_own(1); older firmwares lack the export */
  ownsExtras() { return typeof this.x.vibe_wasm_extras === 'function' && this.x.vibe_wasm_extras() === 1; }
  /** a MIDI message of up to three bytes */
  midi(b0, b1 = 0, b2 = 0) { if (b0 >= 0xF8) { this.realtime(b0); return; } this.event(VIBE_EV.MIDI, 0, 1, 0, (b0 & 255) | (b1 & 255) << 8 | (b2 & 255) << 16); }
  noteOn(note, velocity) {
    const v = Math.max(1, Math.min(127, Math.round(velocity)));
    if (this.noteInput === 'keys') this.event(VIBE_EV.KEY, keyOf(note), 1, v / 127);
    else this.midi(0x90, note, v);
  }
  noteOff(note) { if (this.noteInput === 'keys') this.event(VIBE_EV.KEY, keyOf(note), 0); else this.midi(0x80, note, 0); }
  allNotesOff() {
    if (this.noteInput === 'keys') for (let k = 0; k < VIBE_KEY_COUNT; k++) this.event(VIBE_EV.KEY, k, 0);
    else this.midi(0xB0, 123, 0);
  }
  /** VIBE_EV_TRANSPORT when they change, tempo before play (vibe.h); bpm 0 = the firmware's own tempo again */
  transport(playing, bpm, fromTop = false) {
    const t = this.tr;
    if (fromTop) t.beat = 0;
    if (bpm !== t.bpm) { t.bpm = bpm; this.event(VIBE_EV.TRANSPORT, 1, 1, bpm); }
    if (playing !== t.playing) { t.playing = playing; t.startedAt = this.frames; this.event(VIBE_EV.TRANSPORT, 0, playing ? 1 : 0); }
  }
  /** MIDI clock (F8, 24 a quarter: tempo once a quarter), START (FA, from the top), CONTINUE (FB), STOP (FC), as the hub page */
  realtime(b) {
    const t = this.tr;
    if (b === 0xF8) {
      const d = t.clockAt >= 0 ? this.frames - t.clockAt : 0;
      if (d > 0) { const bpm = VIBE_RATE * 60 / (24 * d); t.clockBpm = t.clockBpm ? t.clockBpm * 0.9 + bpm * 0.1 : bpm; }
      t.clockAt = this.frames;
      if (++t.ticks % 24 === 0 && t.clockBpm) this.transport(t.playing, Math.round(t.clockBpm * 10) / 10);
    } else if (b === 0xFA || b === 0xFB) this.transport(true, t.bpm, b === 0xFA);
    else if (b === 0xFC) this.transport(false, t.bpm);
  }
  /** before each block: a clock gone for a second gives the tempo back; vibe_transport_info (64 bytes) gets the position */
  fillTransport(frames) {
    const t = this.tr;
    // shortcut: the host cannot read the firmware's Play state, so a Play pressed on the faceplate first is toggled off
    if (this.armPlay && t.playing && this.frames - t.startedAt >= VIBE_ARM_PLAY_FRAMES) {
      this.armPlay = false;
      this.event(VIBE_EV.BUTTON, VIBE_BTN_PLAY, 1); this.event(VIBE_EV.BUTTON, VIBE_BTN_PLAY, 0);
    }
    if (t.clockAt >= 0 && this.frames - t.clockAt > VIBE_RATE) {
      t.clockAt = -1; t.clockBpm = 0; t.ticks = 0;
      this.transport(false, 0);
    }
    const p = this.x.vibe_wasm_transport?.();
    if (p) {
      const dv = this.dv, on = t.bpm > 0;
      dv.setInt32(p, on ? 1 : 0, true); dv.setInt32(p + 4, on && t.playing ? 1 : 0, true); dv.setFloat32(p + 8, t.bpm, true);
      dv.setInt32(p + 12, 4, true); dv.setInt32(p + 16, 4, true);
      dv.setFloat64(p + 24, t.beat, true); dv.setFloat64(p + 32, Math.floor(t.beat / 4) * 4, true);
      dv.setInt32(p + 40, 0, true);
    }
    if (t.playing) t.beat += frames * t.bpm / 60 / VIBE_RATE;
    this.frames += frames;
  }
  /** before the instrument is saved: the firmware writes its state into the store */
  save() { this.event(VIBE_EV.SAVE, 0, 1); return this.files; }

  /** one firmware block of `frames` (<= 256) into bufL/bufR from index `at` */
  pull(at, frames) {
    if (this.inputOn) this.fillInput(frames);
    this.fillTransport(frames);
    this.x.vibe_wasm_audio(frames, this.inputOn ? 3 : 0);
    const io = new Float32Array(this.x.memory.buffer, this.ioPtr, VIBE_MAX_BLOCK * 4);
    this.bufL.set(io.subarray(VIBE_MAX_BLOCK, VIBE_MAX_BLOCK + frames), at);
    this.bufR.set(io.subarray(VIBE_MAX_BLOCK * 2, VIBE_MAX_BLOCK * 2 + frames), at);
  }

  /** `n` output frames at outRate into outL / outR (linear interpolation when outRate is not 48 kHz) */
  render(outL, outR, n) {
    if (this.outRate === VIBE_RATE) {
      for (let done = 0; done < n;) {
        const f = Math.min(VIBE_MAX_BLOCK, n - done);
        this.pull(0, f);
        outL.set(this.bufL.subarray(0, f), done); outR.set(this.bufR.subarray(0, f), done);
        done += f;
      }
      return;
    }
    const step = VIBE_RATE / this.outRate;
    for (let i = 0; i < n; i++) {
      while (this.pos + 1 >= this.have) {
        // keep the last frame, pull a fresh block behind it
        const keep = this.have > 0 ? 1 : 0;
        if (keep) { this.bufL[0] = this.bufL[this.have - 1]; this.bufR[0] = this.bufR[this.have - 1]; this.pos -= this.have - 1; }
        this.pull(keep, 128);
        this.have = keep + 128;
      }
      const k = Math.floor(this.pos), t = this.pos - k;
      outL[i] = this.bufL[k] + (this.bufL[k + 1] - this.bufL[k]) * t;
      outR[i] = this.bufR[k] + (this.bufR[k + 1] - this.bufR[k]) * t;
      this.pos += step;
    }
  }

  paramCount() { return this.x.vibe_wasm_param_count(); }
  /** the firmware's parameter list: vibe_param in vibe.h, 32 bytes on wasm32 */
  params() {
    const out = [];
    for (let i = 0; i < this.paramCount(); i++) {
      const p = this.x.vibe_wasm_param_info(i), dv = this.dv;
      const steps = dv.getInt32(p + 24, true), cp = dv.getUint32(p + 28, true);
      const choices = [];
      if (cp && steps > 0) for (let c = 0; c < steps; c++) { const s = dv.getUint32(cp + c * 4, true); if (!s) break; choices.push(this.cstr(s)); }
      const g = this.x.vibe_wasm_param_group ? this.x.vibe_wasm_param_group(i) : 0;
      out.push({
        index: i, id: this.cstr(dv.getUint32(p, true)), name: this.cstr(dv.getUint32(p + 4, true)),
        min: dv.getFloat32(p + 8, true), max: dv.getFloat32(p + 12, true), def: dv.getFloat32(p + 16, true),
        unit: this.cstr(dv.getUint32(p + 20, true)), steps, choices, group: g ? this.cstr(g) : '',
      });
    }
    return out;
  }
  paramValue(i) { return this.x.vibe_wasm_param_value(i); }
  paramSet(i, v) { this.x.vibe_wasm_param_set(i, v); }
  /** [index, value] of every parameter the firmware changed since the last call */
  changed() {
    const out = [], n = this.paramCount();
    for (let w = 0; w * 32 < n; w++) {
      let bits = this.x.vibe_wasm_param_changed(w) >>> 0;
      while (bits) { const b = 31 - Math.clz32(bits); bits &= ~(1 << b); const i = w * 32 + b; if (i < n) out.push([i, this.paramValue(i)]); }
    }
    return out;
  }

  /** the screen as RGB565, a copy */
  screen() {
    // copy into a plain ArrayBuffer: firmware memory is shared, and a SharedArrayBuffer cannot be transferred
    const p = this.x.vibe_wasm_draw(), n = VIBE_SCREEN_W * VIBE_SCREEN_H * 2, out = new Uint8Array(n);
    out.set(this.u8.subarray(p, p + n));
    return new Uint16Array(out.buffer);
  }
  /** pad, button and ring lights (struct leds in vibe_sdk.c) */
  leds() {
    const p = this.x.vibe_wasm_leds(), b = this.x.memory.buffer;
    const pb = VIBE_PAD_COUNT, bb = VIBE_BUTTON_COUNT, eb = VIBE_ENCODER_COUNT;
    let o = p;
    const take = (Ctor, n) => { const a = new Ctor(b.slice(o, o + n * 4)); o += n * 4; return a; };
    return {
      padRgb: take(Uint32Array, pb), padLevel: take(Float32Array, pb), buttonRgb: take(Uint32Array, bb),
      buttonLevel: take(Float32Array, bb), ring: take(Float32Array, eb), ringBipolar: take(Float32Array, eb),
    };
  }
  /** SDK 2 rear panel (struct vibe_rear): [cv_out, gate_out, cv_in, in_mode 1, in_mode 2, in_link]; null before SDK 2 */
  rear() { const p = this.x.vibe_wasm_rear?.(); return p ? Array.from(new Float32Array(this.x.memory.buffer, p, 6)) : null; }
  /** the voltage at CV IN, -5..+5 V, read by vibe_cv_in() */
  cvIn(volts) { const p = this.x.vibe_wasm_rear?.(); if (p) new Float32Array(this.x.memory.buffer, p, 6)[2] = Math.max(-5, Math.min(5, volts)); }
  /** SDK 24 Link state (encoder names and values for the page shown), 192 bytes; null on firmwares built before Link */
  link() { const p = this.x.vibe_wasm_link?.(); return p ? this.u8.slice(p, p + 192) : null; }
  /** the button labels the firmware prints, 8 characters each */
  labels() {
    const p = this.x.vibe_wasm_labels(), out = [];
    const m = this.u8.slice(p, p + VIBE_BUTTON_COUNT * 8);
    for (let i = 0; i < VIBE_BUTTON_COUNT; i++) { const s = m.subarray(i * 8, i * 8 + 8), z = s.indexOf(0); out.push(utf8.decode(z < 0 ? s : s.subarray(0, z))); }
    return out;
  }
}
