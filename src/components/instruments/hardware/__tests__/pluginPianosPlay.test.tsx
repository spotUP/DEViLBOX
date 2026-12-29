/** PANEL-KEYS-PLAY-ALL (owner 2026-12-26: "the pianos needs to be playable in all hw ui's"): the keyboard a plugin draws
 *  in its own view plays the instrument. The shipped UI builds run in the real views; only the sound engine is a stand-in.
 *  UI_BUILD_ROOT picks other builds than public/. The views without a keyboard are listed in
 *  thoughts/shared/research/panel-keyboards-audit-2026-12-26.md */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, renderHook, cleanup, waitFor, act } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ComponentType } from 'react';
import type { InstrumentConfig } from '@typedefs/instrument';

/** `instruments` stays empty: this instrument was never played. */
const engine = vi.hoisted(() => ({
  instruments: new Map<number, unknown>(), instancesOf: () => [], invalidateInstrument: () => undefined,
  ensureInstrumentReady: vi.fn(async () => undefined), triggerNoteAttack: vi.fn(), triggerNoteRelease: vi.fn(),
}));
vi.mock('@engine/ToneEngine', () => {
  const fake = new Proxy(engine as Record<string, unknown>, { get: (t, p: string) => (p in t ? t[p] : () => undefined) });
  return { getToneEngine: () => fake, ToneEngine: { getInstance: () => fake } };
});
vi.mock('@components/instruments/controls/usePatchPicker', () => ({ usePatchPicker: () => ({ openPicker: () => {}, picker: null }) }));

import { DexedHardwareUI } from '../DexedHardwareUI';
import { MoniqueHardwareUI } from '../MoniqueHardwareUI';
import { HelmHardwareUI } from '../HelmHardwareUI';
import { SurgeHardwareUI } from '../SurgeHardwareUI';
import { Ms20HardwareUI } from '../lemus/LemusHardwareUI';
import { MinimoogPanel } from '@/packages/lemus-minimoog/Panel';
import { ProOnePanel } from '@/packages/lemus-proone/Panel';
import { LEMUS_ROM_PANELS } from '../lemus/LemusRomPanel';
import { usePluginKeys } from '../usePanelKeys';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { noteToMidi } from '@/utils/audio-context';

type Module = { FS?: { mkdirTree: (path: string) => void; writeFile: (path: string, text: string) => void } };
type Create = (options: object) => Promise<Module>;
const page = window as unknown as Record<string, unknown>;
const calls = (fn: ReturnType<typeof vi.fn>) => fn.mock.calls.map(([id, note]) => `${id} ${note}`);

async function open(View: ComponentType<{ instrumentId?: number }>, file: string, factory: string, before?: (m: Module) => void) {
  const root = resolve(process.env.UI_BUILD_ROOT ?? 'public', file);
  Object.assign(process, { type: 'renderer' }); // see pluginViewsRestWhenIdle.test.ts
  const create = new Function('process', `${readFileSync(`${root}.js`, 'utf8')}\nreturn ${factory};`)() as Create;
  page[factory] = async () => {
    const m = await create({ wasmBinary: readFileSync(`${root}.wasm`), print: () => {}, printErr: () => {} });
    before?.(m);
    return m;
  };
  const view = render(<View instrumentId={7} />);
  const canvas = view.container.querySelector('canvas')!;
  await waitFor(() => expect(canvas.style.display).toBe('block'), { timeout: 30000 });
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: canvas.width, height: canvas.height }) as DOMRect;
  const pointer = (type: string, x: number, y: number, buttons: number) => act(async () => {
    (type === 'pointerdown' ? canvas : document).dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, buttons, bubbles: true }));
    await new Promise((done) => setTimeout(done, 60)); // Surge takes moves once a frame
  });
  return { view, canvas, pointer };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: () => {},
  } as unknown as null);
  useInstrumentStore.setState({ instruments: [7, 8].map((id) => ({ id, name: 'x', type: 'synth', synthType: 'Synth', effects: [], volume: 0, pan: 0 }) as unknown as InstrumentConfig), currentInstrumentId: 7 });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** Surge keeps its keyboard hidden until its menu (Workflow, Virtual Keyboard) turns it on; that choice is stored here. */
const showSurgeKeyboard = ({ FS }: Module) => {
  FS!.mkdirTree('/tmp/Surge XT');
  FS!.writeFile('/tmp/Surge XT/SurgeXTUserDefaults.xml',
    '<?xml version="1.0"?>\n<defaults version="1">\n<default key="showVirtualKeyboardPlugin" value="1" type="2"/>\n</defaults>\n');
};

