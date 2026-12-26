/**
 * Measuring for the riddim softsynth conversions: a ProTracker sample as Paula plays it at a note, beside a render
 * of the softsynth, as numbers. No sound is made. Shared by fit.mjs (single notes, offline engine) and
 * song-compare.mjs (whole song renders). See README.md.
 */
import fs from 'node:fs';

export const SR = 44100;
export const PAL_CLOCK = 3546895;
export const PERIODS = [856, 808, 762, 720, 678, 640, 604, 570, 538, 508, 480, 453, 428, 404, 381, 360, 339, 320, 302, 285, 269, 254, 240, 226, 214, 202, 190, 180, 170, 160, 151, 143, 135, 127, 120, 113];
const NAMES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
/** 'G-2' (ProTracker name) -> period. */
export const periodOf = (name) => PERIODS[NAMES.indexOf(name.slice(0, 2)) + 12 * (Number(name[2]) - 1)];
export const db = (x) => 20 * Math.log10(x + 1e-12);

/** The sample at `period`, `seconds` long, at SR: sample-and-hold as Paula outputs it, the loop repeated, level volume/64. */
export function paula(bytes, { period, seconds, loopStart = 0, loopLength = 0, volume = 64 }) {
  const rate = PAL_CLOCK / period, out = new Float32Array(Math.round(seconds * SR));
  for (let i = 0; i < out.length; i++) {
    let p = Math.floor(i * rate / SR);
    if (p >= bytes.length) { if (loopLength <= 2) break; p = loopStart + (p - bytes.length) % loopLength; }
    // A loop end before the sample end (ProTracker plays to loop end, then loops).
    else if (loopLength > 2 && p >= loopStart + loopLength) p = loopStart + (p - loopStart) % loopLength;
    const v = bytes[p];
    out[i] = (v > 127 ? v - 256 : v) / 128 * volume / 64;
  }
  return out;
}

export const readF32 = (file) => { const b = fs.readFileSync(file); return new Float32Array(b.buffer, b.byteOffset, b.byteLength >> 2).slice(); };
export const rms = (x, a = 0, b = x.length) => { let e = 0; for (let i = a; i < b; i++) e += x[i] * x[i]; return Math.sqrt(e / Math.max(1, b - a)); };
/** First frame above 5 % of the peak. */
export const onset = (x) => { let p = 0; for (const v of x) p = Math.max(p, Math.abs(v)); return Math.max(0, x.findIndex((v) => Math.abs(v) > 0.05 * p)); };

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len;
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const wr = Math.cos(ang * k), wi = Math.sin(ang * k), a = i + k, b = a + len / 2;
      const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
    }
  }
}
/** Power spectrum of a Hann window of `n` frames from `at`. */
export function spectrum(x, at, n) {
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = (x[at + i] ?? 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n));
  fft(re, im);
  return Float64Array.from({ length: n / 2 }, (_, k) => re[k] * re[k] + im[k] * im[k]);
}
/** Third-octave band levels (dB) from 31 Hz to 16 kHz. */
export function bands(x, at, n) {
  const p = spectrum(x, at, n), out = [];
  for (let c = 31.25; c < 17000; c *= 2 ** (1 / 3)) {
    const lo = c / 2 ** (1 / 6), hi = c * 2 ** (1 / 6);
    let e = 0;
    for (let k = Math.max(1, Math.ceil(lo * n / SR)); k <= Math.min(n / 2 - 1, Math.floor(hi * n / SR)); k++) e += p[k];
    out.push(10 * Math.log10(e / (n * n) + 1e-14));
  }
  return out;
}

/** Fundamental (Hz) of a window by normalised autocorrelation, and its clarity 0..1; [0, 0] when none. */
export function f0(x, at, n, lo = 25, hi = 2500) {
  const minL = Math.floor(SR / hi), maxL = Math.min(n >> 1, Math.floor(SR / lo));
  const ac = new Float64Array(maxL + 2);
  for (let l = minL - 1; l <= maxL + 1; l++) {
    let s = 0, e1 = 0, e2 = 0;
    for (let i = 0; i < n - l; i++) { const a = x[at + i] ?? 0, b = x[at + i + l] ?? 0; s += a * b; e1 += a * a; e2 += b * b; }
    ac[l] = s / Math.sqrt(e1 * e2 + 1e-18);
  }
  let top = 0;
  for (let l = minL; l <= maxL; l++) top = Math.max(top, ac[l]);
  // The first peak near the highest one: a later peak is a multiple of the period.
  for (let l = minL; l <= maxL; l++) if (ac[l] > ac[l - 1] && ac[l] >= ac[l + 1] && ac[l] > 0.9 * top && ac[l] > 0.5) {
    const d = (ac[l - 1] - ac[l + 1]) / (2 * (ac[l - 1] - 2 * ac[l] + ac[l + 1]) || 1);
    return [SR / (l + d), ac[l]];
  }
  return [0, 0];
}
/** Pitch from the zero crossings in [a, b): for a swept sine (kick). */
export function zeroCrossHz(x, a, b) {
  const at = [];
  for (let i = Math.max(1, a); i < b; i++) if ((x[i] >= 0) !== (x[i - 1] >= 0)) at.push(i - x[i] / (x[i] - x[i - 1]));
  return at.length < 2 ? 0 : (at.length - 1) * SR / (2 * (at[at.length - 1] - at[0]));
}
const median = (v) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };

