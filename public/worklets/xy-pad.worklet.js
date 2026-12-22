/**
 * xy-pad.worklet.js: the two processors of the X/Y effect pad (src/engine/xypad).
 *
 * xy-beat-looper: records all the time and, while on, plays the past again.
 *   Input 0 is the signal it sits in (passed through while off). Input 1, when connected, is what it
 *   records: the pad feeds it the target's sound ahead of the touch gate, so the last beat is there
 *   the moment the pad is touched. With input 1 open it records input 0.
 *   mode 'loop': the last `seconds` before the touch, over and over, forward or backward, at `speed`.
 *                Loop roll, stutter, reverse, half speed.
 *   mode 'tape': the live input read by a head that slows from full speed to `speed` in `glide` seconds.
 *                Tape stop.
 *   Off, it passes its input through untouched. In and out are 5 ms crossfades.
 *
 * xy-pad-limiter: a ceiling for the pad's wet path. Instant attack, so no sample leaves above the
 *   ceiling; below it the gain is exactly 1.
 */
const RING = 1 << 19; // about 10.9 s at 48 kHz
const MASK = RING - 1;
const EDGE = 64; // samples faded at each end of a loop slice

class XyBeatLooper extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ring = [new Float32Array(RING), new Float32Array(RING)];
    this.w = 0;
    this.on = false;
    this.mode = 'loop';
    this.len = Math.round(sampleRate / 2);
    this.dir = 1;
    this.speed = 1;
    this.glide = 0;
    this.rate = 1;   // tape: speed of the read head now
    this.anchor = 0; // loop: the slice ends here
    this.phase = 0;  // loop: place in the slice
    this.pos = 0;    // tape: read head
    this.mix = 0;    // 0 = input, 1 = looper
    this.port.onmessage = (e) => this.set(e.data);
  }

  set(d) {
    if (!d || d.type !== 'set') return;
    if (d.mode === 'loop' || d.mode === 'tape') this.mode = d.mode;
    if (Number.isFinite(d.seconds)) {
      this.len = Math.max(EDGE * 2, Math.min(RING >> 1, Math.round(d.seconds * sampleRate)));
      this.phase %= this.len;
    }
    if (Number.isFinite(d.dir)) this.dir = d.dir < 0 ? -1 : 1;
    if (Number.isFinite(d.speed)) this.speed = Math.max(0, Math.min(4, d.speed));
    if (Number.isFinite(d.glide)) this.glide = Math.max(0, d.glide);
    if (d.on !== undefined && !!d.on !== this.on) {
      this.on = !!d.on;
      if (this.on) { this.anchor = this.w; this.phase = 0; this.pos = this.w; this.rate = 1; }
    }
  }

  read(ch, at) {
    const i = Math.floor(at);
    const f = at - i;
    const ring = this.ring[ch];
    return ring[i & MASK] * (1 - f) + ring[(i + 1) & MASK] * f;
  }

  process(inputs, outputs) {
    const input = inputs[0] || [];
    const out = outputs[0];
    const inL = input[0];
    const inR = input[1] || inL;
    const rec = inputs[1] && inputs[1].length ? inputs[1] : input;
    const recL = rec[0];
    const recR = rec[1] || recL;
    const outL = out[0];
    const outR = out[1] || outL;
    const n = outL.length;
    const fade = 1 / (0.005 * sampleRate);
    const loop = this.mode === 'loop';
    for (let i = 0; i < n; i++) {
      const l = inL ? inL[i] : 0;
      const r = inR ? inR[i] : 0;
      // A loop keeps its slice: nothing is recorded while it plays.
      if (!(this.on && loop)) {
        this.ring[0][this.w] = recL ? recL[i] : 0;
        this.ring[1][this.w] = recR ? recR[i] : 0;
        this.w = (this.w + 1) & MASK;
      }
      this.mix = this.on ? Math.min(1, this.mix + fade) : Math.max(0, this.mix - fade);
      if (this.mix === 0) { outL[i] = l; outR[i] = r; continue; }
      let wl, wr;
      if (loop) {
        const at = this.dir > 0 ? this.anchor - this.len + this.phase : this.anchor - 1 - this.phase;
        const edge = Math.min(1, Math.min(this.phase, this.len - this.phase) / EDGE);
        wl = this.read(0, at + RING) * edge;
        wr = this.read(1, at + RING) * edge;
        this.phase += this.speed;
        if (this.phase >= this.len) this.phase -= this.len;
      } else {
        const target = Math.min(1, this.speed);
        const step = this.glide > 0 ? 1 / (this.glide * sampleRate) : 1;
        this.rate = this.rate > target ? Math.max(target, this.rate - step) : Math.min(target, this.rate + step);
        // A stopped tape is silent, not a held sample.
        const level = Math.min(1, this.rate * 20);
        wl = this.read(0, this.pos) * level;
        wr = this.read(1, this.pos) * level;
        this.pos += this.rate;
        if (this.pos >= RING) this.pos -= RING;
        // The head never falls behind the oldest sample still in the ring.
        const lag = (this.w - this.pos + RING) % RING;
        if (lag > RING - 4096) this.pos = (this.w + 4096) & MASK;
      }
      outL[i] = l + (wl - l) * this.mix;
      outR[i] = r + (wr - r) * this.mix;
    }
    return true;
  }
}

class XyPadLimiter extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = (options && options.processorOptions) || {};
    this.ceiling = o.ceiling > 0 ? o.ceiling : 0.89; // -1 dB
    this.gain = 1;
    this.release = 1 - Math.exp(-1 / (0.1 * sampleRate));
  }

  process(inputs, outputs) {
    const input = inputs[0] || [];
    const out = outputs[0];
    const n = out[0].length;
    for (let i = 0; i < n; i++) {
      let peak = 0;
      for (let c = 0; c < input.length; c++) {
        const a = Math.abs(input[c][i]);
        if (a > peak || a !== a) peak = a;
      }
      if (peak !== peak || peak === Infinity) { // a broken effect must not reach the speakers
        for (let c = 0; c < out.length; c++) out[c][i] = 0;
        continue;
      }
      const need = peak > this.ceiling ? this.ceiling / peak : 1;
      this.gain = Math.min(need, this.gain + (1 - this.gain) * this.release);
      for (let c = 0; c < out.length; c++) out[c][i] = input[c] ? input[c][i] * this.gain : 0;
    }
    return true;
  }
}

registerProcessor('xy-beat-looper', XyBeatLooper);
registerProcessor('xy-pad-limiter', XyPadLimiter);
