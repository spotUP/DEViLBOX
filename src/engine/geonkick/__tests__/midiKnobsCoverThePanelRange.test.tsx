/**
 * A Geonkick knob turned from MIDI reaches what the panel's knob reaches. The page sent 0-1 where the engine takes
 * seconds and Hz, so a full turn of the cutoff stayed at the 20 Hz bottom, and the worklet took a level of 0 for full.
 * Goes the whole way: router, store, GeonkickSynth.set(), the real worklet and its wasm.
 */
import { it, expect, vi, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const live = vi.hoisted(() => new Map<number, unknown>());
const knobs = vi.hoisted(() => new Map<string, { min: number; max: number; logarithmic?: boolean }>());
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({ instruments: live }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined) }),
}));
vi.mock('@components/controls/Knob', () => ({
  Knob: (p: { label: string; min: number; max: number; logarithmic?: boolean }) => { if (!knobs.has(p.label)) knobs.set(p.label, p); return null; },
}));

import { useInstrumentStore } from '@/stores';
import { createDefaultInstrument } from '@/stores/instrument/presetOps';
import { applySynthTypeDefaults } from '@/stores/instrument/synthTypeDefaults';
import { GeonkickControls } from '@/components/instruments/controls/GeonkickControls';
import { knobValue, routeParameterToEngine } from '@/midi/performance/parameterRouter';
import { SYNTH_PARAMETER_MAPS } from '@/midi/performance/synthParameterMaps';
import { inlineWorkletImports } from '@/engine/__tests__/workletHarness';
import { GeonkickEngine } from '../GeonkickEngine';
import { GeonkickSynth } from '../GeonkickSynth';

const MIDDLE_HZ = Math.sqrt(20 * 20000); // the panel draws frequencies on a logarithmic knob
const FREQUENCY = [20, MIDDLE_HZ, 20000];
const LEVEL = [0, 0.5, 1];
/** Low, middle and high of the panel's knob, and its label there. */
const PANEL: Record<string, [label: string, values: number[]]> = {
  length: ['Length', [0.05, 2.025, 4]], amplitude: ['Kick Amplitude', LEVEL], limiter: ['Limiter', [0, 0.75, 1.5]],
  filterCutoff: ['Cutoff', FREQUENCY], filterQ: ['Q', [0.1, 10.05, 20]],
  distDrive: ['Drive', [0, 5, 10]], distVolume: ['Volume', [0, 1, 2]],
  osc0Freq: ['Frequency', FREQUENCY], osc0Amp: ['Amplitude', LEVEL],
  osc1Freq: ['Frequency', FREQUENCY], osc1Amp: ['Amplitude', LEVEL],
  osc2Freq: ['Frequency', FREQUENCY], osc2Amp: ['Amplitude', LEVEL],
};
const IDS = Object.keys(PANEL);

const RATE = 48000;
type Proc = {
  port: { onmessage: (e: { data: unknown }) => unknown };
  initWasm: (wasm: Uint8Array, js: string) => Promise<void>;
  initialized: boolean;
  process: (inputs: unknown[], outputs: Float32Array[][]) => boolean;
};
let frames: FrameRequestCallback[] = [];
let Processor: new () => Proc;
let wasm: Uint8Array;
let js: string;

beforeAll(() => {
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
  vi.stubGlobal('fetch', () => new Promise(() => {}));
  vi.stubGlobal('sampleRate', RATE);
  vi.stubGlobal('currentTime', 0);
  const dir = resolve(__dirname, '../../../../public/geonkick');
  wasm = new Uint8Array(readFileSync(resolve(dir, 'Geonkick.wasm')));
  js = readFileSync(resolve(dir, 'Geonkick.js'), 'utf8');
  new Function('AudioWorkletProcessor', 'registerProcessor', inlineWorkletImports(readFileSync(resolve(dir, 'Geonkick.worklet.js'), 'utf8'), 'geonkick'))(
    class { port = { postMessage: () => {}, onmessage: null }; }, (_n: string, cls: new () => Proc) => { Processor = cls; });
});
afterAll(() => { vi.unstubAllGlobals(); cleanup(); });

