/**
 * xy-pad.worklet.js: the three processors of the X/Y effect pad (src/engine/xypad).
 *
 * xy-beat-looper: records all the time and, while on, plays the past again.
 *   Input 0 is the signal it sits in (passed through while off). Input 1, when connected, is what it
 *   records: the pad feeds it the target's sound ahead of the touch gate, so the last beat is there
 *   the moment the pad is touched. With input 1 open it records input 0.
 *   mode 'loop': the last `seconds` before the touch, over and over, forward or backward, at `speed`.
 *                Loop roll, stutter, reverse. Touched before that much is recorded, it plays the input
 *                and records on until it is. When the slice is a gap between hits it takes the last
 *                slice that is not, whole slices back, so it never repeats silence while music plays.
 *                `slice` n picks the n-th slice back from the touch (slice picker). `glide` takes the speed
 *                from 1 to `speed` (rewind). `brake` slows every pass toward a stop and starts it again
 *                when its time is up (break loop).
 *   mode 'tape': the live input read by a head that slows from full speed to `speed` in `glide` seconds.
 *                Tape stop, half speed.
 *   mode 'grain': every `seconds` it takes the last `grain` seconds anew and repeats them until the next
 *                time (grain shifter). It keeps recording, and skips back over silence as a loop does.
 *   Off, it passes its input through untouched. In and out are 5 ms crossfades.
 *
 * xy-pad-space: the pad's shared echo and reverb. Input 0 feeds the echo, input 1 the reverb; the
 *   output holds no dry sound. The echo is a ping-pong of `seconds` per repeat (the pad sends a dotted
 *   eighth), each repeat 4.4 dB under the last and duller. The reverb is three all-pass diffusers into
 *   six delay lines that feed each other, about 1.8 s long. What goes in is high passed at 200 Hz and
 *   low passed at 6.5 kHz so the space sits behind the music. With nothing coming in and its tail
 *   gone it computes nothing.
 *
 * xy-pad-limiter: a ceiling for the pad's wet path. Instant attack, so no sample leaves above the
 *   ceiling; below it the gain is exactly 1.
 */
const RING = 1 << 19; // about 10.9 s at 48 kHz
const MASK = RING - 1;
const EDGE = 64; // samples faded at each end of a loop slice when there is nothing to crossfade with
const SEAM = 240; // samples of crossfade over the seam of a loop slice (5 ms at 48 kHz)

