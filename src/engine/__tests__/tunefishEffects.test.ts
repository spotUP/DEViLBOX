/**
 * Tunefish runs an effect only when one of its slots names it. The editor's effect knobs and our presets set amounts, never
 * slots, so chorus, flanger, distortion, formant, delay and EQ were silent. Runs what TunefishSynth sends through the real
 * worklet and WASM. Clock and dice stand still, so two equal patches give the same samples and any difference is the effect.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT, stereoOutputs } from './workletHarness';
import { makeCustomRig } from '@/components/instruments/curves/__tests__/wasmRig';

vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<object>()),
  getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }) }),
}));
vi.mock('@engine/wasm/WASMSingletonBase', async (orig) => ({ ...(await orig<object>()), loadWASMAssets: async () => {} }));

import { TunefishSynth } from '@engine/tunefish/TunefishSynth';
import { TUNEFISH_PRESETS } from '@/constants/synthPresets/tunefish';
import { TunefishParam, type TunefishInstrumentConfig } from '@/types/tunefishInstrument';

type Msg = { type: string; data?: { params?: Record<number, number> } };
type Config = Partial<TunefishInstrumentConfig>;
let sent: Msg[] = [];
vi.stubGlobal('AudioWorkletNode', class {
  port = {
    onmessage: null as ((e: { data: object }) => void) | null,
    postMessage: (m: Msg) => {
      if (m.type === 'init') queueMicrotask(() => this.port.onmessage?.({ data: { type: 'ready', numParams: TunefishParam.PARAM_COUNT } }));
      else sent.push(m);
    },
    close() {},
  };
  connect() {}
  disconnect() {}
});

beforeAll(() => {
  vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
  vi.spyOn(performance, 'now').mockReturnValue(1000);
  vi.spyOn(Math, 'random').mockReturnValue(0.37);
});
afterAll(() => { vi.restoreAllMocks(); });

const engineFile = (name: string) => readFileSync(resolve(ROOT, 'public/tunefish/' + name));

/** The messages the synth sends for a config and an edit after it is ready. */
async function messages(config: Config, edit?: (s: TunefishSynth) => void): Promise<Msg[]> {
  sent = [];
  const synth = new TunefishSynth(config);
  await synth.ready();
  edit?.(synth);
  const out = sent;
  synth.dispose();
  return out;
}

/** One key held for a second and released for half a second, both channels: left and right block by block. */
async function play(config: Config, edit?: (s: TunefishSynth) => void): Promise<Float32Array> {
  const msgs = await messages(config, edit);
  const rig = await makeCustomRig(
    'public/tunefish/Tunefish.worklet.js',
    (deliver) => deliver({ type: 'init', data: { wasmBytes: { wasmBinary: new Uint8Array(engineFile('TunefishSynth.wasm')), jsCode: engineFile('TunefishSynth.js').toString('utf8') } } }),
    (posted) => posted.some((p) => p.type === 'ready'),
  );
  for (const m of msgs) await rig.send(m);
  await rig.send({ type: 'noteOn', data: { note: 60, velocity: 127 } });
  const blocks = 562, all = new Float32Array(blocks * 256);
  for (let b = 0; b < blocks; b++) {
    if (b === 375) await rig.send({ type: 'noteOff', data: { note: 60 } });
    const out = stereoOutputs(1);
    rig.proc.process([], out);
    all.set(out[0][0], b * 256); all.set(out[0][1], b * 256 + 128);
  }
  return all;
}

const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
const peak = (x: Float32Array) => x.reduce((p, v) => Math.max(p, Math.abs(v)), 0);
/** Level of the difference between two renders, against the level of the first. */
const change = (a: Float32Array, b: Float32Array) => rms(a.map((v, i) => v - b[i])) / Math.max(1e-9, rms(a));
const slots = (msgs: Msg[]) => {
  const now: Record<number, number> = {};
  for (const m of msgs) Object.assign(now, m.data?.params);
  return Array.from({ length: 10 }, (_, i) => now[TunefishParam.EFFECT_1 + i]);
};

/** The amount of each effect at off. */
const OFF: Config = { chorusGain: 0, flangerWet: 0, distortAmount: 0, formantWet: 0, delayDecay: 0, reverbWet: 0, eqLow: 0.5, eqMid: 0.5, eqHigh: 0.5 };
/** A patch whose key is still sounding when the knob is judged. */
const BASE: Config = { genVolume: 0.5, genNumHarmonics: 0.6, genBandwidth: 0.5 };
const CHORUS = { chorusRate: 0.3, chorusDepth: 0.5, chorusGain: 0.4 };
const DELAY = { delayLeft: 0.2, delayRight: 0.3, delayDecay: 0.5 };
const REVERB = { reverbRoomsize: 0.5, reverbWet: 0.4 };
const FLANGER = { flangerLfo: 0.3, flangerFrequency: 0.4, flangerAmplitude: 0.6, flangerWet: 0.5 };

