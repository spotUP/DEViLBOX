/** SURGE-SKINS: the looks of Surge's own editor, on the shipped build and the skin files that lie in public/surge.
 *  The two largest looks are not in git: they are tested only where they are.
 *  UI_BUILD_ROOT points the test at another copy of public/ (the proof on an old build); SURGE_LOOKS_OUT gets the raw pictures. */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, waitFor, act, screen, fireEvent } from '@testing-library/react';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('@engine/ToneEngine', () => {
  const fake = new Proxy({ instruments: new Map() } as Record<string, unknown>, { get: (t, p: string) => (p in t ? t[p] : () => undefined) });
  return { getToneEngine: () => fake, ToneEngine: { getInstance: () => fake } };
});
const failed = vi.hoisted(() => vi.fn());
vi.mock('@stores/useNotificationStore', async (original) => {
  const real = await original<typeof import('@stores/useNotificationStore')>();
  return { ...real, notify: { ...real.notify, error: failed } };
});

import { SurgeHardwareUI } from '../SurgeHardwareUI';
import { SurgeLookSelect } from '../../editors/SurgeLookSelect';
import { listSurgeLooks } from '@engine/vstbridge/surgeLooks';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useSettingsStore } from '@stores/useSettingsStore';
import type { InstrumentConfig } from '@typedefs/instrument';

type Module = Record<string, (...args: number[]) => number> & { HEAPU8: Uint8Array };
interface Stored { surgePatch?: string; knobs?: Record<string, number> }

const ROOT = process.env.UI_BUILD_ROOT ?? resolve('public');
const ID = 7, CUTOFF = 308;
const win = window as unknown as Record<string, unknown>;
const wait = (ms: number) => act(() => new Promise<void>((done) => { setTimeout(done, ms); }));
const parameters = () => (useInstrumentStore.getState().instruments[0].parameters ?? {}) as Stored;
const choose = (look: string) => act(() => useSettingsStore.getState().setSurgeLook(look));

/** Files the page server does not have; it answers with the page itself. */
let missing: string[] = [];
/** Files that arrive broken. */
let broken: string[] = [];
const server = async (url: string) => {
  const path = resolve('public', `.${url}`);
  if (missing.includes(url) || !existsSync(path)) return new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } });
  return new Response(broken.includes(url) ? 'no zip' : new Uint8Array(readFileSync(path)), { headers: { 'content-type': 'application/octet-stream' } });
};

let module: Module;
let sizes: string[] = [];
async function open() {
  const source = readFileSync(resolve(ROOT, 'surge/SurgeUI.js'), 'utf8');
  const create = new Function(`${source}\nreturn createSurgeUI;`)() as (options: object) => Promise<Module>;
  win.createSurgeUI = async () => {
    module = await create({ wasmBinary: readFileSync(resolve(ROOT, 'surge/SurgeUI.wasm')), print: () => {}, printErr: (line: string) => { if (line.includes('refused')) process.stderr.write(`${line}\n`); } });
    return module;
  };
  delete win._surgeUIParamCallback;
  render(<SurgeHardwareUI instrumentId={ID} />);
  await waitFor(() => expect(win._surgeUIParamCallback).toBeTypeOf('function'), { timeout: 20000 });
  const { FS } = module as unknown as { FS: { analyzePath(p: string): { exists: boolean } } };
  if (ROOT === resolve('public')) await waitFor(() => expect(FS.analyzePath('/patches').exists).toBe(true), { timeout: 20000 }); // the patch name comes with them
  await wait(150);
  return document.querySelector('canvas')!;
}
const shown = () => module._surge_ui_get_param((win._surgeParamIds as number[]).indexOf(CUTOFF));
const picture = () => {
  const start = module._surge_ui_get_fb();
  return module.HEAPU8.slice(start, start + module._surge_ui_get_width() * module._surge_ui_get_height() * 4);
};
/** Part of the picture that differs in the area both have. */
function difference(a: Uint8Array, aWidth: number, b: Uint8Array, bWidth: number) {
  const width = Math.min(aWidth, bWidth), height = Math.min(a.length / aWidth, b.length / bWidth) / 4;
  let n = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * aWidth + x) * 4, j = (y * bWidth + x) * 4;
    if (Math.abs(a[i] - b[j]) + Math.abs(a[i + 1] - b[j + 1]) + Math.abs(a[i + 2] - b[j + 2]) > 24) n++;
  }
  return n / (width * height);
}
async function press(canvas: HTMLElement, from: readonly [number, number], to: readonly [number, number]) {
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: (canvas as HTMLCanvasElement).width, height: (canvas as HTMLCanvasElement).height }) as DOMRect;
  const pointer = (type: string, [clientX, clientY]: readonly [number, number], buttons: number) => canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX, clientY, buttons }));
  pointer('pointermove', from, 0);
  await wait(50);
  pointer('pointerdown', from, 1);
  for (let i = 1; i <= 4; i++) pointer('pointermove', [from[0] + ((to[0] - from[0]) * i) / 4, from[1]], 1);
  await wait(50);
  pointer('pointerup', to, 0);
  await wait(400);
}