class XyBeatLooper extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ring = [new Float32Array(RING), new Float32Array(RING)];
    this.w = 0;
    this.filled = 0; // samples recorded since the last second of silence, up to the ring's length
    this.quiet = 0;  // silent samples in a row
    this.asked = 0;  // loop: the length asked for last
    this.looping = false; // a slice is chosen and plays; the recording stands still
    this.seamed = false;  // loop: the seam of the slice is a crossfade
    this.on = false;
    this.mode = 'loop';
    this.len = Math.round(sampleRate / 2);
    this.dir = 1;
    this.speed = 1;
    this.glide = 0;
    this.rate = 1;   // tape: speed of the read head now
    this.anchor = 0; // loop: the slice ends here, counted back from w at the touch
    this.phase = 0;  // loop: place in the slice
    this.pos = 0;    // tape: read head
    this.mix = 0;    // 0 = input, 1 = looper
    this.slice = 1;  // loop: which slice back from the touch, 1 = the last
    this.brake = 0;  // loop: how far each pass slows down, 0..1
    this.t = 0;      // loop with brake, grain: output samples since the pass or the grab began
    this.grain = 2048; // grain: length asked for
    this.now = { start: 0, len: 2048, at: 0 }; // grain: the one that plays
    this.old = { start: 0, len: 2048, at: 0 }; // grain: the one before, fading out
    this.fade = 0;   // grain: samples left of that fade
    this.fadeLen = 1;
    this.from = 0;   // loop: the slice end before a new pick while it plays
    this.xf = 0;     // loop: samples left of the fade from that slice
    this.port.onmessage = (e) => this.set(e.data);
  }

  set(d) {
    if (!d || d.type !== 'set') return;
    if (d.mode === 'loop' || d.mode === 'tape' || d.mode === 'grain') this.mode = d.mode;
    if (Number.isFinite(d.seconds)) {
      const len = Math.max(EDGE * 2, Math.min(RING >> 1, Math.round(d.seconds * sampleRate)));
      if (len !== this.asked) {
        this.asked = this.len = len;
        this.phase %= len;
        if (this.on && this.looping) this.pick();
      }
    }
    if (Number.isFinite(d.slice) && Math.max(1, Math.round(d.slice)) !== this.slice) {
      this.slice = Math.max(1, Math.round(d.slice));
      if (this.on && this.looping) this.pick();
    }
    if (Number.isFinite(d.brake)) this.brake = Math.max(0, Math.min(1, d.brake));
    if (Number.isFinite(d.grain)) this.grain = Math.max(EDGE * 2, Math.round(d.grain * sampleRate));
    if (Number.isFinite(d.dir)) this.dir = d.dir < 0 ? -1 : 1;
    if (Number.isFinite(d.speed)) this.speed = Math.max(0, Math.min(4, d.speed));
    if (Number.isFinite(d.glide)) this.glide = Math.max(0, d.glide);
    if (d.on !== undefined && !!d.on !== this.on) {
      this.on = !!d.on;
      if (this.on) { this.looping = false; this.len = this.asked || this.len; this.phase = 0; this.pos = this.w; this.rate = 1; this.t = Infinity; this.fade = 0; }
    }
  }

  /** The loudest sample of the `len` samples that end `back` samples before w. */
  peak(back, len) {
    let top = 0;
    for (let i = 1; i <= len; i++) {
      const at = (this.w - back - i + RING) & MASK;
      top = Math.max(top, Math.abs(this.ring[0][at]), Math.abs(this.ring[1][at]));
    }
    return top;
  }

  /**
   * Where the slice ends: at the touch, or whole slices earlier when what is there is 20 dB or more
   * under the second before it. A second or more is never all silence (see `filled`), so a long
   * slice stays at the touch. A length longer than the recording is halved, which keeps it on the beat.
   */
  pick() {
    while (this.len > this.filled) this.len >>= 1;
    this.phase %= this.len;
    let back = (this.slice - 1) * this.len;
    while (back > 0 && back + this.len > this.filled) back -= this.len;
    if (this.len < sampleRate) {
      const span = Math.min(this.filled, back + sampleRate + this.len);
      const floor = this.peak(0, span) * 0.1;
      while (back + this.len < span && this.peak(back, this.len) <= floor) back += this.len;
    }
    // A new place while it plays (slice picker): 5 ms from the old one, not a step.
    if (this.mix > 0 && this.anchor !== this.w - back) { this.from = this.anchor; this.xf = SEAM; }
    this.anchor = this.w - back;
    // Recorded sound lies in front of the slice: its seam can be a crossfade.
    this.seamed = this.filled >= back + this.len + (this.len >> 2) + 2;
  }

  /** Grain: the last `len` samples, or the last that are not a gap between hits. */
  grab(len) {
    let back = 0;
    const span = Math.min(this.filled, sampleRate + len);
    const floor = this.peak(0, span) * 0.1;
    while (back + len < span && this.peak(back, len) <= floor) back += len;
    this.old = this.now;
    this.now = { start: this.w - back - len, len, at: 0 };
  }

  /** Grain: one sample of a grain; its end fades into the sound that led up to its start. */
  grainAt(ch, g) {
    const ring = this.ring[ch];
    const i = g.start + g.at;
    const seam = Math.min(SEAM, g.len >> 2);
    const k = g.len - g.at;
    if (k > seam) return ring[i & MASK];
    const u = k / seam;
    return ring[i & MASK] * u + ring[(i - g.len) & MASK] * (1 - u);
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
    if (this.on && loop && !this.looping && this.filled >= this.len) { this.looping = true; this.phase = 0; this.pick(); }
    const replay = this.on && (!loop || this.looping);
    for (let i = 0; i < n; i++) {
      const l = inL ? inL[i] : 0;
      const r = inR ? inR[i] : 0;
      // A loop keeps its slice: nothing is recorded while it plays.
      if (!(this.on && loop && this.looping)) {
        const a = recL ? recL[i] : 0;
        const b = recR ? recR[i] : 0;
        this.ring[0][this.w] = a;
        this.ring[1][this.w] = b;
        this.w = (this.w + 1) & MASK;
        this.quiet = Math.abs(a) < 1e-4 && Math.abs(b) < 1e-4 ? this.quiet + 1 : 0;
        if (this.quiet >= sampleRate) this.filled = 0;
        else if (this.filled < RING && (this.filled > 0 || this.quiet === 0)) this.filled++;
      }
      this.mix = replay ? Math.min(1, this.mix + fade) : Math.max(0, this.mix - fade);
      if (this.mix === 0) { outL[i] = l; outR[i] = r; continue; }
      let wl, wr;
      if (loop) {
        const at = this.dir > 0 ? this.anchor - this.len + this.phase : this.anchor - 1 - this.phase;
        // The seam: the slice's end fades into the sound that led up to its start (forward), or its
        // start fades in from the sound that follows its end (backward). No dip, no step.
        const seam = Math.min(SEAM, this.len >> 2);
        const k = this.dir > 0 ? this.len - this.phase : this.phase;
        const toward = this.glide > 0 ? 1 / (this.glide * sampleRate) : 4;
        this.rate = this.rate > this.speed ? Math.max(this.speed, this.rate - toward) : Math.min(this.speed, this.rate + toward);
        let step = this.rate;
        if (this.brake > 0) {
          // Every pass slows toward a stop and starts again when its time is up. A stopped tape is silent.
          if (this.t >= this.len) { this.t = 0; this.phase = 0; }
          step *= 1 - (this.brake * this.t) / this.len;
          const edge = Math.min(1, step * 20, this.t / seam, (this.len - this.t) / seam);
          wl = this.read(0, at + RING) * edge;
          wr = this.read(1, at + RING) * edge;
          this.t++;
        } else if (this.seamed && k < seam) {
          const t = this.dir > 0 ? k / seam : 1 - k / seam;
          const other = at - this.len + RING;
          wl = this.read(0, at + RING) * (this.dir > 0 ? t : 1 - t) + this.read(0, other) * (this.dir > 0 ? 1 - t : t);
          wr = this.read(1, at + RING) * (this.dir > 0 ? t : 1 - t) + this.read(1, other) * (this.dir > 0 ? 1 - t : t);
        } else {
          const edge = this.seamed ? 1 : Math.min(1, Math.min(this.phase, this.len - this.phase) / EDGE);
          wl = this.read(0, at + RING) * edge;
          wr = this.read(1, at + RING) * edge;
        }
        if (this.xf > 0) {
          const u = this.xf-- / SEAM;
          const old = at - this.anchor + this.from + RING;
          wl += (this.read(0, old) - wl) * u;
          wr += (this.read(1, old) - wr) * u;
        }
        this.phase += step;
        while (this.phase >= this.len) this.phase -= this.len;
      } else if (this.mode === 'grain') {
        if (this.t >= this.len) {
          const first = this.t === Infinity;
          this.grab(Math.min(this.grain, this.len >> 1));
          this.t = 0;
          this.fadeLen = Math.min(SEAM, this.now.len >> 2, this.old.len >> 2);
          this.fade = first ? 0 : this.fadeLen;
        }
        wl = this.grainAt(0, this.now);
        wr = this.grainAt(1, this.now);
        if (this.fade > 0) {
          const u = this.fade / this.fadeLen;
          wl = wl * (1 - u) + this.grainAt(0, this.old) * u;
          wr = wr * (1 - u) + this.grainAt(1, this.old) * u;
          if (++this.old.at >= this.old.len) this.old.at = 0;
          this.fade--;
        }
        if (++this.now.at >= this.now.len) this.now.at = 0;
        this.t++;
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

const pow2 = (n) => { let p = 1; while (p < n) p <<= 1; return p; };

class XyPadSpace extends AudioWorkletProcessor {
  constructor() {
    super();
    const k = sampleRate / 48000;
    const pole = (hz) => Math.exp((-2 * Math.PI * hz) / sampleRate);
    this.size = pow2(Math.ceil(sampleRate * 1.25));
    this.echo = [new Float32Array(this.size), new Float32Array(this.size)];
    this.w = 0;
    this.want = 0.375 * sampleRate; // echo: samples per repeat asked for
    this.delay = this.want;         // and now: it glides there like a tape
    this.repeat = 0.6;
    this.echoDamp = pole(3500);
    this.echoLow = 0;
    // What comes in: two 200 Hz high passes and one 6.5 kHz low pass, per input.
    this.hp = pole(200);
    this.lp = pole(6500);
    this.f = new Float64Array(6);
    this.pre = new Float32Array(pow2(Math.ceil(0.02 * sampleRate) + 1));
    this.preLen = Math.round(0.02 * sampleRate);
    this.preW = 0;
    this.pass = [229, 367, 521].map((n) => ({ buf: new Float32Array(Math.round(n * k)), at: 0 }));
    this.lines = [1259, 1447, 1699, 1973, 2281, 2647].map((n) => {
      const len = Math.round(n * k);
      return { buf: new Float32Array(len), at: 0, gain: Math.pow(10, (-3 * len) / (1.8 * sampleRate)), low: 0 };
    });
    this.damp = pole(5000);
    this.quiet = 0;   // quanta in a row with nothing coming in and nothing going out
    this.idle = true; // every buffer is empty
    this.idleAfter = Math.ceil((1.3 * sampleRate) / 128); // longer than one echo repeat
    this.port.onmessage = (e) => {
      const d = e.data;
      if (!d || d.type !== 'set' || !Number.isFinite(d.seconds)) return;
      this.want = Math.max(0.03, Math.min(1.1, d.seconds)) * sampleRate;
      if (this.idle) this.delay = this.want; // nothing is ringing: no glide to hear
    };
  }

  clear() {
    for (const b of this.echo) b.fill(0);
    this.pre.fill(0);
    for (const p of this.pass) p.buf.fill(0);
    for (const l of this.lines) { l.buf.fill(0); l.low = 0; }
    this.f.fill(0);
    this.echoLow = 0;
    this.delay = this.want;
  }

  process(inputs, outputs) {
    const out = outputs[0];
    const outL = out[0];
    const outR = out[1] || outL;
    const n = outL.length;
    const eIn = inputs[0] || [];
    const vIn = inputs[1] || [];
    const eL = eIn[0], eR = eIn[1] || eL, vL = vIn[0], vR = vIn[1] || vL;
    let loud = false;
    for (const ch of [eL, eR, vL, vR]) {
      if (!ch || loud) continue;
      for (let i = 0; i < n; i++) if (ch[i] > 1e-5 || ch[i] < -1e-5) { loud = true; break; }
    }
    if (this.idle) {
      if (!loud) return true; // the output is already zeros
      this.idle = false;
      this.quiet = 0;
    }
    const { f, hp, lp, size, lines, pass } = this;
    const mask = size - 1;
    const preMask = this.pre.length - 1;
    const glide = 1 - Math.exp(-1 / (0.15 * sampleRate));
    let top = 0;
    for (let i = 0; i < n; i++) {
      // Mono sums of the two inputs, filtered.
      let e = eL ? (eL[i] + eR[i]) * 0.5 : 0;
      let v = vL ? (vL[i] + vR[i]) * 0.5 : 0;
      f[0] = e + (f[0] - e) * hp; e -= f[0];
      f[1] = e + (f[1] - e) * hp; e -= f[1];
      f[2] = e + (f[2] - e) * lp; e = f[2];
      f[3] = v + (f[3] - v) * hp; v -= f[3];
      f[4] = v + (f[4] - v) * hp; v -= f[4];
      f[5] = v + (f[5] - v) * lp; v = f[5];

      // Echo: left after one repeat time, right after two, and round again.
      this.delay += (this.want - this.delay) * glide;
      const at = this.w - this.delay + size;
      const j = Math.floor(at);
      const fr = at - j;
      const a = this.echo[0][j & mask] * (1 - fr) + this.echo[0][(j + 1) & mask] * fr;
      const b = this.echo[1][j & mask] * (1 - fr) + this.echo[1][(j + 1) & mask] * fr;
      this.echoLow = b + (this.echoLow - b) * this.echoDamp;
      this.echo[0][this.w] = e + this.echoLow * this.repeat;
      this.echo[1][this.w] = a * this.repeat;
      this.w = (this.w + 1) & mask;

      // Reverb: its send and a little of the echo, 20 ms late, smeared, then round the six lines.
      this.pre[this.preW] = v + (a + b) * 0.2;
      let x = this.pre[(this.preW - this.preLen) & preMask];
      this.preW = (this.preW + 1) & preMask;
      for (let p = 0; p < 3; p++) {
        const q = pass[p];
        const old = q.buf[q.at];
        const into = x + old * 0.6;
        q.buf[q.at] = into;
        if (++q.at === q.buf.length) q.at = 0;
        x = old - into * 0.6;
      }
      let sum = 0;
      for (let l = 0; l < 6; l++) sum += lines[l].buf[lines[l].at];
      sum /= 3;
      let wl = 0, wr = 0;
      for (let l = 0; l < 6; l++) {
        const line = lines[l];
        const y = line.buf[line.at];
        if (l & 1) wr += l & 2 ? -y : y; else wl += l & 2 ? -y : y;
        const back = (y - sum) * line.gain;
        line.low = back + (line.low - back) * this.damp;
        line.buf[line.at] = x + line.low;
        if (++line.at === line.buf.length) line.at = 0;
      }
      const l = a + wl * 0.35;
      const r = b + wr * 0.35;
      outL[i] = l;
      outR[i] = r;
      const m = Math.max(Math.abs(l), Math.abs(r));
      if (m > top) top = m;
    }
    if (loud || top > 1e-5) this.quiet = 0;
    else if (++this.quiet >= this.idleAfter) { this.idle = true; this.clear(); }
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
registerProcessor('xy-pad-space', XyPadSpace);
registerProcessor('xy-pad-limiter', XyPadLimiter);