/** A white key near its lower edge: x, y, and the note the plugin itself gives that key. */
const PIANOS = [
  ['Dexed', DexedHardwareUI, 'dexed/DexedUI', 'createDexedUIModule', 433, 670, 'A4', undefined],
  ['Monique', MoniqueHardwareUI, 'monique/MoniqueUI', 'createMoniqueUIModule', 512, 843, 'A1', undefined],
  ['Helm', HelmHardwareUI, 'helm/HelmUI', 'createHelmUIModule', 496, 714, 'E4', undefined],
  ['Surge', SurgeHardwareUI, 'surge/SurgeUI', 'createSurgeUI', 570, 769, 'A4', showSurgeKeyboard],
  ['MS-20', Ms20HardwareUI, 'lemus-ui/ms20', 'createLemusMs20UI', 524, 612, 'C4', undefined],
  ['Pro-One', ProOnePanel, 'lemus-ui/proone', 'createLemusProOneUI', 775, 670, 'C4', undefined],
  ['Minimoog', MinimoogPanel, 'lemus-ui/minimoog', 'createLemusMinimoogUI', 652, 736, 'C4', undefined],
  ['SH-101', LEMUS_ROM_PANELS.LemusSH101!, 'lemus-ui/sh101', 'createLemusSh101UI', 433, 657, 'C4', undefined],
] as const;

describe.each(PIANOS)('the piano in the %s view', (_name, View, file, factory, x, y, note, before) => {
  it('plays and releases an instrument that was never played, and plays on along a slide', async () => {
    const { pointer } = await open(View, file, factory, before);
    await pointer('pointerdown', x, y, 1);
    await waitFor(() => expect(calls(engine.triggerNoteAttack)).toEqual([`7 ${note}`]));
    expect(engine.ensureInstrumentReady).toHaveBeenCalled();
    const velocity = engine.triggerNoteAttack.mock.calls[0][3] as number;
    expect(velocity).toBeGreaterThan(0.5); // the lower edge of a key is loud
    expect(velocity).toBeLessThanOrEqual(1);
    expect(engine.triggerNoteRelease).not.toHaveBeenCalled();

    await pointer('pointermove', x + 40, y, 1);
    await waitFor(() => expect(engine.triggerNoteAttack).toHaveBeenCalledTimes(2));
    const next = calls(engine.triggerNoteAttack)[1];
    expect(next).not.toBe(`7 ${note}`);
    expect(calls(engine.triggerNoteRelease)).toEqual([`7 ${note}`]);

    await pointer('pointerup', x + 40, y, 0);
    await waitFor(() => expect(calls(engine.triggerNoteRelease)).toEqual([`7 ${note}`, next]));
  }, 60000);

  it('lets a held key go when the panel turns to another instrument', async () => {
    const { view, pointer } = await open(View, file, factory, before);
    await pointer('pointerdown', x, y, 1);
    await waitFor(() => expect(engine.triggerNoteAttack).toHaveBeenCalledTimes(1));
    view.rerender(<View instrumentId={8} />);
    expect(calls(engine.triggerNoteRelease)).toEqual([`7 ${note}`]);
  }, 60000);

  it('lets a held key go when the panel closes', async () => {
    const { view, pointer } = await open(View, file, factory, before);
    await pointer('pointerdown', x, y, 1);
    await waitFor(() => expect(engine.triggerNoteAttack).toHaveBeenCalledTimes(1));
    view.unmount();
    expect(calls(engine.triggerNoteRelease)).toEqual([`7 ${note}`]);
  }, 60000);
});

it('Surge opens without its keyboard', async () => {
  const { canvas, pointer } = await open(SurgeHardwareUI, 'surge/SurgeUI', 'createSurgeUI');
  expect(canvas.height).toBe(711); // 773 with the keyboard
  await pointer('pointerdown', 570, 700, 1);
  await pointer('pointerup', 570, 700, 0);
  expect(engine.triggerNoteAttack).not.toHaveBeenCalled();
}, 60000);

describe('usePluginKeys', () => {
  const key = (type: string, midi: number, velocity = 100) => act(async () => { (page._pianoTest as (...a: unknown[]) => void)(type, midi, velocity); });

  it('hands over every key as the note with that MIDI number', async () => {
    renderHook(() => usePluginKeys(7, '_pianoTest'));
    for (let midi = 0; midi < 128; midi++) { await key('noteOn', midi); await key('noteOff', midi); }
    expect(engine.triggerNoteAttack.mock.calls.map((c) => noteToMidi(c[1] as string))).toEqual([...Array(128).keys()]);
  });

  it('plays a key once that was pressed twice while the synth loads', async () => {
    let loaded = () => {};
    engine.ensureInstrumentReady.mockImplementation(() => new Promise<undefined>((done) => { const before = loaded; loaded = () => { before(); done(undefined); }; }));
    renderHook(() => usePluginKeys(7, '_pianoTest'));
    await key('noteOn', 60); await key('noteOff', 60); await key('noteOn', 60);
    await act(async () => loaded());
    engine.ensureInstrumentReady.mockImplementation(async () => undefined);
    expect(calls(engine.triggerNoteAttack)).toEqual(['7 C4']);
  });

  it('plays the instrument of the create dialog, which is not in the song yet', async () => {
    const created = { ...useInstrumentStore.getState().instruments[0], id: 9 };
    useInstrumentStore.setState({ previewInstrument: created });
    renderHook(() => usePluginKeys(9, '_pianoTest'));
    await key('noteOn', 60);
    useInstrumentStore.setState({ previewInstrument: null });
    expect(calls(engine.triggerNoteAttack)).toEqual(['9 C4']);
  });
});
