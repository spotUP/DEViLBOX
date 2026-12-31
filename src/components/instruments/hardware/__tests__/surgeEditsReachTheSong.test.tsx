/** SURGE-REAL-INTERFACE: what is done in Surge's own editor is in the song and in the sound engine, also after the song is
 *  saved and opened. The view runs on the shipped editor build, the stored patch is read by the shipped sound engine.
 *  UI_BUILD_ROOT points the test at another copy of public/ (the proof on an old build). */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, waitFor, act } from '@testing-library/react';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('@engine/ToneEngine', () => {
  const fake = new Proxy({ instruments: new Map() } as Record<string, unknown>, { get: (t, p: string) => (p in t ? t[p] : () => undefined) });
  return { getToneEngine: () => fake, ToneEngine: { getInstance: () => fake } };
});

import { SurgeHardwareUI } from '../SurgeHardwareUI';
import { dx7SysexFromBase64 as base64ToBytes } from '@engine/dx7/dx7sysex';
import { isTextEntryTarget } from '@/lib/keyboard/isTextEntryTarget';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useSettingsStore } from '@stores/useSettingsStore';
import type { InstrumentConfig } from '@typedefs/instrument';

interface EngineSynth { initialize(rate: number): void; handleCommand(type: string, data: Uint8Array): boolean; setParameter(id: number, value: number): void; getParameter(id: number): number; delete(): void }
type Module = Record<string, (...args: number[]) => number> & { HEAPU8: Uint8Array };
interface Stored { surgePatch?: string; knobs?: Record<string, number> }

const ROOT = process.env.UI_BUILD_ROOT ?? resolve('public');
const ID = 7;
const win = window as unknown as Record<string, unknown>;
const CUTOFF = 308; // engine id of Filter 1 Cutoff, scene A
/** Places in the default skin, which opens at 125 %. */
const at = (x: number, y: number) => [x * 1.25, y * 1.25] as const;
const CUTOFF_SLIDER = at(370, 222), UNDO = at(441, 48), MACRO_1: readonly [number, number] = [45, 523], LFO_1 = [75, 561] as const, EDIT_VALUE = [546, 326] as const;

const stored = () => useInstrumentStore.getState().instruments.find((i) => i.id === ID)!;
const parameters = () => (stored().parameters ?? {}) as Stored;
const put = (inst: Partial<InstrumentConfig>) =>
  useInstrumentStore.setState({ instruments: [{ id: ID, name: 'x', type: 'synth', effects: [], volume: 0, pan: 0, ...inst } as unknown as InstrumentConfig], currentInstrumentId: ID });
const wait = (ms: number) => act(() => new Promise<void>((done) => { setTimeout(done, ms); }));

/** The page server: a missing file is answered with the page itself. */
let missing: string[] = [];
const server = vi.fn(async (url: string) => {
  const path = resolve('public', `.${url}`);
  return missing.includes(url) || !existsSync(path)
    ? new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })
    : new Response(new Uint8Array(readFileSync(path)), { headers: { 'content-type': 'application/octet-stream' } });
});

let module: Module;
async function open() {
  const source = readFileSync(resolve(ROOT, 'surge/SurgeUI.js'), 'utf8');
  const create = new Function(`${source}\nreturn createSurgeUI;`)() as (options: object) => Promise<Module>;
  win.createSurgeUI = async () => {
    module = await create({ wasmBinary: readFileSync(resolve(ROOT, 'surge/SurgeUI.wasm')), print: () => {}, printErr: () => {} });
    return module;
  };
  delete win._surgeUIParamCallback;
  render(<SurgeHardwareUI instrumentId={ID} />);
  await waitFor(() => expect(win._surgeUIParamCallback).toBeTypeOf('function'), { timeout: 20000 });
  const canvas = document.querySelector('canvas')!;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: canvas.width, height: canvas.height }) as DOMRect;
  await wait(100);
  return canvas;
}
const saveAndReopen = () => { cleanup(); put(JSON.parse(JSON.stringify(stored())) as InstrumentConfig); return open(); };

const pointer = (canvas: HTMLElement, type: string, [clientX, clientY]: readonly [number, number], buttons: number) =>
  canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX, clientY, buttons }));
async function press(canvas: HTMLElement, from: readonly [number, number], to = from, button = 1) {
  pointer(canvas, 'pointermove', from, 0);
  await wait(50);
  pointer(canvas, 'pointerdown', from, button);
  for (let i = 1; to !== from && i <= 4; i++) pointer(canvas, 'pointermove', [from[0] + ((to[0] - from[0]) * i) / 4, from[1] + ((to[1] - from[1]) * i) / 4], button);
  await wait(50);
  pointer(canvas, 'pointerup', to, 0);
  await wait(400);
}
const shown = (id: number) => module._surge_ui_get_param((win._surgeParamIds as number[]).indexOf(id));

