/** PLUGIN-HARDWARE-VIEWS-NOT-STORED: a knob turned in a drawn hardware view is in the saved song, and the view shows it
 *  again when the song is opened. The UI modules are stand-ins with the ABI of the real ones; index and scale of the
 *  expected values were read from the real UI builds. */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, waitFor, act, fireEvent, screen } from '@testing-library/react';
import type { ReactElement } from 'react';

const engine = vi.hoisted(() => ({ instruments: new Map<number, unknown>(), wam: null as unknown, live: vi.fn(), rebuild: vi.fn() }));
vi.mock('@engine/ToneEngine', () => {
  const known: Record<string, unknown> = {
    instruments: engine.instruments,
    instancesOf: () => [...engine.instruments.values()],
    getInstrumentKey: (id: number) => (id << 16) | 0xffff,
    getInstrument: () => engine.wam,
    updateWAMParameters: engine.live,
    invalidateInstrument: engine.rebuild,
  };
  const fake = new Proxy(known, { get: (t, p: string) => (p in t ? t[p] : () => undefined) });
  return { getToneEngine: () => fake, ToneEngine: { getInstance: () => fake } };
});
vi.mock('@components/controls/Knob', () => ({
  Knob: ({ value, onChange }: { value: number; onChange: (v: number) => void }) => (
    <button data-testid="knob" data-value={value} onClick={() => onChange(0.75)} />
  ),
}));
vi.mock('@components/instruments/controls/usePatchPicker', () => ({ usePatchPicker: () => ({ openPicker: () => {}, picker: null }) }));

import { HelmHardwareUI } from '../HelmHardwareUI';
import { MoniqueHardwareUI } from '../MoniqueHardwareUI';
import { AmsynthHardwareUI } from '../AmsynthHardwareUI';
import { DexedHardwareUI } from '../DexedHardwareUI';
import { Odin2HardwareUI } from '../Odin2HardwareUI';
import { SurgeHardwareUI } from '../SurgeHardwareUI';
import { WAMControls } from '../../controls/WAMControls';
import { usePluginPermissionStore } from '@stores/usePluginPermissionStore';
import { WAM_SYNTH_URLS } from '@constants/wamPlugins';
import { WAMSynth } from '@engine/wam/WAMSynth';
import { DX7Synth } from '@engine/dx7/DX7Synth';
import { updateWAMParameters } from '@engine/tone/SynthParameterUpdates';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig } from '@typedefs/instrument';

const ID = 7;
const VOICE_PTR = 2048;
type SetParam = ReturnType<typeof vi.fn<(index: number, value: number) => void>>;
type Fn = (...args: never[]) => unknown;
const win = window as unknown as Record<string, unknown>;

/** A UI module with the exports of `prefix`; records set_param, and keeps a DX7 voice at VOICE_PTR. */
function uiModule(prefix: string) {
  const setParam: SetParam = vi.fn();
  const HEAPU8 = new Uint8Array(8192);
  const own: Record<string, unknown> = {
    HEAPU8,
    _malloc: () => 1024,
    [`_${prefix}_ui_get_width`]: () => 2,
    [`_${prefix}_ui_get_height`]: () => 2,
    [`_${prefix}_ui_set_param`]: setParam,
    [`_${prefix}_ui_get_voice_data`]: () => VOICE_PTR,
    [`_${prefix}_ui_load_sysex`]: (ptr: number, len: number) => HEAPU8.copyWithin(VOICE_PTR, ptr, ptr + len),
  };
  const mod = new Proxy(own, { get: (t, p) => (typeof p !== 'string' || p === 'then' ? undefined : p in t ? t[p] : () => 0) });
  return { mod, setParam, HEAPU8 };
}

const stored = () => useInstrumentStore.getState().instruments.find((i) => i.id === ID)!;
const put = (inst: Partial<InstrumentConfig>) =>
  useInstrumentStore.setState({ instruments: [{ id: ID, name: 'x', type: 'synth', effects: [], volume: 0, pan: 0, ...inst } as unknown as InstrumentConfig], currentInstrumentId: ID });
const saveAndReopen = () => { cleanup(); put(JSON.parse(JSON.stringify(stored())) as InstrumentConfig); };

