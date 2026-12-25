/**
 * Regression: after a Surge patch import, and after reopening a saved song, the panel showed the engine's reset
 * values at every knob, not the values the patch sounds with. Without a patch 86 knobs also differed from the sound.
 * Real panel, store, import, save path, bridge synth, worklet and Surge wasm; what the engine holds is the reference.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';

const ROOT = resolve(__dirname, '../../../../..');
const PATCHES = resolve(ROOT, 'third-party/surge-xt/resources/test-data/patches');
const PATCH = 'ADSR-Self-Oscillate.fxp';

type Message = Record<string, unknown>;
interface Port { onmessage: ((e: { data: Message }) => unknown) | null; postMessage(m: Message): void }
interface EngineSynth { getParameter(id: number): number; getParameterCount(): number }
interface Processor { port: Port; synth: EngineSynth }

const live = vi.hoisted(() => ({
  Processor: null as unknown as new (options: object) => Processor,
  processor: null as unknown as Processor,
  instruments: new Map<number, unknown>(),
  create: null as unknown as (config: unknown) => { ensureInitialized(): Promise<void> },
  mayStart: true,
}));
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({
    instruments: live.instruments,
    getInstrumentKey: (id: number) => id,
    instancesOf: (id: number) => [live.instruments.get(id)].filter(Boolean),
    invalidateInstrument: (id: number) => { live.instruments.delete(id); },
    updateComplexSynthParameters: (id: number, config: Message) => (live.instruments.get(id) as { applyConfig(c: Message): void } | undefined)?.applyConfig(config),
    ensureInstrumentReady: async (config: { id: number }) => {
      if (!live.mayStart) return;
      if (!live.instruments.has(config.id)) live.instruments.set(config.id, live.create(config));
      await (live.instruments.get(config.id) as ReturnType<typeof live.create>).ensureInitialized();
    },
  }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined) }),
}));
vi.mock('@/utils/audio-context', async (original) => ({
  ...(await original<object>()),
  getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, disconnect: () => {} }) }),
}));
vi.mock('@engine/audio/endWorklet', () => ({ endWorklet: () => {} }));
vi.mock('@engine/vstbridge/vstbridge-loader', async () => {
  const { preprocessEmscriptenJS } = await import('@engine/mame/mame-wasm-loader');
  return {
    ensureVSTBridgeLoaded: async () => ({
      wasmBinary: readFileSync(resolve(ROOT, 'public/surge/Surge.wasm')),
      jsCode: preprocessEmscriptenJS(readFileSync(resolve(ROOT, 'public/surge/Surge.js'), 'utf8'), '/'),
    }),
    createVSTBridgeNode: (_context: unknown, d: { synthClassName: string; moduleFactoryName: string }, wasmBinary: Uint8Array, jsCode: string) => {
      const processor = new live.Processor({ processorOptions: { synthClassName: d.synthClassName, moduleFactoryName: d.moduleFactoryName } });
      const port = Object.assign(new EventTarget(), {
        onmessage: null as Port['onmessage'],
        postMessage: (data: Message) => { void processor.port.onmessage?.({ data }); },
      });
      processor.port.postMessage = (data) => {
        port.onmessage?.({ data });
        port.dispatchEvent(new MessageEvent('message', { data }));
      };
      live.processor = processor;
      return { workletNode: { port }, readyPromise: processor.port.onmessage!({ data: { type: 'init', wasmBinary, jsCode } }) };
    },
  };
});

import { useInstrumentStore } from '@/stores';
import { createDefaultInstrument } from '@/stores/instrument/presetOps';
import { savedSongToApply, savedSongToJson } from '@/lib/song/savedSong';
import { snapshotSong } from '@/lib/song/snapshotSong';
import { surgePresetFormat } from '@/lib/presetImport/surge';
import { VSTBridgeSynth } from '@engine/vstbridge/VSTBridgeSynth';
import { SYNTH_REGISTRY } from '@engine/vstbridge/synth-registry';
import { SurgeControls } from '../SurgeControls';
import { usePatchKnobs } from '../usePatchKnobs';

beforeAll(async () => {
  vi.stubGlobal('sampleRate', 48000);
  vi.stubGlobal('currentTime', 0);
  vi.stubGlobal('AudioWorkletProcessor', class { port: Port = { onmessage: null, postMessage: () => {} }; });
  vi.stubGlobal('registerProcessor', (_name: string, c: typeof live.Processor) => { live.Processor = c; });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  await import(/* @vite-ignore */ pathToFileURL(resolve(ROOT, 'public/vstbridge/VSTBridge.worklet.js')).href);
  live.create = (config) => new VSTBridgeSynth(SYNTH_REGISTRY.get('Surge')!, structuredClone(config) as InstrumentConfig);
});
afterEach(() => { cleanup(); live.instruments.clear(); live.mayStart = true; });