beforeEach(() => {
  missing = [];
  server.mockClear();
  vi.stubGlobal('fetch', server);
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: () => {},
  } as unknown as null);
  put({ synthType: 'Surge' });
  useSettingsStore.setState({ surgeLook: '' }); // the places below are those of the built-in look
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); delete win._surgeParamIds; });

/** The sound engine with what the song holds: the patch, then the knobs turned after it. */
async function engineOfTheSong() {
  const source = readFileSync(resolve(ROOT, 'surge/Surge.js'), 'utf8').replaceAll('import.meta.url', '"file:///"').replace(/export default \w+;?/, '');
  const { SurgeSynth } = await (new Function(`${source}\nreturn createSurgeModule;`)() as (options: object) => Promise<{ SurgeSynth: new () => EngineSynth }>)(
    { wasmBinary: readFileSync(resolve(ROOT, 'surge/Surge.wasm')), print: () => {}, printErr: () => {} });
  const engine = new SurgeSynth();
  engine.initialize(44100);
  const { surgePatch, knobs } = parameters();
  if (surgePatch) engine.handleCommand('loadPatch', base64ToBytes(surgePatch));
  for (const [id, value] of Object.entries(knobs ?? {})) engine.setParameter(Number(id), value);
  return engine;
}
const patchText = () => new TextDecoder('latin1').decode(base64ToBytes(parameters().surgePatch ?? ''));
/** Host index of a macro: the page gets no engine id for it. */
async function dragMacro(canvas: HTMLElement) {
  const real = win._surgeUIParamCallback as (index: number, value: number) => void;
  let macro = -1;
  win._surgeUIParamCallback = (index: number, value: number) => { macro = index; real(index, value); };
  await press(canvas, MACRO_1, [MACRO_1[0] + 50, MACRO_1[1]]);
  win._surgeUIParamCallback = real;
  return macro;
}

describe('an edit in the Surge editor', () => {
  it('of a slider is in the song and the sound engine, also after the song is opened again, and Undo takes it back', async () => {
    let canvas = await open();
    const before = shown(CUTOFF);
    await press(canvas, CUTOFF_SLIDER, [CUTOFF_SLIDER[0] - 40, CUTOFF_SLIDER[1]]);
    const turned = shown(CUTOFF);
    expect(turned).toBeLessThan(before - 0.05);
    expect(parameters().knobs?.[CUTOFF]).toBeCloseTo(turned, 4);
    expect(parameters().surgePatch).toBeUndefined(); // a plain turn goes live, a whole patch would restart the synth
    expect((await engineOfTheSong()).getParameter(CUTOFF)).toBeCloseTo(turned, 3);

    await press(canvas, UNDO);
    expect(shown(CUTOFF)).toBeCloseTo(before, 3);
    expect((await engineOfTheSong()).getParameter(CUTOFF)).toBeCloseTo(before, 3);

    await press(canvas, CUTOFF_SLIDER, [CUTOFF_SLIDER[0] - 40, CUTOFF_SLIDER[1]]);
    canvas = await saveAndReopen();
    expect(shown(CUTOFF)).toBeCloseTo(turned, 2);
    const kept = JSON.stringify(stored());
    await press(canvas, [600, 400]); // an empty place
    expect(JSON.stringify(stored())).toBe(kept);
  }, 60000);

  it('of a macro, which is no parameter, is in the song and comes back', async () => {
    const canvas = await open();
    const macro = await dragMacro(canvas);
    expect((win._surgeParamIds as number[])[macro]).toBe(-1);
    const value = module._surge_ui_get_param(macro);
    expect(value).toBeGreaterThan(0.2);
    expect(patchText()).toContain('<patch');
    await saveAndReopen();
    expect(module._surge_ui_get_param(macro)).toBeCloseTo(value, 3);
  }, 60000);

  it('that adds a modulation is in the song, with the knobs turned before it, and comes back', async () => {
    let canvas = await open();
    await press(canvas, CUTOFF_SLIDER, [CUTOFF_SLIDER[0] - 40, CUTOFF_SLIDER[1]]);
    const turned = shown(CUTOFF);
    await press(canvas, LFO_1); // arms it: the next slider gets a modulation, not a value
    await press(canvas, [CUTOFF_SLIDER[0] - 40, CUTOFF_SLIDER[1]], CUTOFF_SLIDER);
    expect(shown(CUTOFF)).toBeCloseTo(turned, 3);
    expect(patchText()).toContain('<modrouting');
    expect(parameters().knobs ?? {}).toEqual({});
    expect((await engineOfTheSong()).getParameter(CUTOFF)).toBeCloseTo(turned, 3);

    canvas = await saveAndReopen();
    await dragMacro(canvas); // stores what the opened editor holds
    expect(patchText()).toContain('<modrouting');
    expect(shown(CUTOFF)).toBeCloseTo(turned, 3);
  }, 60000);
});

