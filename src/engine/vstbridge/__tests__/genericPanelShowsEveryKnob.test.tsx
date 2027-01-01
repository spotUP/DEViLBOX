/**
 * The generic page of OB-Xf, Helm, Sorcer, Melodica and Tonewheel Organ said "No parameters exposed by this synth": the
 * binding macro took member pointers of an unregistered base class, and embind left those methods out of the module.
 * Real modules in the real worklet: the page shows every parameter, and a turned knob is stored and changes the sound.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

const ROOT = resolve(__dirname, '../../../..');
const PUBLIC = resolve(ROOT, 'public');

type Message = Record<string, unknown>;
interface Port { onmessage: ((e: { data: Message }) => unknown) | null; postMessage(m: Message): void }
interface Processor { port: Port; process(inputs: unknown[], outputs: Float32Array[][]): boolean }
interface Options { processorOptions: { synthClassName: string; moduleFactoryName: string } }

const live = vi.hoisted(() => ({
  Processor: null as unknown as new (options: Options) => Processor,
  processor: null as unknown as Processor,
  synth: null as unknown,
}));
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({ getInstrumentKey: () => 1, ensureInstrumentReady: async () => {}, instruments: new Map([[1, live.synth]]) }),
}));
vi.mock('@/utils/audio-context', async (original) => ({
  ...(await original<object>()),
  getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, disconnect: () => {} }) }),
}));
vi.mock('../vstbridge-loader', async () => {
  const { preprocessEmscriptenJS } = await import('../../mame/mame-wasm-loader');
  return {
    ensureVSTBridgeLoaded: async (_context: unknown, d: VSTBridgeDescriptor) => ({
      wasmBinary: readFileSync(resolve(PUBLIC, d.wasmDir, `${d.wasmFile}.wasm`)),
      jsCode: preprocessEmscriptenJS(readFileSync(resolve(PUBLIC, d.wasmDir, `${d.wasmFile}.js`), 'utf8'), '/'),
    }),
    createVSTBridgeNode: (_context: unknown, d: VSTBridgeDescriptor, wasmBinary: Uint8Array, jsCode: string) => {
      const node: Port = { onmessage: null, postMessage: (data) => { void processor.port.onmessage?.({ data }); } };
      const processor = new live.Processor({ processorOptions: { synthClassName: d.synthClassName, moduleFactoryName: d.moduleFactoryName } });
      live.processor = processor;
      processor.port.postMessage = (data) => { node.onmessage?.({ data }); };
      return { workletNode: { port: node }, readyPromise: processor.port.onmessage!({ data: { type: 'init', wasmBinary, jsCode } }) };
    },
  };
});

import { VSTBridgePanel } from '@components/instruments/controls/VSTBridgePanel';
import { VSTBridgeSynth } from '../VSTBridgeSynth';
import { SYNTH_REGISTRY, type VSTBridgeDescriptor } from '../synth-registry';

beforeAll(async () => {
  vi.stubGlobal('sampleRate', 48000);
  vi.stubGlobal('currentTime', 0);
  vi.stubGlobal('AudioWorkletProcessor', class { port: Port = { onmessage: null, postMessage: () => {} }; });
  vi.stubGlobal('registerProcessor', (_name: string, c: typeof live.Processor) => { live.Processor = c; });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  await import(/* @vite-ignore */ pathToFileURL(resolve(ROOT, 'public/vstbridge/VSTBridge.worklet.js')).href);
});
afterEach(cleanup);

const instrument = (synthType: string, parameters: Record<string, number> = {}) =>
  ({ id: 1, name: 'x', type: 'synth', synthType: synthType as SynthType, volume: -12, pan: 0, effects: [], parameters }) as unknown as InstrumentConfig;

async function load(config: InstrumentConfig): Promise<VSTBridgeSynth> {
  const synth = new VSTBridgeSynth(SYNTH_REGISTRY.get(config.synthType)!, config);
  await synth.ensureInitialized();
  live.synth = synth;
  return synth;
}

/** Level of the first half second of a note on the synth that loads this instrument. */
async function noteLevel(config: InstrumentConfig): Promise<number> {
  await load(config);
  const [left, right] = [new Float32Array(128), new Float32Array(128)];
  await live.processor.port.onmessage!({ data: { type: 'noteOn', note: 60, velocity: 100 } });
  let sum = 0;
  for (let block = 0; block < 188; block++) {
    live.processor.process([], [[left, right]]);
    for (const x of left) sum += x * x;
  }
  return Math.sqrt(sum / (188 * 128));
}

describe('generic plug-in page', () => {
  it.each([['OBXf', 104], ['Helm', 139], ['Sorcer', 21], ['Melodica', 10], ['TonewheelOrgan', 17]])(
    '%s shows its %i knobs, and a turned knob is stored and heard after a reload', async (synthType, count) => {
      const synth = await load(instrument(synthType));
      const params = synth.getParams();
      expect(params, 'the worklet lists every parameter').toHaveLength(count);
      expect(params.filter((p) => !p.name), 'every parameter has a name').toEqual([]);
      const stored = new Set(Object.values(SYNTH_REGISTRY.get(synthType)!.paramMapping!));
      expect(params.filter((p) => !stored.has(p.id)).map((p) => p.name), 'knobs the song would not keep').toEqual([]);

      const onChange = vi.fn();
      const view = render(<VSTBridgePanel instrument={instrument(synthType)} onChange={onChange} />);
      expect(await view.findAllByRole('slider')).toHaveLength(count);
      const volume = params.findIndex((p) => /volume|master/i.test(p.name));
      expect(volume, 'the synth has a volume').toBeGreaterThanOrEqual(0);
      fireEvent.keyDown(view.getAllByRole('slider')[volume], { key: 'Home' });
      expect(onChange).toHaveBeenCalledTimes(1);
      const { parameters } = onChange.mock.calls[0][0] as { parameters: Record<string, number> };
      expect(Object.values(parameters)).toEqual([params[volume].min]);

      const before = await noteLevel(instrument(synthType));
      expect(before).toBeGreaterThan(0.001);
      expect(await noteLevel(instrument(synthType, parameters))).toBeLessThan(before / 2);
      // Its knob page offers the lanes; one by engine name would send 0-1 to a parameter of another range
      expect(synth.getAutomatableParams()).toEqual([]);
    }, 60000);

  it('a stored Helm modulation reaches the engine of a loaded song', async () => {
    const song = (amount: number) => JSON.parse(JSON.stringify(instrument('Helm', { 'mod:velocity>volume': amount }))) as InstrumentConfig;
    expect(await noteLevel(song(-1))).toBeLessThan(await noteLevel(song(0)) / 2);
  }, 60000);

  it('the binding macros take no member pointer that can belong to the base class', () => {
    const header = readFileSync(resolve(ROOT, 'juce-wasm/common/WASMExports.h'), 'utf8').replace(/\/\/.*/g, '');
    const own = ['processJS', 'loadSysExJS']; // defined by each synth itself
    const pointers = [...header.matchAll(/&\s*\w+::(\w+)/g)].map((m) => m[1]);
    expect(pointers.filter((name) => !own.includes(name))).toEqual([]);
  });
});
