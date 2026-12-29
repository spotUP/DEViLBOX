/**
 * xy-pad.worklet.js: the processors of the X/Y effect pad (src/engine/xypad). The sample banks and
 * the pad synth are described where they start, further down.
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
 *
 * xy-pad-sum: what leaves the pad. Input 0 is the music, input 1 all that the pad lays over it. The sum
 *   stays under full scale; music that is louder by itself is its own ceiling, so with nothing on
 *   input 1 the output is input 0, sample for sample.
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

class XyPadSum extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = (options && options.processorOptions) || {};
    this.ceiling = o.ceiling > 0 ? o.ceiling : 0.99; // -0.1 dB
    this.gain = 1;
    this.release = 1 - Math.exp(-1 / (0.1 * sampleRate));
  }

  process(inputs, outputs) {
    const music = inputs[0] || [];
    const pad = inputs[1] || [];
    const out = outputs[0];
    const n = out[0].length;
    for (let i = 0; i < n; i++) {
      let peak = 0;
      let ceiling = this.ceiling;
      for (let c = 0; c < out.length; c++) {
        const m = music.length ? (music[c] || music[0])[i] : 0; // mono plays on both sides
        const v = m + (pad.length ? (pad[c] || pad[0])[i] : 0);
        out[c][i] = v;
        if (Math.abs(m) > ceiling) ceiling = Math.abs(m);
        if (Math.abs(v) > peak || v !== v) peak = Math.abs(v);
      }
      if (peak !== peak || peak === Infinity) { // a broken pad must not reach the speakers: the music alone
        for (let c = 0; c < out.length; c++) out[c][i] = music.length ? (music[c] || music[0])[i] : 0;
        continue;
      }
      const need = peak > ceiling ? ceiling / peak : 1;
      this.gain = Math.min(need, this.gain + (1 - this.gain) * this.release);
      for (let c = 0; c < out.length; c++) out[c][i] *= this.gain;
    }
    return true;
  }
}

/**
 * The sample banks and the pad synth.
 *
 * xy-pad-banks: four banks of sound per pad. Its input is all that leaves the pad; a bank records it
 *   plus the other banks that play (resampling), from the press to the next whole beat after the
 *   second press, 16 beats at most. While the song plays, a recording waits for its next beat and a
 *   bank that is started waits for its next bar; a press while it waits calls that off. Its output is the banks that play, as a loop or once. The memory
 *   lives in this worklet scope under the pad's key, so it stays when the pad is closed and opened.
 *   While a bank program is touched it is silent: the program plays the banks in its place.
 * xy-bank-player: a slot's program on the banks (end point, roll, reverse, fast, delay, stretch,
 *   grain, and the cross fades between bank 1 to 4). It plays the banks that play, or all that hold
 *   sound when none does. Its input is not used.
 * xy-pad-synth: a slot's own sound source, one voice. It starts and stops with the touch.
 * xy-pad-pump: a slot's compressor whose key is the beat of the song, not the sound that goes through it.
 */
const BANK_SETS = new Map();
const BANK_SECONDS = 20;

function bankSet(key) {
  let set = BANK_SETS.get(key);
  if (!set) {
    set = { banks: [], taken: false, song: null, deck: false };
    for (let i = 0; i < 4; i++) {
      set.banks.push({ l: null, r: null, len: 0, state: 'empty', loop: true, level: 1, lev: 1, gain: 0, pos: 0, stopAt: 0, cap: 0, after: 'playing' });
    }
    BANK_SETS.set(key, set);
  }
  return set;
}

/** A sample between two, the place wrapped into the piece. */
function readAt(buf, len, x) {
  const whole = Math.floor(x);
  const f = x - whole;
  let a = whole % len;
  if (a < 0) a += len;
  const b = a + 1 === len ? 0 : a + 1;
  return buf[a] * (1 - f) + buf[b] * f;
}

/** Two-pole filter whose cutoff can move while it runs. */
class Svf {
  constructor() { this.a = 0; this.b = 0; this.low = 0; this.band = 0; this.high = 0; this.set(1000, 0.7); }
  set(hz, q) {
    const g = Math.tan(Math.PI * Math.min(Math.max(hz, 10), sampleRate * 0.45) / sampleRate);
    this.k = 1 / q;
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
  }
  run(x) {
    const v3 = x - this.b;
    const v1 = this.a1 * this.a + this.a2 * v3;
    const v2 = this.b + this.a2 * this.a + this.a3 * v3;
    this.a = 2 * v1 - this.a;
    this.b = 2 * v2 - this.b;
    this.low = v2;
    this.band = v1;
    this.high = x - this.k * v1 - v2;
  }
}