describe('dragging a slider of the Surge editor', () => {
  const spyWrites = () => {
    const writes: Stored[] = [];
    const real = useInstrumentStore.getState().updateInstrument;
    useInstrumentStore.setState({ updateInstrument: (id, updates) => { writes.push(updates.parameters as Stored); real(id, updates); } });
    return { writes, restore: () => useInstrumentStore.setState({ updateInstrument: real }) };
  };
  const moves = (canvas: HTMLElement) => {
    for (let i = 1; i <= 20; i++) pointer(canvas, 'pointermove', [CUTOFF_SLIDER[0] - 2 * i, CUTOFF_SLIDER[1]], 1);
  };
  const grab = async (canvas: HTMLElement) => {
    pointer(canvas, 'pointermove', CUTOFF_SLIDER, 0);
    await wait(50);
    pointer(canvas, 'pointerdown', CUTOFF_SLIDER, 1);
    await wait(50);
  };

  it('moves the slider as far as the mouse', async () => {
    const canvas = await open();
    const [x, y] = CUTOFF_SLIDER;
    const before = shown(CUTOFF);
    await press(canvas, CUTOFF_SLIDER, [x - 10, y]);
    const near = shown(CUTOFF);
    await press(canvas, [x - 10, y], [x - 20, y]);
    // The handle travels 140 pixels from end to end; the old build moved it about a third of the way.
    expect(before - near).toBeCloseTo(10 / 140, 2);
    expect(near - shown(CUTOFF)).toBeCloseTo(10 / 140, 2);
  }, 60000);

  it('stores many moves within one frame once, with the last value, while the button is still down', async () => {
    const canvas = await open();
    const before = shown(CUTOFF);
    await grab(canvas);
    const { writes, restore } = spyWrites();
    try {
      moves(canvas);
      await wait(60); // less than the settling time of an edit
      const last = shown(CUTOFF);
      expect(last).toBeLessThan(before - 0.05);
      expect(writes.map((write) => write.knobs?.[CUTOFF])).toEqual([last]);
    } finally { restore(); }
  }, 60000);

  it('keeps the last move when the button is released, or the editor closed, before the next frame', async () => {
    let canvas = await open();
    await grab(canvas);
    moves(canvas);
    pointer(canvas, 'pointerup', [CUTOFF_SLIDER[0] - 40, CUTOFF_SLIDER[1]], 0);
    const released = shown(CUTOFF);
    expect(parameters().knobs?.[CUTOFF]).toBeCloseTo(released, 5);
    cleanup();
    put({ synthType: 'Surge' });
    canvas = await open();
    await grab(canvas);
    moves(canvas);
    cleanup();
    expect(parameters().knobs?.[CUTOFF]).toBeCloseTo(released, 3);
  }, 60000);

  it('draws nothing while nothing changes, and then only the part that changed', async () => {
    missing = ['/surge/patches/Basses.zip']; // filling the patch browser is a change
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const canvas = await open();
    await wait(400);
    const draw = vi.spyOn(canvas.getContext('2d')!, 'putImageData');
    await wait(300);
    expect(draw).not.toHaveBeenCalled();
    await grab(canvas);
    draw.mockClear();
    moves(canvas);
    await wait(60);
    expect(draw).toHaveBeenCalled();
    // The first one: when the pointer rests, the whole editor is drawn once more.
    const [, , , , , width, height] = draw.mock.calls[0] as unknown as number[];
    expect(width * height).toBeLessThan(canvas.width * canvas.height / 4);
  }, 60000);
});

describe('typing in the Surge editor', () => {
  it('sets the typed value, and the tracker gets the keys only while no field is open', async () => {
    const canvas = await open();
    const tracker = vi.fn();
    const onKey = (e: Event) => { if (!isTextEntryTarget(e.target)) tracker(); };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keydown', onKey);
    const type = (key: string) => canvas.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    try {
      type('z');
      expect(tracker).toHaveBeenCalledTimes(2);
      tracker.mockClear();

      const before = shown(CUTOFF); // 523.25 Hz
      await press(canvas, CUTOFF_SLIDER, CUTOFF_SLIDER, 2);
      await press(canvas, EDIT_VALUE);
      expect(document.activeElement).toBe(canvas);
      for (const key of [...'1046.5', 'Enter']) { type(key); await wait(40); }
      expect(tracker).not.toHaveBeenCalled();
      await wait(400);
      expect(shown(CUTOFF)).toBeCloseTo(before + 12 / 130, 3); // one octave of the 130 semitones
      expect(parameters().knobs?.[CUTOFF]).toBeCloseTo(before + 12 / 130, 3);

      type('z');
      expect(tracker).toHaveBeenCalledTimes(2);
    } finally {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keydown', onKey);
    }
  }, 60000);
});

