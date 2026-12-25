/**
 * A knob of the Vital or Odin2 page moved the running plug-in at most, and the saved song did not hold it. It is now
 * kept in `parameters.knobs`: under real engine names, handed to the running plug-in without a rebuild, and set again
 * after the patch when the synth is created.
 */
import { existsSync, readFileSync } from 'node:fs';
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
import { savedSongToApply, savedSongToJson } from '@/lib/song/savedSong';
import { snapshotSong } from '@/lib/song/snapshotSong';
import { routeParameterToEngine } from '@/midi/performance/parameterRouter';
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

interface SurgeInstance {
  initialize(sampleRate: number): void;
  setParameter(id: number, value: number): void;
  getParameter(id: number): number;
  getParameterName(id: number): string;
  handleCommand(type: string, data: Uint8Array): boolean;
  noteOn(note: number, velocity: number): void;
  noteOff(note: number): void;
  process(left: number, right: number, frames: number): void;
}
interface SurgeModule { SurgeSynth: new () => SurgeInstance; _malloc(bytes: number): number; getValue(at: number, type: string): number }
// In a submodule, which the build server does not fetch
const SURGE_PATCH = resolve(__dirname, '../../../../third-party/surge-xt/resources/test-data/patches/ADSR-Self-Oscillate.fxp');
const SURGE_FILE = resolve(__dirname, '../../../../public/surge/Surge');
// UI_BUILD_ROOT points the test at another copy of public/ (the proof on an old build)
const SURGE_WASM = process.env.UI_BUILD_ROOT ? resolve(process.env.UI_BUILD_ROOT, 'surge/Surge.wasm') : `${SURGE_FILE}.wasm`;

/** A fresh real engine. Clock and random source stand still: Surge starts its oscillators at a random phase. */
async function surge() {
  vi.spyOn(Date, 'now').mockReturnValue(1766620800000);
  vi.spyOn(performance, 'now').mockReturnValue(1000);
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((a) => { (a as Uint8Array).fill(7); return a; });
  const create = (await import(/* @vite-ignore */ pathToFileURL(`${SURGE_FILE}.js`).href)).default as (o: object) => Promise<SurgeModule>;
  const module = await create({ wasmBinary: readFileSync(SURGE_WASM), print: () => {}, printErr: () => {} });
  const synth = new module.SurgeSynth();
  synth.initialize(48000);
  return { module, synth };
}

/** Left channel of one note, 1.3 s held and 0.7 s released, with these parameters set as the synth sets them at load. */
async function surgeSound(messages: Array<Record<string, unknown>>): Promise<Float32Array> {
  const { module, synth } = await surge();
  const frames = 128;
  const [left, right] = [module._malloc(frames * 4), module._malloc(frames * 4)];
  for (const m of messages) if (m.type === 'parameter') synth.setParameter(m.paramId as number, m.value as number);
  const out = new Float32Array(750 * frames);
  synth.noteOn(60, 100);
  for (let block = 0; block < 750; block++) {
    if (block === 500) synth.noteOff(60);
    synth.process(left, right, frames);
    for (let i = 0; i < frames; i++) out[block * frames + i] = module.getValue(left + i * 4, 'float');
  }
  vi.restoreAllMocks();
  return out;
}
const level = (a: Float32Array): number => Math.sqrt(a.reduce((sum, x) => sum + x * x, 0) / a.length);

