/**
 * What the panel tests of the lemus effects share: a real LemusEffect on an offline context, the effect slot of the app around
 * its editor, the shipped build of the unit's own panel (public/lemus-ui/<id>), and what reached the worklet. The caller
 * mocks '@engine/ToneEngine' so that getEffectNodes answers `live.nodes`.
 */
import React, { useState } from 'react';
import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EffectConfig } from '@typedefs/instrument';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import { LEMUS_EFFECTS, type LemusEffectType } from '@engine/lemus/lemusEffects';
import type { LemusEffect } from '@engine/lemus/LemusEffect';
import type { VisualEffectEditorProps } from '../../editors/shared';

type Message = { type: string; index?: number; value?: number; values?: number[] };
type View = Record<string, (...args: number[]) => number> & {
  HEAPU8: Uint8Array;
  ccall: (name: string, returns: string, types: string[], args: unknown[]) => number;
};
const page = window as unknown as Record<string, unknown>;
type Inside = { node: { port: { postMessage: (m: Message) => void; onmessage: (e: { data: unknown }) => void } } | null; ready: boolean };

export function lemusPanelRig(type: LemusEffectType, route: string, live: { nodes: unknown[] }, load: () => Promise<React.FC<VisualEffectEditorProps>>) {
  const { id, params, machine } = LEMUS_EFFECTS[type];
  const factory = `create${type}UI`;
  /** The panel the editor opened, and what the page last set its lamps to */
  let view: View | undefined;
  let lit: { lamps?: number; levels: number[] } = { levels: [] };
  const loadView = async (): Promise<View> => {
    Object.assign(process, { type: 'renderer' }); // see pluginViewsRestWhenIdle.test.ts
    const create = new Function('process', `${readFileSync(`public/lemus-ui/${id}.js`, 'utf8')}\nreturn ${factory};`)() as (o: object) => Promise<View>;
    return create({ wasmBinary: readFileSync(`public/lemus-ui/${id}.wasm`), print: () => {}, printErr: () => {} });
  };
  const at = (key: string) => machine.findIndex((p) => p.key === key);
  const spot = (m: View, part: string): [number, number] => {
    const [x, y] = new Float32Array(m.HEAPU8.buffer, m.ccall('lemus_ui_place', 'number', ['string'], [part]), 2);
    expect(x, `${part} is on the panel`).toBeGreaterThanOrEqual(0);
    return [x, y];
  };
  let setStored: (key: string, value: number) => void = () => undefined;
  let Editor: React.FC<VisualEffectEditorProps>;
  let applyDiff: typeof import('@engine/tone/EffectParameterEngine').applyEffectParametersDiff;
  let createEffect: typeof import('@engine/factories/EffectFactory').createEffect;
  let routeTo: typeof import('@/midi/performance/parameterRouter').routeParameterToEngine;
  let store: typeof import('@stores/useInstrumentStore').useInstrumentStore;
  let effect: LemusEffect;
  let sent: Message[] = [];
  let stored: Record<string, number | string> = {};
  const inside = () => effect as unknown as Inside;
  const config = (parameters: Record<string, number | string>): EffectConfig => ({ id: 'fx', category: 'wasm', type, enabled: true, wet: 100, parameters });

  beforeAll(async () => {
    installRealWebAudio();
    resolveWorkletsFromPublic();
    servePublicToFetch();
    const Tone = await import('tone');
    Tone.setContext(new Tone.Context(new OfflineAudioContext(2, 48000, 48000) as unknown as AudioContext));
    await import('@engine/registry/effects');
    ({ createEffect } = await import('@engine/factories/EffectFactory'));
    ({ applyEffectParametersDiff: applyDiff } = await import('@engine/tone/EffectParameterEngine'));
    ({ routeParameterToEngine: routeTo } = await import('@/midi/performance/parameterRouter'));
    ({ useInstrumentStore: store } = await import('@stores/useInstrumentStore'));
    Editor = await load();
  }, 120000);
  beforeEach(async () => {
    effect = await createEffect(config({})) as unknown as LemusEffect;
    await vi.waitFor(() => expect(inside().ready).toBe(true), { timeout: 30000 });
    sent = [];
    stored = {};
    vi.spyOn(inside().node!.port, 'postMessage').mockImplementation((m) => { sent.push(m); });
    live.nodes = [effect];
    view = undefined;
    lit = { levels: [] };
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    // Only the panel's canvas: the scope above it draws with the test setup's own
    const getContext = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, kind: string) => unknown;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, kind: string) {
      if (!this.getAttribute('aria-label')?.endsWith('front panel')) return getContext.call(this, kind) as null;
      return { createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: () => {} } as unknown as null;
    });
    page[factory] = async () => {
      const m = await loadView();
      const { _lemus_ui_set_lamps: lamps, _lemus_ui_set_level: level } = m;
      m._lemus_ui_set_lamps = (bits) => { lit.lamps = bits; return lamps(bits); };
      m._lemus_ui_set_level = (index, value) => { lit.levels[index] = value; return level(index, value); };
      return (view = m);
    };
  }, 60000);
  afterEach(() => { cleanup(); effect.dispose(); live.nodes = []; vi.restoreAllMocks(); vi.unstubAllGlobals(); delete page[factory]; delete page._lemusUIParamCallback; });

  /** The effect slot of the app: an edit is stored, and what changed goes to the running machine */
  const Slot: React.FC<{ parameters?: Record<string, number> }> = ({ parameters = {} }) => {
    const [values, setValues] = useState<Record<string, number | string>>(parameters);
    setStored = (key, value) => setValues((v) => ({ ...v, [key]: value }));
    return (
      <Editor
        effect={config(values)}
        onUpdateParameter={(key, value) => {
          stored = { ...stored, [key]: value };
          setValues((v) => ({ ...v, [key]: value }));
          applyDiff(effect, type, { [key]: value });
        }}
        onUpdateWet={() => undefined}
      />
    );
  };

  /** The editor with its panel open and drawn. Places are those of the adapter (juce-wasm/lemus-ui/machines/<id>). */
  const panel = async (parameters?: Record<string, number>) => {
    const shownAs = render(<Slot parameters={parameters} />);
    const canvas = shownAs.container.querySelector('canvas[aria-label$="front panel"]') as HTMLCanvasElement;
    await waitFor(() => expect(canvas.style.display).toBe('block'), { timeout: 30000 });
    const m = view as View;
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: canvas.width, height: canvas.height }) as DOMRect;
    const scale = canvas.width / m._lemus_ui_get_view_width();
    const send = (target: EventTarget, kind: string, part: string, by: number, buttons: number) => {
      const [x, y] = spot(m, part);
      // Right and up: more on a knob and on the slider of the bar
      act(() => { target.dispatchEvent(new MouseEvent(kind, { clientX: (x + by) * scale, clientY: (y - by) * scale, buttons, bubbles: true })); });
    };
    const press = (part: string, by = 0) => { send(canvas, 'pointerdown', part, 0, 1); if (by) { send(document, 'pointermove', part, by / 2, 1); send(document, 'pointermove', part, by, 1); } };
    const release = (part: string, by = 0) => send(document, 'pointerup', part, by, 0);
    return { ...shownAs, canvas, press, release, click: (part: string) => { press(part); release(part); }, shown: (key: string) => m._lemus_ui_get_param(at(key)) };
  };

  return {
    Slot,
    panel,
    loadView,
    lit: () => lit,
    /** A value arrives in the store from elsewhere: MIDI, a lane, undo */
    store: (key: string, value: number) => act(() => setStored(key, value)),
    sent: () => sent,
    effect: () => effect,
    stored: () => stored,
    find: (key: string) => params.find((p) => p.key === key)!,
    /** The machine reports, as the worklet posts it */
    report: (data: unknown) => act(() => inside().node!.port.onmessage({ data })),
    /** `value` is stored, held by the effect and sent to the worklet */
    reached(key: string, value: number) {
      expect(stored[key], key).toBe(value);
      expect(effect.getParam(key), key).toBe(value);
      expect(sent.at(-1)).toEqual({ type: 'setParam', index: machine.findIndex((p) => p.key === key), value });
    },
    /**
     * The unit's own switch `key` is always on: an effect stored with it at 0 starts the machine with 1, and no later
     * message, stored change, MIDI route or click on the unit's own panel turns it off. The knobs do not show it. (A song with the BBE 362 stored at power 0
     * made the whole tracker silent, 29 December 2026.)
     */
    async heldOn(key: string) {
      const index = machine.findIndex((p) => p.key === key);
      expect(index, 'still a parameter of the wasm').toBeGreaterThanOrEqual(0);
      expect(params.some((p) => p.key === key), 'in no list the user sees').toBe(false);
      const posted: Message[] = [];
      const Real = globalThis.AudioWorkletNode;
      globalThis.AudioWorkletNode = class extends Real {
        constructor(...args: ConstructorParameters<typeof AudioWorkletNode>) {
          super(...args);
          const post = this.port.postMessage.bind(this.port);
          this.port.postMessage = (m: Message, ...rest: unknown[]) => { posted.push(m); (post as (...a: unknown[]) => void)(m, ...rest); };
        }
      };
      const made = await createEffect(config({ [key]: 0 })) as unknown as LemusEffect;
      try {
        await vi.waitFor(() => expect((made as unknown as Inside).ready).toBe(true), { timeout: 30000 });
        expect(posted.find((m) => m.type === 'setParams')!.values![index]).toBe(1);
        posted.length = 0;
        made.setParam(key, 0);
        applyDiff(made, type, { [key]: 0 });
        expect(posted).toEqual([]);
        expect(made.getParam(key)).toBe(1);
      } finally {
        made.dispose();
        globalThis.AudioWorkletNode = Real;
      }
      const updateEffect = vi.fn();
      store.setState({ instruments: [{ id: 1, name: 'Test', synthType: 'Synth', effects: [config({})] } as never], currentInstrumentId: 1, updateEffect });
      routeTo(`${route}.${key}`, 0, 1);
      expect(updateEffect).not.toHaveBeenCalled();
      // The unit's own panel has the switch: it shows on, and a click on it changes nothing
      const { container, getByText, shown, click } = await panel({ [key]: 0 });
      expect(shown(key)).toBe(1);
      click(key);
      expect(shown(key)).toBe(1);
      expect(stored).toEqual({});
      expect(sent).toEqual([]);
      fireEvent.click(getByText('Show Knobs'));
      expect(container.querySelector(`[aria-label="${machine[index].label}"]`)).toBeNull();
    },
    /** A MIDI controller at full sets the effect of the instrument */
    routes(key: string, max: number) {
      const updateEffect = vi.fn();
      store.setState({ instruments: [{ id: 1, name: 'Test', synthType: 'Synth', effects: [config({})] } as never], currentInstrumentId: 1, updateEffect });
      routeTo(`${route}.${key}`, 1, 1);
      expect(updateEffect).toHaveBeenCalledWith(1, 'fx', { parameters: { [key]: max } });
    },
  };
}

