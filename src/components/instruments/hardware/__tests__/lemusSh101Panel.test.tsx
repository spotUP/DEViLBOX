/**
 * Lemus SH-101: the shipped build of its own JUCE panel (public/lemus-ui/sh101) has a place for every row of the table but
 * the pedal's jack, answers the pointer in table units, shows what the page sets without reporting it back, and leaves a held
 * control alone; the panel in the app writes instrument.lemus and names the missing ROM.
 * Inventory: thoughts/shared/research/lemus-sh101-parameter-audit-2026-12-28.md
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import { LEMUS_MACHINES, lemusValues } from '@engine/lemus/lemusMachines';
import { HardwareUIWrapper } from '../HardwareUIWrapper';
import { setVibeView } from '../vibeView';

const MACHINE = LEMUS_MACHINES.LemusSH101;
const at = (key: string): number => {
  const index = MACHINE.params.findIndex((p) => p.key === key);
  if (index < 0) throw new Error(`no ${key} in the SH-101 table`);
  return index;
};
const page = window as unknown as Record<string, unknown>;
const LEFT = 16;
/** The one row with no place on the top of the unit: its jack at the rear takes a pedal */
const NOT_ON_THE_PANEL = ['hold_pedal'];

type View = Record<string, (...args: number[]) => number> & {
  HEAPU8: Uint8Array;
  ccall: (name: string, returns: string, types: string[], args: unknown[]) => number;
};
const load = async (): Promise<View> => {
  Object.assign(process, { type: 'renderer' }); // see pluginViewsRestWhenIdle.test.ts
  const create = new Function('process', `${readFileSync('public/lemus-ui/sh101.js', 'utf8')}\nreturn createLemusSh101UI;`)() as (o: object) => Promise<View>;
  return create({ wasmBinary: readFileSync('public/lemus-ui/sh101.wasm'), print: () => {}, printErr: () => {} });
};
const place = (m: View, part: string): [number, number] => {
  const [x, y] = new Float32Array(m.HEAPU8.buffer, m.ccall('lemus_ui_place', 'number', ['string'], [part]), 2);
  expect(x, `${part} is on the panel`).toBeGreaterThanOrEqual(0);
  return [x, y];
};

afterEach(() => { cleanup(); setVibeView('editor'); vi.restoreAllMocks(); vi.unstubAllGlobals(); delete page._lemusUIParamCallback; delete page._lemusUIMidiCallback; });

