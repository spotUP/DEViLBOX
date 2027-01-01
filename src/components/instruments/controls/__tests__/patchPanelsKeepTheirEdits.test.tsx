/**
 * The Vital and Odin2 pages moved the running plug-in only: a turned knob, an Odin2 type selector and an imported
 * file were gone after save and reload, and the reopened page showed other values than the sound had.
 * Real panel, real store, real bridge synth and real save path; only the audio node is a stub.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

type Message = Record<string, unknown>;
type Synth = { applyConfig(c: Message): void; dispose(): void };
const engine = vi.hoisted(() => ({ port: [] as Message[], instruments: new Map<number, unknown>(), rebuilds: 0 }));

vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({
    instruments: engine.instruments,
    getInstrumentKey: (id: number) => id,
    instancesOf: (id: number) => [engine.instruments.get(id)].filter(Boolean),
    updateComplexSynthParameters: (id: number, config: Message) => (engine.instruments.get(id) as Synth | undefined)?.applyConfig(config),
    invalidateInstrument: (id: number) => {
      engine.rebuilds++;
      (engine.instruments.get(id) as Synth | undefined)?.dispose();
      engine.instruments.delete(id);
    },
  }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined) }),
}));
vi.mock('@/utils/audio-context', async (original) => ({
  ...(await original<object>()),
  getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, disconnect: () => {} }) }),
}));
vi.mock('@engine/audio/endWorklet', () => ({ endWorklet: () => {} }));
vi.mock('@engine/vstbridge/vstbridge-loader', () => ({
  ensureVSTBridgeLoaded: async () => ({ wasmBinary: new ArrayBuffer(0), jsCode: '' }),
  createVSTBridgeNode: () => {
    const target = new EventTarget();
    const port = Object.assign(target, {
      onmessage: null as ((e: { data: unknown }) => void) | null,
      postMessage: (m: Message) => {
        engine.port.push(m.data ? { ...m, data: new TextDecoder().decode(new Uint8Array(m.data as number[])) } : m);
        if (m.type === 'getParams') {
          const params = ['fil1_res', 'osc1_vol', 'osc_1_level', 'A Filter 1 Cutoff', 'A Filter 1 Type'].map((name, id) => ({ id, name, min: 0, max: 1, defaultValue: 0 }));
          port.onmessage?.({ data: { type: 'params', params } });
        }
        if (m.type === 'command') {
          queueMicrotask(() => target.dispatchEvent(new MessageEvent('message', { data: { type: 'commandResult', commandType: m.commandType, handled: true } })));
        }
      },
    });
    return { workletNode: { port }, readyPromise: Promise.resolve() };
  },
}));
const files = vi.hoisted(() => ({ next: new Uint8Array() as Uint8Array }));
vi.mock('../PatchLoadButton', () => ({
  PatchLoadButton: ({ onLoad }: { onLoad: (buffer: ArrayBuffer, name: string) => void }) => (
    <button onClick={() => onLoad(files.next.slice().buffer, 'mine')}>Import</button>
  ),
}));
interface Option { value: string; label: string }
interface Group { label: string; options: Array<Option | Group> }
const flat = vi.hoisted(() => (options: Array<Option | Group>): Option[] => options.flatMap((o) => ('options' in o ? flat(o.options) : [o])));
vi.mock('@components/common/CustomSelect', () => ({
  CustomSelect: ({ value, onChange, options, placeholder, title }: { value: string; onChange: (v: string) => void; options: Array<Option | Group>; placeholder?: string; title?: string }) => (
    <select aria-label={placeholder ?? title} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="" />
      {flat(options).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}));

import { useInstrumentStore } from '@/stores';
import { applyInstrumentChanges } from '@/stores/useTrackerStore';
import { createDefaultInstrument } from '@/stores/instrument/presetOps';
import { savedSongToApply, savedSongToJson } from '@/lib/song/savedSong';
import { snapshotSong } from '@/lib/song/snapshotSong';
import { VSTBridgeSynth } from '@engine/vstbridge/VSTBridgeSynth';
import type { VSTBridgeDescriptor } from '@engine/vstbridge/synth-registry';
import { Odin2Controls } from '../Odin2Controls';
import { SurgeControls } from '../SurgeControls';
import { VitalControls } from '../VitalControls';

/** A JUCE ValueTree stream with one parameter and one oscillator selector, as odinState.ts reads it. */
function odinFile(res: number, oscType: number): Uint8Array {
  const out: number[] = [];
  const str = (s: string) => out.push(...new TextEncoder().encode(s), 0);
  const int = (n: number) => (n ? out.push(1, n) : out.push(0));
  const num = (v: number) => { int(9); out.push(4, ...new Uint8Array(new Float64Array([v]).buffer)); };
  str('Odin'); int(0); int(2);
  str('PARAM'); int(2); str('id'); int('fil1_res'.length + 2); out.push(5); str('fil1_res'); str('value'); num(res); int(0);
  str('osc'); int(1); str('osc1_type'); num(oscType); int(0);
  return new Uint8Array(out);
}
const vitalFile = (level: number) => new TextEncoder().encode(JSON.stringify({ settings: { osc_1_level: level } }));

