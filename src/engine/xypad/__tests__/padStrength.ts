/**
 * How far a treated piece of music is from the plain one, as an ear would tell it: by the levels of its bands
 * over time, never by the difference of the waves (a pure phase turn is a huge difference and is not heard).
 */
import { drumLoop } from '@/test/audio/masterChainRig';

const RATE = 48000;

/** Drums, a bass, and a held chord of saw waves: something to cut up, something to filter and something to bend. */
export function drumsAndChord(seconds: number): Float32Array {
  const x = drumLoop(Math.ceil(seconds)).slice(0, Math.round(seconds * RATE));
  for (const root of [220, 261.63, 329.63, 440]) {
    for (let k = 1; k * root < 12000; k++) {
      const w = (2 * Math.PI * k * root) / RATE;
      for (let i = 0; i < x.length; i++) x[i] += (0.045 / k) * Math.sin(w * i + k * k * root);
    }
  }
  return x.map((v) => 0.75 * v) as Float32Array;
}

function power(x: Float32Array, from: number, n: number): Float64Array {
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0, j = 0; i < n; i++) {
    re[j] = (x[from + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
  }
  for (let len = 2; len <= n; len <<= 1) {
    for (let k = 0; k < len / 2; k++) {
      const c = Math.cos((-2 * Math.PI * k) / len), d = Math.sin((-2 * Math.PI * k) / len);
      for (let i = k; i < n; i += len) {
        const b = i + len / 2;
        const r = re[b] * c - im[b] * d, m = re[b] * d + im[b] * c;
        re[b] = re[i] - r; im[b] = im[i] - m;
        re[i] += r; im[i] += m;
      }
    }
  }
  const p = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) p[i] = (re[i] * re[i] + im[i] * im[i]) / (n * n);
  return p;
}

/** Mean change in dB over frames and bands. What is 45 dB under the music in both is not heard and does not count. */
function bandChange(dry: Float32Array, out: Float32Array, from: number, to: number, size: number, low: number, high: number, perOctave: number): number {
  const edges: number[] = [];
  for (let f = low; f <= high; f *= 2 ** (1 / perOctave)) edges.push(Math.round((f * size) / RATE));
  const levels = (x: Float32Array): number[] => {
    const all: number[] = [];
    for (let at = from; at + size <= to; at += size / 2) {
      const p = power(x, at, size);
      for (let b = 0; b + 1 < edges.length; b++) {
        let sum = 0;
        for (let i = edges[b]; i < Math.max(edges[b + 1], edges[b] + 1); i++) sum += p[i];
        all.push(sum);
      }
    }
    return all;
  };
  const a = levels(dry), b = levels(out);
  const total = (v: number[]): number => v.reduce((s, e) => s + e, 0);
  const gain = total(a) / Math.max(total(b), 1e-12); // the overall level is not an effect
  const floor = (total(a) / (a.length / (edges.length - 1))) * 10 ** -4.5;
  let sum = 0, count = 0;
  for (let i = 0; i < a.length; i++) {
    const was = Math.max(a[i], floor), is = Math.max(b[i] * gain, floor);
    if (was === floor && is === floor) continue;
    sum += Math.abs(10 * Math.log10(is / was));
    count++;
  }
  return count ? sum / count : 0;
}

/** `shape`: colour and rhythm, half octaves every 21 ms. `pitch`: a bend or a new note, semitones over 340 ms. */
export function strength(dry: Float32Array, out: Float32Array, fromSeconds: number, toSeconds: number): { shape: number; pitch: number } {
  const from = Math.round(fromSeconds * RATE), to = Math.round(toSeconds * RATE);
  return {
    shape: bandChange(dry, out, from, to, 2048, 60, 14000, 2),
    pitch: bandChange(dry, out, from, to, 16384, 200, 3200, 12),
  };
}
