/**
 * A knob of the Vital or Odin2 page moved the running plug-in at most, and the saved song did not hold it. It is now
 * kept in `parameters.knobs`: under real engine names, handed to the running plug-in without a rebuild, and set again
 * after the patch when the synth is created.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, it, expect, vi } from 'vitest';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

const calls = vi.hoisted(() => ({ engine: [] as unknown[][], port: [] as Array<Record<string, unknown>> }));
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({ instruments: new Map() }, {
    get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : (...args: unknown[]) => { calls.engine.push([k, ...args]); }),
  }),
}));
vi.mock('@/utils/audio-context', async (original) => ({
  ...(await original<object>()),
  getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, disconnect: () => {} }) }),
}));
vi.mock('../vstbridge-loader', () => ({
  ensureVSTBridgeLoaded: async () => ({ wasmBinary: new ArrayBuffer(0), jsCode: '' }),
  createVSTBridgeNode: () => {
    const port = {
      onmessage: null as ((e: { data: unknown }) => void) | null,
      postMessage: (m: Record<string, unknown>) => {
        calls.port.push(m);
        if (m.type === 'getParams') port.onmessage?.({ data: { type: 'params', params: [{ id: 7, name: 'fil1_res', min: 0, max: 1, defaultValue: 0 }] } });
      },
    };
    return { workletNode: { port }, readyPromise: Promise.resolve() };
  },
}));
vi.mock('../odin2Preset', async (original) => ({
  ...(await original<object>()),
  loadBundledOdin2Preset: async () => { calls.port.push({ type: 'patch' }); return true; },
}));

import { useInstrumentStore } from '@/stores';
import { createDefaultInstrument } from '@/stores/instrument/presetOps';
import { STORED_KNOB_ROUTES } from '@/midi/performance/storedKnobRoutes';
import { ODIN2_PRESET_PARAM_KEY } from '../odin2Preset';
import { ODIN2_PARAM_TABLE } from '../odin2ParamTable';
import { VSTBridgeSynth } from '../VSTBridgeSynth';
import type { VSTBridgeDescriptor } from '../synth-registry';

interface VitalInstance {
  initialize(sampleRate: number): void;
  getParameterCount(): number;
  getParameterName(id: number): string;
  getParameterMin(id: number): number;
  getParameterMax(id: number): number;
}

describe('stored plug-in knobs', () => {
  it('Vital knobs are stored under parameter names of the engine, over their whole range', async () => {
    const file = resolve(__dirname, '../../../../public/vital/Vital');
    const create = (await import(/* @vite-ignore */ pathToFileURL(`${file}.js`).href)).default as
      (o: object) => Promise<{ VitalSynth: new () => VitalInstance }>;
    const synth = new (await create({ wasmBinary: readFileSync(`${file}.wasm`) })).VitalSynth();
    synth.initialize(48000);
    const range = new Map(Array.from({ length: synth.getParameterCount() }, (_, i) => [synth.getParameterName(i), [synth.getParameterMin(i), synth.getParameterMax(i)]]));
    const knobs = STORED_KNOB_ROUTES.filter(([id]) => id.startsWith('vital.'));
    expect(knobs).toHaveLength(7);
    for (const [id, { path, valueAt }] of knobs) {
      const [min, max] = range.get(path.replace('parameters.knobs.', '')) ?? [];
      expect(valueAt(0, undefined), id).toBeCloseTo(min!, 4);
      expect(valueAt(1, undefined), id).toBeCloseTo(max!, 4);
    }
  }, 60000);

  it('sets the stored knobs again after the patch', async () => {
    calls.port.length = 0;
    const config = { ...createDefaultInstrument(1), synthType: 'Odin2' as SynthType, parameters: { [ODIN2_PRESET_PARAM_KEY]: 'any', knobs: { fil1_res: 0.6 } } } as InstrumentConfig;
    await new VSTBridgeSynth({ id: 'Odin2' } as VSTBridgeDescriptor, config).ensureInitialized();
    expect(calls.port.filter((m) => m.type !== 'getParams')).toEqual([{ type: 'patch' }, { type: 'parameter', paramId: 7, value: 0.6 }]);
  });

  it('Odin2 knobs turned by MIDI are stored in the units of the engine, over their whole range', () => {
    const knobs = STORED_KNOB_ROUTES.filter(([id]) => id.startsWith('odin2.'));
    expect(knobs).toHaveLength(8);
    for (const [id, { path, valueAt }] of knobs) {
      const [min, max] = ODIN2_PARAM_TABLE[path.replace('parameters.knobs.', '')];
      expect(valueAt(0, undefined), id).toBeCloseTo(min, 2);
      expect(valueAt(1, undefined), id).toBeCloseTo(max, 2);
    }
  });

  it('sets a knob that is stored under its engine id, as the Surge view stores them', async () => {
    calls.port.length = 0;
    const config = { ...createDefaultInstrument(1), synthType: 'Surge' as SynthType, parameters: { knobs: { 300: 0.25 } } } as unknown as InstrumentConfig;
    await new VSTBridgeSynth({ id: 'Surge' } as VSTBridgeDescriptor, config).ensureInitialized();
    expect(calls.port).toContainEqual({ type: 'parameter', paramId: 300, value: 0.25 });
  });

  it('hands a turn to the running plug-in without a rebuild; another patch still rebuilds', () => {
    const instrument = { ...createDefaultInstrument(1), synthType: 'Vital' as SynthType, parameters: { patch: 'a', knobs: { env_1_decay: 1 } } } as unknown as InstrumentConfig;
    const update = (parameters: object) => {
      useInstrumentStore.setState({ instruments: [structuredClone(instrument)], currentInstrumentId: 1 });
      calls.engine.length = 0;
      useInstrumentStore.getState().updateInstrument(1, { parameters } as unknown as Partial<InstrumentConfig>);
      return calls.engine.filter(([name]) => name === 'updateComplexSynthParameters' || name === 'invalidateInstrument');
    };
    expect(update({ patch: 'a', knobs: { env_1_decay: 1, env_1_attack: 2 } })).toEqual([['updateComplexSynthParameters', 1, { env_1_attack: 2 }]]);
    expect(update({ patch: 'b', knobs: undefined }).map(([name]) => name)).toContain('invalidateInstrument');
  });
});
