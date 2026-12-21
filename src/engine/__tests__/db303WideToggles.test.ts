/**
 * "does the wide buttons in the 303 really works as they should?" (owner, 2026-12-21).
 * Runs the real worklet + WASM: with Wide on, the knob ends must reach further than the normal range, in the sound.
 */
import { describe, it, expect } from 'vitest';
import { startWorklet, stereoOutputs } from './workletHarness';
import { DB303Synth } from '../db303/DB303Synth';
import { wideCutoffHz, wideEnvModPercent } from '../db303/wideRange';

type Setting = readonly [paramId: string, value: number];

/** One held note: loudness (RMS) and brightness (RMS of the sample-to-sample difference over RMS of the signal). */
async function measure(settings: readonly Setting[]): Promise<{ loud: number; bright: number }> {
  const { proc, send } = await startWorklet('db303', 'DB303', (DB303Synth as unknown as { transformDB303Glue(c: string): string }).transformDB303Glue);
  for (const [paramId, value] of [['resonance', 0], ['decay', 0.5], ['delayMix', 0], ...settings] as const) await send({ type: 'setParameter', paramId, value });
  await send({ type: 'noteOn', note: 45, velocity: 100, slide: false });
  let sum = 0, diff = 0, prev = 0;
  for (let p = 0; p < 9600; p += 128) {
    const o = stereoOutputs(1, 128); proc.process([], o);
    for (const v of o[0][0]) { sum += v * v; diff += (v - prev) ** 2; prev = v; }
  }
  expect(sum).toBeGreaterThan(0);
  return { loud: Math.sqrt(sum / 9600), bright: Math.sqrt(diff / sum) };
}

describe('DB303 Wide toggles in the sound', () => {
  it('Wide Cutoff reaches darker and brighter than the normal knob ends', async () => {
    const still: Setting = ['envMod', 0];
    const low = await measure([still, ['cutoff', 0]]), high = await measure([still, ['cutoff', 1]]);
    const wideLow = await measure([still, ['cutoffHz', wideCutoffHz(0)]]), wideHigh = await measure([still, ['cutoffHz', wideCutoffHz(1)]]);
    // At the closed end only the fundamental is left, so the wider range is heard as a quieter note.
    expect(wideLow.loud).toBeLessThan(low.loud * 0.5);
    expect(wideHigh.bright).toBeGreaterThan(high.bright * 1.1);
  }, 60000);

  it('Wide Env Mod sweeps further than the normal knob at maximum', async () => {
    const base: Setting = ['cutoff', 0.2];
    const low = await measure([base, ['envMod', 0]]), high = await measure([base, ['envMod', 1]]);
    const wideLow = await measure([base, ['envModPercent', wideEnvModPercent(0)]]), wideHigh = await measure([base, ['envModPercent', wideEnvModPercent(1)]]);
    const p100 = await measure([base, ['envModPercent', 100]]);
    expect(wideLow.bright).toBeCloseTo(low.bright, 4);
    expect(p100.bright).toBeCloseTo(high.bright, 4); // the normal knob ends at 100 %
    expect(wideHigh.bright).toBeGreaterThan(high.bright * 1.1);
  }, 60000);
});