beforeEach(() => {
  missing = []; broken = []; sizes = [];
  failed.mockClear();
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(server));
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    createImageData: (w: number, h: number) => { sizes.push(`${w}x${h}`); return { data: new Uint8ClampedArray(w * h * 4) }; }, putImageData: () => {},
  } as unknown as null);
  useSettingsStore.getState().setSurgeLook('');
  useInstrumentStore.setState({ instruments: [{ id: ID, name: 'x', type: 'synth', synthType: 'Surge', effects: [], volume: 0, pan: 0 } as unknown as InstrumentConfig], currentInstrumentId: ID });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); delete win._surgeParamIds; });

describe('the looks of the Surge editor', () => {
  it('each load, draw another picture than the built-in one at the size of their window, and leave the song alone', async () => {
    const looks = (await listSurgeLooks()).filter(({ id }) => id);
    expect(looks.map(({ id }) => id)).toContain('dark-mode');
    const canvas = await open();
    const classic = picture(), classicWidth = canvas.width;
    const song = JSON.stringify(useInstrumentStore.getState().instruments);
    const save = (id: string) => {
      if (!process.env.SURGE_LOOKS_OUT) return;
      writeFileSync(resolve(process.env.SURGE_LOOKS_OUT, `${id.replace('/', '-')}.${canvas.width}x${canvas.height}.bgra`), picture());
    };
    save('surge-classic');
    for (const { id, name } of looks) {
      choose(id);
      await waitFor(() => expect(module._surge_ui_get_fb() && difference(classic, classicWidth, picture(), module._surge_ui_get_width()), name).toBeGreaterThan(0.2), { timeout: 20000 });
      await wait(100);
      save(id);
      expect.soft(failed, name).not.toHaveBeenCalled();
      expect.soft(useSettingsStore.getState().surgeLook).toBe(id);
      expect.soft(`${canvas.width}x${canvas.height}`, name).toBe(`${module._surge_ui_get_width()}x${module._surge_ui_get_height()}`);
      expect.soft(sizes.at(-1), name).toBe(`${canvas.width}x${canvas.height}`);
      const dark = picture().filter((_, i) => i % 4 !== 3).every((v) => v === 0);
      expect.soft(dark, name).toBe(false);
      expect.soft(module._surge_ui_take_patch(), `${name} changed the patch`).toBe(0);
      choose('');
      await waitFor(() => expect(difference(classic, classicWidth, picture(), module._surge_ui_get_width()), `${name}, back`).toBeLessThan(0.001), { timeout: 20000 });
    }
    expect(JSON.stringify(useInstrumentStore.getState().instruments)).toBe(song);
  }, 300000);

  it('keep a turned knob over a change, and the look is there again when the editor is opened anew', async () => {
    const canvas = await open();
    const classic = picture(), classicWidth = canvas.width;
    await press(canvas, [462, 277], [422, 277]);
    const turned = shown();
    expect(parameters().knobs?.[CUTOFF]).toBeCloseTo(turned, 4);
    const song = JSON.stringify(parameters());
    choose('dark-mode');
    await waitFor(() => expect(difference(classic, classicWidth, picture(), module._surge_ui_get_width())).toBeGreaterThan(0.2), { timeout: 20000 });
    expect(shown()).toBe(turned);
    await press(canvas, [600, 400], [600, 400]); // an empty place: stores whatever changed
    expect(JSON.stringify(parameters())).toBe(song);
    await press(canvas, [422, 277], [402, 277]); // the slider still works in the new look
    expect(shown()).toBeLessThan(turned);

    cleanup();
    const again = await open();
    await waitFor(() => expect(difference(classic, classicWidth, picture(), again.width)).toBeGreaterThan(0.2), { timeout: 20000 });
  }, 90000);

  it('that fail to load leave the look on screen and the choice as they were, and say so', async () => {
    broken = ['/surge/skins/dark-mode.zip'];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await open();
    const before = picture();
    choose('dark-mode');
    await waitFor(() => expect(failed).toHaveBeenCalledTimes(1), { timeout: 20000 });
    expect(useSettingsStore.getState().surgeLook).toBe('');
    await wait(100);
    expect(picture()).toEqual(before);
    // A skin Surge itself refuses
    const { FS, ccall } = module as unknown as { FS: { mkdirTree(p: string): void; writeFile(p: string, d: string): void }; ccall: (...a: unknown[]) => number };
    FS.mkdirTree('/looks/old');
    FS.writeFile('/looks/old/skin.xml', '<surge-skin name="Old" version="1"><globals/><component-classes/><controls/></surge-skin>');
    expect(ccall('surge_ui_set_skin', 'number', ['string'], ['/looks/old'])).toBe(0);
    await wait(100);
    expect(picture()).toEqual(before);
  }, 60000);
});