/** Opens the view on a fresh module and waits until it listens. */
async function open(view: ReactElement, prefix: string, factory: string, callback: string) {
  const ui = uiModule(prefix);
  win[factory] = () => Promise.resolve(ui.mod);
  render(view);
  await waitFor(() => expect(win[callback]).toBeTypeOf('function'));
  return ui;
}
const turn = (callback: string, index: number, value: number) => act(() => { (win[callback] as (i: number, v: number) => void)(index, value); });

/** Calls `turned` while React puts the loaded view on the page: the effect of that render has not run yet. */
function whileTheViewAppears(turned: () => void) {
  const { style } = document.querySelector('canvas')!;
  let display = style.display;
  Object.defineProperty(style, 'display', { configurable: true, get: () => display, set: (v: string) => {
    if (v === 'block' && display !== v) { display = v; turned(); }
    display = v;
  } });
}

beforeEach(() => {
  engine.instruments.clear();
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    createImageData: () => ({ data: new Uint8ClampedArray(16) }), putImageData: () => {},
  } as unknown as null);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** An Odin2 UI module: publishes its parameter names and selectors at init, draws what it is handed. */
async function openOdin2() {
  const names = ['osc1_oct', 'fil1_freq', 'fil1_res'];
  const drawn = [0, 0, 0];
  const selectors: Record<string, number> = { 'osc.osc1_type': 1, 'lfo.lfo1_wave': 0, 'fx.delay_selected': 1 };
  const setParam: SetParam = vi.fn((index, value) => { drawn[index] = value; });
  const init = vi.fn(() => {
    win._odin2ParamIds = [...names];
    win._odin2UISelectors = { ...selectors };
  });
  const own: Record<string, unknown> = {
    HEAPU8: new Uint8Array(64),
    _odin2_ui_get_width: () => 2,
    _odin2_ui_get_height: () => 2,
    _odin2_ui_set_param: setParam,
    _odin2_ui_init: init,
    ccall: (_name: string, _returns: string, _types: string[], [tree, property, value]: [string, string, number]) => {
      const key = `${tree}.${property}`;
      if (!(key in selectors)) return 0;
      selectors[key] = value;
      return 1;
    },
  };
  win.createOdin2UIModule = () => Promise.resolve(new Proxy(own, { get: (t, p) => (p === 'then' ? undefined : p in t ? t[p as string] : () => 0) }));
  render(<Odin2HardwareUI instrumentId={ID} />);
  await waitFor(() => expect(win._odin2UIParamCallback).toBeTypeOf('function'));
  return { init, selectors, setParam, drawn: () => Object.fromEntries(names.map((name, i) => [name, Number(drawn[i].toFixed(6))])) };
}

/** An .odin file (JUCE ValueTree stream) that holds one parameter, base64. */
function odinPatch(id: string, value: number): string {
  const text = (t: string) => `${t}\0`;
  const double = String.fromCharCode(...new Uint8Array(new Float64Array([value]).buffer));
  return btoa(`${text('Odin')}\0\x01\x01${text('PARAM')}\x01\x02${text('id')}\x01${String.fromCharCode(id.length + 2)}\x05${text(id)}${text('value')}\x01\x09\x04${double}\0`);
}

