/**
 * Reported 1 January 2027: the arrows beside the patch name in the drawn Helm editor changed the picture and nothing
 * else: the instrument kept its sound, the running synth played the old patch, and undo knew nothing of it.
 * A patch picked in Helm's own browser is now the sound of the instrument, as a pick in the preset list is.
 * With the shipped build of the editor (its patch files are inside it) and the real stores; the audio engine is a
 * stand-in that records what reaches the running synth. UI_BUILD_ROOT points the test at another copy of public/.
 *
 * Places in the picture of 992 x 734: the arrows beside the patch name, "<" at (96, 30) and ">" at (316, 30); a right
 * click on the name (200, 30) opens its menu, with "Load Init Patch" at (249, 36).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { createElement } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';

const heard = vi.hoisted(() => ({ set: new Map<number, number>(), rebuilt: 0 }));
vi.mock('@engine/ToneEngine', () => {
  const synth = { setParameter: (id: number, value: number) => { heard.set.set(id, value); } };
  const engine: object = new Proxy({}, {
    get: (_t, name) => name === 'instancesOf' ? () => [synth]
      : name === 'invalidateInstrument' ? () => { heard.rebuilt++; }
      : name === 'ensureInstrumentReady' ? async () => undefined
      : name === 'instruments' ? new Map()
      : name === 'then' ? undefined
      : () => undefined,
  });
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});
const errors: string[] = [];
vi.mock('@stores/useNotificationStore', () => ({ notify: { error: (m: string) => { errors.push(m); }, success: () => {}, warning: () => {}, info: () => {} } }));

import { HelmHardwareUI } from '../HelmHardwareUI';
import { HELM_PARAM_ID } from '@lib/helmPresetLoader';
import { parseLibraryPatch, patchLibraryFormat } from '@lib/presetImport';
import { HELM_PARAM_RANGES, HELM_UI_PARAM_NAMES } from '@/lib/presetImport/tables/helmParams';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTrackerStore } from '@stores/useTrackerStore';

type Editor = Record<string, (...args: number[]) => number> & { HEAPU8: Uint8Array; UTF8ToString: (at: number) => string };
const ROOT = process.env.UI_BUILD_ROOT ?? resolve('public');
const NEXT = [316, 30] as const, PREVIOUS = [96, 30] as const;
const OWN = { cutoff: 40, 'mod:pitch_wheel>arp_gate': 0.5 };
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

let m: Editor;
const now = () => useInstrumentStore.getState().instruments.find((i) => i.id === 1)!;
const stored = () => JSON.parse(JSON.stringify(now().parameters ?? {})) as Record<string, number>;
const drawnModulations = () => m.UTF8ToString(m._helm_ui_get_modulations()).split('\n').filter(Boolean).map((line) => `mod:${line.slice(0, line.lastIndexOf('='))}`).sort();
const steps = () => useHistoryStore.getState().getUndoCount();

/** The shipped patch of this name, as the preset list reads it. */
async function shipped(name: string): Promise<Record<string, number>> {
  const format = patchLibraryFormat('Helm')!;
  const index = JSON.parse(readFileSync(resolve('public/helm/patches/index.json'), 'utf8')) as { archives: { file: string; patches: string[] }[] };
  const archive = index.archives.find((a) => a.patches.some((path) => path.endsWith(`/${name}`)));
  if (!archive) throw new Error(`no shipped patch ${name}`);
  const zip = await JSZip.loadAsync(readFileSync(resolve('public/helm/patches', archive.file)));
  const bytes = await zip.file(`patches/${archive.patches.find((path) => path.endsWith(`/${name}`))}.helm`)!.async('uint8array');
  return (await parseLibraryPatch(format, bytes, name)).config!.parameters as Record<string, number>;
}

