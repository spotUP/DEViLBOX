/**
 * Owner, 1 January 2027: the box of the patch name in the drawn Helm editor shows the name of the instrument's sound
 * after load and after every pick. It showed "Volume 0.500" or the like instead: the page writes the values of the
 * instrument into the editor, and Helm took each of them for a turn of a control, showed its readout there and
 * marked the patch as changed. The user's own turn still shows its readout, as in Helm.
 * Also here: a pick in the list behind BROWSE, and the names of the sources in Helm's menus.
 * With the shipped build of the editor and the real stores. UI_BUILD_ROOT points the test at another copy of public/.
 *
 * Places in the picture of 992 x 734: ">" beside the name (316, 30), BROWSE (290, 58), in its list the fourth patch,
 * "CM Electro Bass" (503, 185); the name's menu (200, 30) with "Load Init Patch" (249, 36); the Amount knob of
 * Feedback (586, 126).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { createElement } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';

vi.mock('@engine/ToneEngine', () => {
  const engine: object = new Proxy({}, {
    get: (_t, name) => name === 'instancesOf' ? () => []
      : name === 'ensureInstrumentReady' ? async () => undefined
      : name === 'instruments' ? new Map()
      : name === 'then' ? undefined
      : () => undefined,
  });
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});
vi.mock('@stores/useNotificationStore', () => ({ notify: { error: (m: string) => { throw new Error(m); }, success: () => {}, warning: () => {}, info: () => {} } }));

import { HelmHardwareUI } from '../HelmHardwareUI';
import { HELM_SOURCE_NAMES } from '@lib/helmPresetLoader';
import { parseLibraryPatch, patchLibraryFormat } from '@lib/presetImport';
import { wholePatchParameters } from '@lib/presets/replacePreset';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTrackerStore } from '@stores/useTrackerStore';

type Editor = Record<string, (...args: number[]) => number> & {
  HEAPU8: Uint8Array;
  UTF8ToString: (at: number) => string;
  ccall: (name: string, returns: string | null, types: string[], args: unknown[]) => unknown;
};
const ROOT = process.env.UI_BUILD_ROOT ?? resolve('public');
/** The folder Helm's browser has these patches in: its bank, not the folder of the app's list. */
const HELMS_FOLDER = 'Factory Presets';
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

let m: Editor;
const now = () => useInstrumentStore.getState().instruments.find((i) => i.id === 1)!;
const stored = () => JSON.parse(JSON.stringify(now().parameters ?? {})) as Record<string, number>;
/** What the box shows: "readout", or Helm's folder, "/" and the name ("*" before it would mark a patch changed from outside). */
const box = () => m.UTF8ToString(m._helm_ui_get_name_box());
const turns = (n: number) => act(async () => { for (let i = 0; i < n; i++) { await wait(30); m._helm_ui_tick(); } });

const index = JSON.parse(readFileSync(resolve('public/helm/patches/index.json'), 'utf8')) as { archives: { file: string; patches: string[] }[] };
/** The shipped patch of this name, as the preset list reads it. */
async function shipped(name: string) {
  const archive = index.archives.find((a) => a.patches.some((path) => path.endsWith(`/${name}`)))!;
  const path = archive.patches.find((p) => p.endsWith(`/${name}`))!;
  const zip = await JSZip.loadAsync(readFileSync(resolve('public/helm/patches', archive.file)));
  const parsed = await parseLibraryPatch(patchLibraryFormat('Helm')!, await zip.file(`patches/${path}.helm`)!.async('uint8array'), name);
  return { parameters: parsed.config!.parameters as Record<string, number> };
}

