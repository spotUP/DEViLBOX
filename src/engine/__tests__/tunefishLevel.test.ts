/**
 * A Tunefish patch without effect slots of its own played about 1000 times full scale: the engine started with a reverb in
 * all ten slots, and each one doubles its dry signal. Runs what TunefishSynth sends through the real worklet and WASM.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT } from './workletHarness';
import { makeCustomRig, type Rig } from '@/components/instruments/curves/__tests__/wasmRig';

vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<object>()),
  getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }) }),
}));
vi.mock('@engine/wasm/WASMSingletonBase', async (orig) => ({ ...(await orig<object>()), loadWASMAssets: async () => {} }));

import { TunefishSynth } from '@engine/tunefish/TunefishSynth';
import { TUNEFISH_PRESETS } from '@/constants/synthPresets/tunefish';
import { TunefishParam, type TunefishInstrumentConfig } from '@/types/tunefishInstrument';

type Msg = { type: string; data?: unknown };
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

/** Fat Unison peaks near 4.3 and its voices start at random phases; the ten reverbs gave 150 and up. */
const LOUDEST = 12;
const engineFile = (name: string) => readFileSync(resolve(ROOT, 'public/tunefish/' + name));
const tunefishRig = (): Promise<Rig> => makeCustomRig(
  'public/tunefish/Tunefish.worklet.js',
  (deliver) => deliver({ type: 'init', data: { wasmBytes: { wasmBinary: new Uint8Array(engineFile('TunefishSynth.wasm')), jsCode: engineFile('TunefishSynth.js').toString('utf8') } } }),
  (posted) => posted.some((p) => p.type === 'ready'),
);

/** One key held for two seconds, then released: the peak while held, and the peak of the fourth second. */
async function play(config: Partial<TunefishInstrumentConfig> | undefined, edit?: (s: TunefishSynth) => void): Promise<{ held: number; tail: number }> {
  vi.spyOn(performance, 'now').mockReturnValue(1000); // the voices take their start phases from the clock
  sent = [];
  const synth = new TunefishSynth(config);
  await synth.ready();
  edit?.(synth);
  const rig = await tunefishRig();
  for (const m of sent) await rig.send(m);
  synth.dispose();
  const peak = async (seconds: number) => (await rig.render(seconds)).audio.reduce((p, v) => Math.max(p, Math.abs(v)), 0);
  await rig.send({ type: 'noteOn', data: { note: 60, velocity: 127 } });
  const held = await peak(2);
  await rig.send({ type: 'noteOff', data: { note: 60 } });
  await peak(1);
  return { held, tail: await peak(1) };
}

const slotsSent = () => sent.flatMap((m) => {
  const d = m.data as { index?: number; value?: number; params?: Record<number, number> };
  return d.params ? (TunefishParam.EFFECT_1 in d.params ? [d.params[TunefishParam.EFFECT_1]] : []) : d.index === TunefishParam.EFFECT_1 ? [d.value] : [];
});

describe('Tunefish plays at a normal level', () => {
  it.each(TUNEFISH_PRESETS.map((p) => [p.name, p.config as Partial<TunefishInstrumentConfig>] as const))('%s is heard and stays near full scale', async (_name, config) => {
    const { held } = await play(config);
    expect(held).toBeGreaterThan(0.01);
    expect(held).toBeLessThan(LOUDEST);
  });

  it('the reverb knob still gives a reverb, and Wet at 0 gives none', async () => {
    const dry = await play({ reverbRoomsize: 0.9 });
    const wet = await play({ reverbRoomsize: 0.9 }, (s) => s.set('reverbWet', 0.5));
    const off = await play({ reverbRoomsize: 0.9, reverbWet: 0.5 }, (s) => s.applyConfig({ ...s.config, reverbWet: 0 }));
    expect(wet.held).toBeLessThan(LOUDEST);
    expect(wet.tail).toBeGreaterThan(dry.tail * 10 + 1e-4);
    expect(off.held).toBeCloseTo(dry.held, 4);
  });

  it('an imported program keeps the effect slots it brought', async () => {
    const program = new Array<number>(TunefishParam.PARAM_COUNT).fill(0);
    program[TunefishParam.EFFECT_1] = 0.2;
    sent = [];
    const synth = new TunefishSynth({ reverbWet: 0.3 });
    synth.setParameters(program);
    await synth.ready();
    synth.set('reverbWet', 0.6);
    expect(slotsSent()).toEqual([0.2]);
    synth.dispose();
  });
});
