/**
 * Owner, 1 January 2027: the drawn Helm editor shows the modulations of its instrument and sets them as Helm does.
 * Before, a patch's modulations were heard and stored, but the editor neither marked them nor handed over one made in
 * it. With the shipped build of the editor and the real stores; the audio engine is a stand-in that records what
 * reaches the running synth. UI_BUILD_ROOT points the test at another copy of public/ (the proof on the build before).
 *
 * Places in the picture of 992 x 734: the source button of Mono LFO 1 (35, 632), the Amount knob of Feedback (586, 126).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';

const heard = vi.hoisted(() => ({ values: [] as Array<Record<string, number>>, rebuilt: 0 }));
vi.mock('@engine/ToneEngine', () => {
  const engine: object = new Proxy({}, {
    get: (_t, name) => name === 'updateComplexSynthParameters' ? (_id: number, values: Record<string, number>) => { heard.values.push(values); }
      : name === 'invalidateInstrument' ? () => { heard.rebuilt++; }
      : name === 'instancesOf' ? () => []
      : name === 'instruments' ? new Map()
      : name === 'then' ? undefined
      : () => undefined,
  });
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});

import { HelmHardwareUI } from '../HelmHardwareUI';
import { wholePatchParameters } from '@lib/presets/replacePreset';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTrackerStore } from '@stores/useTrackerStore';

type Editor = Record<string, (...args: number[]) => number> & {
  HEAPU8: Uint8Array;
  UTF8ToString: (at: number) => string;
  ccall: (name: string, returns: null, types: string[], args: unknown[]) => void;
};
const ROOT = process.env.UI_BUILD_ROOT ?? resolve('public');
const LFO_1 = [35, 632] as const, AMOUNT = [586, 126] as const;
const KEY = 'mod:mono_lfo_1>osc_feedback_amount';
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

let m: Editor;
const now = () => useInstrumentStore.getState().instruments.find((i) => i.id === 1)!;
const stored = () => (now().parameters ?? {}) as Record<string, number | undefined>;
/** What the editor holds, as "source>destination" to amount. */
const drawn = () => Object.fromEntries(m.UTF8ToString(m._helm_ui_get_modulations()).split('\n').filter(Boolean)
  .map((line) => [line.slice(0, line.lastIndexOf('=')), Number(line.slice(line.lastIndexOf('=') + 1))]));
const steps = () => useHistoryStore.getState().getUndoCount();

/** Opens the view of the app on an instrument with these parameters, with the real build of the editor. */
async function open(parameters: Record<string, number>) {
  useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Mine', type: 'synth', synthType: 'Helm', effects: [], volume: 0, pan: 0, parameters } as unknown as InstrumentConfig] });
  const source = readFileSync(resolve(ROOT, 'helm/HelmUI.js'), 'utf8');
  const create = new Function('process', `${source}\nreturn createHelmUIModule;`)() as (o: object) => Promise<Editor>;
  vi.stubGlobal('createHelmUIModule', async () => (m = await create({ wasmBinary: readFileSync(resolve(ROOT, 'helm/HelmUI.wasm')), print: () => {}, printErr: () => {} })));
  const page = render(createElement(HelmHardwareUI, { instrumentId: 1 }));
  await waitFor(() => expect(page.container.querySelector('canvas')!.style.display).toBe('block'), { timeout: 30000 });
  const canvas = page.container.querySelector('canvas')!;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 992, height: 734, right: 992, bottom: 734, x: 0, y: 0, toJSON: () => ({}) });
  return canvas;
}

