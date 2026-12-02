/**
 * Tape Echo 2 offline render: the real worklet + WASM (public/tape-echo2) run
 * headless on a real repo sample (TR-505 clap). Proves the echo lands at the
 * delay time set through the delayMs parameter, repeats with intensity, and
 * stays finite and bounded at maximum intensity.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT, type WorkletProc } from '@/engine/__tests__/workletHarness';

const SR = 48000;
const BLOCK = 128;
// WASM param ids (juce-wasm/tape-echo2/TapeEcho2Effect.cpp)
const P = { mode: 0, intensity: 2, echoLevel: 3, reverbLevel: 4, dryLevel: 5, wowFlutter: 9, mix: 15, delayMs: 18 } as const;

/** 16-bit PCM mono WAV, resampled linearly to 48 kHz. */
function loadWav(rel: string): Float32Array {
  const b = readFileSync(resolve(ROOT, rel));
  let off = 12; let rate = 44100; let data: Float32Array | null = null;
  while (off + 8 <= b.length) {
    const id = b.toString('ascii', off, off + 4); const len = b.readUInt32LE(off + 4);
    if (id === 'fmt ') rate = b.readUInt32LE(off + 12);
    if (id === 'data') { data = new Float32Array(len >> 1); for (let i = 0; i < data.length; i++) data[i] = b.readInt16LE(off + 8 + i * 2) / 32768; }
    off += 8 + len + (len & 1);
  }
  if (!data) throw new Error('no data chunk');
  const out = new Float32Array(Math.floor(data.length * SR / rate));
  for (let i = 0; i < out.length; i++) { const x = i * rate / SR; const j = Math.floor(x); out[i] = (data[j] ?? 0) + ((data[j + 1] ?? 0) - (data[j] ?? 0)) * (x - j); }
  return out;
}

async function startTapeEcho2(): Promise<{ proc: WorkletProc; set: (id: number, v: number) => Promise<void> }> {
  let Processor!: new () => WorkletProc;
  const scope: Record<string, unknown> = {
    AudioWorkletProcessor: class { port = { postMessage: () => {}, onmessage: null }; },
    registerProcessor: (_n: string, cls: new () => WorkletProc) => { Processor = cls; },
    sampleRate: SR, currentTime: 0,
  };
  new Function(...Object.keys(scope), readFileSync(resolve(ROOT, 'public/tape-echo2/TapeEcho2.worklet.js'), 'utf8'))(...Object.values(scope));
  const proc = new Processor();
  const handle = (data: unknown) => (proc.handleMessage as (e: { data: unknown }) => Promise<void>).call(proc, { data });
  const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;
  Object.defineProperty(process, 'versions', { value: {}, configurable: true }); // keep Emscripten off its Node path
  try {
    const js = readFileSync(resolve(ROOT, 'public/tape-echo2/TapeEcho2.js'), 'utf8').replace(/if\s*\(typeof exports\s*===\s*"object".*$/s, '');
    await handle({ type: 'init', sampleRate: SR, wasmBinary: readFileSync(resolve(ROOT, 'public/tape-echo2/TapeEcho2.wasm')), jsCode: js });
  } finally { Object.defineProperty(process, 'versions', versions); }
  return { proc, set: (paramId, value) => handle({ type: 'parameter', paramId, value }) };
}

/** Feed `input` (then silence, or `input` again when `loop`) for `seconds`; returns the left output. */
function render(proc: WorkletProc, input: Float32Array, seconds: number, loop = false): Float32Array {
  const n = Math.ceil(seconds * SR / BLOCK) * BLOCK; const out = new Float32Array(n);
  const inL = new Float32Array(BLOCK); const inR = new Float32Array(BLOCK);
  const oL = new Float32Array(BLOCK); const oR = new Float32Array(BLOCK);
  for (let pos = 0; pos < n; pos += BLOCK) {
    for (let i = 0; i < BLOCK; i++) { const k = pos + i; inL[i] = inR[i] = (loop && input.length ? input[k % input.length] : input[k]) ?? 0; }
    proc.process([[inL, inR]], [[oL, oR]]);
    out.set(oL, pos);
  }
  return out;
}

const peakIndex = (x: Float32Array, from: number, to: number) => {
  let best = from; for (let i = from; i < Math.min(to, x.length); i++) if (Math.abs(x[i]) > Math.abs(x[best])) best = i; return best;
};
/** First sample reaching 30% of the window peak: a clap has several bursts, so its loudest one moves under tape filtering. */
const onsetIndex = (x: Float32Array, from: number, to: number) => {
  const thr = 0.3 * Math.abs(x[peakIndex(x, from, to)]);
  for (let i = from; i < Math.min(to, x.length); i++) if (Math.abs(x[i]) >= thr) return i;
  return from;
};
const rms = (x: Float32Array, from: number, to: number) => {
  let s = 0; for (let i = from; i < to; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, to - from));
};

describe('Tape Echo 2 WASM offline render (TR-505 clap)', () => {
  const clap = loadWav('public/data/samples/tr505/tr505-clap.wav');

  it('puts the repeats at the set delay time', async () => {
    const { proc, set } = await startTapeEcho2();
    await set(P.mode, 3);          // Head 3 only
    await set(P.reverbLevel, 0);
    await set(P.dryLevel, 0);
    await set(P.mix, 1);           // wet only
    await set(P.wowFlutter, 0);
    await set(P.intensity, 0.5);
    await set(P.delayMs, 300);
    render(proc, new Float32Array(0), 3); // motor inertia is a 0.35 s smoother: let it reach the set speed
    const out = render(proc, clap, 1.5);
    const srcOnset = onsetIndex(clap, 0, clap.length);
    const first = onsetIndex(out, 0.15 * SR, 0.45 * SR);
    const second = onsetIndex(out, first + 0.15 * SR, first + 0.45 * SR);
    const firstMs = (first - srcOnset) * 1000 / SR; const gapMs = (second - first) * 1000 / SR;
    console.log(`[TapeEcho2] first repeat ${firstMs.toFixed(1)} ms, second ${gapMs.toFixed(1)} ms later, peaks ${Math.abs(out[first]).toFixed(3)} / ${Math.abs(out[second]).toFixed(3)}`);
    expect(Math.abs(firstMs - 300)).toBeLessThan(15);
    expect(Math.abs(gapMs - 300)).toBeLessThan(15);
    expect(Math.abs(out[peakIndex(out, first, first + 0.05 * SR)])).toBeGreaterThan(0.05);
    expect(Math.abs(out[peakIndex(out, second, second + 0.05 * SR)])).toBeGreaterThan(0.01);
    expect(rms(out, 0, Math.floor(0.2 * SR))).toBeLessThan(rms(out, first - 2400, first + 2400) * 0.1); // no early leak
  });

  it('stays finite and bounded at maximum intensity', async () => {
    const { proc, set } = await startTapeEcho2();
    await set(P.mode, 11);         // all heads + reverb: densest loop
    await set(P.intensity, 1);
    await set(P.delayMs, 250);
    const out = render(proc, clap, 10, true);
    let peak = 0; let bad = 0;
    for (const v of out) { if (!Number.isFinite(v)) bad++; else peak = Math.max(peak, Math.abs(v)); }
    console.log(`[TapeEcho2] max intensity 10 s: peak ${peak.toFixed(3)}, non-finite ${bad}`);
    expect(bad).toBe(0);
    expect(peak).toBeLessThan(4);
    expect(rms(out, out.length - SR, out.length)).toBeLessThan(2);
  });
});
