/**
 * Vital picked in the create dialog, or as a new type for an instrument, showed "Loading Vital..." and "Loading
 * parameters..." forever: the panels waited for an engine instance that only a played note made. A load that failed
 * was not shown either. Real modules in the real worklet.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

const ROOT = resolve(__dirname, '../../../../..');

type Message = Record<string, unknown>;
interface Port { onmessage: ((e: { data: Message }) => unknown) | null; postMessage(m: Message): void }
interface Options { processorOptions: { synthClassName: string; moduleFactoryName: string } }

const live = vi.hoisted(() => ({
  Processor: null as unknown as new (options: Options) => { port: Port },
  mode: 'works' as 'works' | 'missing' | 'hangs' | 'never answers',
  instruments: new Map<number, { dispose(): void; ensureInitialized(): Promise<void> }>(),
}));
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({
    getInstrumentKey: (id: number) => id,
    instruments: live.instruments,
    ensureInstrumentReady: async (config: InstrumentConfig) => {
      if (!live.instruments.has(config.id)) live.instruments.set(config.id, new VSTBridgeSynth(SYNTH_REGISTRY.get(config.synthType)!, config));
      await live.instruments.get(config.id)!.ensureInitialized();
    },
  }),
}));
vi.mock('@/utils/audio-context', async (original) => ({
  ...(await original<object>()),
  getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, disconnect: () => {} }) }),
}));
vi.mock('@engine/vstbridge/vstbridge-loader', async () => {
  const { preprocessEmscriptenJS } = await import('@engine/mame/mame-wasm-loader');
  return {
    ensureVSTBridgeLoaded: async (_context: unknown, d: VSTBridgeDescriptor) => {
      if (live.mode === 'missing') throw new Error(`${d.wasmFile}.wasm did not load (HTTP 404)`);
      if (live.mode === 'hangs') await new Promise(() => {});
      const file = resolve(ROOT, 'public', d.wasmDir, d.wasmFile);
      return { wasmBinary: readFileSync(`${file}.wasm`), jsCode: preprocessEmscriptenJS(readFileSync(`${file}.js`, 'utf8'), '/') };
    },
    createVSTBridgeNode: (_context: unknown, d: VSTBridgeDescriptor, wasmBinary: Uint8Array, jsCode: string) => {
      const node: Port = { onmessage: null, postMessage: () => {} };
      if (live.mode === 'never answers') return { workletNode: { port: node }, readyPromise: new Promise(() => {}) };
      const processor = new live.Processor({ processorOptions: { synthClassName: d.synthClassName, moduleFactoryName: d.moduleFactoryName } });
      node.postMessage = (data) => { void processor.port.onmessage?.({ data }); };
      processor.port.postMessage = (data) => { node.onmessage?.({ data }); };
      return { workletNode: { port: node }, readyPromise: processor.port.onmessage!({ data: { type: 'init', wasmBinary, jsCode } }) };
    },
  };
});

import { VSTBridgeSynth } from '@engine/vstbridge/VSTBridgeSynth';
import { SYNTH_REGISTRY, type VSTBridgeDescriptor } from '@engine/vstbridge/synth-registry';
import { MelodicaControls } from '../MelodicaControls';
import { Odin2Controls } from '../Odin2Controls';
import { SurgeControls } from '../SurgeControls';
import { TonewheelOrganControls } from '../TonewheelOrganControls';
import { VitalControls } from '../VitalControls';
import { VSTBridgePanel } from '../VSTBridgePanel';

const OWN_PANEL = { Vital: VitalControls, Odin2: Odin2Controls, Surge: SurgeControls, Melodica: MelodicaControls, TonewheelOrgan: TonewheelOrganControls };
const SYNTHS = [...SYNTH_REGISTRY.keys()];
const PANELS = [
  ...Object.entries(OWN_PANEL).map(([synthType, Panel]) => ({ name: `${synthType} panel`, synthType, Panel })),
  ...SYNTHS.map((synthType) => ({ name: `${synthType} generic page`, synthType, Panel: VSTBridgePanel })),
];

beforeAll(async () => {
  vi.stubGlobal('sampleRate', 48000);
  vi.stubGlobal('currentTime', 0);
  vi.stubGlobal('AudioWorkletProcessor', class { port: Port = { onmessage: null, postMessage: () => {} }; });
  vi.stubGlobal('registerProcessor', (_name: string, c: typeof live.Processor) => { live.Processor = c; });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  await import(/* @vite-ignore */ pathToFileURL(resolve(ROOT, 'public/vstbridge/VSTBridge.worklet.js')).href);
});
beforeEach(() => { live.mode = 'works'; live.instruments.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const instrument = (synthType: string) =>
  ({ id: -1, name: 'x', type: 'synth', synthType: synthType as SynthType, volume: -12, pan: 0, effects: [], parameters: {} }) as unknown as InstrumentConfig;
const spinners = (view: { container: HTMLElement }) => view.container.querySelectorAll('.animate-spin').length;

describe('plug-in panel of an instrument no note was played on', () => {
  it('covers every plug-in of the registry', () => expect(SYNTHS.length).toBeGreaterThanOrEqual(9));

  it.each(PANELS)('$name: one spinner, then its knobs', async ({ synthType, Panel }) => {
    const view = render(<Panel instrument={instrument(synthType)} onChange={() => {}} />);
    expect(spinners(view), 'one spinner').toBe(1);
    expect((await view.findAllByRole('slider', {}, { timeout: 15000 })).length).toBeGreaterThan(0);
    expect(spinners(view)).toBe(0);
  }, 60000);

  it.each(PANELS)('$name: a failed load is a message, and Try Again loads it', async ({ synthType, Panel }) => {
    live.mode = 'missing';
    const view = render(<Panel instrument={instrument(synthType)} onChange={() => {}} />);
    expect((await view.findByRole('alert')).textContent).toContain('did not load (HTTP 404)');
    expect(spinners(view)).toBe(0);
    live.mode = 'works';
    fireEvent.click(view.getByRole('button', { name: 'Try Again' }));
    expect((await view.findAllByRole('slider', {}, { timeout: 15000 })).length).toBeGreaterThan(0);
  }, 60000);

  it('a load that never ends becomes a message after 30 seconds', async () => {
    vi.useFakeTimers();
    live.mode = 'hangs';
    const view = render(<VitalControls instrument={instrument('Vital')} onChange={() => {}} />);
    await act(() => vi.advanceTimersByTimeAsync(29_000));
    expect(view.queryByRole('alert')).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(view.getByRole('alert').textContent).toContain('did not finish loading within 30 seconds');
    expect(spinners(view)).toBe(0);
  });

  it('a synth replaced while it loads does not hold the panel up', async () => {
    live.mode = 'never answers';
    const view = render(<VitalControls instrument={instrument('Vital')} onChange={() => {}} />);
    await vi.waitFor(() => expect(live.instruments.size).toBe(1));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    live.mode = 'works';
    live.instruments.get(-1)!.dispose();
    live.instruments.clear();
    expect((await view.findAllByRole('slider', {}, { timeout: 5000 })).length).toBeGreaterThan(0);
  }, 20000);

  it('a panel follows a change of the synth type', async () => {
    const view = render(<VSTBridgePanel instrument={instrument('Melodica')} onChange={() => {}} />);
    await view.findAllByRole('slider', {}, { timeout: 15000 });
    live.instruments.get(-1)!.dispose(); // the type menu drops the old synth
    live.instruments.clear();
    const onChange = vi.fn();
    view.rerender(<VSTBridgePanel instrument={instrument('Sorcer')} onChange={onChange} />);
    expect(spinners(view)).toBe(1);
    const knobs = await view.findAllByRole('slider', {}, { timeout: 15000 });
    expect(knobs).toHaveLength(21);
    fireEvent.keyDown(knobs[0], { key: 'End' });
    fireEvent.keyDown(knobs[0], { key: 'Home' });
    const names = onChange.mock.calls.flatMap(([update]) => Object.keys((update as { parameters: object }).parameters));
    expect(names.length).toBeGreaterThan(0);
    expect(Object.keys(SYNTH_REGISTRY.get('Sorcer')!.paramMapping!), 'stored under a name of the new synth').toEqual(expect.arrayContaining(names));
  }, 60000);
});