describe('the SH-101 panel build', () => {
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

  it('moves every row of the table from its own place on the panel, in the units of the table', async () => {
    const { m, moved, down, drag, up } = await open();
    for (const [index, p] of MACHINE.params.entries()) {
      if (NOT_ON_THE_PANEL.includes(p.key)) continue;
      moved.length = 0;
      const [x, y] = place(m, `value:${index}`);
      // Every kind answers a press that is dragged both ways: a slider and a knob turn, a switch goes to the end, the
      // lever bends (sideways) and is pushed (up), a button and the bar's SYNC take the press itself.
      for (const [dx, dy] of [[0, -45], [0, 45], [-45, 0], [45, 0]]) {
        if (moved.some(([i]) => i === index)) break;
        down(x, y); drag(x + dx / 2, y + dy / 2); drag(x + dx, y + dy); up(x + dx, y + dy);
      }
      const mine = moved.filter(([i]) => i === index).map(([, v]) => v);
      expect(mine.length, `${p.key} moves`).toBeGreaterThan(0);
      for (const v of mine) {
        expect(v, p.key).toBeGreaterThanOrEqual(p.min);
        expect(v, p.key).toBeLessThanOrEqual(p.max);
        if (!p.continuous) expect(Number.isInteger(v), `${p.key} is a whole step`).toBe(true);
      }
      MACHINE.params.forEach((q, i) => m._lemus_ui_set_param(i, q.def));
    }
  }, 60000);

  it('draws a slider the page moves, the lamps of the engine and the ROM that arrives', async () => {
    const { m, settle } = await open();
    m._lemus_ui_set_param(at('cutoff'), 9);
    expect(m._lemus_ui_tick()).toBeGreaterThan(0);
    settle();
    expect(m._lemus_ui_tick(), 'at rest').toBe(0);
    for (const bit of [2, 4, 8, 16, 32, 64, 128, 256]) {
      settle();
      m._lemus_ui_set_lamps(bit);
      expect(m._lemus_ui_tick(), `lamp ${bit}`).toBeGreaterThan(0);
    }
    settle();
    m._lemus_ui_set_rom(1);
    expect(m._lemus_ui_tick(), 'ROM').toBeGreaterThan(0);
  }, 60000);

  it('reports a dragged slider in table units, and keeps it while the page sets an older value', async () => {
    const { m, moved, down, drag, up } = await open();
    const index = at('resonance');
    const [x, y] = place(m, `value:${index}`);
    down(x, y); drag(x, y - 10); drag(x, y - 30);
    const [last, held] = moved.at(-1) ?? [];
    expect(last).toBe(index);
    expect(held).toBeGreaterThan(0);
    expect(held).toBeLessThanOrEqual(10);
    m._lemus_ui_set_param(index, 1);
    expect(m._lemus_ui_get_param(index)).toBeCloseTo(held as number, 4);
    up(x, y - 30);
    m._lemus_ui_set_param(index, 1);
    expect(m._lemus_ui_get_param(index)).toBeCloseTo(1, 4);
  }, 60000);

  it('plays its 32 keys from F3, with or without the ROM', async () => {
    const { m, keys, click } = await open();
    click(...place(m, 'key:0'));
    click(...place(m, 'key:31'));
    m._lemus_ui_set_rom(1);
    click(...place(m, 'key:7'));
    expect(keys).toEqual([['noteOn', 53], ['noteOff', 53], ['noteOn', 84], ['noteOff', 84], ['noteOn', 60], ['noteOff', 60]]);
  }, 60000);

  // Upstream's constructor lets twelve kinds of element fall through to POWER, so its click sat on an arrow head under the
  // bender; lemus-wasm/upstream/machines/sh101/plugin/HardwareView.cpp has the missing break.
  it('switches the power with the rocker it draws, and nowhere else', async () => {
    const { m, moved, click } = await open();
    click(65 * 2.2, 299.8 * 2.2); // that arrow head: ah_bend_r in upstream's panel.json, at 2.2 pixels to the mm
    expect(moved).toEqual([]);
    click(...place(m, `value:${at('power')}`));
    expect(moved).toEqual([[at('power'), 0]]);
    click(...place(m, `value:${at('power')}`));
    expect(moved.at(-1)).toEqual([at('power'), 1]);
  }, 60000);

  it('holds a button only while it is pressed, and lets it and the lever go when the panel closes', async () => {
    const { m, moved, down, drag, up } = await open();
    const [bx, by] = place(m, `value:${at('btn_play')}`);
    down(bx, by);
    expect(moved).toEqual([[at('btn_play'), 1]]);
    up(bx, by);
    expect(moved.at(-1)).toEqual([at('btn_play'), 0]);
    const [lx, ly] = place(m, `value:${at('bender')}`);
    down(lx, ly); drag(lx + 20, ly); drag(lx + 40, ly);
    expect(moved.at(-1)?.[0]).toBe(at('bender'));
    expect(moved.at(-1)?.[1]).not.toBe(0);
    down(bx, by);
    m._lemus_ui_shutdown();
    expect(moved).toContainEqual([at('bender'), 0]);
    expect(moved.filter(([i]) => i === at('btn_play')).at(-1)).toEqual([at('btn_play'), 0]);
  }, 60000);
});

describe('the SH-101 in the app', () => {
  it('a slider dragged on the panel lands in instrument.lemus, a stored value reaches the panel, and the missing ROM is named', async () => {
    let m: View | undefined;
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: () => {},
    } as unknown as null);
    page.createLemusSh101UI = async () => (m = await load());
    setVibeView('full');
    useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType: 'LemusSH101' } as InstrumentConfig] });
    const lemusOf = () => useInstrumentStore.getState().instruments.find((i) => i.id === 1)?.lemus;
    const { container, getByRole } = render(<HardwareUIWrapper synthType="LemusSH101" parameters={{}} onParamChange={() => undefined} instrumentId={1} />);
    const canvas = container.querySelector('canvas') as HTMLCanvasElement;
    expect(canvas.getAttribute('aria-label')).toBe('SH-101 front panel');
    expect(container.querySelector('[data-lemus-rom="missing"]')?.textContent).toContain('plays in full without a ROM');
    expect(getByRole('button', { name: 'Load CPU ROM' })).toBeTruthy();
    await waitFor(() => expect(canvas.style.display).toBe('block'), { timeout: 30000 });
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: canvas.width, height: canvas.height }) as DOMRect;
    const scale = canvas.width / 1254;
    const view = m as View;

    const index = at('resonance');
    const before = lemusValues(MACHINE, undefined)[index];
    const [x, y] = place(view, `value:${index}`).map((v) => v * scale);
    const send = (target: EventTarget, type: string, dy: number, buttons: number) =>
      target.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y + dy, buttons, bubbles: true }));
    send(canvas, 'pointerdown', 0, 1); send(document, 'pointermove', -20, 1); send(document, 'pointermove', -40, 1); send(document, 'pointerup', -40, 0);
    await waitFor(() => expect(lemusOf()?.params[index]).not.toBe(before));
    expect(lemusOf()?.params.length).toBe(MACHINE.params.length);
    expect(lemusOf()?.params[index]).toBeCloseTo(view._lemus_ui_get_param(index), 4);

    const params = [...(lemusOf()?.params ?? [])];
    params[at('range')] = 3;
    useInstrumentStore.getState().updateInstrument(1, { lemus: { params } });
    await waitFor(() => expect(view._lemus_ui_get_param(at('range'))).toBe(3));
  }, 60000);
});