/** Turns one knob on a fresh kick with filter, distortion and three oscillators on; `sound` is its first 0.3 s (3 s for the length). */
async function turned(key: string, turn: number) {
  const proc = new Processor();
  await proc.initWasm(wasm, js);
  expect(proc.initialized).toBe(true);
  const engine = Object.create(GeonkickEngine.prototype) as GeonkickEngine;
  Object.assign(engine, { workletNode: { port: { postMessage: (data: unknown) => proc.port.onmessage({ data }) } } });
  engine.setFilterEnabled(true);
  engine.setFilterCutoff(400);
  engine.setDistortionEnabled(true);
  engine.setDistortionDrive(2);
  [0, 1, 2].forEach((n) => { engine.enableOscillator(n, true); engine.setOscillatorFrequency(n, 200 * (n + 1)); engine.setOscillatorAmplitude(n, 0.3); });
  const synth = Object.create(GeonkickSynth.prototype) as GeonkickSynth;
  Object.assign(synth, { engine, _disposed: false });
  const set = vi.spyOn(synth, 'set');
  live.clear();
  live.set((1 << 16) | 0xffff, synth);
  const fresh = createDefaultInstrument(1);
  applySynthTypeDefaults(fresh, 'Geonkick', false);
  useInstrumentStore.setState({ instruments: [fresh], currentInstrumentId: 1 });
  routeParameterToEngine(`geonkick.${key}`, turn, 1);
  const run = frames; frames = []; run.forEach((f) => f(0));
  proc.port.onmessage({ data: { type: 'noteOn', note: 69, velocity: 127 } });
  const sound: number[] = [];
  for (let n = 0; n < (key === 'length' ? 3 : 0.3) * RATE; n += 128) {
    const out = new Float32Array(128);
    proc.process([], [[out]]);
    for (const v of out) sound.push(v);
  }
  return { set, sound, instrument: useInstrumentStore.getState().instruments[0] };
}
const rms = (a: number[], b?: number[]) => Math.sqrt(a.reduce((s, v, i) => s + (v - (b?.[i] ?? 0)) ** 2, 0) / a.length);

it.each(IDS)('%s: low, middle and high turns set and store the panel values, and each sounds different', async (key) => {
  const sounds: number[][] = [];
  for (const [i, turn] of [0, 0.5, 1].entries()) {
    const { set, sound, instrument } = await turned(key, turn);
    const want = PANEL[key][1][i];
    expect(set.mock.calls).toEqual([[key, expect.closeTo(want, 6)]]);
    expect(instrument.geonkick?.knobs).toEqual({ [key]: expect.closeTo(want, 6) });
    expect(knobValue(`geonkick.${key}`, instrument)).toBeCloseTo(turn, 2);
    sounds.push(sound);
  }
  expect(sounds.every((s) => s.every(Number.isFinite))).toBe(true);
  expect(rms(sounds[0], sounds[1])).toBeGreaterThan(1e-3);
  expect(rms(sounds[1], sounds[2])).toBeGreaterThan(1e-3);
});

it.each(['amplitude', 'limiter', 'distVolume'])('%s at the bottom is silent, not full', async (key) => {
  expect(rms((await turned(key, 0)).sound)).toBeLessThan(1e-4);
});

it('the panel knobs and the page readout have the same ranges', async () => {
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ bundles: [] }) }));
  render(<GeonkickControls config={{}} instrumentId={1} onChange={() => {}} />);
  fireEvent.click(await screen.findByRole('tab', { name: /^kick$/i }));
  knobs.set('Kick Amplitude', knobs.get('Amplitude')!);
  knobs.delete('Amplitude'); // the oscillator page has its own
  fireEvent.click(screen.getByRole('tab', { name: /^oscillator$/i }));
  const page = new Map(SYNTH_PARAMETER_MAPS.Geonkick!.map((p) => [p.id, p]));
  expect([...page.keys()].sort()).toEqual(IDS.map((k) => `geonkick.${k}`).sort());
  for (const key of IDS) {
    const [label, [min, , max]] = PANEL[key];
    const log = max === 20000;
    expect(knobs.get(label), key).toMatchObject({ min, max });
    expect(!!knobs.get(label)!.logarithmic, key).toBe(log);
    expect(page.get(`geonkick.${key}`), key).toMatchObject({ min, max });
    expect(!!page.get(`geonkick.${key}`)!.log, key).toBe(log);
  }
});