describe('the choice of look', () => {
  const index = JSON.stringify([{ id: 'one', name: 'First Look', author: 'A' }, { id: 'two', name: 'Second Look', author: 'B' }]);
  it('leaves out a look whose file is not there, and offers only the shipped ones without the local folder', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.endsWith('index.json') ? new Response(index, { headers: { 'content-type': 'application/json' } })
      : url.endsWith('one.zip') ? new Response('', { headers: { 'content-type': 'application/zip' } }) : server(url))));
    expect((await listSurgeLooks()).map(({ name }) => name)).toEqual(['Surge Classic', 'Dark Mode', 'First Look']);
    missing = ['/surge/user-skins/index.json'];
    vi.stubGlobal('fetch', vi.fn(server));
    expect((await listSurgeLooks()).map(({ name }) => name)).toEqual(['Surge Classic', 'Dark Mode']);
  });

  it('names the maker of every look, in the menu and in the credits file', async () => {
    vi.stubGlobal('fetch', vi.fn(server));
    const looks = await listSurgeLooks();
    expect(looks.length).toBeGreaterThanOrEqual(22); // 2 of Surge, 20 made by users
    expect(looks.map(({ id }) => id), 'the look a new user gets').toContain(useSettingsStore.getInitialState().surgeLook);
    const credits = readFileSync(resolve('public/surge/user-skins/CREDITS.txt'), 'utf8');
    for (const { id, name, author } of looks) {
      expect(author, name).toMatch(/\w/);
      if (id.startsWith('user/')) expect(credits).toContain(`${name} by ${author}`);
    }
    render(<SurgeLookSelect />);
    fireEvent.click(await screen.findByRole('button', { name: /Look:/ }));
    expect(await screen.findByText('Nuv by Sonic Alien')).toBeTruthy();
  });

  it('is a menu with full names that sets the look for the app, not for the song', async () => {
    missing = ['/surge/user-skins/index.json'];
    render(<SurgeLookSelect />);
    fireEvent.click(await screen.findByRole('button', { name: /Look:\s*Surge Classic by Surge Synth Team/ }));
    fireEvent.click(await screen.findByText('Dark Mode by Surge Synth Team'));
    expect(useSettingsStore.getState().surgeLook).toBe('dark-mode');
    expect(localStorage.getItem('devilbox-settings')).toContain('"surgeLook":"dark-mode"');
    expect(parameters()).toEqual({});
  });
});
