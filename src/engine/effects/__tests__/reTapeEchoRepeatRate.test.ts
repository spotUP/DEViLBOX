/**
 * The Repeat rate of the RE-Tape Echo sets the time of its first repeat, by the law of the original
 * Pure Data patch. Before 2026-12-27 the first repeat came after 39.9 ms at every knob position: the
 * 0.1 Hz tape-speed filter computed its coefficient in 32 bits and got 0. Runs the shipped WASM.
 */
import { describe, it, expect } from 'vitest';
import { loadWasmEffect } from './wasmEffectHarness';
import { reTapeEchoMsToRate, reTapeEchoRateToMs } from '../reTapeEchoRate';
import { bpmToMs, computeSyncedValue } from '@engine/bpmSync';

const SR = 48000, BLOCK = 128;

async function echo(params: Record<string, number>) {
  const { m, heap } = await loadWasmEffect('re-tape-echo', 'RETapeEcho');
  const h = m._re_tape_echo_create(SR);
  const set = (key: string, value: number) => { m[`_re_tape_echo_set_${key}`](h, value); };
  for (const [key, value] of Object.entries(params)) set(key, value);
  const [iL, iR, oL, oR] = [0, 0, 0, 0].map(() => m._malloc(BLOCK * 4));
  let pos = 0;
  const run = (seconds: number, source: (i: number) => number): Float32Array => {
    const n = Math.ceil(seconds * SR / BLOCK) * BLOCK;
    const y = new Float32Array(n);
    const x = new Float32Array(BLOCK);
    for (let off = 0; off < n; off += BLOCK) {
      for (let i = 0; i < BLOCK; i++) x[i] = source(pos + i);
      heap().set(x, iL >> 2); heap().set(x, iR >> 2);
      m._re_tape_echo_process(h, iL, iR, oL, oR, BLOCK);
      y.set(heap().subarray(oL >> 2, (oL >> 2) + BLOCK), off);
      pos += BLOCK;
    }
    return y;
  };
  const firstRepeatMs = () => {
    const at = pos;
    const y = run(0.3, (i) => (i === at ? 0.5 : 0));
    let peak = 0;
    for (let i = 0; i < y.length; i++) if (Math.abs(y[i]) > Math.abs(y[peak])) peak = i;
    return peak * 1000 / SR;
  };
  return { set, run, firstRepeatMs };
}

const secondDifference = (y: Float32Array, from: number) => {
  let max = 0;
  for (let i = from; i < y.length; i++) max = Math.max(max, Math.abs(y[i] - 2 * y[i - 1] + y[i - 2]));
  return max;
};

describe('RE-Tape Echo Repeat rate', () => {
  for (const [rate, ms] of [[0, 155.1], [0.25, 128.1], [0.5, 101.1], [0.75, 74.0], [1, 47]]) {
    it(`first repeat ${ms} ms at rate ${rate}, from a saved value and after a knob move`, async () => {
      expect(reTapeEchoRateToMs(rate)).toBeCloseTo(ms, 0);
      const saved = await echo({ mode: 0, repeat_rate: rate });
      expect(Math.abs(saved.firstRepeatMs() - ms)).toBeLessThan(0.3);
      const moved = await echo({ mode: 0, repeat_rate: 0.5 });
      moved.run(0.1, () => 0);
      moved.set('repeat_rate', rate);
      moved.run(20, () => 0); // the tape glides, 0.1 Hz
      expect(Math.abs(moved.firstRepeatMs() - ms)).toBeLessThan(0.3);
    }, 60000);
  }

  it('gives no click when the knob jumps under a sounding tone', async () => {
    const fx = await echo({ mode: 3, repeat_rate: 0, intensity: 0.5, echo_volume: 1 });
    const tone = (i: number) => 0.3 * Math.sin(2 * Math.PI * 200 * i / SR);
    const steady = secondDifference(fx.run(4, tone), 3 * SR);
    for (const rate of [1, 0, 0.5]) {
      fx.set('repeat_rate', rate);
      expect(secondDifference(fx.run(2, tone), 2)).toBeLessThan(steady * 1.3);
    }
  }, 60000);

  it('stays bounded at full intensity', async () => {
    for (const rate of [0, 0.5, 1]) {
      const fx = await echo({ mode: 3, repeat_rate: rate, intensity: 1, echo_volume: 1, wow: 1, flutter: 1, dirt: 1 });
      let peak = 0;
      for (const v of fx.run(20, (i) => (i < 5 * SR ? Math.sin(2 * Math.PI * 440 * i / SR) : 0))) peak = Math.max(peak, Math.abs(v));
      expect(peak).toBeLessThan(1.05); // tanh on the tape, plus hiss
    }
  }, 60000);

  it('keeps synced repeats on the beat inside the range of the head', () => {
    expect(reTapeEchoRateToMs(computeSyncedValue(120, '1/8', 'reTapeEchoRate'))).toBeCloseTo(125, 5);
    expect(reTapeEchoRateToMs(computeSyncedValue(150, '1/16', 'reTapeEchoRate'))).toBeCloseTo(bpmToMs(150, '1/16'), 5);
    expect(reTapeEchoMsToRate(300)).toBe(0);
  });
});
