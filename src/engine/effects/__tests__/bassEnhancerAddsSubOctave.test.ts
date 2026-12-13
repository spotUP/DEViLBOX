/**
 * "Does the bass enhancer master fx work? I hear no difference when I pull its knobs" (owner, 2026-12-12).
 *
 * Its octave divider started at phase 0 and flipped it with `phase = -phase` on every zero crossing:
 * -0 >= 0 stays true, so the "sub square" was +envelope forever - a positive DC offset that follows the
 * bass level, nothing audible. Measured on the old WASM, 60 Hz sine at amount 1 vs 0: 30 Hz sub
 * +0.0 dB, 20-250 Hz band (DC removed) +0.0 dB; only the mean moved. Runs the real BassEnhancer WASM.
 */
import { describe, it, expect } from 'vitest';
import { loadWasmEffect, goertzel, noiseSource } from './wasmEffectHarness';
import { fft } from '@/components/instruments/curves/spectrumMath';

const SR = 48000;
const N = 96000;

async function run(params: Record<string, number>, x: Float32Array): Promise<Float32Array> {
  const { m, heap } = await loadWasmEffect('bass-enhancer', 'BassEnhancer');
  const h = m._bass_enhancer_create(SR);
  for (const [k, v] of Object.entries(params)) m[`_bass_enhancer_set_${k}`](h, v);
  const bytes = N * 4;
  const iL = m._malloc(bytes), iR = m._malloc(bytes), oL = m._malloc(bytes), oR = m._malloc(bytes);
  heap().set(x, iL >> 2); heap().set(x, iR >> 2);
  for (let off = 0; off < N; off += 128) m._bass_enhancer_process(h, iL + off * 4, iR + off * 4, oL + off * 4, oR + off * 4, 128);
  return heap().slice((oL >> 2) + N / 2, (oL >> 2) + N); // second half: settled
}

/** Power in [lo, hi) Hz in dB, mean removed (a DC offset is not bass). */
function bandDb(y: Float32Array, lo: number, hi: number): number {
  let n = 1; while (n < y.length) n *= 2;
  const mean = y.reduce((a, v) => a + v, 0) / y.length;
  const re = new Float64Array(n), im = new Float64Array(n);
  y.forEach((v, i) => { re[i] = v - mean; });
  fft(re, im);
  let e = 0;
  for (let k = 1; k < n / 2; k++) { const f = (k * SR) / n; if (f >= lo && f < hi) e += re[k] ** 2 + im[k] ** 2; }
  return 10 * Math.log10(e + 1e-30);
}

const db = (a: number) => 20 * Math.log10(a + 1e-12);
const sine = (f: number, amp = 0.5) => Float32Array.from({ length: N }, (_, i) => amp * Math.sin((2 * Math.PI * f * i) / SR));
const pink = () => { const s = noiseSource('pink', 7); return Float32Array.from({ length: N }, () => 0.3 * s()); };

describe('BassEnhancer', () => {
  it('adds an octave-below sub to a 60 Hz bass at amount 1 (at least 12 dB over amount 0)', async () => {
    const x = sine(60);
    const off = await run({ frequency: 150, amount: 0, drive: 0, mix: 1 }, x);
    const on = await run({ frequency: 150, amount: 1, drive: 0, mix: 1 }, x);
    const subOff = db(goertzel(off, 30)), subOn = db(goertzel(on, 30));
    console.log(`60 Hz: sub 30 Hz ${subOff.toFixed(1)} -> ${subOn.toFixed(1)} dB, 20-250 Hz ${bandDb(off, 20, 250).toFixed(1)} -> ${bandDb(on, 20, 250).toFixed(1)} dB`);
    expect(subOn - subOff).toBeGreaterThan(12);
  });

  it('raises the 20-250 Hz band of pink noise at amount 1 by at least 1 dB, and amount 0 leaves it unchanged', async () => {
    const x = pink();
    const off = await run({ frequency: 150, amount: 0, drive: 0, mix: 1 }, x);
    const on = await run({ frequency: 150, amount: 1, drive: 0, mix: 1 }, x);
    const inDb = bandDb(x.slice(N / 2), 20, 250);
    console.log(`pink: 20-250 Hz in ${inDb.toFixed(1)}, amount 0 ${bandDb(off, 20, 250).toFixed(1)}, amount 1 ${bandDb(on, 20, 250).toFixed(1)} dB`);
    expect(Math.abs(bandDb(off, 20, 250) - inDb)).toBeLessThan(0.1);
    expect(bandDb(on, 20, 250) - inDb).toBeGreaterThan(1);
  });

  it('drive and frequency change the output', async () => {
    const x = sine(120);
    const base = await run({ frequency: 150, amount: 1, drive: 0, mix: 1 }, x);
    const driven = await run({ frequency: 150, amount: 1, drive: 1, mix: 1 }, x);
    const low = await run({ frequency: 60, amount: 1, drive: 0, mix: 1 }, x);
    const s = (y: Float32Array) => [60, 120, 240, 360].map((f) => db(goertzel(y, f)).toFixed(1)).join(' / ');
    console.log(`120 Hz, dB at 60/120/240/360: base ${s(base)} | drive 1 ${s(driven)} | frequency 60 ${s(low)}`);
    expect(Math.abs(db(goertzel(driven, 60)) - db(goertzel(base, 60)))).toBeGreaterThan(1);
    expect(Math.abs(db(goertzel(low, 60)) - db(goertzel(base, 60)))).toBeGreaterThan(1);
  });
});