const ODIN_PRESETS = ['factory/Bass/Growly FM Bass', 'factory/Arps & Sequences/Arp Charger'];
const VITAL_PRESET = 'abstractionmage/Curious Bass';
class FakeResizeObserver { observe() {} unobserve() {} disconnect() {} }
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  vi.stubGlobal('fetch', async (url: string) => new Response((url.includes('vital') ? vitalFile(0.4) : odinFile(0.4, 2)) as BodyInit));
});
afterEach(() => { cleanup(); engine.instruments.clear(); vi.unstubAllGlobals(); });

const stored = () => useInstrumentStore.getState().instruments[0];
const params = () => (stored().parameters ?? {}) as Record<string, unknown>;
const settle = () => act(() => new Promise<void>((r) => { setTimeout(r, 60); }));

/** The synth a note would create from the stored instrument. */
async function startSynth() {
  engine.port.length = 0;
  const synth = new VSTBridgeSynth({ id: stored().synthType } as VSTBridgeDescriptor, structuredClone(stored()));
  engine.instruments.set(1, synth);
  await synth.ensureInitialized();
  // What is sent of the sound: the tempo of the song, which every bridge synth is told first, is not part of it
  return engine.port.filter((m) => (m.type === 'command' && m.commandType !== 'setBPM') || m.type === 'parameter');
}
function Page({ write }: { write: 'updateInstrument' | 'updateInstrumentRealtime' }) {
  const instrument = useInstrumentStore((s) => s.instruments[0]);
  const Panel = { Vital: VitalControls, Surge: SurgeControls }[instrument.synthType as string] ?? Odin2Controls;
  return <Panel instrument={instrument} onChange={(u) => useInstrumentStore.getState()[write](1, u)} />;
}
async function open(synthType: string, parameters: object, write: 'updateInstrument' | 'updateInstrumentRealtime' = 'updateInstrumentRealtime') {
  const instrument = { ...createDefaultInstrument(1), synthType: synthType as SynthType, parameters } as InstrumentConfig;
  useInstrumentStore.setState({ instruments: [instrument], currentInstrumentId: 1 });
  await startSynth();
  const page = render(<Page write={write} />);
  await settle();
  engine.port.length = 0;
  return page;
}
/** Save the project, load it again and open the page on it. */
async function reopen() {
  cleanup();
  const text = savedSongToJson({ ...snapshotSong() });
  const { instruments } = savedSongToApply(JSON.parse(text));
  useInstrumentStore.setState({ instruments: instruments as InstrumentConfig[], currentInstrumentId: 1 });
  const sent = await startSynth();
  const page = render(<Page write="updateInstrumentRealtime" />);
  await settle();
  return { page, sent };
}
type PageQueries = ReturnType<typeof render>;
const shown = (page: PageQueries, name: string) => page.getAllByRole('slider', { name })[0].getAttribute('aria-valuenow');
const selected = (page: PageQueries, label: string) => (page.getAllByLabelText(label)[0] as HTMLSelectElement).value;
/** Reset is a turn to the engine default, 0; every patch here holds 0.4 or more. */
const turnToZero = (page: PageQueries, name: string) => fireEvent.contextMenu(page.getAllByRole('slider', { name })[0]);