describe('a knob turned in a hardware view is saved with the song', () => {
  it('Helm: by name and in Helm units', async () => {
    put({ synthType: 'Helm', parameters: { volume: 0.5 } });
    const view = <HelmHardwareUI instrumentId={ID} />;
    await open(view, 'helm', 'createHelmUIModule', '_helmUIParamCallback');
    await turn('_helmUIParamCallback', 13, 0.25);              // cutoff, 28..127
    await turn('_helmUIParamCallback', 62, Math.fround(0.3));  // osc_1_waveform, 0..10
    expect(stored().parameters).toMatchObject({ volume: 0.5, cutoff: 52.75, osc_1_waveform: 3 });
    saveAndReopen();
    const again = await open(view, 'helm', 'createHelmUIModule', '_helmUIParamCallback');
    await waitFor(() => expect(again.setParam).toHaveBeenCalledWith(13, 0.25));
  });

  it('Odin2: in real units where the panel keeps them, over the values of the patch', async () => {
    put({ synthType: 'Odin2', parameters: { odin2Patch: odinPatch('fil1_res', 0.4) } });
    const first = await openOdin2();
    expect(first.drawn()).toEqual({ osc1_oct: 0.5, fil1_freq: 1, fil1_res: 0.4 });
    await turn('_odin2UIParamCallback', 1, 0.5);                  // fil1_freq, 20..20000 Hz, skew 0.25
    await turn('_odin2UIParamCallback', 0, Math.fround(0.375));   // osc1_oct, whole numbers -4..4
    expect((stored().parameters as Record<string, unknown>).knobs).toEqual({ fil1_freq: 1268.75, osc1_oct: -1 });
    saveAndReopen();
    const again = await openOdin2();
    expect(again.drawn()).toEqual({ osc1_oct: 0.375, fil1_freq: 0.5, fil1_res: 0.4 });
  });

  it('Odin2: a knob turned in the drawn panel shows in the open view', async () => {
    put({ synthType: 'Odin2', parameters: { knobs: { osc1_oct: 1 } } });
    const view = await openOdin2();
    const parameters = { knobs: { osc1_oct: 1, fil1_res: 0.75 } } as unknown as InstrumentConfig['parameters'];
    act(() => useInstrumentStore.getState().updateInstrument(ID, { parameters }));
    await waitFor(() => expect(view.drawn()).toMatchObject({ osc1_oct: 0.625, fil1_res: 0.75 }));
    expect(view.init).toHaveBeenCalledTimes(1);
  });

  it('Odin2: a changed type is saved, an open tab is not, and undo shows the old type', async () => {
    const start = { synthType: 'Odin2', parameters: { selectors: { 'osc.osc1_type': 4 } } } as unknown as Partial<InstrumentConfig>;
    put(start);
    const view = await openOdin2();
    expect(view.selectors['osc.osc1_type']).toBe(4);
    const change = (...args: [string, string, number]) =>
      act(() => { (win._odin2UISelectorCallback as (...a: [string, string, number]) => void)(...args); });
    await change('lfo', 'lfo1_wave', 3);
    await change('fx', 'delay_selected', 0);
    expect((stored().parameters as Record<string, unknown>).selectors).toEqual({ 'osc.osc1_type': 4, 'lfo.lfo1_wave': 3 });
    saveAndReopen();
    const again = await openOdin2();
    expect(again.selectors).toMatchObject({ 'osc.osc1_type': 4, 'lfo.lfo1_wave': 3 });
    act(() => put(start));
    await waitFor(() => expect(again.selectors['lfo.lfo1_wave']).toBe(0));
  });

  it('Surge: by engine id, not by the place in the host list; a macro has none', async () => {
    put({ synthType: 'Surge' });
    const view = <SurgeHardwareUI instrumentId={ID} />;
    win._surgeParamIds = [-1, 300, 12];
    const first = await open(view, 'surge', 'createSurgeUI', '_surgeUIParamCallback');
    expect(first.setParam).not.toHaveBeenCalled();
    await turn('_surgeUIParamCallback', 0, 0.5);
    await turn('_surgeUIParamCallback', 1, 0.25);
    expect((stored().parameters as Record<string, unknown>).knobs).toEqual({ '300': 0.25 });
    saveAndReopen();
    const again = await open(view, 'surge', 'createSurgeUI', '_surgeUIParamCallback');
    expect(again.setParam.mock.calls).toEqual([[1, 0.25]]);
    act(() => useInstrumentStore.getState().updateInstrument(ID, { parameters: { knobs: { '300': 0.25, '12': 0.75 } } as unknown as InstrumentConfig['parameters'] }));
    await waitFor(() => expect(again.setParam).toHaveBeenLastCalledWith(2, 0.75));
    delete win._surgeParamIds;
  });

  it('Surge: Filter 2 Offset Mode goes in before the cutoff it moves, and a turn of it stores that cutoff too', async () => {
    win._surgeParamIds = [314, 315, 318, 319];
    const { mod, setParam } = uiModule('surge');
    let cutoff = 0;
    setParam.mockImplementation((index, value) => { if (index === 0) cutoff = value; else if (index === 1) cutoff -= 0.05; });
    Object.assign(mod, { _surge_ui_get_param: (index: number) => (index === 0 ? cutoff : 0) });
    win.createSurgeUI = () => Promise.resolve(mod);
    put({ synthType: 'Surge', parameters: { knobs: { 314: 0.7, 315: 1 } } as unknown as InstrumentConfig['parameters'] });
    render(<SurgeHardwareUI instrumentId={ID} />);
    await waitFor(() => expect(win._surgeUIParamCallback).toBeTypeOf('function'));
    expect(setParam.mock.calls).toEqual([[1, 1], [0, 0.7]]);
    cutoff = 0.75; // the editor moves it with the switch
    await turn('_surgeUIParamCallback', 1, 0);
    expect(stored().parameters).toMatchObject({ knobs: { 314: 0.75, 315: 0 } });
    delete win._surgeParamIds;
  });

  it('Surge: the imported patch, then the turned knobs over it; a taken away patch gives the start patch', async () => {
    win._surgeParamIds = [-1, 300, 12];
    const calls: unknown[] = [];
    const { mod, HEAPU8 } = uiModule('surge');
    Object.assign(mod, {
      _surge_ui_load_patch: (ptr: number, length: number) => calls.push(['patch', String.fromCharCode(...HEAPU8.slice(ptr, ptr + length))]),
      _surge_ui_set_param: (index: number, value: number) => calls.push([index, value]),
    });
    win.createSurgeUI = () => Promise.resolve(mod);
    const parameters = (p: object) => p as unknown as InstrumentConfig['parameters'];
    put({ synthType: 'Surge', parameters: parameters({ surgePatch: btoa('one'), knobs: { '300': 0.25 } }) });
    render(<SurgeHardwareUI instrumentId={ID} />);
    await waitFor(() => expect(win._surgeUIParamCallback).toBeTypeOf('function'));
    expect(calls.splice(0)).toEqual([['patch', 'one'], [1, 0.25]]);
    await turn('_surgeUIParamCallback', 2, 0.5);
    expect(calls, 'a turn does not load the patch again').toEqual([]);
    act(() => put({ synthType: 'Surge', parameters: parameters({ surgePatch: btoa('two') }) }));
    await waitFor(() => expect(calls.splice(0)).toEqual([['patch', 'two']]));
    act(() => put({ synthType: 'Surge' }));
    await waitFor(() => expect(calls).toEqual([['patch', '']]));
    delete win._surgeParamIds;
  });

  it('Surge and Odin2: a knob turned while the view appears is not set back', async () => {
    const report = (callback: string) => () => (win[callback] as (i: number, v: number) => void)(2, 0.5);
    win._surgeParamIds = [-1, 300, 12];
    put({ synthType: 'Surge' });
    const surge = uiModule('surge');
    win.createSurgeUI = () => Promise.resolve(surge.mod);
    render(<SurgeHardwareUI instrumentId={ID} />);
    whileTheViewAppears(report('_surgeUIParamCallback'));
    await waitFor(() => expect((stored().parameters as Record<string, unknown>)?.knobs).toEqual({ '12': 0.5 }));
    await act(async () => {});
    expect(surge.setParam.mock.calls).toEqual([]);
    delete win._surgeParamIds;
    cleanup();

    put({ synthType: 'Odin2' });
    const view = openOdin2();
    whileTheViewAppears(report('_odin2UIParamCallback'));
    const { setParam } = await view;
    await waitFor(() => expect((stored().parameters as Record<string, unknown>)?.knobs).toEqual({ fil1_res: 0.5 }));
    await act(async () => {});
    expect(setParam.mock.calls.filter(([index]) => index === 2)).toEqual([[2, 0]]); // the start value, at init
  });

  it('Monique', async () => {
    put({ synthType: 'Monique' });
    const view = <MoniqueHardwareUI instrumentId={ID} />;
    await open(view, 'monique', 'createMoniqueUIModule', '_moniqueUIParamCallback');
    await turn('_moniqueUIParamCallback', 0, 0.125);
    await waitFor(() => expect(stored().monique?.volume).toBe(0.125));
    saveAndReopen();
    const again = await open(view, 'monique', 'createMoniqueUIModule', '_moniqueUIParamCallback');
    await waitFor(() => expect(again.setParam).toHaveBeenCalledWith(0, 0.125));
  });

  it('amsynth: in amsynth units, and a value set by the app is not a turn', async () => {
    put({ synthType: 'Amsynth' });
    const view = <AmsynthHardwareUI instrumentId={ID} />;
    await open(view, 'amsynth', 'createAmsynthUIModule', '_amsynthUIParamCallback');
    await turn('_amsynthUIParamCallback', 11, 0.25);  // filterCutoff, -0.5..1.5
    expect(stored().amsynth?.filterCutoff).toBe(0);
    const before = stored();
    await turn('_amsynthUIParamCallback', 11, Math.fround(0.25));
    expect(stored()).toBe(before);
    saveAndReopen();
    const again = await open(view, 'amsynth', 'createAmsynthUIModule', '_amsynthUIParamCallback');
    await waitFor(() => expect(again.setParam).toHaveBeenCalledWith(11, 0.25));
  });

  it('DX7: opening keeps the voice, a turn is stored as an edit', async () => {
    put({ synthType: 'DX7', dx7: { vced: { '134': 9 } } as InstrumentConfig['dx7'] });
    const synth = { readVoice: () => Promise.resolve(new Uint8Array(155).fill(40)), _loadVcedData: vi.fn(), loadSysex: vi.fn(), setVcedParam: vi.fn() };
    engine.instruments.set((ID << 16) | 0xffff, synth);
    const ui = await open(<DexedHardwareUI instrumentId={ID} />, 'dexed', 'createDexedUIModule', '_dexedUIMidiCallback');
    await waitFor(() => expect([ui.HEAPU8[VOICE_PTR], ui.HEAPU8[VOICE_PTR + 134]]).toEqual([40, 9]));
    expect(synth._loadVcedData).not.toHaveBeenCalled();
    expect(stored().dx7?.vced).toEqual({ '134': 9 });
    ui.HEAPU8[VOICE_PTR + 16] = 77;
    await waitFor(() => expect(stored().dx7?.vced).toEqual({ '134': 9, '16': 77 }));
    expect(synth.setVcedParam.mock.calls).toEqual([[16, 77]]);
  });

  it('DX7: a new synth of a reopened song gets the stored edits', async () => {
    const setVcedParam = vi.fn();
    const synth = Object.assign(Object.create(DX7Synth.prototype) as object, {
      _vcedEditsStart: { '16': 77 }, tryAutoLoadFirstPatchBank: () => Promise.resolve(), start: { done: () => {} }, setVcedParam,
    }) as unknown as { _finishInit: Fn };
    await synth._finishInit();
    expect(setVcedParam.mock.calls).toEqual([[16, 77]]);
  });

  it.each(['WAM', 'WAMOBXd', 'WAMSynth101', 'WAMTinySynth', 'WAMFaustFlute'] as const)('Web Audio Module without its own panel: %s', async (synthType) => {
    engine.live.mockClear();
    engine.rebuild.mockClear();
    const setParameter = vi.fn();
    engine.wam = Object.create(WAMSynth.prototype, Object.fromEntries(Object.entries({
      ensureInitialized: () => Promise.resolve(), createGui: () => Promise.resolve(null), descriptor: { name: 'x' }, setParameter,
      getParameters: () => Promise.resolve({ gain: { minValue: 0, maxValue: 1, defaultValue: 0.5 } }),
    }).map(([k, value]) => [k, { value }])));
    usePluginPermissionStore.setState({ allowed: ['https://plugins.invalid/x.js', ...Object.values(WAM_SYNTH_URLS)] });
    put({ synthType, wam: { moduleUrl: 'https://plugins.invalid/x.js', pluginState: null } });
    const view = () => <WAMControls instrument={stored()} onChange={(u) => useInstrumentStore.getState().updateInstrument(ID, u)} />;
    render(view());
    fireEvent.click(await screen.findByTestId('knob'));
    expect(stored().wam).toMatchObject({ moduleUrl: 'https://plugins.invalid/x.js', parameterValues: { gain: 0.75 } });
    expect(engine.live).toHaveBeenCalledWith(ID, expect.objectContaining({ parameterValues: { gain: 0.75 } }));
    expect(engine.rebuild).not.toHaveBeenCalled();
    saveAndReopen();
    render(view());
    expect((await screen.findByTestId('knob')).dataset.value).toBe('0.75');
  });

  it('Web Audio Module: the stored state does not undo a turned parameter', async () => {
    const calls: string[] = [];
    const synth = Object.assign(Object.create(WAMSynth.prototype) as object, {
      setPluginState: () => { calls.push('state'); return Promise.resolve(); }, setParameter: (id: string) => { calls.push(id); },
    });
    updateWAMParameters(
      { instruments: new Map([[1, synth]]), instrumentIdFromKey: (k: number) => k, invalidateInstrument: () => {} } as unknown as Parameters<typeof updateWAMParameters>[0],
      1, { moduleUrl: 'x', pluginState: {}, parameterValues: { gain: 1 } });
    await waitFor(() => expect(calls).toEqual(['state', 'gain']));
  });
});