/**
 * Render against target, both starting at their onsets. Returns
 *   level: render RMS minus target RMS (dB) over the target's length
 *   env: mean absolute difference (dB) of the RMS per frame, level offset removed, frames within 40 dB of the target's loudest
 *   spec: mean absolute difference (dB) of third-octave bands per frame, level offset removed, bands within 40 dB of the frame's loudest
 *   cents: render pitch against target pitch (median of the clear frames); null when the target has no clear pitch
 *   early / late cents: the same from zero crossings in 5..35 ms and 60..140 ms (pitch sweeps)
 */
export function compare(target, render, { frame = 1024, pitchWindow = 4096, tonal = true } = {}) {
  const t = target.subarray(onset(target)), r = render.subarray(onset(render));
  const n = Math.min(t.length, r.length);
  const te = [], re = [];
  for (let o = 0; o + frame <= n; o += frame / 2) { te.push(db(rms(t, o, o + frame))); re.push(db(rms(r, o, o + frame))); }
  const loud = Math.max(...te);
  // Only where the target sounds; the level is the difference over that part, and nothing counts below 50 dB under the top.
  const used = te.map((v, i) => i).filter((i) => te[i] > loud - 40);
  const span = [used[0] * frame / 2, used.at(-1) * frame / 2 + frame];
  const level = db(rms(r, ...span)) - db(rms(t, ...span));
  const env = used.reduce((s, i) => s + Math.abs(Math.max(re[i] - level, loud - 50) - te[i]), 0) / Math.max(1, used.length);
  let sd = 0, sn = 0;
  for (const i of used) {
    const tb = bands(t, i * frame / 2, frame), rb = bands(r, i * frame / 2, frame), top = Math.max(...tb);
    tb.forEach((v, k) => { if (v > top - 40) { sd += Math.abs(Math.max(rb[k] - level, top - 50) - v); sn++; } });
  }
  const pitch = (x) => { const f = []; for (let o = 0; o + pitchWindow <= n; o += pitchWindow / 2) { const [hz, c] = f0(x, o, pitchWindow); if (c > 0.85) f.push(hz); } return median(f); };
  const tp = tonal ? pitch(t) : 0, rp = tonal ? pitch(r) : 0;
  const cents = (a, b) => (a > 0 && b > 0 ? Math.round(12000 * Math.log2(b / a)) / 10 : null);
  const ms = (v) => Math.round(v * SR / 1000);
  return {
    level: +level.toFixed(1), env: +env.toFixed(1), spec: +(sd / Math.max(1, sn)).toFixed(1), targetHz: +tp.toFixed(1), renderHz: +rp.toFixed(1), cents: cents(tp, rp),
    early: cents(zeroCrossHz(t, ms(5), ms(35)), zeroCrossHz(r, ms(5), ms(35))), late: cents(zeroCrossHz(t, ms(60), ms(140)), zeroCrossHz(r, ms(60), ms(140))),
  };
}
/** What a target is: level per 10 ms, zero-crossing pitch per 20 ms, band levels at 3 times. For choosing a synth. */
export function describe(x) {
  const t = x.subarray(onset(x)), ms = (v) => Math.round(v * SR / 1000), row = [];
  for (let a = 0; a + ms(20) <= t.length && a < ms(400); a += ms(20)) row.push(`${a * 1000 / SR | 0}ms ${db(rms(t, a, a + ms(20))).toFixed(0)}dB zc${zeroCrossHz(t, a, a + ms(20)).toFixed(0)}`);
  const b = [0, ms(50), ms(150)].filter((a) => a + 2048 <= t.length + 1024).map((a) => bands(t, a, 2048).map((v) => v.toFixed(0)).join(' '));
  return row.join(' | ') + '\nbands 31Hz..16k (third octaves) at 0/50/150 ms:\n' + b.join('\n');
}
