/**
 * Owner 2026-12-09, Chip Metal on aces_high.ahx: "the sidechaincompressor hard
 * cuts on/off". The gain computer ran on a main-thread setInterval and set the
 * gain in steps (live: 4.9 dB jumps, 228 ms stalls). It now runs per sample in an
 * AudioWorklet; this drives that processor with a kick-like key at the Chip
 * Metal settings and checks the duck is a 3:1 compression that releases
 * smoothly, not a gate.
 */
import { describe, it, expect } from 'vitest';
import { SIDECHAIN_COMPRESSOR_SOURCE } from '../sidechainCompressorWorklet';

const SR = 48000;
const BLOCK = 128;

interface Proc {
  port: { onmessage: ((e: { data: unknown }) => void) | null; postMessage: (d: unknown) => void };
  process: (inputs: Float32Array[][], outputs: Float32Array[][]) => boolean;
}

function makeProcessor(params: Record<string, number>): Proc {
  let Ctor: (new () => Proc) | null = null;
  class AudioWorkletProcessor {
    port = { onmessage: null, postMessage: () => {} };
  }
  const register = (_n: string, c: new () => Proc) => { Ctor = c; };
  new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', `(${SIDECHAIN_COMPRESSOR_SOURCE})();`)(
    AudioWorkletProcessor, register, SR,
  );
  const p = new Ctor!();
  p.port.onmessage!({ data: params });
  return p;
}

/** Run a key signal through and return the per-sample gain in dB. */
function run(p: Proc, key: Float32Array): Float32Array {
  const out = new Float32Array(key.length);
  for (let i = 0; i < key.length; i += BLOCK) {
    const o = new Float32Array(BLOCK);
    p.process([[key.subarray(i, i + BLOCK)]], [[o]]);
    for (let j = 0; j < BLOCK && i + j < key.length; j++) out[i + j] = 20 * Math.log10(o[j]);
  }
  return out;
}

const CHIP_METAL = { threshold: -24, ratio: 3, attack: 0.003, release: 0.12, knee: 6 };

describe('SidechainCompressor duck', () => {
  it('ducks a kick key by the 3:1 amount and releases without steps (no hard on/off)', () => {
    const p = makeProcessor(CHIP_METAL);
    // 60 ms of a 55 Hz kick at -6 dBFS, then 400 ms silence.
    const n = Math.round(0.46 * SR);
    const key = new Float32Array(n);
    const amp = 10 ** (-6 / 20);
    for (let i = 0; i < 0.06 * SR; i++) key[i] = amp * Math.sin(2 * Math.PI * 55 * i / SR);
    const g = run(p, key);

    // 18 dB over a -24 dB threshold at 3:1 -> 12 dB of reduction, not a gate.
    const deepest = Math.min(...g);
    expect(deepest).toBeGreaterThan(-13);
    expect(deepest).toBeLessThan(-11);

    // Past the 3 ms attack the gain never jumps: at most 0.5 dB per 1 ms
    // (the poll stepped up to 4.9 dB at once, mid-duck and on release).
    const ms = SR / 1000;
    let maxStep = 0;
    for (let i = 10 * ms; i < n; i += ms) maxStep = Math.max(maxStep, Math.abs(g[i] - g[i - ms]));
    expect(maxStep).toBeLessThan(0.5);

    // Release is a ramp: halfway back 60-200 ms after the kick, fully back by 460 ms.
    const end = Math.round(0.06 * SR);
    const half = g.findIndex((v, i) => i > end && v > deepest / 2);
    expect((half - end) / SR).toBeGreaterThan(0.06);
    expect((half - end) / SR).toBeLessThan(0.2);
    expect(g[n - 1]).toBeGreaterThan(-0.1);
  });

  it('has a continuous soft-knee curve around the threshold', () => {
    // Steady DC key at levels stepping 0.25 dB through the knee: reduction must
    // move smoothly (the old knee jumped 2 dB at threshold + knee).
    let prev = 0;
    for (let lvl = -30; lvl <= -15; lvl += 0.25) {
      const p = makeProcessor(CHIP_METAL);
      const g = run(p, new Float32Array(SR / 10).fill(10 ** (lvl / 20)));
      const red = g[g.length - 1];
      expect(Math.abs(red - prev)).toBeLessThan(0.3);
      prev = red;
    }
    expect(prev).toBeCloseTo(-(9 * 2) / 3, 1); // -15 dB is 9 over: 6 dB reduction
  });
});