class XyPadBanks extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = (options && options.processorOptions) || {};
    this.set = bankSet(o.key || 0);
    this.bpm = 120;
    this.song = null; // where the song is ({ time, beat, bpm, beatsPerBar } of songClock.ts), null while it stands
    this.duck = 1;
    // The pad was closed and took its node along: what played stands still, a recording ends where it got to.
    for (const b of this.set.banks) {
      b.wait = null;
      if (b.state === 'recording') { b.after = 'stopped'; this.end(b, b.len); }
      else if (b.state === 'playing') { b.state = 'stopped'; b.gain = 0; }
    }
    this.port.onmessage = (e) => this.take(e.data || {});
    this.tell();
  }

  tell() { this.port.postMessage({ type: 'banks', states: this.set.banks.map((b) => (b.wait != null ? 'waiting' : b.state)) }); }

  /** The frame of the song's next beat, or next bar, from now on; null while no song plays. */
  nextStart(bar) {
    const s = this.song;
    if (!s) return null;
    const beat = (sampleRate * 60) / s.bpm, unit = bar ? s.beatsPerBar : 1, from = s.time * sampleRate;
    const place = s.beat + (currentFrame - from) / beat;
    return Math.round(from + (Math.ceil(place / unit - 1e-6) * unit - s.beat) * beat);
  }

  /** The samples of a beat: the song's while it runs, whose beats can be shorter than its BPM says; a deck has its own tempo. */
  beatOf(b) { return Math.round((sampleRate * 60) / (this.song && !b.deck ? this.song.bpm : this.bpm)); }

  /** Record or play from this block on. */
  start(b, act, deck = false) {
    b.deck = deck;
    if (act === 'record') {
      const beat = this.beatOf(b);
      b.cap = Math.max(1, Math.min(16, Math.floor((BANK_SECONDS * sampleRate) / beat))) * beat;
      b.l = new Float32Array(b.cap);
      b.r = new Float32Array(b.cap);
      b.len = 0; b.stopAt = 0; b.gain = 0; b.after = 'playing'; b.state = 'recording';
    } else {
      b.pos = 0; b.gain = 1; b.state = 'playing'; // its first samples are a fade, so no ramp
    }
  }

  take(d) {
    if (d.type === 'set') {
      if (d.bpm > 0) this.bpm = d.bpm;
      if (d.song !== undefined) this.song = d.song && d.song.bpm > 0 && d.song.beatsPerBar > 0 ? d.song : null;
      if (d.song !== undefined) this.set.song = this.song; // the pump keeps the same beat
      if (d.deck !== undefined) this.set.deck = !!d.deck;
      if (d.levels && d.loops) this.set.banks.forEach((b, i) => { b.level = d.levels[i]; b.loop = !!d.loops[i]; });
      return;
    }
    const b = d.type === 'bank' ? this.set.banks[d.bank] : null;
    if (!b) return;
    const starts = d.do === 'record' || (d.do === 'play' && b.len > 0 && (b.state === 'stopped' || b.state === 'playing'));
    if (b.wait != null && (starts || d.do === 'cancel')) {
      b.wait = null; // the second press while it waits
    } else if (starts) {
      // `now`: the pad plays something that is not the song (a deck), so nothing to wait for.
      const at = d.now ? null : this.nextStart(d.do === 'play');
      if (at == null || at < currentFrame + 64) this.start(b, d.do, !!d.now);
      else { b.wait = at; b.waitDo = d.do; }
    } else if (d.do === 'finish' && b.state === 'recording') {
      // To the nearest whole beat: on to it when it lies ahead, back to it when it has passed.
      const beat = this.beatOf(b);
      const want = Math.min(b.cap, Math.max(1, Math.round(b.len / beat)) * beat);
      b.after = d.play === false ? 'stopped' : 'playing';
      if (want <= b.len) this.end(b, want); else b.stopAt = want;
    } else if (d.do === 'stop' && b.state === 'playing') {
      b.state = 'stopped';
    } else if (d.do === 'clear') {
      b.wait = null;
      if (b.state === 'recording') { b.len = 0; b.gain = 0; }
      b.state = 'empty'; // the memory goes when its sound has faded (process)
    }
    this.tell();
  }

  /** The recording is `n` samples long: fade its two ends, so its seam and its start are no click. A press after the beat plays on from that late. */
  end(b, n) {
    const late = n > 0 ? (b.len - n) % n : 0;
    b.len = n;
    const fade = Math.min(SEAM, n >> 1);
    for (let i = 0; i < fade; i++) {
      const g = i / fade;
      b.l[i] *= g; b.r[i] *= g;
      b.l[n - 1 - i] *= g; b.r[n - 1 - i] *= g;
    }
    b.state = n > 0 ? b.after : 'empty';
    b.pos = b.state === 'playing' ? late : 0;
    b.gain = b.state === 'playing' && !late ? 1 : 0; // in the middle of the sound: a ramp
  }

  process(inputs, outputs) {
    const out = outputs[0];
    const outL = out[0];
    const outR = out[1] || out[0];
    const n = outL.length;
    const { banks } = this.set;
    const taken = this.set.taken;
    this.set.taken = false;
    let changed = false;
    // A start that waited for the song: in the block its beat or bar falls in, so at most half a block off.
    for (const b of banks) if (b.wait != null && b.wait < currentFrame + n / 2) { b.wait = null; this.start(b, b.waitDo); changed = true; }
    if (changed) this.tell();
    let active = false;
    for (const b of banks) if (b.state === 'recording' || (b.len > 0 && (b.state === 'playing' || b.gain > 1e-4))) active = true;
    if (!active) {
      this.duck = taken ? 0 : 1;
      for (const b of banks) if (b.state === 'empty' && b.len > 0) { b.l = b.r = null; b.len = 0; }
      return true;
    }
    const input = inputs[0] || [];
    const inL = input[0];
    const inR = input[1] || inL;
    const k = 1 - Math.exp(-1 / (0.003 * sampleRate));
    changed = false;
    for (let i = 0; i < n; i++) {
      this.duck += ((taken ? 0 : 1) - this.duck) * k;
      let l = 0, r = 0;
      for (const b of banks) {
        if (b.state === 'recording' || b.len === 0) continue;
        const want = b.state === 'playing' ? 1 : 0;
        if (!want && b.gain <= 1e-4) continue;
        b.gain += (want - b.gain) * k;
        b.lev += (b.level - b.lev) * k;
        const g = b.gain * b.lev;
        l += b.l[b.pos] * g;
        r += b.r[b.pos] * g;
        if (++b.pos >= b.len) {
          b.pos = 0;
          if (!b.loop && b.state === 'playing') { b.state = 'stopped'; b.gain = 0; changed = true; }
        }
      }
      l *= this.duck;
      r *= this.duck;
      outL[i] = l;
      outR[i] = r;
      for (const b of banks) {
        if (b.state !== 'recording') continue;
        b.l[b.len] = (inL ? inL[i] : 0) + l;
        b.r[b.len] = (inR ? inR[i] : 0) + r;
        if (++b.len >= (b.stopAt || b.cap)) { this.end(b, b.len); changed = true; }
      }
    }
    if (changed) this.tell();
    return true;
  }
}

