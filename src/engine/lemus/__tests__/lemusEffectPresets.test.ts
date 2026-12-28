/** Our presets for the lemus effects: each has a sound of its own, at the level of the dry signal, and none clips. */
import { describe, it, expect } from 'vitest';
import { LEMUS_EFFECTS } from '../lemusEffects';
import { LEMUS_EFFECT_PRESETS } from '../lemusEffectPresets';
import { getWetPathGain } from '@engine/factories/effectGainCompensation';
import { RATE, lemusEffectRig, peak, type Signal } from './lemusEffectRig';

const TURN = 2 * Math.PI;
/** Kick, bass line and a chord: 2 s, a normal level (-18 dBFS RMS) */
const loop: Signal = (() => {
  const n = RATE * 2;
  const x = Float32Array.from({ length: n }, (_, i) => {
    const t = i / RATE, beat = t % 0.5, step = t % 0.25, hz = [55, 55, 82.4, 55, 110, 55, 73.4, 82.4][Math.floor(t / 0.25)];
    let v = 0.9 * Math.sin(TURN * (50 * beat + 2.5 * (1 - Math.exp(-40 * beat)))) * Math.exp(-10 * beat);
    for (let h = 1; h <= 20; h++) v += (0.35 * Math.sin(TURN * hz * h * step) * Math.exp(-step * (4 + h / 2))) / h;
    for (const c of [220, 277.2, 329.6]) v += 0.12 * (2 * ((c * t) % 1) - 1);
    return v;
  });
  const gain = 10 ** (-18 / 20) / Math.sqrt(x.reduce((s, v) => s + v * v, 0) / n);
  return (i) => gain * x[i % n];
})();

/** The loop as it is, then 20 dB down, in turn: what gates and slow releases do is in the change */
const dynamic: Signal = (i) => loop(i) * (i % (RATE * 4) < RATE * 2 ? 1 : 0.1);

const rmsDb = (x: Float32Array) => 10 * Math.log10(x.reduce((s, v) => s + v * v, 0) / x.length);

describe.each(Object.keys(LEMUS_EFFECT_PRESETS) as Array<keyof typeof LEMUS_EFFECT_PRESETS>)('the presets of %s', (type) => {
  const presets = LEMUS_EFFECT_PRESETS[type];
  const make = lemusEffectRig(type);
  const wet = getWetPathGain(type);
  const sound = async (params: Record<string, number>, signal: Signal, seconds: number) => (await make(params)).render(seconds, signal)[0].map((v) => v * wet);

  it('stay in the range of each control and name it once', () => {
    expect(new Set(presets.map((p) => p.name)).size).toBe(presets.length);
    for (const { name, params } of presets) for (const [key, value] of Object.entries(params)) {
      const p = LEMUS_EFFECTS[type].params.find((x) => x.key === key)!;
      expect(value, `${name} ${key}`).toBeGreaterThanOrEqual(p.min);
      expect(value, `${name} ${key}`).toBeLessThanOrEqual(p.max);
      expect(value, `${name} ${key} is not the default`).not.toBe(p.def);
    }
  });

  it('are as loud as the dry signal within 3 dB, do not clip, and all differ', async () => {
    const dry = rmsDb(Float32Array.from({ length: RATE * 2 }, (_, i) => loop(i)));
    const sounds: Array<{ name: string; x: Float32Array; moving: Float32Array }> = [];
    for (const { name, params } of presets) sounds.push({ name, x: (await sound(params, loop, 3)).subarray(RATE), moving: (await sound(params, dynamic, 6)).subarray(RATE * 2) });
    for (const { name, x } of sounds) {
      expect(Math.abs(rmsDb(x) - dry), `${name} against dry`).toBeLessThan(3);
      expect(peak(x), `${name} peak`).toBeLessThan(0.9);
    }
    // The rest after one preset is taken out of another: under -20 dB nobody would tell them apart
    sounds.forEach((a, i) => sounds.slice(i + 1).forEach((b) => {
      expect(rmsDb(a.moving.map((v, k) => v - b.moving[k])) - rmsDb(a.moving), `${a.name} against ${b.name}`).toBeGreaterThan(-20);
    }));
  }, 120000);
});
