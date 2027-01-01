/**
 * The drawn editors of Helm and OB-Xf show the shipped patch the preset list loaded: every value the instrument stores
 * for a control of the editor is taken, read back and drawn. The controls the editor does not have are named here.
 * Regression, 31 December 2026: the OB-Xf editor kept its knobs where they were, whatever values it was given.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { createElement, type ComponentType } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseLibraryPatch, patchLibraryFormat } from '@lib/presetImport';
import { HELM_PARAM_RANGES, HELM_UI_PARAM_NAMES } from '@/lib/presetImport/tables/helmParams';
import { helmModulationLines } from '@/lib/helmPresetLoader';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { OBXF_PARAMETER_ORDER } from '@engine/vstbridge/obxfParams';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

vi.mock('@engine/ToneEngine', () => {
  const engine: object = new Proxy({}, { get: (_t, p) => p === 'instruments' ? new Map() : p === 'then' ? undefined : p === 'instancesOf' ? () => [] : () => undefined });
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});
import { OBXfHardwareUI } from '../OBXfHardwareUI';
import { HelmHardwareUI } from '../HelmHardwareUI';

type Editor = Record<string, (...args: number[]) => number> & { HEAPU8: Uint8Array };

async function editor(dir: string, factory: string): Promise<Editor> {
  const file = resolve('public', dir);
  const create = new Function('process', `${readFileSync(`${file}.js`, 'utf8')}\nreturn ${factory};`)() as (o: object) => Promise<Editor>;
  return create({ wasmBinary: readFileSync(`${file}.wasm`), print: () => {}, printErr: () => {} });
}
const picture = (m: Editor, prefix: string) => {
  for (let i = 0; i < 3; i++) m[`_${prefix}_ui_tick`]();
  const at = m[`_${prefix}_ui_get_fb`]();
  return m.HEAPU8.slice(at, at + m[`_${prefix}_ui_get_width`]() * m[`_${prefix}_ui_get_height`]() * 4);
};
const changed = (a: Uint8Array, b: Uint8Array) => a.reduce((n, v, i) => n + (v !== b[i] ? 1 : 0), 0);
async function patch(synthType: SynthType, folder: string, path: string): Promise<Record<string, number>> {
  const format = patchLibraryFormat(synthType)!;
  const zip = await JSZip.loadAsync(readFileSync(resolve('public', folder, 'patches', `${path.split('/')[0]}.zip`)));
  const bytes = await zip.file(`patches/${path}${format.extensions[0]}`)!.async('uint8array');
  return (await parseLibraryPatch(format, bytes, path)).config!.parameters as Record<string, number>;
}

describe('a shipped patch in the drawn editor', () => {
  it('of Helm', async () => {
    const stored = await patch('Helm', 'helm', 'Arp/MT On the Run');
    const m = await editor('helm/HelmUI', 'createHelmUIModule');
    m._helm_ui_init();
    const before = picture(m, 'helm');
    HELM_UI_PARAM_NAMES.forEach((name, i) => {
      const [min, max] = HELM_PARAM_RANGES[name];
      m._helm_ui_set_param(i, (stored[name] - min) / (max - min));
      expect(m._helm_ui_get_param(i), name).toBeCloseTo((stored[name] - min) / (max - min), 4);
    });
    expect(changed(before, picture(m, 'helm'))).toBeGreaterThan(2000);
    const notShown = Object.keys(stored).filter((name) => !(HELM_UI_PARAM_NAMES as readonly string[]).includes(name));
    expect(notShown.filter((name) => !name.startsWith('mod:'))).toEqual([]);
    // Its modulations are marked too (gestures: helmModulationsInTheDrawnEditor.test.tsx)
    expect(notShown.length).toBeGreaterThan(0);
    const marked = picture(m, 'helm');
    (m as unknown as { ccall(name: string, returns: null, types: string[], args: unknown[]): void })
      .ccall('helm_ui_set_modulations', null, ['string'], [helmModulationLines(stored)]);
    const held = (m as unknown as { UTF8ToString(at: number): string }).UTF8ToString(m._helm_ui_get_modulations()).split('\n').filter(Boolean);
    expect(held.map((line) => `mod:${line.slice(0, line.lastIndexOf('='))}`).sort()).toEqual(notShown.sort());
    expect(changed(marked, picture(m, 'helm'))).toBeGreaterThan(50);
  }, 60000);

  it('of OB-Xf', async () => {
    const stored = await patch('OBXf', 'obxf', 'Winds/Flute');
    const m = await editor('obxf/OBXfUI', 'createOBXfUIModule');
    m._obxf_ui_init();
    const ids = (window as unknown as { _obxfParamIds: string[] })._obxfParamIds;
    const before = picture(m, 'obxf');
    const reported: number[] = [];
    Object.assign(window, { _obxfUIParamCallback: (index: number) => reported.push(index) });
    ids.forEach((id, i) => {
      if (stored[id] === undefined) return;
      m._obxf_ui_set_param(i, stored[id]);
      expect(m._obxf_ui_get_param(i), id).toBeCloseTo(stored[id], 1); // a switch or a list snaps to its step
    });
    expect(changed(before, picture(m, 'obxf'))).toBeGreaterThan(2000);
    expect(reported, 'a value the page handed in comes back as an edit').toEqual([]);
    // The editor is the build of commit 50384ede5, which has no control for these two
    expect(Object.keys(stored).filter((name) => !ids.includes(name))).toEqual(['VoiceReassign', 'Osc2Keytrack']);
  }, 60000);
});

/** Opens the view of the app on instrument 1 with the real build; `shown` reads a control of the build on screen. */
async function view(View: ComponentType<{ instrumentId: number }>, dir: string, factory: string, prefix: string) {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: () => {},
  } as unknown as null);
  const builds: Editor[] = [];
  vi.stubGlobal(factory, async () => { builds.push(await editor(dir, factory)); return builds[builds.length - 1]; });
  const page = render(createElement(View, { instrumentId: 1 }));
  const opened = (n: number) => waitFor(() => { expect(builds.length).toBe(n); expect(page.container.querySelector('canvas')!.style.display).toBe('block'); }, { timeout: 30000 });
  await opened(1);
  return {
    shown: (index: number) => builds[builds.length - 1][`_${prefix}_ui_get_param`](index),
    other: async () => { page.rerender(createElement(View, { instrumentId: 2 })); await opened(2); },
  };
}
const instruments = (synthType: SynthType, ...parameters: Record<string, number>[]) => useInstrumentStore.setState({
  instruments: parameters.map((values, i) => ({ id: i + 1, name: 'x', type: 'synth', synthType, effects: [], volume: 0, pan: 0, parameters: values }) as unknown as InstrumentConfig),
});
const setParameters = (parameters: Record<string, number>) => act(async () => {
  useInstrumentStore.setState((s) => ({ instruments: s.instruments.map((i) => i.id === 1 ? { ...i, parameters } : i) }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('the view of the app', () => {
  it('of OB-Xf shows where the engine starts once the patch is gone (Init, undo), and the other instrument when that is opened', async () => {
    const flute = await patch('OBXf', 'obxf', 'Winds/Flute');
    const cutoff = OBXF_PARAMETER_ORDER.indexOf('FilterCutoff');
    instruments('OBXf', flute, { FilterCutoff: 0.125 });
    const { shown, other } = await view(OBXfHardwareUI as ComponentType<{ instrumentId: number }>, 'obxf/OBXfUI', 'createOBXfUIModule', 'obxf');
    const ids = (window as unknown as { _obxfParamIds: string[] })._obxfParamIds.slice();
    const drawn = ids.indexOf('FilterCutoff');
    await waitFor(() => expect(shown(drawn)).toBeCloseTo(flute.FilterCutoff, 5));

    const { default: create } = await import(/* @vite-ignore */ `file://${resolve('public/obxf/OBXf.js')}`) as { default: (o: object) => Promise<{ OBXfSynth: new () => { initialize(rate: number): void; getParameter(id: number): number } }> };
    const engine = new (await create({ wasmBinary: readFileSync(resolve('public/obxf/OBXf.wasm')) })).OBXfSynth();
    engine.initialize(48000);
    await setParameters({});
    ids.forEach((id, i) => expect(shown(i), id).toBeCloseTo(engine.getParameter(OBXF_PARAMETER_ORDER.indexOf(id as never)), 1));
    expect(shown(drawn)).toBeCloseTo(engine.getParameter(cutoff), 5);

    await other();
    await waitFor(() => expect(shown(drawn)).toBeCloseTo(0.125, 5));
  }, 60000);

  it('of Helm does so too', async () => {
    const [min, max, start] = HELM_PARAM_RANGES.cutoff;
    const drawn = HELM_UI_PARAM_NAMES.indexOf('cutoff');
    instruments('Helm', { cutoff: 40 }, { cutoff: 50 });
    const { shown, other } = await view(HelmHardwareUI as ComponentType<{ instrumentId: number }>, 'helm/HelmUI', 'createHelmUIModule', 'helm');
    await waitFor(() => expect(shown(drawn)).toBeCloseTo((40 - min) / (max - min), 5));
    await setParameters({});
    expect(shown(drawn)).toBeCloseTo((start - min) / (max - min), 5);
    await other();
    await waitFor(() => expect(shown(drawn)).toBeCloseTo((50 - min) / (max - min), 5));
  }, 60000);
});