const GRAIN_KINDS = { stretch: 1, grain: 1, crossStretch: 1 };
const CROSS_KINDS = { crossRoll: 1, crossStretch: 1, crossLowPass: 1, crossHighPass: 1 };
const ECHO_SIZE = 1 << 17; // 2.7 s at 48 kHz

class XyBankPlayer extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = (options && options.processorOptions) || {};
    this.set = bankSet(o.key || 0);
    this.on = false;
    this.mix = 0;
    // What the program and the hand give; times are seconds.
    this.p = { kind: 'end', end: 16, dir: 1, speed: 1, roll: 0, stretch: 1, pitch: 1, position: 0, grain: 0.08, bank: 1, cutoff: 1000, delay: 0.25, feedback: 0 };
    this.voices = [];
    for (let i = 0; i < 4; i++) this.voices.push({ rel: 0, lo: 0, q: 0, qs: 1, xf: 0, w: 0, src: 0, grains: [{ at: 0, t: 0, n: 0 }, { at: 0, t: 0, n: 0 }] });
    this.filters = [new Svf(), new Svf()];
    this.cut = 1000;
    this.echo = null;
    this.ew = 0;
    this.dl = 0;
    this.ring = 0; // blocks the echo still rings after the release
    this.port.onmessage = (e) => {
      const d = e.data || {};
      if (d.type !== 'set') return;
      for (const key in this.p) if (d[key] !== undefined) this.p[key] = d[key];
      if (d.on && !this.on && this.mix < 1e-4) this.start();
      this.on = !!d.on;
    };
  }

  /** The touch: every bank goes on from where it plays, or from its start. */
  start() {
    const grain = Math.max(256, Math.round(this.p.grain * sampleRate));
    this.set.banks.forEach((b, i) => {
      const v = this.voices[i];
      const at = b.state === 'playing' ? b.pos : 0;
      v.lo = this.p.roll > 0 && this.p.kind !== 'end' ? at : 0;
      v.rel = at - v.lo;
      v.src = at;
      v.xf = 0;
      v.grains[0].t = v.grains[0].n = grain;
      v.grains[1].at = at; v.grains[1].n = grain; v.grains[1].t = grain >> 1;
    });
  }

  process(inputs, outputs) {
    const out = outputs[0];
    const outL = out[0];
    const outR = out[1] || out[0];
    const n = outL.length;
    const p = this.p;
    const echoes = p.kind === 'delay';
    if (!this.on && this.mix < 1e-5 && this.ring <= 0) return true;
    this.set.taken = this.on || this.mix > 1e-3;
    const { banks } = this.set;
    const cross = CROSS_KINDS[p.kind] === 1;
    const grains = GRAIN_KINDS[p.kind] === 1;
    const rolls = p.kind === 'roll' || p.kind === 'crossRoll';
    const anyPlays = banks.some((b) => b.state === 'playing');
    // Several banks at once keep the power of one: four are not 6 dB over the music.
    let count = 0;
    if (!cross) for (const b of banks) if (b.len > 0 && (anyPlays ? b.state === 'playing' : b.state === 'stopped')) count++;
    const share = count > 1 ? 1 / Math.sqrt(count) : 1;
    const k = 1 - Math.exp(-1 / (0.005 * sampleRate));
    const speed = Math.max(0, p.speed) * (p.dir < 0.5 ? -1 : 1);
    const filtered = p.kind === 'crossLowPass' || p.kind === 'crossHighPass';
    if (filtered) {
      this.cut += (p.cutoff - this.cut) * 0.3;
      this.filters[0].set(this.cut, 0.9);
      this.filters[1].set(this.cut, 0.9);
    }
    if (echoes && !this.echo) this.echo = [new Float32Array(ECHO_SIZE), new Float32Array(ECHO_SIZE)];
    const wantDelay = Math.min(ECHO_SIZE - 2, Math.max(64, p.delay * sampleRate));
    if (!this.dl) this.dl = wantDelay;
    const glide = 1 - Math.exp(-1 / (0.15 * sampleRate));
    let top = 0;
    for (let i = 0; i < n; i++) {
      this.mix += ((this.on ? 1 : 0) - this.mix) * k;
      let l = 0, r = 0;
      for (let c = 0; c < 4; c++) {
        const b = banks[c];
        const v = this.voices[c];
        const sounds = b.len > 0 && b.state !== 'empty' && b.state !== 'recording';
        let want = 0;
        if (sounds) want = cross ? Math.sqrt(Math.max(0, 1 - Math.abs(p.bank - 1 - c))) : (anyPlays ? (b.state === 'playing' ? 1 : 0) : 1);
        v.w += (want * b.level * share - v.w) * k;
        if (!sounds || v.w < 1e-5) continue;
        const len = b.len;
        let sl = 0, sr = 0;
        if (grains) {
          v.src += p.kind === 'grain' ? 0 : 1 / Math.max(0.25, p.stretch);
          if (v.src >= len) v.src -= len;
          const src = p.kind === 'grain' ? (p.position / 100) * (len - 1) : v.src;
          for (let j = 0; j < 2; j++) {
            const gr = v.grains[j];
            if (gr.t >= gr.n) { gr.t = 0; gr.at = src; gr.n = Math.max(256, Math.round((p.kind === 'grain' ? p.grain : 0.08) * sampleRate)); }
            const win = 0.5 - 0.5 * Math.cos((2 * Math.PI * gr.t) / gr.n);
            const x = gr.at + gr.t * p.pitch;
            sl += readAt(b.l, len, x) * win;
            sr += readAt(b.r, len, x) * win;
            gr.t++;
          }
        } else {
          let size = len;
          if (p.kind === 'end') size = (len * Math.min(16, Math.max(1, p.end))) / 16;
          else if (rolls) size = Math.min(len, p.roll * sampleRate);
          size = Math.max(size, 2 * SEAM);
          v.rel += speed;
          if (v.rel >= size || v.rel < 0) {
            // Round the piece again: the old place fades out under the new one.
            v.q = v.lo + v.rel; v.qs = speed; v.xf = SEAM;
            v.rel = v.rel < 0 ? size - 1 : (v.rel - size < size ? v.rel - size : 0);
          }
          const x = v.lo + v.rel;
          sl = readAt(b.l, len, x);
          sr = readAt(b.r, len, x);
          if (v.xf > 0) {
            const old = v.xf / SEAM;
            sl = sl * (1 - old) + readAt(b.l, len, v.q) * old;
            sr = sr * (1 - old) + readAt(b.r, len, v.q) * old;
            v.q += v.qs;
            v.xf--;
          }
        }
        l += sl * v.w;
        r += sr * v.w;
      }
      l *= this.mix;
      r *= this.mix;
      if (filtered) {
        const low = p.kind === 'crossLowPass';
        this.filters[0].run(l); l = low ? this.filters[0].low : this.filters[0].high;
        this.filters[1].run(r); r = low ? this.filters[1].low : this.filters[1].high;
      }
      if (echoes) {
        this.dl += (wantDelay - this.dl) * glide;
        const at = this.ew - this.dl + ECHO_SIZE;
        const el = readAt(this.echo[0], ECHO_SIZE, at);
        const er = readAt(this.echo[1], ECHO_SIZE, at);
        const back = Math.min(0.9, Math.max(0, p.feedback));
        this.echo[0][this.ew] = l + el * back;
        this.echo[1][this.ew] = r + er * back;
        this.ew = (this.ew + 1) & (ECHO_SIZE - 1);
        l += el * 0.7;
        r += er * 0.7;
        const m = Math.max(Math.abs(el), Math.abs(er));
        if (m > top) top = m;
      }
      outL[i] = l;
      outR[i] = r;
    }
    if (echoes) {
      // About 3 s after the last echo above -100 dB the memory is empty again.
      if (this.on || top > 1e-5) this.ring = Math.ceil((3 * sampleRate) / n);
      else if (--this.ring <= 0) { this.echo[0].fill(0); this.echo[1].fill(0); }
    } else this.ring = 0;
    return true;
  }
}

