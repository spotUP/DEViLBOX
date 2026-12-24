/**
 * SunVox one editor (plan 2026-10-24 A4-A8).
 *
 * Reachability: a new SunVoxSynth instrument -> UnifiedInstrumentEditor ('sunvox-synth' branch) -> SunVoxModularEditor
 * -> ToneEngine.getInstrument -> InstrumentFactory builds SunVoxModularSynth bound to the instrument (bundled default patch)
 * -> Add Module -> knob -> engine.setModuleControl. Round trip: the debounced saveSong writes the handle bytes into
 * `sunvox.patchData`; a rebuild from the stored config has the same graph. Migration: schema 26 folds SunVoxModular.
 * Preset change: the editors write through updateInstrumentRealtime; the sound, the store and the shown graph follow the pick.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';

type Entry = { id: number; name: string; typeName: string; flags: number; inputs: number[]; outputs: number[]; controls: Array<{ name: string; min: number; max: number; value: number; type: number; group: number }> };

const fake = vi.hoisted(() => {
  const calls: Array<{ fn: string; args: unknown[] }> = [];
  const handles = new Map<number, Entry[]>();
  let nextHandle = 1;
  const ctl = () => [{ name: 'Volume', min: 0, max: 256, value: 128, type: 0, group: 0 }];
  const entry = (id: number, typeName: string): Entry => ({ id, name: typeName, typeName, flags: 0, inputs: [], outputs: [], controls: ctl() });
  const find = (h: number, id: number) => handles.get(h)!.find((m) => m.id === id)!;
  const engine = {
    output: {},
    ready: async () => {},
    createHandle: async () => { const h = nextHandle++; handles.set(h, [entry(0, 'Output')]); return h; },
    destroyHandle: (h: number) => { handles.delete(h); },
    newModule: async (h: number, type: string) => { const g = handles.get(h)!; const id = Math.max(...g.map((m) => m.id)) + 1; g.push(entry(id, type)); return id; },
    removeModule: async (h: number, id: number) => { handles.set(h, handles.get(h)!.filter((m) => m.id !== id)); },
    connectModules: async (h: number, src: number, dst: number) => { find(h, src).outputs.push(dst); find(h, dst).inputs.push(src); },
    disconnectModules: async () => {},
    setModuleControl: (h: number, id: number, c: number, v: number) => { find(h, id).controls[c].value = v; },
    getModuleGraph: async (h: number) => structuredClone(handles.get(h) ?? []),
    saveSong: async (h: number) => new TextEncoder().encode(JSON.stringify(handles.get(h))).buffer,
    loadSong: async (h: number, data: ArrayBuffer) => { handles.set(h, JSON.parse(new TextDecoder().decode(data))); },
    // Bundled .sunsynth presets are MetaModules (ACheney Analog Synth: STYP MetaModule).
    // The module is named by the file bytes, so a test sees which preset a handle holds.
    loadSynth: async (h: number, data: ArrayBuffer) => {
      const id = await engine.newModule(h, 'MetaModule');
      find(h, id).name = new TextDecoder().decode(data);
      return id;
    },
    noteOn: () => {},
    noteOff: () => {},
    setModuleMuteState: () => {},
    muteModule: () => {},
    unmuteModule: () => {},
    sendMessage: () => {},
  };
  const recorded = new Proxy(engine, {
    get(t, k: string) {
      const v = (t as Record<string, unknown>)[k];
      return typeof v === 'function' ? (...args: unknown[]) => { calls.push({ fn: k, args }); return (v as (...a: unknown[]) => unknown)(...args); } : v;
    },
  });
  return { calls, handles, engine: recorded, synths: new Map<number, unknown>(), create: null as null | ((config: never) => unknown), pick: null as null | ((url: string) => void) };
});

vi.mock('@/engine/sunvox/SunVoxEngine', () => ({ SunVoxEngine: { getInstance: () => fake.engine } }));
vi.mock('@/utils/audio-context', async (orig) => ({ ...(await orig<Record<string, unknown>>()), getDevilboxAudioContext: () => ({ sampleRate: 48000 }) }));
// The real InstrumentFactory builds the voice (assigned below, after the imports, to avoid a mock import cycle).
vi.mock('@/engine/ToneEngine', () => ({
  getToneEngine: () => ({
    getInstrument: (id: number, config: never) => {
      if (!fake.synths.has(id)) fake.synths.set(id, fake.create!(config));
      return fake.synths.get(id);
    },
    invalidateInstrument: (id: number) => {
      (fake.synths.get(id) as { dispose(): void } | undefined)?.dispose();
      fake.synths.delete(id);
    },
  }),
}));
// The preset dropdown hands its onChange to the test; every other dropdown renders nothing.
vi.mock('../presets/PresetDropdown', () => ({ PresetDropdown: () => <div data-testid="generic-presets" /> }));
vi.mock('@components/common/CustomSelect', () => ({
  CustomSelect: ({ placeholder, onChange }: { placeholder?: string; onChange: (v: string) => void }) => {
    if (placeholder?.startsWith('Presets')) fake.pick = onChange;
    return null;
  },
}));

import { EditorHeader } from '../shared/EditorHeader';
import { UnifiedInstrumentEditor } from '@/components/instruments/editors/UnifiedInstrumentEditor';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { InstrumentFactory } from '@/engine/InstrumentFactory';
import { DEFAULT_SUNVOX, DEFAULT_SUNVOX_SYNTH_PATCH } from '@typedefs/instrument/defaults';
import type { InstrumentConfig } from '@typedefs/instrument';
import { donatePreloadedHandle, resetSharedSunVoxHandle, type SunVoxModularSynth } from '@/engine/sunvox-modular/SunVoxModularSynth';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useMixerStore } from '@stores/useMixerStore';
import { migrateSavedProject } from '@/lib/persistence/migrations';
import { DEFAULT_SUNVOX_PATCH_URL } from '@/engine/sunvox/sunvoxPatchConfig';

fake.create = (config) => InstrumentFactory.createInstrument(config);
const ID = 7;
const stored = () => useInstrumentStore.getState().instruments.find((i) => i.id === ID)!;
const types = (g: Entry[]) => g.map((m) => `${m.id}:${m.typeName}>${m.outputs.join(',')}`).sort();

const PRESET = new Uint8Array([0x53, 0x56, 0x4f, 0x58]).buffer;
/** Presets whose download waits for the test. */
const held = new Map<string, Promise<void>>();
const presetUrl = (name: string) => `/data/presets/${name}.sunsynth`;
const fetchMock = vi.fn(async (url: string) => {
  const name = /^\/data\/presets\/(.+)\.sunsynth$/.exec(url)?.[1];
  if (!name) return new Response(PRESET);
  await held.get(name);
  return new Response(new TextEncoder().encode(name));
});
vi.stubGlobal('fetch', fetchMock);

