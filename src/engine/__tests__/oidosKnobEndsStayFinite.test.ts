/**
 * Oidos with the Gain knob below its default put NaN in its output, which silences everything it is mixed with: the soft
 * clip took the root of a negative number (oidos-wasm/src/lib.rs, produce_sample). The knob Decay Low, turned alone, moved
 * Decay High with it and could make the decay negative, NaN again. Real worklet and WASM.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT } from './workletHarness';
import { makeCustomRig, type Rig } from '@/components/instruments/curves/__tests__/wasmRig';
import { DEFAULT_OIDOS_CONFIG, type OidosConfig } from '@typedefs/oidosInstrument';
import { OidosParam } from '@/engine/oidos/OidosSynth';
import { OIDOS_PRESETS } from '@/constants/synthPresets/oidos';

const WASM = process.env.OIDOS_WASM ?? resolve(ROOT, 'public/oidos/Oidos.wasm');
/** 'decayLow' of the config is DECAY_LOW of the engine. */
const KNOBS = Object.keys(DEFAULT_OIDOS_CONFIG).flatMap((key) => {
  const index = OidosParam[key.replace(/[A-Z]/g, '_$&').toUpperCase() as keyof typeof OidosParam];
  return index === undefined ? [] : [[key as keyof OidosConfig, index] as const];
});

async function rigOf(config: OidosConfig): Promise<Rig> {
  const rig = await makeCustomRig('public/oidos/Oidos.worklet.js',
    (deliver) => deliver({ type: 'init', data: { wasmBytes: new Uint8Array(readFileSync(WASM)) } }),
    (posted) => posted.some((p) => p.type === 'ready'));
  await rig.send({ type: 'setParameters', data: { params: Object.fromEntries(KNOBS.map(([key, index]) => [index, config[key]])) } });
  return rig;
}

async function chord(rig: Rig): Promise<Float32Array> {
  for (const note of [36, 60, 84]) await rig.send({ type: 'noteOn', data: { note, velocity: 127 } });
  return (await rig.render(0.5)).audio;
}
const bad = (audio: Float32Array) => audio.reduce((n, v) => n + (Number.isFinite(v) ? 0 : 1), 0);
const peak = (audio: Float32Array) => audio.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

describe('Oidos never puts NaN in the mix', () => {
  it('reaches every knob of the engine', () => expect(KNOBS.map(([, index]) => index).sort((a, b) => a - b)).toEqual([...Array(18).keys()]));

  // Gain 0.1 besides: a louder partial sum (sharpness, overtones up) reaches the pole of the curve sooner.
  const cases = KNOBS.flatMap(([key]) => [0, 1].flatMap((value) => [DEFAULT_OIDOS_CONFIG.gain, 0.1].map((gain) => [key, value, gain] as const)));
  it.each(cases)('%s at %d, gain %d', async (key, value, gain) => {
    const audio = await chord(await rigOf({ ...DEFAULT_OIDOS_CONFIG, gain, [key]: value }));
    console.log(`[MEASURED] ${key} ${value} gain ${gain}: bad samples ${bad(audio)}, peak ${peak(audio).toFixed(3)}`);
    expect(bad(audio)).toBe(0);
  });

  it.each(OIDOS_PRESETS.map((p) => [p.name, p] as const))('preset %s', async (name, preset) => {
    const synth = (preset.config as { synth: OidosConfig }).synth;
    const audio = await chord(await rigOf(synth));
    console.log(`[MEASURED] preset ${name}, gain ${synth.gain}: bad samples ${bad(audio)}, peak ${peak(audio).toFixed(3)}`);
    expect(bad(audio)).toBe(0);
    expect(peak(audio)).toBeGreaterThan(0.001);
  });

  it('Decay Low turned alone leaves Decay High where it is', async () => {
    const start = { ...DEFAULT_OIDOS_CONFIG, decayLow: 1, decayHigh: 0 };
    const turned = await rigOf(start);
    await turned.send({ type: 'setParameter', data: { index: OidosParam.DECAY_LOW, value: 0.3 } });
    const audio = await chord(turned);
    expect(bad(audio)).toBe(0);
    expect(audio).toEqual(await chord(await rigOf({ ...start, decayLow: 0.3 })));
  });
});