const stored = () => useInstrumentStore.getState().instruments[0];
let knobs: ReturnType<typeof usePatchKnobs>;
function Page() {
  const instrument = useInstrumentStore((s) => s.instruments[0]);
  const onChange = (u: Partial<InstrumentConfig>) => useInstrumentStore.getState().updateInstrumentRealtime(1, u);
  knobs = usePatchKnobs(instrument, onChange);
  return <SurgeControls instrument={instrument} onChange={onChange} />;
}
const settle = () => act(() => new Promise<void>((r) => { setTimeout(r, 700); }));
async function startSynth() {
  const synth = live.create(stored());
  live.instruments.set(1, synth);
  await synth.ensureInitialized();
}
async function open(parameters: object) {
  useInstrumentStore.setState({
    instruments: [{ ...createDefaultInstrument(1), synthType: 'Surge', parameters } as InstrumentConfig], currentInstrumentId: 1,
  });
  await startSynth();
  const page = render(<Page />);
  await settle();
  return page;
}
const readPatch = (file: string) =>
  (surgePresetFormat.parse(new Uint8Array(readFileSync(resolve(PATCHES, file))), file) as Awaited<ReturnType<typeof surgePresetFormat.parse>>).presets[0];
const importPatch = async (file: string) => {
  const update = (u: Partial<InstrumentConfig>) => useInstrumentStore.getState().updateInstrument(1, u);
  await act(async () => { expect(await surgePresetFormat.apply!(readPatch(file), { instrumentId: 1, update } as never)).toBeNull(); });
  await settle();
};
const onPage = () => Object.fromEntries(knobs.paramValues);
const inEngine = () => {
  const { synth } = live.processor;
  return Object.fromEntries(Array.from({ length: synth.getParameterCount() }, (_, id) => [id, synth.getParameter(id)]));
};
const idOf = (name: string) => knobs.paramByName.get(name)!.id;
const slider = (page: ReturnType<typeof render>, tab: string, label: string) => {
  fireEvent.click(page.getByRole('tab', { name: tab }));
  return page.getAllByRole('slider', { name: label })[0];
};
const NOTICE = /values of this patch are not read yet/;

describe('Surge panel', () => {
  it('without a patch shows what the engine starts with, not its reset values', async () => {
    await open({});
    expect(knobs.paramValues.size).toBe(766);
    expect(onPage()).toEqual(inEngine());
    expect(knobs.paramValues.get(idOf('A Volume'))).toBeCloseTo(0.891, 3);
  }, 60000);

  describe.skipIf(!existsSync(resolve(PATCHES, PATCH)))('with a patch file', () => {
    it('shows every value of an imported patch, also after the song is saved and reopened', async () => {
      const page = await open({});
      const start = onPage();
      await importPatch(PATCH);
      expect(page.queryByText(NOTICE)).toBeNull();
      const imported = onPage();
      expect(imported).toEqual(inEngine());
      const moved = Object.keys(start).filter((id) => imported[id] !== start[id]);
      expect(moved.length, 'the patch differs from the start patch').toBeGreaterThan(10);

      cleanup();
      const { instruments } = savedSongToApply(JSON.parse(savedSongToJson({ ...snapshotSong() })));
      useInstrumentStore.setState({ instruments: instruments as InstrumentConfig[], currentInstrumentId: 1 });
      await startSynth();
      const again = render(<Page />);
      await settle();
      expect(onPage()).toEqual(inEngine());
      expect(onPage()).toEqual(imported);
      expect(again.queryByText(NOTICE)).toBeNull();
    }, 60000);

    it('keeps a stored knob over the patch, and a turn moves and stores that knob alone', async () => {
      const surgePatch = readPatch(PATCH).config!.parameters!.surgePatch;
      const page = await open({ surgePatch });
      const before = onPage();
      const sustain = idOf('A Amp EG Sustain');
      const cutoff = idOf('A Filter 1 Cutoff');
      const turned = before[cutoff] === 0.25 ? 0.75 : 0.25;
      await act(async () => knobs.setParam(cutoff, turned));
      expect(onPage()).toEqual({ ...before, [cutoff]: turned });
      fireEvent.keyDown(slider(page, 'ENV', 'Sustain'), { key: before[sustain] > 0.5 ? 'Home' : 'End' });
      await settle();
      const end = before[sustain] > 0.5 ? 0 : 1;
      expect(onPage()).toEqual({ ...before, [cutoff]: turned, [sustain]: end });
      expect(stored().parameters).toEqual({ surgePatch, knobs: { [cutoff]: turned, [sustain]: end } });

      cleanup();
      await startSynth();
      render(<Page />);
      await settle();
      expect(onPage(), 'the reopened page').toEqual({ ...before, [cutoff]: turned, [sustain]: end });
    }, 60000);

    it('says so while no engine has read the patch, and keeps its knobs', async () => {
      const page = await open({});
      live.mayStart = false;
      await act(async () => useInstrumentStore.getState().updateInstrumentRealtime(1, { parameters: readPatch('Church.fxp').config!.parameters }));
      expect(page.getByText(NOTICE)).toBeTruthy();
      expect(page.getAllByRole('slider').length).toBeGreaterThan(0);
      await startSynth();
      await settle();
      expect(page.queryByText(NOTICE)).toBeNull();
      expect(onPage()).toEqual(inEngine());
    }, 60000);
  });
});
