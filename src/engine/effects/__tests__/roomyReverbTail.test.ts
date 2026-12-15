/**
 * Roomy Reverb: Time is the decay, and the reverb is heard.
 *
 * The FDN fed its lines at 0.25 with a fixed 0.5 loop gain and read them out
 * at 0.5, and Time only stretched the delay lines: the wet came out 27.7 dB
 * under the input, the tail was gone in 0.35 s at "2.0 s", and "6 s" was
 * 250 ms of silent predelay. In the app the master output kept a 0.96
 * correlation with its input: the effect sounded off (2026-12-15).
 * Runs the real WASM build.
 */
import { describe, it, expect } from 'vitest';
import { loadWasmEffect, noiseGainDb } from './wasmEffectHarness';

/** Peak dB of the left output in a 50 ms window starting `at` seconds after a unit impulse. */
async function impulsePeaksDb(time: number, at: number[]): Promise<number[]> {
  const { m, heap } = await loadWasmEffect('roomy', 'Roomy');
  const h = m._roomy_create(48000);
  m._roomy_set_time(h, time); m._roomy_set_damping(h, 0); m._roomy_set_mix(h, 1);
  const block = 128, n = 48000 * 3, out = new Float32Array(n);
  const iL = m._malloc(512), iR = m._malloc(512), oL = m._malloc(512), oR = m._malloc(512);
  for (let off = 0; off < n; off += block) {
    heap().fill(0, iL >> 2, (iL >> 2) + block); heap().fill(0, iR >> 2, (iR >> 2) + block);
    if (off === 0) { heap()[iL >> 2] = 1; heap()[iR >> 2] = 1; }
    m._roomy_process(h, iL, iR, oL, oR, block);
    out.set(heap().subarray(oL >> 2, (oL >> 2) + block), off);
  }
  return at.map((t) => {
    let p = 0;
    for (let i = Math.floor(t * 48000); i < Math.floor((t + 0.05) * 48000); i++) p = Math.max(p, Math.abs(out[i]));
    return 20 * Math.log10(p + 1e-12);
  });
}

describe('Roomy Reverb', () => {
  it('wet stays within 4 dB of the input from short to long Time', async () => {
    for (const time of [0.5, 2, 6]) {
      const g = await noiseGainDb('roomy', 'Roomy', 'roomy', { time, damping: 0.5, mix: 1 }, 3, 0.1, 'pink', true);
      expect(Math.abs(g), `time ${time}: ${g.toFixed(1)} dB`).toBeLessThan(4);
    }
  }, 60000);

  it('tail starts at once and decays by about 60 dB per Time seconds', async () => {
    const [early, late] = await impulsePeaksDb(2, [0.05, 1.05]);
    expect(early, 'no silent predelay').toBeGreaterThan(-30);
    const perSecond = early - late;
    expect(perSecond, `${perSecond.toFixed(1)} dB/s at Time 2 s`).toBeGreaterThan(20);
    expect(perSecond).toBeLessThan(45);
    const [e6] = await impulsePeaksDb(6, [0.05]);
    expect(e6, 'Time 6 s has no predelay either').toBeGreaterThan(-30);
  }, 60000);
});