/** The step of a saw or square made round, so it holds no tones above half the rate. */
function blep(t, dt) {
  if (t < dt) { const u = t / dt; return u + u - u * u - 1; }
  if (t > 1 - dt) { const u = (t - 1) / dt; return u * u + u + u + 1; }
  return 0;
}

const SYNTH_GLIDED = ['cutoff', 'width', 'depth', 'hold', 'index', 'decay', 'tone'];

class XyPadSynth extends AudioWorkletProcessor {
  constructor() {
    super();
    this.on = false;
    this.env = 0;
    // What the program and the hand give. `turn` is the length of one wave of the program's own sweep, in seconds.
    this.p = { kind: 'saw', root: 55, note: 0, cutoff: 1200, width: 0.5, depth: 1, hold: 4000, index: 2, decay: 0.99, tone: 1000, turn: 0.5, gain: 1 };
    this.s = { ...this.p }; // the same, glided
    this.bpm = 120;
    this.hz = 0;
    this.ph = 0;
    this.ph2 = 0;
    this.sub = 0;
    this.lfo = 0;
    this.gate = 0;
    this.t = 0; // samples since the touch
    this.seed = 22222;
    this.filter = new Svf();
    this.comb = new Float32Array(8192);
    this.cw = 0;
    this.damp = 0;
    this.held = 0;
    this.holdPhase = 1;
    this.port.onmessage = (e) => {
      const d = e.data || {};
      if (d.type !== 'set') return;
      for (const key in this.p) if (d[key] !== undefined) this.p[key] = d[key];
      if (d.bpm > 0) this.bpm = d.bpm;
      if (d.on && !this.on && this.env < 1e-4) {
        // From rest: straight to the place under the finger, its sweep and its beat from the start.
        this.s = { ...this.p };
        this.hz = 0; this.t = 0; this.lfo = 0; this.ph = 0; this.ph2 = 0; this.sub = 0; this.gate = 0;
        this.comb.fill(0); this.damp = 0; this.filter.a = this.filter.b = 0;
      }
      this.on = !!d.on;
    };
  }