describe('the patch browser of the Surge editor', () => {
  // One archive per folder; the editor's browser needs them all, so one missing leaves it empty
  const ARCHIVE = '/surge/patches/Basses.zip';
  const NAME = at(350, 26), PATCH_BACK = at(254, 48), PATCH_ON = at(270, 48), SEARCH = at(166, 21);
  /** Colours in the box of the patch name: one when nothing is drawn there. */
  const coloursOfName = (canvas: HTMLCanvasElement) => {
    const start = module._surge_ui_get_fb(), view = new DataView(module.HEAPU8.buffer), colours = new Set<number>();
    for (let y = 22; y < 44; y++) for (let x = 215; x < 665; x++) colours.add(view.getUint32(start + (y * canvas.width + x) * 4));
    return colours.size;
  };
  const filled = (canvas: HTMLCanvasElement) => waitFor(() => expect(coloursOfName(canvas)).toBeGreaterThan(5), { timeout: 20000 });
  const patch = () => /<meta name="([^"]*)" category="([^"]*)"/.exec(patchText())?.slice(1);
  /** What the sound engine of the song has, over all parameters. */
  const sound = async () => { const engine = await engineOfTheSong(); return Array.from({ length: 700 }, (_, id) => engine.getParameter(id)); };

  it('steps with its arrows: the song and the sound engine get the patch, also after the song is opened again', async () => {
    let canvas = await open();
    await filled(canvas);
    await press(canvas, [600, 400]); // an empty place: the list is no edit
    expect(parameters()).toEqual({});
    const init = await sound();

    await press(canvas, PATCH_ON);
    const first = patch();
    expect(first?.[1]).toBe('Templates');
    await press(canvas, PATCH_ON);
    const second = patch(), secondSound = await sound(), cutoff = shown(CUTOFF);
    expect(second).not.toEqual(first);
    expect(secondSound).not.toEqual(init);
    await press(canvas, PATCH_BACK);
    expect(patch()).toEqual(first);
    await press(canvas, PATCH_ON);

    canvas = await saveAndReopen();
    await filled(canvas);
    expect(patch()).toEqual(second);
    expect(await sound()).toEqual(secondSound);
    expect(shown(CUTOFF)).toBeCloseTo(cutoff, 3);
    await press(canvas, PATCH_BACK); // from the place of the patch of the song, not from the start of the list
    expect(patch()).toEqual(first);
  }, 90000);

  it('picks from its menu and finds by name', async () => {
    const canvas = await open();
    await filled(canvas);
    await press(canvas, NAME);
    expect(module._surge_ui_wants_keys()).toBe(1);
    const key = async (k: string) => { canvas.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); await wait(60); };
    for (const k of ['ArrowDown', 'ArrowRight', 'ArrowDown', 'Enter']) await key(k);
    await wait(400);
    const picked = patch();
    expect(picked?.[0]).toBeTruthy();

    await press(canvas, SEARCH);
    for (const k of 'AUTHOR="') await key(k); // a half-typed search ends nothing
    for (let i = 0; i < 8; i++) await key('Backspace');
    for (const k of 'korg triton') await key(k);
    await wait(500);
    await key('ArrowDown');
    await key('Enter');
    await wait(600);
    expect(patch()?.[0]).toBe('Korg Triton');
    expect((await engineOfTheSong()).getParameter(CUTOFF)).toBeCloseTo(shown(CUTOFF), 3);
  }, 90000);

  it('fetches the patches when the editor opens, not before, and the editor works without them', async () => {
    expect(server).not.toHaveBeenCalled();
    missing = [ARCHIVE];
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const canvas = await open();
    await waitFor(() => expect(error).toHaveBeenCalled(), { timeout: 20000 });
    expect(server).toHaveBeenCalledWith(ARCHIVE);
    expect(coloursOfName(canvas)).toBe(1); // an empty box, no name in it
    await press(canvas, NAME);
    expect(module._surge_ui_wants_keys()).toBe(0); // and the click opens no menu
    const before = shown(CUTOFF);
    await press(canvas, CUTOFF_SLIDER, [CUTOFF_SLIDER[0] - 40, CUTOFF_SLIDER[1]]);
    expect(parameters().knobs?.[CUTOFF]).toBeLessThan(before);
  }, 60000);
});
