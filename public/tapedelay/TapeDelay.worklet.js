// public/tapedelay/TapeDelay.worklet.js
// Tape echo: a feedback delay whose wear lives INSIDE the loop, so every trip
// round the loop is recorded again through the same chain and comes back
// darker and more saturated than the trip before (spec:
// thoughts/shared/plans/2026-12-02_tape-echo-degradation-spec.md, Method A).
//
//   input --+--------------------------------------------> dry
//           v
//   (input + feedback * read) -> low-pass -> saturation -> softening -> + hiss -> tape buffer
//                                                                                    |
//   read (fractional, interpolated) <------------------------------------------------+--> wet
//
// Cheap on purpose: one-pole filters, lookup-table waveshaper, block-rate
// coefficients ramped per sample, power-of-two buffer. No pow/sin/exp/random
// in the sample loop.

const LUT_SIZE = 1024;
const LUT_RANGE = 4; // curve input spans -4..+4, clamped outside
const LUT_SCALE = LUT_SIZE / (2 * LUT_RANGE);
const FEEDBACK_MAX = 0.95;
const STORE_LIMIT = 2; // hard ceiling of what is ever written to the tape
const SOFTEN_HZ = 1200; // the smoothed copy the softening blends towards
const SOFTEN_MAX = 0.7;
// Hiss is this fraction of the loop level at most. Feedback (0.95) plus this
// stays below 1, so recorded hiss can never keep the loop alive.
const HISS_MAX = 0.03;
const NOISE_SCALE = 1 / 2147483648;
const WOW_MAX_SEC = 0.003;      // slow speed drift, 0.1..1.5 Hz
const FLUTTER_MAX_SEC = 0.0003; // fast speed ripple, 3..12 Hz
const RIGHT_CUTOFF = 0.94;      // the right track is a little duller than the left
const RIGHT_WOW_PHASE = 0.25;   // and its speed errors are out of step (turns)
const RIGHT_FLUTTER_PHASE = 0.37;
const SINE_SIZE = 1024;
const SINE = new Float32Array(SINE_SIZE + 1);
for (let i = 0; i <= SINE_SIZE; i++) SINE[i] = Math.sin(2 * Math.PI * i / SINE_SIZE);
/** Sine of a phase in turns, from the table. Block rate only. */
const sine = (turns) => {
  const p = (turns - Math.floor(turns)) * SINE_SIZE;
  const i = p | 0;
  return SINE[i] + (p - i) * (SINE[i + 1] - SINE[i]);
};

// Every curve: slope 1 at zero, |f(x)| <= |x|, bounded. So the loop gain for
// small signals is the feedback amount and it only falls as the level rises.
const CURVE_FUNCTIONS = [
  /* 0 Clean      */ (x) => { const a = Math.abs(x); return a <= 1 ? x : Math.sign(x) * (1 + 0.25 * Math.tanh((a - 1) / 0.25)); },
  /* 1 Soft tape  */ (x) => 1.5 * Math.tanh(x / 1.5),
  /* 2 Warm tape  */ (x) => Math.tanh(x),
  /* 3 Hard tape  */ (x) => (Math.abs(x) >= 1.5 ? Math.sign(x) : x - (x * x * x) / 6.75),
  /* 4 Overloaded */ (x) => 0.6 * Math.tanh(x / 0.6),
];
const CURVES = CURVE_FUNCTIONS.map((fn) => {
  const lut = new Float32Array(LUT_SIZE + 2);
  for (let i = 0; i < LUT_SIZE + 2; i++) lut[i] = fn(Math.min(LUT_RANGE, (i - LUT_SIZE / 2) / LUT_SCALE));
  return lut;
});

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

class TapeDelayProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sr = sampleRate;

    // Controls, as the user sets them.
    this.p = {
      delayTime: 0.3,   // seconds, 0.01..2
      feedback: 0.4,    // 0..FEEDBACK_MAX
      mix: 0.5,         // 0..1 dry/wet
      darkness: 0.3,    // 0..1 high-frequency loss per pass
      saturation: 0.25, // 0..1 drive per pass
      curve: 2,         // index into CURVES
      softness: 0.2,    // 0..1 transient rounding per pass
      hiss: 0.1,        // 0..1 tape noise recorded per pass; 0 = none at all
      age: 0.5,         // macro: scales every wear amount (0.5 = as set); never time or feedback
      wow: 0.15,        // 0..1 slow pitch drift depth
      flutter: 0.1,     // 0..1 fast pitch ripple depth
      wowRate: 0.5,     // Hz, 0.1..1.5
      flutterRate: 6,   // Hz, 3..12
    };

    // Power-of-two tape buffer: 2 s of delay plus modulation headroom.
    let size = 1024;
    while (size < 2.2 * this.sr) size <<= 1;
    this.mask = size - 1;
    this.buf = [new Float32Array(size), new Float32Array(size)];
    this.writePos = 0;
    this.smoothDelay = this.p.delayTime * this.sr;
    this.delaySlew = 1 - Math.exp(-1 / (0.05 * this.sr)); // 50 ms glide, like a motor changing speed

    // Per-channel loop state.
    this.lp = new Float64Array(2);
    this.sm = new Float64Array(2); // softening state
    this.softK = 1 - Math.exp(-2 * Math.PI * SOFTEN_HZ / this.sr);
    // Wow and flutter: phases in turns, depths in samples (smoothed), and the
    // current read offset of each channel in samples.
    this.wowPhase = 0; this.flutterPhase = 0;
    this.wowDepth = 0; this.flutterDepth = 0;
    this.mod = new Float64Array(2);
    this.noise = new Int32Array([0x1234abcd, 0x5eed1e55]); // xorshift32, one seed a channel
    this.env = new Float64Array(2);
    this.envRelease = Math.exp(-1 / (0.15 * this.sr));

    // Smoothed coefficients (current values; targets are recomputed per block).
    this.cur = null;
    this._dirty = true;
    this._target = {};

    this.port.onmessage = (e) => {
      const d = e.data;
      if (!d) return;
      if (d.type === 'dispose') { this._disposed = true; return; } // removed: stop (process returns false)
      if (typeof d.value !== 'number' || d.value !== d.value) return;
      if (d.param in this.p) { this.p[d.param] = d.value; this._dirty = true; }
    };
  }

  /** Controls -> loop coefficients. Runs when a control changed, never per sample. */
  _targets() {
    const p = this.p, t = this._target;
    // Age scales the wear amounts only: 0 = a clean digital repeat, 0.5 = as set, 1 = doubled.
    const age = 2 * clamp(p.age, 0, 1);
    const worn = (v) => clamp(clamp(v, 0, 1) * age, 0, 1);
    const darkness = worn(p.darkness);
    const saturation = worn(p.saturation);
    t.soft = SOFTEN_MAX * worn(p.softness);
    t.hiss = HISS_MAX * worn(p.hiss);
    const cutoff = Math.min(16000 * Math.pow(2, -4.5 * darkness), 0.45 * this.sr);
    t.fb = clamp(p.feedback, 0, FEEDBACK_MAX);
    t.mix = clamp(p.mix, 0, 1);
    // A one-pole at 16 kHz still darkens every pass, so darkness 0 (and Age 0) opens the
    // filter fully: no high loss at all. It fades in over the first tenth of the range.
    const open = Math.max(0, 1 - 10 * darkness);
    const kL = 1 - Math.exp(-2 * Math.PI * cutoff / this.sr);
    const kR = 1 - Math.exp(-2 * Math.PI * cutoff * RIGHT_CUTOFF / this.sr);
    t.lpL = kL + open * (1 - kL);
    t.lpR = kR + open * (1 - kR);
    t.drive = 1 + 5 * saturation;
    t.satMix = Math.min(1, saturation * 10);
    const lut = CURVES[clamp(Math.round(p.curve), 0, CURVES.length - 1)];
    if (this.lut && lut !== this.lut) this.oldLut = this.lut; // crossfade over the next block
    this.lut = lut;
    this.delayTarget = clamp(p.delayTime, 0.01, 2) * this.sr;
    this.wowDepthTarget = WOW_MAX_SEC * this.sr * worn(p.wow);
    this.flutterDepthTarget = FLUTTER_MAX_SEC * this.sr * worn(p.flutter);
    this.wowInc = clamp(p.wowRate, 0.1, 1.5) / this.sr;
    this.flutterInc = clamp(p.flutterRate, 3, 12) / this.sr;
    this._dirty = false;
    // First block: start at the set time, no glide from the default.
    if (!this.cur) { this.cur = { ...t }; this.smoothDelay = this.delayTarget; }
  }

  process(inputs, outputs) {
    if (this._disposed) return false;
    const input = inputs[0];
    const output = outputs[0];
    if (!output || !output[0]) return true;
    const outL = output[0];
    const outR = output[1] || output[0];
    const len = outL.length;
    const silent = !input || !input[0];
    const inL = silent ? null : input[0];
    const inR = silent ? null : (input[1] || input[0]);

    if (this._dirty) this._targets();
    const c = this.cur, t = this._target;

    // Safety: a loop that is running hot gets less feedback until it settles.
    const hot = Math.max(this.env[0], this.env[1]);
    const fbTarget = hot > 1 ? t.fb / hot : t.fb;

    const inv = 1 / len;
    const dFb = (fbTarget - c.fb) * inv, dMix = (t.mix - c.mix) * inv;
    const dLpL = (t.lpL - c.lpL) * inv, dLpR = (t.lpR - c.lpR) * inv;
    const dDrive = (t.drive - c.drive) * inv, dSatMix = (t.satMix - c.satMix) * inv;
    const dSoft = (t.soft - c.soft) * inv, dHiss = (t.hiss - c.hiss) * inv;
    const noisy = c.hiss > 0 || t.hiss > 0; // hiss at 0 adds nothing, not even a rounding error
    const softK = this.softK;
    let smL = this.sm[0], smR = this.sm[1], nL = this.noise[0], nR = this.noise[1];
    let soft = c.soft, hiss = c.hiss;

    const mask = this.mask, bufL = this.buf[0], bufR = this.buf[1], lut = this.lut;
    // A curve change fades from the old curve to the new one across this block.
    const oldLut = this.oldLut || lut;
    let fade = this.oldLut ? 0 : 1;
    const dFade = (1 - fade) * inv;
    this.oldLut = null;
    // Wow and flutter: one table lookup a block, ramped per sample.
    this.wowPhase = (this.wowPhase + this.wowInc * len) % 1;
    this.flutterPhase = (this.flutterPhase + this.flutterInc * len) % 1;
    this.wowDepth += 0.05 * (this.wowDepthTarget - this.wowDepth);
    this.flutterDepth += 0.05 * (this.flutterDepthTarget - this.flutterDepth);
    if (this.wowDepth < 1e-6 && this.wowDepthTarget === 0) this.wowDepth = 0;
    if (this.flutterDepth < 1e-6 && this.flutterDepthTarget === 0) this.flutterDepth = 0;
    let modL = this.mod[0], modR = this.mod[1];
    const dModL = (this.wowDepth * sine(this.wowPhase) + this.flutterDepth * sine(this.flutterPhase) - modL) * inv;
    const dModR = (this.wowDepth * sine(this.wowPhase + RIGHT_WOW_PHASE) + this.flutterDepth * sine(this.flutterPhase + RIGHT_FLUTTER_PHASE) - modR) * inv;
    const longest = mask - 2;
    const slew = this.delaySlew, delayTarget = this.delayTarget, rel = this.envRelease;
    let w = this.writePos, delay = this.smoothDelay;
    let lpL = this.lp[0], lpR = this.lp[1], envL = this.env[0], envR = this.env[1];
    let fb = c.fb, mix = c.mix, kL = c.lpL, kR = c.lpR, drive = c.drive, satMix = c.satMix;

    for (let i = 0; i < len; i++) {
      fb += dFb; mix += dMix; kL += dLpL; kR += dLpR; drive += dDrive; satMix += dSatMix; soft += dSoft;
      // The tape changes speed like a motor: at most half speed up or down.
      const move = (delayTarget - delay) * slew;
      delay += move > 0.5 ? 0.5 : move < -0.5 ? -0.5 : move;
      fade += dFade;

      // Read the tape (fractional position, linear interpolation).
      // The read point of each channel is kept inside the buffer whatever the wobble does.
      modL += dModL; modR += dModR;
      let d = delay + modL;
      let rp = w - (d < 2 ? 2 : d > longest ? longest : d);
      let i0 = Math.floor(rp);
      let a = i0 & mask;
      const readL = bufL[a] + (rp - i0) * (bufL[(i0 + 1) & mask] - bufL[a]);
      d = delay + modR;
      rp = w - (d < 2 ? 2 : d > longest ? longest : d);
      i0 = Math.floor(rp);
      a = i0 & mask;
      const readR = bufR[a] + (rp - i0) * (bufR[(i0 + 1) & mask] - bufR[a]);

      const xL = silent ? 0 : inL[i];
      const xR = silent ? 0 : inR[i];

      // Record: input plus what came back, through the wear chain.
      lpL += kL * (xL + fb * readL - lpL);
      lpR += kR * (xR + fb * readR - lpR);

      let p = lpL * drive * LUT_SCALE + LUT_SIZE / 2;
      p = p < 0 ? 0 : p > LUT_SIZE ? LUT_SIZE : p;
      let j = p | 0;
      let shaped = lut[j] + (p - j) * (lut[j + 1] - lut[j]);
      if (fade < 1) shaped = oldLut[j] + (p - j) * (oldLut[j + 1] - oldLut[j]) + fade * (shaped - oldLut[j] - (p - j) * (oldLut[j + 1] - oldLut[j]));
      let yL = lpL + satMix * (shaped / drive - lpL);
      p = lpR * drive * LUT_SCALE + LUT_SIZE / 2;
      p = p < 0 ? 0 : p > LUT_SIZE ? LUT_SIZE : p;
      j = p | 0;
      shaped = lut[j] + (p - j) * (lut[j + 1] - lut[j]);
      if (fade < 1) shaped = oldLut[j] + (p - j) * (oldLut[j + 1] - oldLut[j]) + fade * (shaped - oldLut[j] - (p - j) * (oldLut[j + 1] - oldLut[j]));
      let yR = lpR + satMix * (shaped / drive - lpR);

      // Softening: blend towards a smoothed copy, so peaks round off a little more each pass.
      smL += softK * (yL - smL);
      smR += softK * (yR - smR);
      yL += soft * (smL - yL);
      yR += soft * (smR - yR);

      // Hiss rides on the loop level (silent tape in, silent tape out) and is
      // recorded, so it builds up with every pass.
      if (noisy) {
        hiss += dHiss;
        nL ^= nL << 13; nL ^= nL >>> 17; nL ^= nL << 5;
        nR ^= nR << 13; nR ^= nR >>> 17; nR ^= nR << 5;
        yL += hiss * (envL > 1 ? 1 : envL) * nL * NOISE_SCALE;
        yR += hiss * (envR > 1 ? 1 : envR) * nR * NOISE_SCALE;
      }

      // Nothing above the ceiling and no NaN ever reaches the tape.
      if (!(yL <= STORE_LIMIT && yL >= -STORE_LIMIT)) { yL = yL > STORE_LIMIT ? STORE_LIMIT : yL < -STORE_LIMIT ? -STORE_LIMIT : 0; if (lpL !== lpL) lpL = 0; if (smL !== smL) smL = 0; }
      if (!(yR <= STORE_LIMIT && yR >= -STORE_LIMIT)) { yR = yR > STORE_LIMIT ? STORE_LIMIT : yR < -STORE_LIMIT ? -STORE_LIMIT : 0; if (lpR !== lpR) lpR = 0; if (smR !== smR) smR = 0; }

      const aL = yL < 0 ? -yL : yL, aR = yR < 0 ? -yR : yR;
      envL = aL > envL ? aL : envL * rel;
      envR = aR > envR ? aR : envR * rel;

      bufL[w] = yL;
      bufR[w] = yR;
      w = (w + 1) & mask;

      outL[i] = xL + mix * (readL - xL);
      if (outR !== outL) outR[i] = xR + mix * (readR - xR);
    }

    // Keep the states out of the denormal range once the echoes are gone.
    this.lp[0] = lpL > -1e-18 && lpL < 1e-18 ? 0 : lpL;
    this.lp[1] = lpR > -1e-18 && lpR < 1e-18 ? 0 : lpR;
    this.sm[0] = smL > -1e-18 && smL < 1e-18 ? 0 : smL;
    this.sm[1] = smR > -1e-18 && smR < 1e-18 ? 0 : smR;
    this.noise[0] = nL; this.noise[1] = nR;
    this.env[0] = envL < 1e-18 ? 0 : envL;
    this.env[1] = envR < 1e-18 ? 0 : envR;
    this.writePos = w;
    this.smoothDelay = delay;
    this.mod[0] = modL; this.mod[1] = modR;
    c.fb = fbTarget; c.mix = t.mix; c.lpL = t.lpL; c.lpR = t.lpR; c.drive = t.drive; c.satMix = t.satMix; c.soft = t.soft; c.hiss = t.hiss;
    return true;
  }
}

// Read by the tests.
TapeDelayProcessor.CURVES = CURVES;
TapeDelayProcessor.LUT_RANGE = LUT_RANGE;

registerProcessor('tape-delay-processor', TapeDelayProcessor);