async function open(parameters: Record<string, number> = { cutoff: 40, volume: 0.5 }) {
  useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Mine', type: 'synth', synthType: 'Helm', effects: [], volume: 0, pan: 0, parameters } as unknown as InstrumentConfig] });
  const source = readFileSync(resolve(ROOT, 'helm/HelmUI.js'), 'utf8');
  const create = new Function('process', `${source}\nreturn createHelmUIModule;`)() as (o: object) => Promise<Editor>;
  vi.stubGlobal('createHelmUIModule', async () => (m = await create({ wasmBinary: readFileSync(resolve(ROOT, 'helm/HelmUI.wasm')), print: () => {}, printErr: () => {} })));
  const page = render(createElement(HelmHardwareUI, { instrumentId: 1 }));
  await waitFor(() => expect(page.container.querySelector('canvas')!.style.display).toBe('block'), { timeout: 30000 });
  page.container.querySelector('canvas')!.getBoundingClientRect = () => ({ left: 0, top: 0, width: 992, height: 734, right: 992, bottom: 734, x: 0, y: 0, toJSON: () => ({}) });
  await turns(3);
}
const pointer = (type: string, [x, y]: readonly [number, number], buttons: number) => act(async () => {
  const target = type === 'pointerdown' ? document.querySelector('canvas')! : document;
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x + 0.5, clientY: y + 0.5, buttons }));
  await wait(30);
  m._helm_ui_tick();
});
async function click(at: readonly [number, number], button = 1) {
  await pointer('pointermove', at, 0);
  await pointer('pointerdown', at, button);
  await pointer('pointerup', at, 0);
  await turns(6);
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: () => {},
  } as unknown as null);
  useHistoryStore.getState().clearHistory();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('the box of the patch name in the drawn Helm editor', () => {
  it('shows the name of the instrument after load, not a readout of what the page wrote', async () => {
    await open();
    expect(box()).toBe('/Mine');
  }, 60000);

  it('shows the patch picked with an arrow, in its folder, also once the page has written it back', async () => {
    await open();
    await click([316, 30]);
    await waitFor(() => expect(now().name).not.toBe('Mine'));
    await turns(6);
    expect(box()).toBe(`${HELMS_FOLDER}/${now().name}`);
  }, 60000);

  it('shows the patch picked in the list behind BROWSE, which is the sound of the instrument as one step of undo', async () => {
    await open();
    await click([290, 58]);
    await click([503, 185]);
    await waitFor(() => expect(now().name).toBe('CM Electro Bass'));
    await turns(6);
    const patch = await shipped('CM Electro Bass');
    expect(stored()).toEqual(patch.parameters);
    expect(box()).toBe(`${HELMS_FOLDER}/CM Electro Bass`);
    expect(useHistoryStore.getState().getUndoCount()).toBe(1);

    await act(async () => { useTrackerStore.getState().undoEdit(); });
    await turns(3);
    expect([now().name, stored()]).toEqual(['Mine', { cutoff: 40, volume: 0.5 }]);
    expect(box()).toBe('/Mine');
  }, 60000);

  it('shows "Helm Init" after Load Init Patch, and the name of a sound picked in the preset list of the app', async () => {
    await open();
    await click([200, 30], 2);
    await click([249, 36]);
    await waitFor(() => expect(now().name).toBe('Helm Init'));
    await turns(6);
    expect(box()).toBe('/Helm Init');

    const { parameters } = await shipped('MT On the Run');
    await act(async () => { useInstrumentStore.getState().updateInstrument(1, { name: 'MT On the Run', parameters: wholePatchParameters(1, parameters) }); });
    await turns(6);
    expect(box()).toBe('/MT On the Run');
  }, 60000);

  it("shows the readout of the user's own turn, as Helm does, and the name again two seconds later", async () => {
    await open();
    await pointer('pointermove', [586, 126], 0);
    await pointer('pointerdown', [586, 126], 1);
    for (let i = 1; i <= 5; i++) await pointer('pointermove', [586, 126 - 6 * i], 1);
    expect(box()).toBe('readout');
    await pointer('pointerup', [586, 96], 0);
    expect(stored().osc_feedback_amount).toBeGreaterThan(0);
    // The values written back by the page leave the readout of the turn; Helm takes it away after two seconds
    await turns(3);
    expect(box()).toBe('readout');
    await act(() => wait(2100));
    await turns(3);
    expect(box()).toBe('/Mine');
  }, 60000);
});

describe("the sources in Helm's menus", () => {
  it('have the names the list of the knob view gives them ("Disconnect from Mono LFO 1")', async () => {
    await open();
    expect(Object.keys(HELM_SOURCE_NAMES)).toHaveLength(13);
    for (const [source, name] of Object.entries(HELM_SOURCE_NAMES)) expect(m.ccall('helm_ui_source_name', 'string', ['string'], [source]), source).toBe(name);
  }, 60000);
});