  noise() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 2147483648 - 1;
  }

  process(inputs, outputs) {
    const out = outputs[0];
    const outL = out[0];
    const outR = out[1] || out[0];
    const n = outL.length;
    if (!this.on && this.env <= 0) return true;
    const { p, s } = this;
    const kind = p.kind;
    const want = p.root * Math.pow(2, p.note / 12);
    if (!this.hz) this.hz = want;
    const k = 1 - Math.exp(-1 / (0.008 * sampleRate));
    const fast = 1 - Math.exp(-1 / (0.002 * sampleRate));
    const up = 1 / (0.005 * sampleRate);
    const down = 1 / (0.03 * sampleRate);
    const beat = (sampleRate * 60) / this.bpm;
    const turn = Math.max(64, p.turn * sampleRate);
    for (let i = 0; i < n; i++) {
      this.env = this.on ? Math.min(1, this.env + up) : Math.max(0, this.env - down);
      this.hz += (want - this.hz) * k;
      for (let j = 0; j < SYNTH_GLIDED.length; j++) { const key = SYNTH_GLIDED[j]; s[key] += (p[key] - s[key]) * k; }
      const dt = Math.min(0.45, this.hz / sampleRate);
      this.ph += dt; if (this.ph >= 1) this.ph -= 1;
      this.lfo += 1 / turn; if (this.lfo >= 1) this.lfo -= 1;
      const ph = this.ph;
      const saw = 2 * ph - 1 - blep(ph, dt);
      let v = 0;
      if (kind === 'saw') {
        this.sub += dt / 2; if (this.sub >= 1) this.sub -= 1;
        if ((i & 15) === 0) this.filter.set(s.cutoff, 2);
        this.filter.run(saw * 0.7 + Math.sin(2 * Math.PI * this.sub) * 0.5);
        v = this.filter.low;
      } else if (kind === 'square') {
        let ph2 = ph + s.width; if (ph2 >= 1) ph2 -= 1;
        const pulse = saw - (2 * ph2 - 1 - blep(ph2, dt));
        if ((i & 15) === 0) this.filter.set(2500, 0.7);
        this.filter.run(pulse * 0.6);
        v = this.filter.low;
      } else if (kind === 'pump') {
        // Noise that swells to every beat and drops at it, as a compressor pumps under a kick drum.
        const u = (this.t % beat) / beat;
        this.gate += (1 - s.depth * Math.pow(1 - u, 3) - this.gate) * fast;
        if ((i & 15) === 0) this.filter.set(s.tone, 2.5);
        this.filter.run(this.noise());
        v = this.filter.band * this.gate * 1.6;
      } else if (kind === 'lofi') {
        // A few bits and a low sample rate: the tone is taken at `hold` Hz and rounded to 16 steps.
        this.holdPhase += s.hold / sampleRate;
        if (this.holdPhase >= 1) { this.holdPhase -= 1; this.held = Math.round((ph < 0.5 ? 0.9 : -0.9 + ph * 0.6) * 8) / 8; }
        if ((i & 15) === 0) this.filter.set(6000, 0.7);
        this.filter.run(this.held * 0.6);
        v = this.filter.low;
      } else if (kind === 'metal') {
        // Two sines bent by a third that is no harmonic of them: a bell, a pipe.
        this.ph2 += dt * 1.4142; if (this.ph2 >= 1) this.ph2 -= 1;
        this.sub += dt * 2.76; if (this.sub >= 1) this.sub -= 1;
        const bend = s.index * Math.sin(2 * Math.PI * this.ph2);
        v = Math.sin(2 * Math.PI * ph + bend) * 0.5 + Math.sin(2 * Math.PI * this.sub + bend) * 0.3;
      } else if (kind === 'siren') {
        // The pitch goes up and down half an octave each way, once per `turn`.
        const tri = 1 - 4 * Math.abs(this.lfo - 0.5);
        this.ph2 += dt * Math.pow(2, tri * 0.5); if (this.ph2 >= 1) this.ph2 -= 1;
        const a = 2 * Math.PI * this.ph2;
        v = Math.sin(a) * 0.6 + Math.sin(2 * a) * 0.12;
      } else if (kind === 'sineLfo') {
        if ((i & 15) === 0) this.filter.set(250 * Math.pow(2, (1 - Math.cos(2 * Math.PI * this.lfo)) * 2.2), 3);
        this.filter.run(saw * 0.6);
        v = this.filter.low;
      } else if (kind === 'squareLfo') {
        this.gate += ((this.lfo < 0.5 ? 1 : 0) - this.gate) * fast;
        let ph2 = ph + 0.5; if (ph2 >= 1) ph2 -= 1;
        if ((i & 15) === 0) this.filter.set(3000, 0.7);
        this.filter.run((saw - (2 * ph2 - 1 - blep(ph2, dt))) * 0.5);
        v = this.filter.low * this.gate;
      } else if (kind === 'resonator') {
        // A string of the note's length, struck by a short burst of noise at every beat.
        const u = this.t % beat;
        const strike = u < 0.01 * sampleRate ? this.noise() * (1 - u / (0.01 * sampleRate)) : 0;
        const back = readAt(this.comb, 8192, this.cw - Math.min(8000, sampleRate / this.hz) + 8192);
        this.damp = back + (this.damp - back) * 0.3;
        this.comb[this.cw] = strike + this.damp * s.decay;
        this.cw = (this.cw + 1) & 8191;
        v = back * 0.8;
      }
      this.t++;
      v *= this.env * 0.4 * p.gain;
      outL[i] = v;
      outR[i] = v;
    }
    return true;
  }
}