describe('Tunefish effects are heard without an imported program', () => {
  it('two equal patches give the same samples', async () => {
    expect(change(await play({ ...BASE, ...CHORUS }), await play({ ...BASE, ...CHORUS }))).toBe(0);
  });

  it.each([['Warm Pad', { chorusGain: 0 }], ['Noise Sweep', { delayDecay: 0 }], ['Formant Voice', { formantWet: 0 }], ['Flanger Pad', { flangerWet: 0 }], ['Distorted Bass', { distortAmount: 0 }]] as [string, Config][])(
    '%s has its effect, near the level it has without', async (name, off) => {
      const config = TUNEFISH_PRESETS.find((p) => p.name === name)!.config as Config;
      const dry = await play({ ...config, ...off });
      const wet = await play(config);
      console.log(`[MEASURED] ${name}: change ${change(dry, wet).toFixed(3)}, peak ${peak(dry).toFixed(2)} without, ${peak(wet).toFixed(2)} with`);
      expect(change(dry, wet)).toBeGreaterThan(0.05);
      expect(peak(wet)).toBeGreaterThan(0.01);
      expect(peak(wet)).toBeLessThan(5); // the loudest preset without an effect, Fat Unison, peaks near 4.3
    });

  // The two flanger sweep knobs are judged at the bottom of LFO: above that the original engine's sweep (tf4fx.cpp, eTfEffectFlangerProcess) overruns Frequency at every step
  it.each([
    ['distortAmount', {}, 0.7],
    ['chorusRate', CHORUS, 0.9], ['chorusDepth', CHORUS, 0.9], ['chorusGain', {}, 0.5],
    ['delayLeft', DELAY, 0.6], ['delayRight', DELAY, 0.7], ['delayDecay', { ...DELAY, delayDecay: 0 }, 0.6],
    ['reverbRoomsize', REVERB, 0.9], ['reverbDamp', REVERB, 0.9], ['reverbWet', { reverbRoomsize: 0.5 }, 0.5], ['reverbWidth', REVERB, 1],
    ['flangerLfo', { ...FLANGER, flangerLfo: 0 }, 0.01], ['flangerFrequency', { ...FLANGER, flangerLfo: 0.01 }, 0.9], ['flangerAmplitude', FLANGER, 0.1], ['flangerWet', { ...FLANGER, flangerWet: 0 }, 0.6],
    ['formantWet', {}, 0.8],
    ['eqLow', {}, 0.2], ['eqMid', {}, 0.2], ['eqHigh', {}, 0.2],
  ] as [keyof TunefishInstrumentConfig, Config, number][])('turning %s is heard', async (knob, config, value) => {
    const before = await play({ ...BASE, ...config });
    const after = await play({ ...BASE, ...config }, (s) => s.set(knob, value));
    console.log(`[MEASURED] knob ${knob}: change ${change(before, after).toFixed(4)}, peak ${peak(before).toFixed(2)} to ${peak(after).toFixed(2)}`);
    expect(change(before, after)).toBeGreaterThan(0.001);
  });

  it('each effect has its own slot, empty while its amount is zero', async () => {
    const all: Config = { ...CHORUS, ...FLANGER, distortAmount: 0.3, formantWet: 0.5, ...DELAY, ...REVERB, eqLow: 0.6 };
    expect(slots(await messages(all)).slice(0, 7)).toEqual([0.3, 0.4, 0.1, 0.6, 0.2, 0.5, 0.7]);
    expect(slots(await messages({ ...all, ...OFF })).slice(0, 7)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    // a reverb keeps its slot when a delay is turned on, so its tail is not cut
    expect(slots(await messages(REVERB, (s) => s.set('delayDecay', 0.5))).slice(0, 7)).toEqual([0, 0, 0, 0, 0.2, 0.5, 0]);
  });

  it('a whole patch sent after a knob turn resets that knob', async () => {
    const msgs = await messages({ reverbRoomsize: 0.5 }, (s) => {
      const before = { ...s.config };
      s.set('distortAmount', 0.5);
      s.applyConfig(before);
    });
    expect(slots(msgs)[2]).toBe(0);
    expect(msgs.reduce<number | undefined>((v, m) => m.data?.params?.[TunefishParam.DISTORT_AMOUNT] ?? v, undefined)).toBe(0);
  });

  it('an imported program keeps every slot it brought', async () => {
    const program = new Array<number>(TunefishParam.PARAM_COUNT).fill(0);
    program[TunefishParam.EFFECT_1] = 0.2;
    program[TunefishParam.EFFECT_1 + 1] = 0.5;
    const msgs = await messages({}, (s) => { s.setParameters(program); s.set('distortAmount', 0.6); s.set('chorusGain', 0.4); });
    expect(slots(msgs)).toEqual([0.2, 0.5, 0, 0, 0, 0, 0, 0, 0, 0]);
  });
});