describe('plug-in pages keep their edits', () => {
  for (const [synthType, parameters, label, name] of [
    ['Vital', { vitalPreset: VITAL_PRESET }, 'Level', 'osc_1_level'],
    ['Odin2', { odin2Preset: ODIN_PRESETS[0] }, 'Resonance', 'fil1_res'],
  ] as const) {
    it(`${synthType}: a turned knob sounds at once, is saved, and the reopened page shows it`, async () => {
      const page = await open(synthType, parameters);
      expect.soft(shown(page, label), 'the page shows the preset, not the engine default').toBe('0.4');
      const before = structuredClone(stored());
      turnToZero(page, label);
      await settle();
      expect(engine.port.filter((m) => m.type === 'parameter').at(-1)).toMatchObject({ value: 0 });
      expect(params()).toEqual({ ...parameters, knobs: { [name]: 0 } });
      const after = structuredClone(stored());
      const { page: again, sent } = await reopen();
      expect(sent.at(-1), 'the knob is set after the patch').toMatchObject({ type: 'parameter', value: 0 });
      expect(shown(again, label)).toBe('0');
      act(() => applyInstrumentChanges([{ id: 1, before, after }], 'undo'));
      await settle();
      expect(shown(again, label), 'undo').toBe('0.4');
      act(() => applyInstrumentChanges([{ id: 1, before, after }], 'redo'));
      await settle();
      expect(shown(again, label), 'redo').toBe('0');
    });
  }

  it('Surge: the filter page shows cutoff and type, and a turn is stored under the engine id', async () => {
    const page = await open('Surge', { knobs: { 3: 0.4 } });
    fireEvent.click(page.getByRole('tab', { name: 'Filters' }));
    expect(page.getAllByRole('combobox', { name: 'Type' }), 'the type is a list of names').toHaveLength(1);
    expect(shown(page, 'Cutoff')).toBe('0.4');
    turnToZero(page, 'Cutoff');
    await settle();
    expect(engine.port.filter((m) => m.type === 'parameter').at(-1)).toMatchObject({ paramId: 3, value: 0 });
    expect(params()).toEqual({ knobs: { 3: 0 } });
    const { sent } = await reopen();
    expect(sent.at(-1)).toMatchObject({ type: 'parameter', paramId: 3, value: 0 });
  });

  it('Odin2: a changed oscillator type is saved and set again', async () => {
    const page = await open('Odin2', { odin2Preset: ODIN_PRESETS[0] });
    expect.soft(selected(page, 'Type')).toBe('2');
    fireEvent.change(page.getAllByLabelText('Type')[0], { target: { value: '4' } });
    await settle();
    expect(engine.port).toContainEqual({ type: 'command', commandType: 'setValueTreeProperty', data: 'osc.osc1_type=4' });
    const { page: again, sent } = await reopen();
    expect(sent.at(-1)).toMatchObject({ commandType: 'setValueTreeProperty', data: 'osc.osc1_type=4' });
    expect(selected(again, 'Type')).toBe('4');
  });

  for (const [synthType, parameters, file, label, value] of [
    ['Vital', { vitalPreset: VITAL_PRESET, knobs: { osc_1_level: 0.1 } }, vitalFile(0.8), 'Level', '0.8'],
    ['Odin2', { odin2Preset: ODIN_PRESETS[0], knobs: { fil1_res: 0.1 }, selectors: { 'osc.osc1_type': 4 } }, odinFile(0.8, 3), 'Resonance', '0.8'],
  ] as const) {
    it(`${synthType}: an imported file is saved whole and replaces the preset and the edits`, async () => {
      const page = await open(synthType, parameters);
      files.next = file;
      fireEvent.click(page.getByText('Import'));
      await settle();
      const text = new TextDecoder().decode(file);
      expect(engine.port).toContainEqual({ type: 'command', commandType: 'loadPreset', data: text });
      const { page: again, sent } = await reopen();
      expect(sent).toEqual([{ type: 'command', commandType: 'loadPreset', data: text }]);
      expect(shown(again, label)).toBe(value);
      expect(selected(again, 'Select Preset')).toBe('');
    });
  }

  it.each(['updateInstrument', 'updateInstrumentRealtime'] as const)('a preset pick drops the edits, also twice in a row (%s)', async (write) => {
    const page = await open('Odin2', { odin2Patch: btoa('x'), knobs: { fil1_res: 0.1 }, selectors: { 'osc.osc1_type': 4 } }, write);
    for (const id of [ODIN_PRESETS[1], ODIN_PRESETS[0]]) {
      fireEvent.change(page.getByLabelText('Select Preset'), { target: { value: id } });
      await settle();
      expect(JSON.parse(JSON.stringify(params()))).toEqual({ odin2Preset: id });
      expect(shown(page, 'Resonance')).toBe('0.4');
    }
  });

  it('a damaged Odin2 file is refused and changes nothing; the reader once never ended on it', async () => {
    const parameters = { odin2Preset: ODIN_PRESETS[0], knobs: { fil1_res: 0.1 } };
    const page = await open('Odin2', parameters);
    files.next = odinFile(0.8, 3).slice(0, 12);
    fireEvent.click(page.getByText('Import'));
    await settle();
    expect(engine.port).toEqual([]);
    expect(params()).toEqual(parameters);
  });

  it('a patch from outside the page also drops the edits; a write that carries them keeps them', () => {
    const write = (parameters: object) => {
      useInstrumentStore.setState({ instruments: [{ ...createDefaultInstrument(1), synthType: 'Vital', parameters: { vitalPreset: 'a', knobs: { osc_1_level: 0.1 } } } as InstrumentConfig] });
      useInstrumentStore.getState().updateInstrument(1, { parameters } as Partial<InstrumentConfig>);
      return JSON.parse(JSON.stringify(params()));
    };
    expect(write({ vitalPatch: '{}' })).toEqual({ vitalPatch: '{}' });
    expect(write({ vitalPreset: 'a', knobs: { osc_1_level: 0.2 } })).toEqual({ vitalPreset: 'a', knobs: { osc_1_level: 0.2 } });
  });

  it('a song without stored edits sends its preset and nothing else', async () => {
    useInstrumentStore.setState({ instruments: [{ ...createDefaultInstrument(1), synthType: 'Odin2', parameters: { odin2Preset: ODIN_PRESETS[0] } } as InstrumentConfig] });
    const sent = await startSynth();
    expect(sent.map((m) => m.commandType)).toEqual(['loadPreset']);
  });
});
