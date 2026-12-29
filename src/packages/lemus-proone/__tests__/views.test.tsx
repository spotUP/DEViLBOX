/**
 * Lemus Pro-One: the shipped build of its own JUCE panel (public/lemus-ui/proone) has a place for every row of the table,
 * answers the pointer in table units, shows what the page sets without reporting it back, and leaves a held control alone;
 * the panel in the app writes instrument.lemus; the editor holds every row of the table.
 * Inventory: thoughts/shared/research/lemus-proone-parameter-audit-2026-12-28.md
 */
import { beforeAll, describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import { HardwareUIWrapper } from '@components/instruments/hardware/HardwareUIWrapper';
import { preloadPackagePanels } from '@components/instruments/hardware/__tests__/preloadPackagePanels';
import { setVibeView } from '@components/instruments/hardware/vibeView';
import { lemusValues, type LemusConfig } from '../../lemus-shared/machine';
import { DEVILBOX_SOURCE_URL, LEMUS_SOURCE_URL } from '../../lemus-shared/source';
import { ProOneControls } from '../Controls';
import { PRO_ONE as MACHINE } from '../machine';

beforeAll(preloadPackagePanels, 120_000);

const at = (key: string): number => {
  const index = MACHINE.params.findIndex((p) => p.key === key);
  if (index < 0) throw new Error(`no ${key} in the Pro-One table`);
  return index;
};
const page = window as unknown as Record<string, unknown>;
const LEFT = 16;
/** Not on the top of the unit: the wheels have their own names, POWER is on the rear view */
const ELSEWHERE: Record<string, string> = { pitch_wheel: 'wheel_pitch', mod_wheel: 'wheel_mod' };

type View = Record<string, (...args: number[]) => number> & {
  HEAPU8: Uint8Array;
  ccall: (name: string, returns: string, types: string[], args: unknown[]) => number;
};
const load = async (): Promise<View> => {
  Object.assign(process, { type: 'renderer' }); // see pluginViewsRestWhenIdle.test.ts
  const create = new Function('process', `${readFileSync('public/lemus-ui/proone.js', 'utf8')}\nreturn createLemusProOneUI;`)() as (o: object) => Promise<View>;
  return create({ wasmBinary: readFileSync('public/lemus-ui/proone.wasm'), print: () => {}, printErr: () => {} });
};
const place = (m: View, part: string): [number, number] => {
  const [x, y] = new Float32Array(m.HEAPU8.buffer, m.ccall('lemus_ui_place', 'number', ['string'], [part]), 2);
  expect(x, `${part} is on the panel`).toBeGreaterThanOrEqual(0);
  return [x, y];
};

afterEach(() => { cleanup(); setVibeView('editor'); vi.restoreAllMocks(); vi.unstubAllGlobals(); delete page._lemusUIParamCallback; delete page._lemusUIMidiCallback; });

describe('the Pro-One panel build', () => {
  const open = async () => {
    const m = await load();
    const moved: Array<[number, number]> = [];
    const keys: Array<[string, number]> = [];
    page._lemusUIParamCallback = (index: number, value: number) => moved.push([index, value]);
    page._lemusUIMidiCallback = (type: string, midi: number) => keys.push([type, midi]);
    m._lemus_ui_init();
    MACHINE.params.forEach((p, i) => m._lemus_ui_set_param(i, p.def));
    const settle = () => { for (let i = 0; i < 20; i++) m._lemus_ui_tick(); };
    settle();
    const down = (x: number, y: number) => { m._lemus_ui_on_mouse_move(x, y, 0); m._lemus_ui_on_mouse_down(x, y, LEFT); };
    const drag = (x: number, y: number) => m._lemus_ui_on_mouse_move(x, y, LEFT);
    const up = (x: number, y: number) => m._lemus_ui_on_mouse_up(x, y, 0);
    const click = (x: number, y: number) => { down(x, y); up(x, y); };
    return { m, moved, keys, settle, down, drag, up, click };
  };

  it('takes every row of the table as it is and reports none of them back', async () => {
    const { m, moved } = await open();
    expect(m._lemus_ui_get_param_count()).toBe(MACHINE.params.length);
    expect(m._lemus_ui_unmapped_controls()).toBe(0);
    MACHINE.params.forEach((p, i) => {
      for (const value of [p.min, p.max, p.def]) {
        m._lemus_ui_set_param(i, value);
        expect(m._lemus_ui_get_param(i), `${p.key} ${value}`).toBeCloseTo(value, 3);
      }
    });
    expect(moved).toEqual([]);
  }, 60000);

  it('moves every control of the table from its own place on the panel', async () => {
    const { m, moved, down, drag, up, click } = await open();
    for (const [index, p] of MACHINE.params.entries()) {
      if (p.key === 'power') continue; // on the rear view, below
      moved.length = 0;
      const [x, y] = place(m, ELSEWHERE[p.key] ?? p.key);
      if (p.continuous) {
        const away = p.def > (p.min + p.max) / 2 ? 30 : -30; // away from the end it rests at
        down(x, y); drag(x, y + away / 2); drag(x, y + away); up(x, y + away);
      } else {
        click(x, y - 2);
      }
      expect(moved.map(([i]) => i), p.key).toContain(index);
      const last = moved.filter(([i]) => i === index).at(-1)?.[1] as number;
      expect(last, p.key).toBeGreaterThanOrEqual(p.min);
      expect(last, p.key).toBeLessThanOrEqual(p.max);
      expect(moved.every(([i]) => i === index), `${p.key} moves nothing else`).toBe(true);
    }
  }, 60000);

  it('draws a knob the page turns and the Gate lamp', async () => {
    const { m, settle } = await open();
    m._lemus_ui_set_param(at('cutoff'), 1);
    expect(m._lemus_ui_tick()).toBeGreaterThan(0);
    settle();
    expect(m._lemus_ui_tick(), 'at rest').toBe(0);
    m._lemus_ui_set_lamps(1);
    expect(m._lemus_ui_tick(), 'Gate').toBeGreaterThan(0);
  }, 60000);

  it('reports a dragged knob in table units, and keeps it while the page sets an older value', async () => {
    const { m, moved, down, drag, up } = await open();
    const index = at('cutoff');
    m._lemus_ui_set_param(index, 5);
    const [x, y] = place(m, 'cutoff');
    down(x, y); drag(x, y - 10); drag(x, y - 30);
    const [last, held] = moved.at(-1) ?? [];
    expect(last).toBe(index);
    expect(held).toBeGreaterThan(5);
    expect(held).toBeLessThanOrEqual(10);
    m._lemus_ui_set_param(index, 5);
    expect(m._lemus_ui_get_param(index)).toBeCloseTo(held as number, 4);
    up(x, y - 30);
    m._lemus_ui_set_param(index, 5);
    expect(m._lemus_ui_get_param(index)).toBeCloseTo(5, 4);
  }, 60000);

  it('plays its 37 keys from C2, and the pitch wheel springs back', async () => {
    const { m, moved, keys, down, drag, up, click } = await open();
    click(...place(m, 'key:0'));
    click(...place(m, 'key:36'));
    expect(keys).toEqual([['noteOn', 36], ['noteOff', 36], ['noteOn', 72], ['noteOff', 72]]);
    const [wx, wy] = place(m, 'wheel_pitch');
    down(wx, wy); drag(wx, wy - 15);
    expect(moved.at(-1)?.[0]).toBe(at('pitch_wheel'));
    expect(moved.at(-1)?.[1]).toBeGreaterThan(0);
    up(wx, wy - 15);
    expect(moved.at(-1)).toEqual([at('pitch_wheel'), 0]);
  }, 60000);

  it('switches the power on the rear view', async () => {
    const { m, moved, click } = await open();
    click(...place(m, 'rear'));
    for (let i = 0; i < 5; i++) m._lemus_ui_tick(); // the rear is drawn: its switch has its place
    click(...place(m, 'power'));
    expect(moved).toEqual([[at('power'), 0]]);
    click(...place(m, 'power'));
    expect(moved.at(-1)).toEqual([at('power'), 1]);
  }, 60000);

  it('lets a held key go and centres the pitch wheel when the panel closes', async () => {
    const { m, moved, keys, down, drag } = await open();
    down(...place(m, 'key:12'));
    expect(keys).toEqual([['noteOn', 48]]);
    m._lemus_ui_on_mouse_up(0, 0, 0);
    const [wx, wy] = place(m, 'wheel_pitch');
    down(wx, wy); drag(wx, wy - 15);
    m._lemus_ui_shutdown();
    expect(keys.at(-1)).toEqual(['noteOff', 48]);
    expect(moved.at(-1)).toEqual([at('pitch_wheel'), 0]);
  }, 60000);
});

describe('the Pro-One in the app', () => {
  it('a knob dragged on the panel lands in instrument.lemus, and a stored value reaches the panel', async () => {
    let m: View | undefined;
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: () => {},
    } as unknown as null);
    page.createLemusProOneUI = async () => (m = await load());
    setVibeView('full');
    useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType: 'LemusProOne' } as InstrumentConfig] });
    const lemusOf = () => useInstrumentStore.getState().instruments.find((i) => i.id === 1)?.lemus;
    const { container } = render(<HardwareUIWrapper synthType="LemusProOne" parameters={{}} onParamChange={() => undefined} instrumentId={1} />);
    const canvas = container.querySelector('canvas') as HTMLCanvasElement;
    expect(canvas.getAttribute('aria-label')).toBe('Pro-One front panel');
    await waitFor(() => expect(canvas.style.display).toBe('block'), { timeout: 30000 });
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: canvas.width, height: canvas.height }) as DOMRect;
    const scale = canvas.width / 1110;
    const view = m as View;

    const index = at('resonance');
    const before = lemusValues(MACHINE, undefined)[index];
    const [x, y] = place(view, 'resonance').map((v) => v * scale);
    const send = (target: EventTarget, type: string, dy: number, buttons: number) =>
      target.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y + dy, buttons, bubbles: true }));
    send(canvas, 'pointerdown', 0, 1); send(document, 'pointermove', -20, 1); send(document, 'pointermove', -40, 1); send(document, 'pointerup', -40, 0);
    await waitFor(() => expect(lemusOf()?.params[index]).not.toBe(before));
    expect(lemusOf()?.params.length).toBe(MACHINE.params.length);
    expect(lemusOf()?.params[index]).toBeCloseTo(view._lemus_ui_get_param(index), 4);

    const params = [...(lemusOf()?.params ?? [])];
    params[at('arp')] = 2;
    useInstrumentStore.getState().updateInstrument(1, { lemus: { params } });
    await waitFor(() => expect(view._lemus_ui_get_param(at('arp'))).toBe(2));
  }, 60000);

  it('the editor names every table row, plots six sections, links both sources and writes the whole config', () => {
    const changes: LemusConfig[] = [];
    const { container, getAllByText } = render(<ProOneControls config={{}} onChange={(c) => changes.push(c)} />);
    for (const p of MACHINE.params) expect(getAllByText(p.name).length, p.key).toBeGreaterThan(0);
    expect(container.querySelectorAll('[data-lemus-plot]').length).toBe(6);
    expect(container.querySelector(`a[href="${LEMUS_SOURCE_URL}"]`)).not.toBeNull();
    expect(container.querySelector(`a[href="${DEVILBOX_SOURCE_URL}"]`)).not.toBeNull();
    expect(container.textContent).toContain('AGPL-3.0');
    expect(container.textContent).toContain('Not affiliated with Sequential');
    const sync = at('osca_sync');
    fireEvent.click(container.querySelector(`[aria-label="${MACHINE.params[sync].name}"]`) as Element);
    expect(changes.at(-1)?.params.length).toBe(MACHINE.params.length);
    expect(changes.at(-1)?.params[sync]).toBe(1 - MACHINE.params[sync].def);
  });
});
