/**
 * Fit Loop and Crossfade Loop (src/lib/audio/loopFit.ts): a badly placed loop gets a seam with no
 * audible step, on a synthetic sine and on real MOD samples, and the crossfade touches only its fade.
 */
import { it, expect, describe } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fitLoop, crossfadeLoop, crossfadeFrames, is8BitData } from '@/lib/audio/loopFit';

function sine(frames: number, period: number): Float32Array {
  const x = new Float32Array(frames);
  for (let i = 0; i < frames; i++) x[i] = 0.8 * Math.sin((2 * Math.PI * i) / period);
  return x;
}

it('fits a sine loop that wraps mid-cycle to a seam under 0.01', () => {
  const x = sine(8000, 100.37);
  // 1000 -> 3040 is 20.3 cycles: the wrap jumps most of the way across the wave.
  const fit = fitLoop(x, 1000, 3040);
  expect(fit.before.jump).toBeGreaterThan(0.5);
  expect(fit.after.jump).toBeLessThan(0.01);
  expect(fit.after.slope).toBeLessThan(0.01);
  expect(Math.abs(fit.period - 100.37)).toBeLessThan(0.5);
  expect(Math.abs(fit.start - 1000)).toBeLessThanOrEqual(512);
});

it('keeps both points even when asked (Amiga word offsets)', () => {
  const x = sine(8000, 64);
  const fit = fitLoop(x, 1001, 3041, { even: true });
  expect(fit.start % 2).toBe(0);
  expect(fit.end % 2).toBe(0);
  expect(fit.after.jump).toBeLessThan(0.01);
});

it('leaves a loop that is already seamless where it is', () => {
  const x = sine(8000, 100);
  const fit = fitLoop(x, 1000, 3000);
  expect([fit.start, fit.end]).toEqual([1000, 3000]);
});

/** Looped samples of a 31-instrument MOD as n/128 floats, with loop points in frames. */
function modLoopedSamples(path: string): Array<{ index: number; data: Float32Array; start: number; end: number }> {
  const b = readFileSync(path);
  let patterns = 0;
  for (let i = 0; i < 128; i++) patterns = Math.max(patterns, b[952 + i] + 1);
  let at = 1084 + patterns * 1024;
  const out: Array<{ index: number; data: Float32Array; start: number; end: number }> = [];
  for (let s = 0; s < 31; s++) {
    const h = 20 + s * 30;
    const length = b.readUInt16BE(h + 22) * 2, start = b.readUInt16BE(h + 26) * 2, loopLen = b.readUInt16BE(h + 28) * 2;
    if (loopLen > 2 && start + loopLen <= length) {
      const data = new Float32Array(length);
      for (let i = 0; i < length; i++) data[i] = b.readInt8(at + i) / 128;
      out.push({ index: s + 1, data, start, end: start + loopLen });
    }
    at += length;
  }
  return out;
}

it('fits loops in "a sleep so deep.mod" on even frames: the authored one gets a closer match, a misplaced one is repaired', () => {
  const samples = modLoopedSamples(resolve(__dirname, '../../../../public/data/songs/mod/a sleep so deep.mod'));
  expect(samples.length).toBeGreaterThan(0);
  const show = (tag: string, index: number, from: number[], fit: ReturnType<typeof fitLoop>) =>
    console.log(`[loopFit] sample ${index} ${tag}: ${from.join('-')} jump ${fit.before.jump.toFixed(4)} slope ${fit.before.slope.toFixed(4)} mismatch ${fit.before.mismatch.toFixed(4)}`
      + ` -> ${fit.start}-${fit.end} jump ${fit.after.jump.toFixed(4)} slope ${fit.after.slope.toFixed(4)} mismatch ${fit.after.mismatch.toFixed(4)} period ${fit.period.toFixed(1)}`);
  for (const s of samples) {
    const authored = fitLoop(s.data, s.start, s.end, { even: true });
    show('authored', s.index, [s.start, s.end], authored);
    expect(authored.start % 2).toBe(0);
    expect(authored.end % 2).toBe(0);
    expect(authored.after.mismatch).toBeLessThanOrEqual(authored.before.mismatch + 1e-9);

    // A user-placed loop: the end dragged 130 frames short, about half a cycle of this sample.
    const badEnd = s.end - 130;
    const fit = fitLoop(s.data, s.start, badEnd, { even: true });
    show('misplaced', s.index, [s.start, badEnd], fit);
    expect(fit.before.mismatch).toBeGreaterThan(0.5);
    expect(fit.after.mismatch).toBeLessThan(fit.before.mismatch * 0.25);
    expect(fit.after.jump).toBeLessThan(fit.before.jump * 0.25);
    expect(fit.after.jump).toBeLessThanOrEqual(3 / 128);
  }
});

it('crossfade changes only the fade region, wraps seamlessly, and keeps 8-bit data 8-bit', () => {
  const x = new Float32Array(4000);
  let seed = 1;
  for (let i = 0; i < x.length; i++) { seed = (seed * 16807) % 2147483647; x[i] = Math.round(((seed / 2147483647) * 2 - 1) * 100) / 128; }
  expect(is8BitData(x)).toBe(true);
  const start = 1000, end = 3000, n = 200;
  const y = crossfadeLoop(x, start, end, n);
  for (let i = 0; i < x.length; i++) {
    if (i < end - n || i >= end) expect(y[i]).toBe(x[i]);
  }
  expect(is8BitData(y)).toBe(true);
  // The last loop frame is now (almost) the frame before the loop start, so the wrap is the original wave.
  expect(Math.abs(y[end - 1] - x[start - 1])).toBeLessThan(2 / 128);
  expect(y.subarray(end - n, end)).not.toEqual(x.subarray(end - n, end));
  // No audio before the loop start: nothing to fade from, nothing changes.
  expect(crossfadeFrames(0, 3000, 200)).toBe(0);
  expect(crossfadeLoop(x, 0, 3000, 200)).toEqual(x);
});

describe('autoCrossfadeMs', () => {
  it('keeps a chip-length loop fade short and gives a long sustain loop a long fade', async () => {
    const { autoCrossfadeMs } = await import('../loopFit');
    expect(autoCrossfadeMs(32, 64, 8363)).toBe(1);
    expect(autoCrossfadeMs(22050, 66150, 44100)).toBe(250);
    expect(autoCrossfadeMs(11025, 33075, 44100)).toBe(125);
  });
});

describe('findSustainLoop level match', () => {
  it('picks two loop points with the same loudness on a swelling sustain', async () => {
    const { findSustainLoop } = await import('../loopFit');
    const sr = 22050, n = sr * 2;
    // 220 Hz tone, envelope: attack, dip to 0.4 at 35%, swell to 1 at 65%, fade to 0.4 at the end.
    const env = (t: number) => (t < 0.05 ? t / 0.05 : t < 0.35 ? 1 - 0.6 * (t - 0.05) / 0.3 : t < 0.65 ? 0.4 + 0.6 * (t - 0.35) / 0.3 : 1 - 0.6 * (t - 0.65) / 0.35);
    const x = new Float32Array(n);
    for (let i = 0; i < n; i++) x[i] = env(i / n) * Math.sin(2 * Math.PI * 220 * i / sr);
    const { start, end } = findSustainLoop(x, sr);
    const rms = (a: number, b: number) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / (b - a)); };
    const w = Math.round(sr * 0.05);
    const db = Math.abs(20 * Math.log10(rms(start, start + w) / rms(end - w, end)));
    expect(db).toBeLessThan(1);
  });
});
