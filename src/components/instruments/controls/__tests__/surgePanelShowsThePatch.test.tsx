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
import { routeParameterToEngine } from '@/midi/performance/parameterRouter';
import { SurgeHardwareUI } from '../../hardware/SurgeHardwareUI';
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

  it.each([{ what: 'a stored', knobs: { 314: 0.7 } }, { what: 'an untouched', knobs: undefined }])(
    'Filter 2 Offset Mode leaves $what Filter 2 Cutoff where the panel shows it, also after reopening', async ({ knobs: turned }) => {
      await open(turned ? { knobs: turned } : {});
      const rounded = (values: Record<string, number>) => Object.fromEntries(Object.entries(values).map(([id, value]) => [id, value.toFixed(4)]));
      const before = onPage();
      const offsetMode = idOf('A Filter 2 Offset Mode');
      await act(async () => knobs.setParam(offsetMode, 1));
      expect(rounded(onPage())).toEqual(rounded({ ...before, [offsetMode]: 1 }));
      expect(rounded(onPage())).toEqual(rounded(inEngine()));
      cleanup();
      await startSynth();
      render(<Page />);
      await settle();
      expect(rounded(onPage())).toEqual(rounded({ ...before, [offsetMode]: 1 }));
      expect(rounded(onPage())).toEqual(rounded(inEngine()));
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
      fireEvent.keyDown(slider(page, 'Envelopes', 'Sustain'), { key: before[sustain] > 0.5 ? 'Home' : 'End' });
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

// The song kept the values of the effect before: saved and opened again, the new effect got its numbers.
describe('a new Surge effect, oscillator or filter type', () => {
  const EFFECT = 11, FIRST = 12, OSCILLATOR = 222; // A Insert FX 1, which the drawn editor of a new Surge shows
  const slotOf = (values: Record<string, number>, first = FIRST, count = 12) => Array.from({ length: count }, (_, i) => values[first + i].toFixed(3));
  const rounded = (values: Record<string, number>) => Object.fromEntries(Object.entries(values).map(([id, value]) => [id, value.toFixed(3)]));
  const storedKnobs = () => (stored().parameters as { knobs: Record<string, number> }).knobs;
  const reopen = async () => {
    cleanup();
    const { instruments } = savedSongToApply(JSON.parse(savedSongToJson({ ...snapshotSong() })));
    useInstrumentStore.setState({ instruments: instruments as InstrumentConfig[], currentInstrumentId: 1 });
    await startSynth();
  };
  /** Level of one held note on the running synth, after a second that lets the values settle. */
  const loudness = () => {
    const processor = live.processor as unknown as { process(inputs: unknown[], outputs: Float32Array[][], parameters: object): boolean };
    const play = (blocks: number) => {
      let sum = 0;
      for (let i = 0; i < blocks; i++) {
        const left = new Float32Array(128);
        processor.process([], [[left, new Float32Array(128)]], {});
        for (const x of left) sum += x * x;
      }
      return Math.sqrt(sum / blocks / 128);
    };
    void live.processor.port.onmessage?.({ data: { type: 'noteOn', note: 48, velocity: 100 } });
    play(375);
    return play(375);
  };

  describe('in the drawn editor', () => {
    interface Editor extends Record<string, unknown> { _surge_ui_get_param(index: number): number; _surge_ui_set_param(index: number, value: number): void }
    const win = window as unknown as Record<string, unknown>;
    let editor: Editor;
    const wait = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms); });
    const ids = () => win._surgeParamIds as number[];
    const shown = () => Object.fromEntries(ids().flatMap((id, index) => (id < 0 ? [] : [[id, editor._surge_ui_get_param(index)]])));
    const draw = async () => {
      delete win._surgeUIParamCallback;
      render(<SurgeHardwareUI instrumentId={1} />);
      await act(async () => { await vi.waitFor(() => expect(win._surgeUIParamCallback).toBeTypeOf('function'), { timeout: 20000 }); await wait(200); });
    };
    /** A knob turned in the editor: it holds the value and reports it. */
    const turn = (id: number, value: number) => act(async () => {
      editor._surge_ui_set_param(ids().indexOf(id), value);
      (win._surgeUIParamCallback as (index: number, v: number) => void)(ids().indexOf(id), editor._surge_ui_get_param(ids().indexOf(id)));
    });
    const click = (...places: Array<readonly [number, number]>) => act(async () => {
      for (const [x, y] of places) {
        for (const step of ['move', 'down', 'up']) {
          (editor[`_surge_ui_on_mouse_${step}`] as (x: number, y: number, mods: number) => void)(x, y, 0);
          await wait(80);
        }
        await wait(250);
      }
    });
    const MENU = [1030, 254] as const;
    const DELAY = [MENU, [820, 471], [985, 448]] as const, DISTORTION = [MENU, [668, 448], [812, 448]] as const, AIRWINDOWS = [MENU, [838, 598], [968, 598]] as const;

    beforeAll(() => {
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: () => {},
      } as unknown as null);
      const source = readFileSync(resolve(ROOT, 'public/surge/SurgeUI.js'), 'utf8');
      const create = new Function(`${source}\nreturn createSurgeUI;`)() as (options: object) => Promise<Editor>;
      win.createSurgeUI = async () => {
        editor = await create({ wasmBinary: readFileSync(resolve(ROOT, 'public/surge/SurgeUI.wasm')), print: () => {}, printErr: () => {} });
        return editor;
      };
    });

    /** Everything the editor shows is in the engine, and both and the sound are the same after saving and opening. */
    const staysTheSame = async () => {
      const before = rounded(shown());
      expect.soft(rounded(inEngine()), 'the running engine').toEqual(before);
      const loud = loudness();
      expect(loud).toBeGreaterThan(0.001);
      await reopen();
      expect.soft(rounded(inEngine()), 'the engine of the opened song').toEqual(before);
      expect.soft(Math.abs(loudness() / loud - 1), 'the level of the opened song').toBeLessThan(0.1);
      await draw();
      expect.soft(rounded(shown()), 'the editor of the opened song').toEqual(before);
    };

    it('an effect picked over another one keeps its own values', async () => {
      await open({});
      cleanup();
      await draw();
      await click(...DELAY);
      const delay = storedKnobs()[EFFECT];
      expect(delay).toBeGreaterThan(0);
      for (const [i, value] of [0.9, 0.1, 0.8, 0.2, 0.9, 0.1].entries()) await turn(FIRST + i, value);
      const ofDelay = slotOf(shown());
      await click(...DISTORTION);
      expect(storedKnobs()[EFFECT]).not.toBe(delay);
      expect(slotOf(shown())).not.toEqual(ofDelay);
      await turn(FIRST + 1, 0.7);
      expect(storedKnobs()[FIRST + 1]).toBeCloseTo(0.7, 3);
      await staysTheSame();
    }, 120000);

    it('an Airwindows effect picked over another one keeps its own values', async () => {
      await open({});
      cleanup();
      await draw();
      await click(...DELAY);
      for (let i = 0; i < 12; i++) await turn(FIRST + i, 0.9);
      await click(...AIRWINDOWS);
      for (const choice of [0.1, 0.35]) {
        await turn(FIRST, choice);
        await turn(FIRST + 1, 0.3);
      }
      await act(() => wait(200));
      await staysTheSame();
    }, 120000);

    it('an oscillator and a filter type keep their own values', async () => {
      await open({});
      cleanup();
      await draw();
      for (let i = 3; i < 10; i++) await turn(OSCILLATOR + i, 0.6);
      await click([150, 254], [155, 415]);
      expect(storedKnobs()[OSCILLATOR]).toBeGreaterThan(0);
      await turn(OSCILLATOR + 3, 0.4);
      // The engine remembers the subtype of each filter type
      await turn(306, 0.2);
      await turn(307, 1);
      const subtype = shown()[307];
      await turn(306, 0.4);
      expect(shown()[307]).not.toBe(subtype);
      await staysTheSame();
    }, 120000);
  });

  it.each([
    // Distortion keeps a part of the delay before it in a running engine
    { what: 'distortion', type: EFFECT, first: FIRST, count: 12, from: 1 / 31, to: 5 / 31 },
    { what: 'reverb', type: EFFECT, first: FIRST, count: 12, from: 1 / 31, to: 2 / 31 },
    { what: 'oscillator', type: OSCILLATOR, first: 225, count: 7, from: 0, to: 6 / 11 }])(
    'the panel puts a new $what in with its own values', async ({ type, first, count, from, to }) => {
      await open({ knobs: { [type]: to } });
      const own = slotOf(inEngine(), first, count);
      cleanup();
      await open({ knobs: { [type]: from, 0: 0.4 } });
      for (let i = 0; i < count; i++) await act(async () => knobs.setParam(first + i, 0.9));
      await settle();
      expect(slotOf(inEngine(), first, count)).not.toEqual(own);
      await act(async () => knobs.setParam(type, to));
      await settle();
      if (!live.instruments.has(1)) await startSynth(); // the next note makes a synth that was thrown away
      expect(slotOf(inEngine(), first, count)).toEqual(own);
      await act(async () => knobs.setParam(first, 0.3));
      await settle();
      expect(Object.keys(storedKnobs()).map(Number).sort((a, b) => a - b)).toEqual([0, type, first].sort((a, b) => a - b));
      const before = rounded(inEngine());
      await reopen();
      expect(rounded(inEngine())).toEqual(before);
    }, 60000);

  it('a MIDI controller puts a new oscillator type in with its own values', async () => {
    await open({ knobs: { [OSCILLATOR]: 0, 225: 0.9, 226: 0.9 } });
    act(() => routeParameterToEngine('surge.osc1Type', 0.55, 1));
    await settle();
    expect(Object.keys(storedKnobs())).toEqual([String(OSCILLATOR)]);
    const before = rounded(inEngine());
    await reopen();
    expect(rounded(inEngine())).toEqual(before);
  }, 60000);
});