/**
 * Beats of 1/4, 1/8 or 1/16 press the sound down by `depth` dB at once and let it come back over the rest of the beat.
 * While the song plays the beats are the song's (the row of songClock.ts that the banks get); with the song stopped, or on
 * a deck, they run from the touch at the tempo.
 */
class XyPadPump extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = (options && options.processorOptions) || {};
    this.set = bankSet(o.key || 0);
    this.on = false;
    this.beats = 1;
    this.depth = 24;
    this.bpm = 120;
    this.place = 0; // beats
    this.song = null; // the row the place was last taken from
    this.gain = 1;
    this.port.onmessage = (e) => {
      const d = e.data || {};
      if (d.type !== 'set') return;
      if (d.beats > 0) this.beats = d.beats;
      if (d.depth >= 0) this.depth = d.depth;
      if (d.bpm > 0) this.bpm = d.bpm;
      if (d.on && !this.on) { this.place = 0; this.song = null; }
      this.on = !!d.on;
    };
  }

  process(inputs, outputs) {
    const input = inputs[0], out = outputs[0], n = out[0].length;
    const song = this.set.deck ? null : this.set.song;
    // A row is told ahead of its time, with the tempo it has from then on.
    if (!song) this.song = null;
    else if (song !== this.song && (!this.song || currentFrame >= song.time * sampleRate)) {
      this.song = song;
      this.place = song.beat + ((currentFrame / sampleRate - song.time) * song.bpm) / 60;
    }
    const step = (this.song ? this.song.bpm : this.bpm) / 60 / sampleRate;
    const down = 1 - Math.exp(-1 / (0.002 * sampleRate));
    for (let i = 0; i < n; i++) {
      let want = 1;
      if (this.on) {
        const at = this.place / this.beats;
        const left = Math.max(0, 1 - Math.max(0, at - Math.floor(at) - 0.08) / 0.8);
        want = Math.pow(10, (-this.depth * left * left) / 20);
      }
      this.gain += (want - this.gain) * down;
      this.place += step;
      for (let c = 0; c < out.length; c++) out[c][i] = input.length ? (input[c] || input[0])[i] * this.gain : 0;
    }
    return true;
  }
}

registerProcessor('xy-beat-looper', XyBeatLooper);
registerProcessor('xy-pad-space', XyPadSpace);
registerProcessor('xy-pad-limiter', XyPadLimiter);
registerProcessor('xy-pad-sum', XyPadSum);
registerProcessor('xy-pad-banks', XyPadBanks);
registerProcessor('xy-bank-player', XyBankPlayer);
registerProcessor('xy-pad-synth', XyPadSynth);
registerProcessor('xy-pad-pump', XyPadPump);
