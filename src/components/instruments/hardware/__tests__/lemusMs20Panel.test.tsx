/**
 * Lemus MS-20: the shipped build of its own JUCE panel (public/lemus-ui/ms20) answers the pointer in table units, shows
 * what the page sets without reporting it back, and leaves a held control alone; the panel in the app writes
 * instrument.lemus; the editor holds every row of the table.
 * Inventory: thoughts/shared/research/lemus-ms20-parameter-audit-2026-12-28.md
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import { LEMUS_MACHINES, lemusValues, type LemusConfig } from '@engine/lemus/lemusMachines';
import { HardwareUIWrapper } from '../HardwareUIWrapper';
import { setVibeView } from '../vibeView';
import { LemusControls } from '../../controls/LemusControls';

const MACHINE = LEMUS_MACHINES.LemusMs20;
const at = (key: string): number => {
  const index = MACHINE.params.findIndex((p) => p.key === key);
  if (index < 0) throw new Error(`no ${key} in the MS-20 table`);
  return index;
};
const page = window as unknown as Record<string, unknown>;
const LEFT = 16;

type View = Record<string, (...args: number[]) => number> & {
  HEAPU8: Uint8Array;
  ccall: (name: string, returns: string, types: string[], args: unknown[]) => number;
};
const load = async (): Promise<View> => {
  Object.assign(process, { type: 'renderer' }); // see pluginViewsRestWhenIdle.test.ts
  const create = new Function('process', `${readFileSync('public/lemus-ui/ms20.js', 'utf8')}\nreturn createLemusMs20UI;`)() as (o: object) => Promise<View>;
  return create({ wasmBinary: readFileSync('public/lemus-ui/ms20.wasm'), print: () => {}, printErr: () => {} });
};
const place = (m: View, part: string): [number, number] => {
  const [x, y] = new Float32Array(m.HEAPU8.buffer, m.ccall('lemus_ui_place', 'number', ['string'], [part]), 2);
  expect(x, `${part} is on the panel`).toBeGreaterThanOrEqual(0);
  return [x, y];
};

afterEach(() => { cleanup(); setVibeView('editor'); vi.restoreAllMocks(); vi.unstubAllGlobals(); delete page._lemusUIParamCallback; delete page._lemusUIMidiCallback; });

describe('the MS-20 panel build', () => {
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
    return { m, moved, keys, settle, down, drag, up };
  };

  it('takes every row of the table as it is and reports none of them back', async () => {
    const { m, moved } = await open();
    expect(moved).toEqual([]);
    MACHINE.params.forEach((p, i) => {
      for (const value of [p.min, p.max, p.def]) {
        m._lemus_ui_set_param(i, value);
        expect(m._lemus_ui_get_param(i), `${p.key} ${value}`).toBeCloseTo(value, 3);
      }
    });
    expect(moved).toEqual([]);
  }, 60000);

  it('draws a knob the page turns and each lamp', async () => {
    const { m, settle } = await open();
    m._lemus_ui_set_param(at('lpf_cutoff'), 1);
    expect(m._lemus_ui_tick()).toBeGreaterThan(0);
    for (const bit of [1, 2, 4, 8]) {
      settle();
      m._lemus_ui_set_lamps(bit);
      expect(m._lemus_ui_tick(), `lamp ${bit}`).toBeGreaterThan(0);
    }
  }, 60000);

  it('reports a dragged knob in table units, and keeps it while the page sets an older value', async () => {
    const { m, moved, down, drag, up } = await open();
    const index = at('lpf_cutoff');
    m._lemus_ui_set_param(index, 5);
    const [x, y] = place(m, 'lpf_cutoff');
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

  it('puts a cable in and takes it out', async () => {
    const { m, moved, down, drag, up } = await open();
    const [x1, y1] = place(m, 'jack:mg');
    const [x2, y2] = place(m, 'jack:totalext');
    down(x1, y1); drag((x1 + x2) / 2, (y1 + y2) / 2); drag(x2, y2); up(x2, y2);
    expect(moved).toEqual([[at('in_total_ext'), 1]]);
    down(x2, y2); drag(x2 + 60, y2 + 60); drag(x2 + 90, y2 + 90); up(x2 + 90, y2 + 90);
    expect(moved.at(-1)).toEqual([at('in_total_ext'), 0]);
  }, 60000);

  it('plays its keys, turns the wheel and holds the button only while it is pressed', async () => {
    const { m, moved, keys, down, drag, up } = await open();
    const [kx, ky] = place(m, 'key:12');
    down(kx, ky); up(kx, ky);
    expect(keys).toEqual([['noteOn', 60], ['noteOff', 60]]);
    const [sx, sy] = place(m, 'switch');
    down(sx, sy); up(sx, sy);
    expect(moved).toEqual([[at('momentary'), 1], [at('momentary'), 0]]);
    const [wx, wy] = place(m, 'wheel');
    down(wx, wy); drag(wx, wy - 15); up(wx, wy - 15);
    expect(moved.some(([index, value]) => index === at('wheel') && value !== 0)).toBe(true);
  }, 60000);

  it('lets the held button go when the panel closes', async () => {
    const { m, moved, down } = await open();
    down(...place(m, 'switch'));
    m._lemus_ui_shutdown();
    expect(moved.at(-1)).toEqual([at('momentary'), 0]);
  }, 60000);
});

describe('the MS-20 in the app', () => {
  it('a knob dragged on the panel lands in instrument.lemus, and a stored value reaches the panel', async () => {
    let m: View | undefined;
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: () => {},
    } as unknown as null);
    page.createLemusMs20UI = async () => (m = await load());
    setVibeView('full');
    useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType: 'LemusMs20' } as InstrumentConfig] });
    const lemusOf = () => useInstrumentStore.getState().instruments.find((i) => i.id === 1)?.lemus;
    const { container } = render(<HardwareUIWrapper synthType="LemusMs20" parameters={{}} onParamChange={() => undefined} instrumentId={1} />);
    const canvas = container.querySelector('canvas') as HTMLCanvasElement;
    await waitFor(() => expect(canvas.style.display).toBe('block'), { timeout: 30000 });
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: canvas.width, height: canvas.height }) as DOMRect;
    const scale = canvas.width / 1366;
    const view = m as View;

    const index = at('hpf_cutoff');
    const before = lemusValues(MACHINE, undefined)[index];
    const [x, y] = place(view, 'hpf_cutoff').map((v) => v * scale);
    const step = before > 5 ? 40 : -40; // away from the end the knob rests at
    const send = (target: EventTarget, type: string, dy: number, buttons: number) =>
      target.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y + dy, buttons, bubbles: true }));
    send(canvas, 'pointerdown', 0, 1); send(document, 'pointermove', step / 2, 1); send(document, 'pointermove', step, 1); send(document, 'pointerup', step, 0);
    await waitFor(() => expect(lemusOf()?.params[index]).not.toBe(before));
    expect(lemusOf()?.params.length).toBe(MACHINE.params.length);
    expect(lemusOf()?.params[index]).toBeCloseTo(view._lemus_ui_get_param(index), 4);

    const params = [...(lemusOf()?.params ?? [])];
    params[at('vco2_wave')] = 3;
    useInstrumentStore.getState().updateInstrument(1, { lemus: { params } });
    await waitFor(() => expect(view._lemus_ui_get_param(at('vco2_wave'))).toBe(3));
  }, 60000);

  it('the editor names every table row, plots five sections, shows the four lamps and writes the whole config', () => {
    const changes: LemusConfig[] = [];
    const { container, getAllByText } = render(<LemusControls synthType="LemusMs20" config={{}} onChange={(c) => changes.push(c)} />);
    for (const p of MACHINE.params) expect(getAllByText(p.name).length, p.key).toBeGreaterThan(0);
    expect(container.querySelectorAll('[data-lemus-plot]').length).toBe(5);
    expect(container.querySelectorAll('[data-lemus-lamp]').length).toBe(4);
    expect(container.textContent).toContain('Not affiliated with Korg');
    fireEvent.click(container.querySelector(`[aria-label="${MACHINE.params[at('momentary')].name}"]`) as Element);
    expect(changes.at(-1)?.params.length).toBe(MACHINE.params.length);
    expect(changes.at(-1)?.params[at('momentary')]).toBe(1);
  });
});