beforeEach(() => { cleanup(); held.clear(); fake.pick = null; fake.calls.length = 0; fake.handles.clear(); fake.synths.clear(); fetchMock.mockClear(); });

describe('the SunVox graph editor', () => {
  it('starts a new instrument from the bundled default patch, adds a module and sends a knob move to the engine, then round-trips', async () => {
    const inst = { id: ID, name: 'SunVox', synthType: 'SunVoxSynth', sunvox: { ...DEFAULT_SUNVOX }, effects: [], volume: -6, pan: 0 } as unknown as InstrumentConfig;
    useInstrumentStore.setState({ instruments: [inst] });
    const Host = () => {
      const current = useInstrumentStore((s) => s.instruments.find((i) => i.id === ID)!);
      return <UnifiedInstrumentEditor instrument={current} onChange={(u) => useInstrumentStore.getState().updateInstrument(ID, u)} />;
    };
    render(<Host />);

    // A5: a real sound with no user file. The bundled default .sunsynth is fetched, loaded into the handle and saved.
    await waitFor(() => expect(stored().sunvox?.patchData).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledWith(DEFAULT_SUNVOX_PATCH_URL);
    const loads = fake.calls.filter((c) => c.fn === 'loadSynth');
    expect(loads.length, 'sentinel: default patch loaded').toBe(1);
    expect(new Uint8Array(loads[0].args[1] as ArrayBuffer)).toEqual(new Uint8Array(PRESET));
    expect(fake.calls.filter((c) => c.fn === 'newModule')).toEqual([]);
    expect(stored().sunvox?.isSong).toBe(true);
    expect(stored().sunvox?.noteTargetModuleId).toBe(1);
    // The loaded MetaModule is the instrument: a note reaches it (was silent: no note target).
    (fake.synths.get(ID) as SunVoxModularSynth).triggerAttack('C4');
    expect(fake.calls.filter((c) => c.fn === 'noteOn').map((c) => c.args.slice(1, 3)), 'sentinel: note sent').toEqual([[1, 49]]); // SunVox counts from 1: C-4 = 4 * 12 + 1

    // A6: the editor shows the engine graph; add a module through the shelf, then move its knob in the rack.
    fireEvent.click(await screen.findByRole('button', { name: 'rack' }));
    fireEvent.click(screen.getByRole('button', { name: /Add Module/ }));
    fireEvent.click(screen.getAllByRole('button', { name: /^Filter\b/ })[0]);
    await waitFor(() => expect(fake.calls.filter((c) => c.fn === 'newModule').length).toBe(1));
    const filterId = fake.calls.filter((c) => c.fn === 'newModule')[0];
    expect(filterId.args[1]).toMatch(/Filter/);

    const knobs = await screen.findAllByRole('slider');
    const before = fake.calls.filter((c) => c.fn === 'setModuleControl').length;
    fireEvent.keyDown(knobs[knobs.length - 1], { key: 'ArrowUp' });
    await waitFor(() => expect(fake.calls.filter((c) => c.fn === 'setModuleControl').length, 'sentinel: engine ctl set').toBe(before + 1));

    // A7: the debounced saveSong puts the edited graph into sunvox.patchData.
    const synth = fake.synths.get(ID) as SunVoxModularSynth;
    const edited = types(await synth.getModuleGraph());
    expect(edited.some((s) => /Filter/.test(s))).toBe(true);
    await waitFor(() => expect(types(JSON.parse(new TextDecoder().decode(stored().sunvox!.patchData!)))).toEqual(edited), { timeout: 2000 });

    // Reload: a project save/load keeps the config; a fresh engine voice from it has the same graph.
    const reloaded = structuredClone(stored()) as InstrumentConfig;
    synth.dispose();
    const rebuilt = InstrumentFactory.createInstrument(reloaded) as unknown as SunVoxModularSynth;
    expect(types(await rebuilt.getModuleGraph())).toEqual(edited);
    expect(fake.calls.filter((c) => c.fn === 'loadSong').length).toBe(1);
  });

  // FMX (SunVox 2 FM generator) was missing from the type map: an FMX patch had no note target.
  it.each(['MetaModule', 'FMX'])('plays a saved %s instrument whose stored note target is -1', async (typeName) => {
    const graph = [
      { id: 0, name: 'Output', typeName: 'Output', flags: 0, inputs: [1], outputs: [], controls: [] },
      { id: 1, name: typeName, typeName, flags: 0, inputs: [], outputs: [0], controls: [] },
    ];
    const patchData = new TextEncoder().encode(JSON.stringify(graph)).buffer;
    const config = { id: ID, name: 'SunVox', synthType: 'SunVoxSynth', effects: [], volume: -6, pan: 0,
      sunvox: { ...DEFAULT_SUNVOX, patchData, isSong: true, noteTargetModuleId: -1 } } as unknown as InstrumentConfig;
    const synth = InstrumentFactory.createInstrument(config) as unknown as SunVoxModularSynth;
    await synth.getModuleGraph();
    synth.triggerAttack('C4');
    expect(fake.calls.filter((c) => c.fn === 'noteOn').map((c) => c.args[1])).toEqual([1]);
    synth.dispose();
  });
});

describe('changing the SunVox preset in the instrument editor', () => {
  const names = (g: Entry[]) => g.filter((m) => m.id > 0).map((m) => m.name);
  const voice = () => fake.synths.get(ID) as SunVoxModularSynth;
  const pick = (name: string) => act(async () => { fake.pick!(presetUrl(name)); });
  const settle = (ms = 0) => act(async () => { await new Promise((res) => setTimeout(res, ms)); });

  // Every instrument editor (popout, studio, edit dialog) passes updateInstrumentRealtime.
  const open = async (over: Partial<InstrumentConfig> = {}) => {
    const inst = { id: ID, name: 'SunVox', synthType: 'SunVoxSynth', sunvox: { ...DEFAULT_SUNVOX }, effects: [], volume: -6, pan: 0, ...over } as unknown as InstrumentConfig;
    useInstrumentStore.setState({ instruments: [inst] });
    const Host = () => {
      const current = useInstrumentStore((s) => s.instruments.find((i) => i.id === ID)!);
      return <UnifiedInstrumentEditor instrument={current} onChange={(u) => useInstrumentStore.getState().updateInstrumentRealtime(ID, u)} />;
    };
    render(<Host />);
    fireEvent.click(await screen.findByRole('button', { name: 'rack' }));
    await settle(20);
  };

  /** The sounding graph, the stored patch and the shown graph are all `name`, on one engine slot. */
  const expectPreset = async (name: string) => {
    await settle(20);
    expect(names(await voice().getModuleGraph()), 'sounding graph').toEqual([name]);
    fake.calls.length = 0;
    voice().triggerAttack('C4');
    const [note] = fake.calls.filter((c) => c.fn === 'noteOn');
    expect(names(fake.handles.get(note.args[0] as number)!), 'graph the note plays').toEqual([name]);
    expect(stored().name).toBe(name);
    expect(stored().sunvox?.patchName).toBe(name);
    expect(stored().sunvox?.isSong, 'saved by the new voice').toBe(true);
    expect(names(JSON.parse(new TextDecoder().decode(stored().sunvox!.patchData!))), 'stored graph').toEqual([name]);
    expect(screen.queryAllByText(name).length, 'shown graph').toBeGreaterThan(0);
  };

  it('plays, stores and shows the new preset: A, then B, then A again', async () => {
    await open();
    for (const name of ['PatchA', 'PatchB', 'PatchA']) {
      await pick(name);
      await expectPreset(name);
      expect(fake.handles.size, 'engine slots in use').toBe(1);
    }
  });

  it('keeps the last of two quick picks when the first download ends last', async () => {
    await open();
    let release = () => {};
    held.set('PatchA', new Promise<void>((res) => { release = res; }));
    await pick('PatchA');
    await pick('PatchB');
    await settle(20);
    release();
    await expectPreset('PatchB');
  });

  it('frees the engine slot of a voice replaced while it still loads', async () => {
    await open();
    const store = useInstrumentStore.getState();
    for (const name of ['PatchC', 'PatchD']) {
      const sunvox = { ...DEFAULT_SUNVOX, patchData: new TextEncoder().encode(name).buffer as ArrayBuffer, patchName: name, isSong: false, noteTargetModuleId: undefined };
      store.updateInstrument(ID, { name, sunvox });
      fake.synths.set(ID, fake.create!(stored() as never));
    }
    await settle(20);
    expect(fake.handles.size).toBe(1);
    expect(names([...fake.handles.values()][0])).toEqual(['PatchD']);
  });

  it('drops the pending save of a knob edit when another preset is picked', async () => {
    await open();
    await pick('PatchA');
    await settle(20);
    voice().set('sv_m1.0', 17);
    await pick('PatchB');
    await settle(400);
    await expectPreset('PatchB');
  });

  it('picks another preset, and the same preset again, after a saved knob edit', async () => {
    await open();
    await pick('PatchA');
    await settle(20);
    voice().set('sv_m1.0', 17);
    await settle(400);
    expect((await voice().getModuleGraph())[1].controls[0].value, 'sentinel: knob edit').toBe(17);
    await pick('PatchA');
    await expectPreset('PatchA');
    expect((await voice().getModuleGraph())[1].controls[0].value).toBe(128);
    await pick('PatchB');
    await expectPreset('PatchB');
  });

  it('gives an instrument of a loaded .sunvox song its own voice with the picked preset', async () => {
    const song = new TextEncoder().encode(JSON.stringify([
      { id: 0, name: 'Output', typeName: 'Output', flags: 0, inputs: [4], outputs: [], controls: [] },
      { id: 4, name: 'SongLead', typeName: 'Generator', flags: 0, inputs: [], outputs: [0], controls: [] },
    ])).buffer as ArrayBuffer;
    await open({ synthType: 'SunVoxModular', sunvoxModular: DEFAULT_SUNVOX_SYNTH_PATCH,
      sunvox: { ...DEFAULT_SUNVOX, patchData: song, patchName: 'Song', isSong: true, noteTargetModuleId: 4 } });
    expect(names(await voice().getModuleGraph()), 'sentinel: song module').toEqual(['SongLead']);
    for (const name of ['PatchA', 'PatchB', 'PatchA']) {
      await pick(name);
      await expectPreset(name);
    }
  });
});

describe('the preset picker in the instrument header', () => {
  const header = (synthType: string) => ({ id: ID, name: 'Inst', synthType, sunvox: { ...DEFAULT_SUNVOX }, effects: [], volume: -6, pan: 0 }) as unknown as InstrumentConfig;

  it.each(['SunVoxSynth', 'SunVoxModular'])('is only the SunVox one for %s', async (synthType) => {
    fake.pick = null;
    useInstrumentStore.setState({ instruments: [header(synthType)] });
    render(<UnifiedInstrumentEditor instrument={header(synthType)} onChange={() => {}} />);
    await waitFor(() => expect(fake.pick, 'SunVox picker').toBeTruthy());
    expect(screen.queryAllByTestId('generic-presets')).toHaveLength(0);
  });

  it('stays the generic one for another synth', () => {
    render(<EditorHeader instrument={header('FMSynth')} onChange={() => {}} vizMode={'oscilloscope' as never} onVizModeChange={() => {}} hideVisualization />);
    expect(screen.getAllByTestId('generic-presets')).toHaveLength(1);
  });
});

describe('muting a channel of a loaded .sunvox song', () => {
  it('mutes song modules only, not the module id of an instrument with its own voice', () => {
    const module = (id: number, synthType: string, noteTargetModuleId: number) =>
      ({ id, name: `I${id}`, synthType, sunvox: { ...DEFAULT_SUNVOX, isSong: true, noteTargetModuleId }, effects: [], volume: 0, pan: 0 }) as unknown as InstrumentConfig;
    useInstrumentStore.setState({ instruments: [module(1, 'SunVoxModular', 4), module(2, 'SunVoxSynth', 1)] });
    const { patterns } = useTrackerStore.getState();
    useTrackerStore.setState({ currentPatternIndex: 0, patterns: [{ ...patterns[0], channels: patterns[0].channels.slice(0, 2).map((c, i) => ({ ...c, instrumentId: i + 1 })) }] });
    donatePreloadedHandle(99);
    try {
      useMixerStore.getState().setChannelMute(0, true);
      useMixerStore.getState().setChannelMute(1, true);
      expect(fake.calls.filter((c) => c.fn === 'setModuleMuteState').at(-1)?.args).toEqual([99, [], [4]]);
    } finally {
      useMixerStore.getState().setChannelMute(0, false);
      useMixerStore.getState().setChannelMute(1, false);
      resetSharedSunVoxHandle();
    }
  });
});

describe('an instrument of a loaded .sunvox song swapped for another synth', () => {
  it("silences the song's own module, so its notes sound once, and brings it back with the SunVox instrument", () => {
    const module = (id: number, synthType: string) =>
      ({ id, name: `I${id}`, synthType, sunvox: { ...DEFAULT_SUNVOX, isSong: true, noteTargetModuleId: id + 3 }, effects: [], volume: 0, pan: 0 }) as unknown as InstrumentConfig;
    const single = () => fake.calls.filter((c) => c.fn === 'muteModule' || c.fn === 'unmuteModule').map((c) => [c.fn, ...c.args]);
    useInstrumentStore.setState({ instruments: [module(1, 'SunVoxModular'), module(2, 'SunVoxModular')] });
    donatePreloadedHandle(99);
    try {
      useMixerStore.getState().reapplyAllMutes(); // what playback does once the song has started
      expect(single()).toEqual([]);
      useInstrumentStore.setState({ instruments: [module(1, 'TB303'), module(2, 'SunVoxModular')] });
      expect(single()).toEqual([['muteModule', 99, 4]]);
      useMixerStore.getState().reapplyAllMutes(); // a new start restores every module in the worklet
      expect(single()).toEqual([['muteModule', 99, 4], ['muteModule', 99, 4]]);
      useInstrumentStore.setState({ instruments: [module(1, 'SunVoxModular'), module(2, 'SunVoxModular')] });
      expect(single().at(-1)).toEqual(['unmuteModule', 99, 4]);
    } finally {
      resetSharedSunVoxHandle();
    }
  });
});

describe('schema 26 migration', () => {
  it('folds a stored SunVoxModular patch into a SunVoxSynth recipe and leaves song imports alone', () => {
    const project = {
      schemaVersion: 25,
      instruments: [
        { id: 1, name: 'Pad', synthType: 'SunVoxModular', sunvoxModular: DEFAULT_SUNVOX_SYNTH_PATCH },
        { id: 2, name: 'Song mod', synthType: 'SunVoxModular', sunvox: { ...DEFAULT_SUNVOX, patchData: new ArrayBuffer(4), isSong: true } },
      ],
    };
    migrateSavedProject(project, 25);
    expect(project.instruments[0]).toMatchObject({ synthType: 'SunVoxSynth', sunvox: { patchData: null }, sunvoxModular: DEFAULT_SUNVOX_SYNTH_PATCH });
    expect(project.instruments[1].synthType).toBe('SunVoxModular');
  });
});