/** One event of a mouse or a finger at a place of the picture; the editor gets its turn after it. */
async function pointer(type: 'down' | 'move' | 'up', [x, y]: readonly [number, number], buttons = type === 'up' ? 0 : 1) {
  const target = type === 'down' ? document.querySelector('canvas')! : document;
  await act(async () => {
    target.dispatchEvent(new MouseEvent(`pointer${type}`, { bubbles: true, cancelable: true, clientX: x + 0.5, clientY: y + 0.5, buttons }));
    await wait(30);
    m._helm_ui_tick();
  });
}
async function click(at: readonly [number, number], buttons = 1) {
  await pointer('move', at, 0);
  await pointer('down', at, buttons);
  await pointer('up', at);
  await act(() => wait(120));
}
/** Press, move up or down by `dy` pixels in eight moves, release. */
async function drag([x, y]: readonly [number, number], dy: number) {
  await pointer('move', [x, y], 0);
  await pointer('down', [x, y]);
  for (let i = 1; i <= 8; i++) await pointer('move', [x, y + dy * i / 8]);
  await pointer('up', [x, y + dy]);
}
const undo = () => act(async () => { useTrackerStore.getState().undoEdit(); });

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: () => {},
  } as unknown as null);
  useHistoryStore.getState().clearHistory();
  heard.values.length = 0;
  heard.rebuilt = 0;
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('modulations in the drawn Helm editor', () => {
  it('marks the ones the instrument holds, and none after Init or another patch', async () => {
    await open({ cutoff: 40, 'mod:fil_envelope>cutoff': 24, 'mod:mono_lfo_2>resonance': -3 });
    expect(drawn()).toEqual({ 'fil_envelope>cutoff': 24, 'mono_lfo_2>resonance': -3 });

    // Another patch takes the place of the whole sound (replacePreset.ts), as the preset list does it
    await act(async () => {
      useInstrumentStore.getState().updateInstrument(1, { parameters: wholePatchParameters(1, { cutoff: 60, 'mod:poly_lfo>osc_1_volume': 0.25 }) });
    });
    expect(drawn()).toEqual({ 'poly_lfo>osc_1_volume': 0.25 });

    // Init: nothing stored
    await act(async () => { useInstrumentStore.getState().updateInstrument(1, { parameters: wholePatchParameters(1, {}) }); });
    expect(drawn()).toEqual({});
  }, 60000);

  it('a source picked and a knob turned is a modulation of the instrument and of the running synth, one step of undo a gesture', async () => {
    await open({ cutoff: 40 });
    await click(LFO_1);
    expect([stored()[KEY], steps()]).toEqual([undefined, 0]);

    await drag(AMOUNT, -30);
    const first = stored()[KEY]!;
    expect(first).toBeGreaterThan(0.1);
    expect(drawn()).toEqual({ 'mono_lfo_1>osc_feedback_amount': first });
    expect(heard.values.at(-1), 'the running synth').toEqual({ [KEY]: first });
    expect(steps(), 'eight moves of one drag').toBe(1);

    await drag(AMOUNT, -20);
    const second = stored()[KEY]!;
    expect(second).toBeGreaterThan(first);
    expect(steps()).toBe(2);

    await undo();
    expect(stored()[KEY]).toBe(first);
    await waitFor(() => expect(drawn()).toEqual({ 'mono_lfo_1>osc_feedback_amount': first }));
    const rebuilt = heard.rebuilt;
    await undo();
    expect(stored()[KEY], 'as before the first gesture').toBeUndefined();
    expect(heard.rebuilt, 'the running synth forgets it too').toBeGreaterThan(rebuilt);
    await waitFor(() => expect(drawn()).toEqual({}));
    expect(stored().cutoff).toBe(40);
  }, 60000);

  it('a finger sets it as a mouse does: press, move and release arrive as pointer events of any kind', async () => {
    const canvas = await open({});
    expect(canvas.style.touchAction, 'the page does not scroll or zoom under the finger').toBe('none');
    const touch = (type: string, target: EventTarget, [x, y]: readonly [number, number], buttons: number) => act(async () => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, buttons });
      Object.defineProperty(event, 'pointerType', { value: 'touch' });
      target.dispatchEvent(event);
      await wait(30);
      m._helm_ui_tick();
    });
    // A finger has no move before its press
    await touch('pointerdown', canvas, LFO_1, 1);
    await touch('pointerup', document, LFO_1, 0);
    await act(() => wait(120));
    await touch('pointerdown', canvas, AMOUNT, 1);
    for (let i = 1; i <= 6; i++) await touch('pointermove', document, [AMOUNT[0], AMOUNT[1] - 5 * i], 1);
    await touch('pointerup', document, [AMOUNT[0], AMOUNT[1] - 30], 0);
    expect(stored()[KEY]).toBeGreaterThan(0.1);
    expect(steps()).toBe(1);
  }, 60000);

  it('is removed by a double click on its knob while its source is picked', async () => {
    await open({ [KEY]: 0.5 });
    await click(LFO_1);
    await pointer('move', AMOUNT, 0);
    for (let i = 0; i < 2; i++) { await pointer('down', AMOUNT); await pointer('up', AMOUNT); }
    expect(stored()[KEY]).toBe(0);
    expect(drawn()).toEqual({});
    expect(heard.values.at(-1)).toEqual({ [KEY]: 0 });
    await undo();
    expect(stored()[KEY]).toBe(0.5);
  }, 60000);
});
