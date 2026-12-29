/** The ProCo RAT of lemus as an effect: the shipped wasm against its table, each control, both sides, and the shared worklet. */
import { describe, it, expect } from 'vitest';
import { RAT_MACHINE_PARAMS as RAT_PARAMS } from '../lemusEffects';
import { startWorklet } from '../../__tests__/workletHarness';
import { BLOCK, RATE, chord, expectSameTable, lemusEffectRig, peak, same, silence, sine, toneDb } from './lemusEffectRig';

const make = lemusEffectRig('LemusRat');

describe('ProCo RAT', () => {
  it('has the table of the shipped wasm', async () => expectSameTable((await make()).m, 'LemusRat'));

  it.each(RAT_PARAMS.map((p) => [p.key, p] as const))('%s changes the sound', async (key, p) => {
    const plain = (await make()).render(0.3, chord)[0];
    for (const value of [p.min, p.max]) {
      if (value === p.def) continue;
      const out = (await make({ [key]: value })).render(0.3, chord)[0];
      expect(out.every(Number.isFinite)).toBe(true);
      expect(peak(out.map((v, i) => v - plain[i])), `${key} = ${value}`).toBeGreaterThan(0.005);
    }
  });

  it('distorts: a sine gets overtones, more with Distortion up, and a stronger input is hardly louder', async () => {
    const tone = async (distortion: number, level: number) => {
      const x = (await make({ distortion, filter: 0 })).render(1, sine(500, level))[0];
      return { first: toneDb(x, 500), third: toneDb(x, 1500) };
    };
    const [low, high, hot] = [await tone(0, 0.02), await tone(8, 0.02), await tone(8, 0.4)];
    expect(high.third - high.first).toBeGreaterThan(low.third - low.first + 15);
    expect(hot.first - high.first).toBeLessThan(6);
  });

  it('gets darker with Filter to the right', async () => {
    const treble = async (filter: number) => toneDb((await make({ filter, distortion: 1 })).render(1, sine(6000, 0.05))[0], 6000);
    expect(await treble(0) - await treble(10)).toBeGreaterThan(12);
  });

  it('is a true bypass with the footswitch off: the input, sample by sample, and Input does not reach it', async () => {
    const [left, right] = (await make({ on: 0, distortion: 10, input: 24 })).render(0.2, chord, sine(300, 0.2));
    expect(same(left, Float32Array.from(left, (_, i) => chord(i)))).toBe(true);
    expect(same(right, Float32Array.from(right, (_, i) => sine(300, 0.2)(i)))).toBe(true);
  });

  it('gives both sides the same sound until they differ, then keeps them apart', async () => {
    const pedal = await make();
    const [l, r] = pedal.render(0.2, chord);
    expect(same(l, r)).toBe(true);
    const [left, right] = pedal.render(1, sine(500, 0.2), silence);
    expect(peak(left.subarray(RATE / 2))).toBeGreaterThan(0.02);
    expect(peak(right.subarray(RATE / 2))).toBeLessThan(0.002);
    // The left side went on from the state it shared
    const alone = await make();
    alone.render(0.2, chord);
    expect(same(alone.render(1, sine(500, 0.2))[0], left)).toBe(true);
  });

  it('falls silent on silence and wakes at the first sample', async () => {
    const rested = await make(), fresh = await make();
    rested.render(6, silence);
    expect(peak(rested.render(0.08, silence)[0])).toBe(0); // whole periods of 200 Hz have gone by, so both start in phase
    const a = rested.render(1.2, sine(200, 0.1))[0], b = fresh.render(1.2, sine(200, 0.1))[0];
    expect(peak(a.subarray(0, BLOCK * 2))).toBeGreaterThan(0.02);
    // The coupling capacitors settle over minutes, so the attack may differ (lemus rat README, "Idle"); a second in, it is the same
    expect(peak(a.subarray(RATE).map((v, i) => v - b[RATE + i]))).toBeLessThan(0.001);
  });

  it('survives a broken input sample', async () => {
    const pedal = await make();
    pedal.render(0.05, (i) => (i === 100 ? NaN : chord(i)));
    const out = pedal.render(0.2, chord)[0];
    expect(out.every(Number.isFinite)).toBe(true);
    expect(peak(out)).toBeGreaterThan(0.02);
  });

  it('runs both sides in the shared worklet', async () => {
    const { proc, send } = await startWorklet('lemus', 'Lemus', undefined, 'rat');
    await send({ type: 'setParams', values: RAT_PARAMS.map((p) => p.def) });
    let out: Float32Array[] = [];
    for (let b = 0; b < 200; b++) {
      const tone = Float32Array.from({ length: BLOCK }, (_, i) => sine(1000, 0.2)(b * BLOCK + i));
      out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
      proc.process([[tone, new Float32Array(BLOCK)]], [out]);
    }
    expect(peak(out[0])).toBeGreaterThan(0.02);
    expect(peak(out[1])).toBeLessThan(0.01);
  });
});