describe('stored plug-in knobs', () => {
  it('Surge knobs are stored under the engine id of the parameter they name', async () => {
    const { synth } = await surge();
    vi.restoreAllMocks();
    expect(typeof synth.getParameterName, 'the engine tells its parameter names').toBe('function');
    const knobs = STORED_KNOB_ROUTES.filter(([id]) => id.startsWith('surge.'));
    expect(Object.fromEntries(knobs.map(([id, { path }]) => [id, synth.getParameterName(Number(path.replace('parameters.knobs.', '')))]))).toEqual({
      'surge.osc1Type': 'A Osc 1 Type', 'surge.filterCutoff': 'A Filter 1 Cutoff', 'surge.filterReso': 'A Filter 1 Resonance',
      'surge.envAttack': 'A Amp EG Attack', 'surge.envDecay': 'A Amp EG Decay', 'surge.envSustain': 'A Amp EG Sustain', 'surge.envRelease': 'A Amp EG Release',
    });
  }, 60000);

  it('a turned Surge knob is saved with the song and changes the sound after it is loaded', async () => {
    // A low pass and a sustain below full, so that the filter and the decay can be heard at all
    const knobs = { 306: 0.1, 324: 0.5 };
    /** Turns the knob, saves the song, loads it, and renders what the new synth was told. */
    const afterReload = async (id: string | null, turn = 0) => {
      const instrument = { ...createDefaultInstrument(1), synthType: 'Surge' as SynthType, parameters: { knobs } } as unknown as InstrumentConfig;
      useInstrumentStore.setState({ instruments: [structuredClone(instrument)], currentInstrumentId: 1 });
      if (id) routeParameterToEngine(id, turn, 1);
      await new Promise((r) => { setTimeout(r, 50); }); // the router stores in the next frame
      const { instruments } = savedSongToApply(JSON.parse(savedSongToJson({ ...snapshotSong() })));
      calls.port.length = 0;
      await new VSTBridgeSynth({ id: 'Surge' } as VSTBridgeDescriptor, (instruments as InstrumentConfig[])[0]).ensureInitialized();
      return surgeSound(calls.port);
    };
    const untouched = await afterReload(null);
    expect(level(untouched)).toBeGreaterThan(0.01);
    expect(level((await afterReload(null)).map((x, i) => x - untouched[i])), 'the same settings give the same sound').toBe(0);
    for (const [id, turn] of [
      ['osc1Type', 1], ['filterCutoff', 0.2], ['filterReso', 0.9], ['envAttack', 0.7], ['envDecay', 0.8], ['envSustain', 1], ['envRelease', 0.7],
    ] as const) {
      const sound = await afterReload(`surge.${id}`, turn);
      expect.soft(level(sound.map((x, i) => x - untouched[i])), id).toBeGreaterThan(0.001);
    }
  }, 120000);

  // Surge queues a new type for its next audio block, which then put in the defaults over the values set in between.
  it.each([
    { what: 'effect', type: 63, first: 64, count: 12, steps: 31 },
    { what: 'oscillator', type: 222, first: 225, count: 7, steps: 11 },
  ])('Surge keeps the values that are set right after an $what type, for every type', async ({ what, type, first, count, steps }) => {
    const { module, synth } = await surge();
    const [left, right] = [module._malloc(512), module._malloc(512)];
    const ids = Array.from({ length: count }, (_, i) => first + i);
    expect(synth.getParameterName(type)).toMatch(what === 'effect' ? /FX.*Type/ : /Osc 1 Type/);
    const read = () => ids.map((id) => synth.getParameter(id).toFixed(4));
    const play = () => synth.process(left, right, 128);
    const setValues = () => ids.forEach((id, i) => synth.setParameter(id, 0.3 + i * 0.05));
    const seen = new Set<string>();
    let changed = 0;
    for (let step = steps; step >= 0; step--) {
      synth.setParameter(type, step / steps);
      play();
      seen.add(synth.getParameter(type).toFixed(4));
      const defaults = read();
      ids.forEach((id, i) => { synth.setParameter(id, 0.3 + i * 0.05); play(); });
      const wanted = read();
      if (wanted.join() !== defaults.join()) changed++;
      // Away and back, now without an audio block between the type and its values
      synth.setParameter(type, step === 0 ? 1 : 0);
      play();
      synth.setParameter(type, step / steps);
      setValues();
      expect.soft(read(), `${what} type ${step}, before the next block`).toEqual(wanted);
      play();
      expect.soft(read(), `${what} type ${step}, after the next block`).toEqual(wanted);
    }
    vi.restoreAllMocks();
    expect(seen.size).toBe(steps + 1);
    expect(changed).toBeGreaterThan(steps * 0.8);
  }, 60000);

  it.skipIf(!existsSync(SURGE_PATCH))('Surge loads the bytes of an imported .fxp', async () => {
    const { synth } = await surge();
    vi.restoreAllMocks();
    expect(typeof synth.handleCommand).toBe('function');
    expect(synth.handleCommand('loadPatch', new Uint8Array(readFileSync(SURGE_PATCH)))).toBe(true);
  }, 60000);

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