type Rig = ReturnType<typeof lemusPanelRig>;

/** What holds for the own panel of every lemus effect. `maxWidth`: of a tall panel, in CSS pixels. */
export function panelTests(rig: Rig, type: LemusEffectType, name: string, knobs: readonly string[], maxWidth?: number) {
  const { machine } = LEMUS_EFFECTS[type];
  describe(`the ${name} panel`, () => {
    it('the build takes every row of the table as it is, reports none back and has a place for each', async () => {
      const m = await rig.loadView();
      const moved: number[] = [];
      page._lemusUIParamCallback = (index: number) => moved.push(index);
      m._lemus_ui_init();
      expect(m._lemus_ui_get_param_count()).toBe(machine.length);
      machine.forEach((p, i) => {
        for (const value of p.fixed ? [p.def] : [p.min, p.max, p.def]) {
          m._lemus_ui_set_param(i, value);
          expect(m._lemus_ui_get_param(i), `${p.key} ${value}`).toBeCloseTo(value, 3);
        }
      });
      expect(moved).toEqual([]);
      expect(m._lemus_ui_unmapped_controls()).toBe(0);
    }, 60000);

    it.each(knobs)('%s dragged on the panel reaches the machine, and a stored value does not pull it back while it is held', async (key) => {
      const p = await rig.panel();
      const { def, min, max } = rig.find(key);
      const by = def > (min + max) / 2 ? -40 : 40; // away from the end it rests at
      p.press(key, by);
      const held = p.shown(key);
      expect(Math.abs(held - def), 'the drag moved it').toBeGreaterThan(0.01);
      expect(rig.stored()[key]).toBeCloseTo(held, 4);
      expect(rig.effect().getParam(key)).toBeCloseTo(held, 4);
      const last = rig.sent().at(-1)!;
      expect([last.type, last.index]).toEqual(['setParam', machine.findIndex((m) => m.key === key)]);
      expect(last.value).toBeCloseTo(held, 4);
      rig.store(key, def);
      expect(p.shown(key)).toBeCloseTo(held, 4);
      p.release(key, by);
      expect(p.shown(key), 'let go, it shows what is stored').toBeCloseTo(def, 4);
      rig.store(key, max);
      expect(p.shown(key)).toBeCloseTo(max, 4);
    }, 60000);

    it('shows what is stored, when it opens and later, and writes none of it back', async () => {
      const p = await rig.panel(Object.fromEntries(knobs.map((key) => [key, rig.find(key).max])));
      for (const key of knobs) expect(p.shown(key), key).toBeCloseTo(rig.find(key).max, 3);
      for (const key of knobs) rig.store(key, rig.find(key).min);
      for (const key of knobs) expect(p.shown(key), key).toBeCloseTo(rig.find(key).min, 3);
      expect(rig.stored()).toEqual({});
    }, 60000);

    it('fits the width it is given and keeps its shape', async () => {
      const { canvas } = await rig.panel();
      expect([canvas.style.width, canvas.style.height, canvas.style.maxWidth]).toEqual(['100%', 'auto', maxWidth ? `${maxWidth}px` : '']);
    }, 60000);
  });
}
