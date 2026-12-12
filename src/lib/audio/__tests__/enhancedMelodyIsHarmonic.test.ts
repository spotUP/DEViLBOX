/**
 * Enhance All Samples on "a sleep so deep.mod" made the melody (jstbell3, jstpiano3) sound metallic
 * (owner, 2026-12-12). Measured: the "regrown" band above the 8287 Hz sample's Nyquist was the linear
 * upsampler's mirror images, which land between the harmonics when rate / f0 is not an integer
 * (jstbell3: 32.5), boosted 16 dB. This asserts the regrown band now sits on the note's harmonics, and
 * that the metric does catch mirror images (negative control). Real model, real song samples.
 */
import { it, expect, vi } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { extendBandwidth, linearResample, bweLength, BWE_RATE, REGROWN_BOOST_DB } from '@/lib/audio/bandwidthExtension';
import { fft } from '@/components/instruments/curves/spectrumMath';
import { harmonicity } from '@/bridge/analysis/SampleSpectrum';

const ROOT = resolve(__dirname, '../../../..');
const MODEL = resolve(ROOT, 'public/models/enhancement/hifi-gan-bwe-05.onnx');
const N = 8192, BIN = BWE_RATE / N;

/** Hann-windowed power spectrum, averaged over half-overlapping frames. */
function spectrum(y: Float32Array): Float64Array {
  const P = new Float64Array(N / 2);
  for (let s = 0; s + N <= y.length; s += N / 2) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = y[s + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
    fft(re, im);
    for (let k = 0; k < N / 2; k++) P[k] += re[k] ** 2 + im[k] ** 2;
  }
  return P;
}

/** Share of the energy in lo..hi Hz within two bins of a multiple of f0. */
function harmonicShare(P: Float64Array, f0: number, lo: number, hi: number): number {
  let t = 0, h = 0;
  for (let k = Math.ceil(lo / BIN); k < hi / BIN; k++) {
    t += P[k];
    if (Math.abs(k * BIN - Math.round((k * BIN) / f0) * f0) <= 2 * BIN) h += P[k];
  }
  return h / t;
}

it.skipIf(!existsSync(MODEL))('regrows the melody samples on their harmonics, not on mirror images', async () => {
  vi.spyOn(document.head, 'appendChild').mockImplementation((node: Node) => {
    queueMicrotask(() => (node as HTMLScriptElement).onload?.(new Event('load')));
    return node;
  });
  const wasmBinary = readFileSync(resolve(ROOT, 'public/openmpt/OpenMPTSoundlib.wasm'));
  (0, eval)(readFileSync(resolve(ROOT, 'public/openmpt/OpenMPTSoundlib.js'), 'utf8') + '\n;globalThis.__osl = createOpenMPTSoundlib;');
  const real = (globalThis as unknown as { __osl: (o: object) => Promise<unknown> }).__osl;
  (globalThis as unknown as Record<string, unknown>).createOpenMPTSoundlib = (o: object) => real({ ...o, wasmBinary });
  const ortPath: string = resolve(ROOT, 'node_modules/onnxruntime-web/dist/ort.wasm.min.mjs');
  const ort = (await import(/* @vite-ignore */ ortPath)) as typeof import('onnxruntime-web/wasm');
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = resolve(ROOT, 'node_modules/onnxruntime-web/dist') + '/';
  const session = await ort.InferenceSession.create(new Uint8Array(readFileSync(MODEL)), { executionProviders: ['wasm'] });

  const { parseWithOpenMPT } = await import('@lib/import/wasm/OpenMPTConverter');
  const { decodeWavBytes } = await import('@/bridge/analysis/SampleSpectrum');
  const file = readFileSync(resolve(ROOT, 'public/data/songs/mod/a sleep so deep.mod'));
  const song = await parseWithOpenMPT(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, 'a sleep so deep.mod');
  const gain = 10 ** (REGROWN_BOOST_DB / 20); // default strength 1
  for (const name of ['jstbell3', 'jstpiano3']) {
    const s = song.instruments.find((i) => i.name === name)?.sample;
    const wav = s?.audioBuffer ? decodeWavBytes(new Uint8Array(s.audioBuffer)) : null;
    expect(wav, name).toBeTruthy();
    const x = Float32Array.from(wav!.pcm), rate = wav!.sampleRate, nyq = rate / 2;
    const y = await extendBandwidth(ort, session, x, rate, undefined, gain);
    const P = spectrum(y), Pimg = spectrum(linearResample(x, bweLength(x.length, rate)));
    // f0: the autocorrelation period is whole frames (3 % steps at 8287 Hz), so fit it to the in-band
    // harmonics (unchanged by the regrowth), first over the whole band, then over the top octave.
    const fit = (lo: number, hi: number, from: number, to: number) => {
      let f0 = from, best = 0;
      for (let f = from; f < to; f *= 1.0001) {
        const h = harmonicShare(P, f, lo, hi);
        if (h > best) { best = h; f0 = f; }
      }
      return f0;
    };
    const rough = fit(60, nyq, ...[0.96, 1.04].map((r) => (r * rate) / harmonicity(x, rate, 400).periodFrames) as [number, number]);
    const f0 = fit(nyq / 2, nyq, rough * 0.995, rough * 1.005);
    const share = harmonicShare(P, f0, nyq, 12000), images = harmonicShare(Pimg, f0, nyq, 12000);
    const chance = (5 * BIN) / f0;
    console.log(`${name} f0 ${f0.toFixed(2)} Hz (rate/f0 ${(rate / f0).toFixed(2)}): regrown band on harmonics ${(100 * share).toFixed(0)}%, linear images ${(100 * images).toFixed(0)}%, chance ${(100 * chance).toFixed(0)}%`);
    expect(images, `${name}: the metric catches mirror images`).toBeLessThan(chance);
    // Measured after the fix: jstbell3 59 %, jstpiano3 49 % (linear images 2 %, chance 11-12 %).
    expect(share, `${name}: regrown band harmonic`).toBeGreaterThan(0.3);
  }
}, 300000);