async function open() {
  useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Mine', type: 'synth', synthType: 'Helm', effects: [], volume: 0, pan: 0, parameters: OWN } as unknown as InstrumentConfig] });
  const source = readFileSync(resolve(ROOT, 'helm/HelmUI.js'), 'utf8');
  const create = new Function('process', `${source}\nreturn createHelmUIModule;`)() as (o: object) => Promise<Editor>;
  vi.stubGlobal('createHelmUIModule', async () => (m = await create({ wasmBinary: readFileSync(resolve(ROOT, 'helm/HelmUI.wasm')), print: () => {}, printErr: () => {} })));
  const page = render(createElement(HelmHardwareUI, { instrumentId: 1 }));
  await waitFor(() => expect(page.container.querySelector('canvas')!.style.display).toBe('block'), { timeout: 30000 });
  page.container.querySelector('canvas')!.getBoundingClientRect = () => ({ left: 0, top: 0, width: 992, height: 734, right: 992, bottom: 734, x: 0, y: 0, toJSON: () => ({}) });
}
async function click([x, y]: readonly [number, number], button = 1) {
  const canvas = document.querySelector('canvas')!;
  for (const [type, target, buttons] of [['pointermove', document, 0], ['pointerdown', canvas, button], ['pointerup', document, 0]] as const) {
    await act(async () => {
      target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x + 0.5, clientY: y + 0.5, buttons }));
      await wait(30);
      m._helm_ui_tick();
    });
  }
  // A menu opens and is picked from in the turns of the editor that follow
  for (let i = 0; i < 6; i++) await act(async () => { await wait(30); m._helm_ui_tick(); });
}
const undo = () => act(async () => { useTrackerStore.getState().undoEdit(); });

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: () => {},
  } as unknown as null);
  useHistoryStore.getState().clearHistory();
  heard.set.clear();
  heard.rebuilt = 0;
  errors.length = 0;
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("a patch picked with the arrows of Helm's own browser", () => {
  it('is the sound of the instrument and of the running synth, under its name, in place of the sound before', async () => {
    await open();
    await click(NEXT);
    await waitFor(() => expect(now().name).not.toBe('Mine'));
    expect(errors).toEqual([]);
    const name = now().name;
    const patch = stored();

    // The whole patch, as the preset list stores the shipped one of that name; nothing of the sound before
    expect(patch).toEqual(await shipped(name));
    expect('mod:pitch_wheel>arp_gate' in patch).toBe(false);
    for (const key of HELM_UI_PARAM_NAMES) expect(heard.set.get(HELM_PARAM_ID[key]), `the running synth, ${key}`).toBe(patch[key]);
    expect(heard.rebuilt, 'the running synth forgets the modulations before').toBeGreaterThan(0);

    // The editor shows what the instrument holds
    const [min, max] = HELM_PARAM_RANGES.cutoff;
    await waitFor(() => expect(m._helm_ui_get_param(HELM_UI_PARAM_NAMES.indexOf('cutoff'))).toBeCloseTo((patch.cutoff - min) / (max - min), 4));
    expect(drawnModulations()).toEqual(Object.keys(patch).filter((key) => key.startsWith('mod:')).sort());
    expect(steps()).toBe(1);
  }, 60000);

  it('is one step of undo a pick: back to the patch before, then to the own sound', async () => {
    await open();
    await click(NEXT);
    await waitFor(() => expect(now().name).not.toBe('Mine'));
    const first = [now().name, stored()];
    await click(NEXT);
    await waitFor(() => expect(now().name).not.toBe(first[0]));
    const second = [now().name, stored()];
    expect(second[1]).not.toEqual(first[1]);
    expect(steps()).toBe(2);

    await click(PREVIOUS);
    await waitFor(() => expect(now().name).toBe(first[0]));
    expect(stored()).toEqual(first[1]);
    expect(steps()).toBe(3);

    await undo();
    expect([now().name, stored()]).toEqual(second);
    await undo();
    expect([now().name, stored()]).toEqual(first);
    await undo();
    expect([now().name, stored()]).toEqual(['Mine', OWN]);
    await waitFor(() => expect(drawnModulations()).toEqual(['mod:pitch_wheel>arp_gate']));
  }, 60000);
});

describe('"Load Init Patch" in the menu of the patch name', () => {
  it('leaves nothing of the patch before, as the Init of the preset list does, and is a step of undo', async () => {
    await open();
    await click(NEXT);
    await waitFor(() => expect(now().name).not.toBe('Mine'));
    const patch = [now().name, stored()];
    const rebuilt = heard.rebuilt;

    await click([200, 30], 2);
    await click([249, 36]);
    await waitFor(() => expect(now().name).toBe('Helm Init'));
    expect(stored()).toEqual({});
    expect(heard.rebuilt, 'the running synth forgets the patch').toBeGreaterThan(rebuilt);
    expect(drawnModulations()).toEqual([]);
    expect(steps()).toBe(2);
    await undo();
    expect([now().name, stored()]).toEqual(patch);
  }, 60000);
});
