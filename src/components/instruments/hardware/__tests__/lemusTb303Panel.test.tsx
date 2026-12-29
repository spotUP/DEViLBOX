/**
 * Lemus TB-303: the shipped build of its own JUCE panel (public/lemus-ui/tb303) has a place for every row of the table (the
 * trimmers and the unit in its SERVICE view), answers the pointer in table units, shows what the page sets without reporting
 * it back; SERVICE measures the note the engine plays; the panel in the app writes instrument.lemus, plays without the ROM
 * and names the missing one.
 * Inventory: thoughts/shared/research/lemus-tb303-parameter-audit-2026-12-28.md
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';

const engine = vi.hoisted(() => ({ on: [] as string[], off: [] as string[] }));
vi.mock('@engine/ToneEngine', async (original) => ({
  ...(await original<object>()),
  getToneEngine: () => ({
    instruments: new Map(), ensureInstrumentReady: async () => {},
    triggerNoteAttack: (_id: number, note: string) => { engine.on.push(note); }, triggerNoteRelease: (_id: number, note: string) => { engine.off.push(note); },
  }),
}));

import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import { LEMUS_MACHINES, lemusValues, lemusWithValue } from '@engine/lemus/lemusMachines';
import { HardwareUIWrapper } from '../HardwareUIWrapper';
import { setVibeView } from '../vibeView';

const MACHINE = LEMUS_MACHINES.LemusTB303;
const at = (key: string): number => {
  const index = MACHINE.params.findIndex((p) => p.key === key);
  if (index < 0) throw new Error(`no ${key} in the TB-303 table`);
  return index;
};
const LAMPS = MACHINE.lamps ?? [];
const page = window as unknown as Record<string, unknown>;
const LEFT = 16;
/** Rows that SERVICE has, not the front */
const IN_SERVICE = ['unit', 'full_cutoff', 'tm1', 'tm2', 'tm3', 'tm4', 'tm5', 'tm6'];
/** The engine's lamp word with a note at the voice (lemus-wasm/src/machines/tb303.cpp, lemus_lamps) */
const playing = (note: number) => 1 | (note << 22);

type View = Record<string, (...args: number[]) => number> & {
  HEAPU8: Uint8Array;
  ccall: (name: string, returns: string, types: string[], args: unknown[]) => number;
};
const load = async (): Promise<View> => {
  Object.assign(process, { type: 'renderer' }); // see pluginViewsRestWhenIdle.test.ts
  const create = new Function('process', `${readFileSync('public/lemus-ui/tb303.js', 'utf8')}\nreturn createLemusTb303UI;`)() as (o: object) => Promise<View>;
  return create({ wasmBinary: readFileSync('public/lemus-ui/tb303.wasm'), print: () => {}, printErr: () => {} });
};
const place = (m: View, part: string): [number, number] => {
  const [x, y] = new Float32Array(m.HEAPU8.buffer, m.ccall('lemus_ui_place', 'number', ['string'], [part]), 2);
  expect(x, `${part} is on the panel`).toBeGreaterThanOrEqual(0);
  return [x, y];
};

afterEach(() => {
  cleanup(); setVibeView('editor'); vi.restoreAllMocks(); vi.unstubAllGlobals(); engine.on = []; engine.off = [];
  delete page._lemusUIParamCallback; delete page._lemusUIMidiCallback;
});

describe('the TB-303 panel build', () => {
  const open = async () => {
    const m = await load();
    const moved: Array<[number, number]> = [];
    page._lemusUIParamCallback = (index: number, value: number) => moved.push([index, value]);
    m._lemus_ui_init();
    const defaults = () => MACHINE.params.forEach((p, i) => m._lemus_ui_set_param(i, p.def));
    defaults();
    const settle = () => { for (let i = 0; i < 20; i++) m._lemus_ui_tick(); };
    settle();
    const down = (x: number, y: number) => { m._lemus_ui_on_mouse_move(x, y, 0); m._lemus_ui_on_mouse_down(x, y, LEFT); };
    const drag = (x: number, y: number) => m._lemus_ui_on_mouse_move(x, y, LEFT);
    const up = (x: number, y: number) => m._lemus_ui_on_mouse_up(x, y, 0);
    const click = (x: number, y: number) => { down(x, y); up(x, y); };
    const run = async (ms: number) => { for (const end = Date.now() + ms; Date.now() < end;) { m._lemus_ui_tick(); await new Promise((done) => setTimeout(done, 5)); } };
    return { m, moved, defaults, settle, down, drag, up, click, run };
  };

  it('takes every row of the table as it is and reports none of them back', async () => {
    const { m, moved } = await open();
    expect(m._lemus_ui_get_param_count()).toBe(MACHINE.params.length);
    expect(m._lemus_ui_unmapped_controls()).toBe(0);
    MACHINE.params.forEach((p, i) => {
      for (const value of [p.min, ...(p.choices ? p.choices.map((_, v) => v) : []), p.max, p.def]) {
        m._lemus_ui_set_param(i, value);
        expect(m._lemus_ui_get_param(i), `${p.key} ${value}`).toBeCloseTo(value, p.max > 100 ? 1 : 3);
      }
    });
    expect(moved).toEqual([]);
  }, 60000);

  it('moves every row of the table from its own place, in the units of the table', async () => {
    const { m, moved, defaults, settle, down, drag, up, click } = await open();
    let service = false;
    for (const [index, p] of MACHINE.params.entries()) {
      if (IN_SERVICE.includes(p.key) !== service) { click(...place(m, 'service')); service = !service; settle(); }
      moved.length = 0;
      const [x, y] = place(m, `value:${index}`);
      // A knob turns, a rotary switch goes to where it is pulled, the rest takes the press
      for (const [dx, dy] of [[0, -40], [0, 40], [-40, 0], [40, 0]]) {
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
      defaults();
    }
  }, 60000);

  it('turns the trimmers with the unit as the table does', async () => {
    const { m, moved, settle, click } = await open();
    click(...place(m, 'service'));
    settle();
    const seen = new Set<number>();
    for (let i = 0; i < MACHINE.params[at('unit')].choices!.length; i++) {
      moved.length = 0;
      click(...place(m, `value:${at('unit')}`)); // the next one of its list
      const unit = moved.find(([index]) => index === at('unit'))![1];
      seen.add(unit);
      const want = lemusWithValue(MACHINE, lemusValues(MACHINE), at('unit'), unit);
      for (const key of ['tm3', 'tm4', 'tm5', 'full_cutoff']) expect(m._lemus_ui_get_param(at(key)), `unit ${unit}: ${key}`).toBeCloseTo(want[at(key)], 3);
    }
    expect([...seen].sort()).toEqual(MACHINE.params[at('unit')].choices!.map((_, i) => i));
  }, 60000);

  it('draws a knob the page moves, every lamp of the engine, the note it plays and the ROM that arrives', async () => {
    const { m, settle } = await open();
    m._lemus_ui_set_param(at('cutoff'), 9);
    expect(m._lemus_ui_tick()).toBeGreaterThan(0);
    settle();
    expect(m._lemus_ui_tick(), 'at rest').toBe(0);
    m._lemus_ui_set_lamps(playing(45));
    expect(m._lemus_ui_tick(), 'the note in the status line').toBeGreaterThan(0);
    m._lemus_ui_set_rom(1);
    expect(m._lemus_ui_tick(), 'ROM').toBeGreaterThan(0);
    for (let bit = 1; bit < LAMPS.length; bit++) {
      m._lemus_ui_set_lamps(0); settle();
      m._lemus_ui_set_lamps(1 << bit);
      expect(m._lemus_ui_tick(), `lamp ${LAMPS[bit]}`).toBeGreaterThan(0);
    }
  }, 60000);

  it('reports a dragged knob in table units, and keeps it while the page sets an older value', async () => {
    const { m, moved, down, drag, up } = await open();
    const index = at('resonance');
    const [x, y] = place(m, `value:${index}`);
    down(x, y); drag(x, y - 10); drag(x, y - 50);
    const [last, held] = moved.at(-1) ?? [];
    expect(last).toBe(index);
    expect(held).toBeCloseTo(7, 3); // 50 pixels at 0.4 % of the turn each
    m._lemus_ui_set_param(index, 1);
    expect(m._lemus_ui_get_param(index)).toBeCloseTo(held as number, 4);
    up(x, y - 50);
    m._lemus_ui_set_param(index, 1);
    expect(m._lemus_ui_get_param(index)).toBeCloseTo(1, 4);
  }, 60000);

  it('SERVICE runs its instruments on the note the engine plays, and rests again when it is closed', async () => {
    const { m, settle, click, run } = await open();
    const picture = () => m.HEAPU8.slice(m._lemus_ui_get_fb(), m._lemus_ui_get_fb() + m._lemus_ui_get_width() * m._lemus_ui_get_height() * 4);
    /** The counter and the scope, right of the boards */
    const instruments = () => { const p = picture(), w = m._lemus_ui_get_width(), rows: number[] = []; for (let y = 60; y < 270; y++) rows.push(...p.subarray((y * w + 900) * 4, (y * w + 1185) * 4)); return rows; };
    click(...place(m, 'service'));
    await run(400);
    const silent = instruments();
    m._lemus_ui_set_lamps(playing(45));
    await run(400);
    const a = instruments();
    expect(a.some((v, i) => v !== silent[i]), 'a note moves them').toBe(true);
    click(...place(m, 'service'));
    settle();
    expect(m._lemus_ui_tick(), 'at rest').toBe(0);
  }, 60000);

  it('holds a key only while it is pressed, lets it go when the panel closes, and runs with RUN/STOP', async () => {
    const { m, moved, down, up, click } = await open();
    const [x, y] = place(m, `value:${at('key_tap')}`);
    down(x, y);
    expect(moved).toEqual([[at('key_tap'), 1]]);
    up(x, y);
    expect(moved.at(-1)).toEqual([at('key_tap'), 0]);
    click(...place(m, `value:${at('run')}`));
    expect(moved.at(-1)).toEqual([at('run'), 1]);
    click(...place(m, `value:${at('run')}`));
    expect(moved.at(-1)).toEqual([at('run'), 0]);
    down(x, y);
    m._lemus_ui_shutdown();
    expect(moved.at(-1)).toEqual([at('key_tap'), 0]);
  }, 60000);
});

describe('the TB-303 in the app', () => {
  it('a knob dragged on the panel lands in instrument.lemus, a stored value reaches the panel, a key plays, and the missing ROM is named', async () => {
    let m: View | undefined;
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: () => {},
    } as unknown as null);
    page.createLemusTb303UI = async () => (m = await load());
    setVibeView('full');
    useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType: 'LemusTB303' } as InstrumentConfig] });
    const lemusOf = () => useInstrumentStore.getState().instruments.find((i) => i.id === 1)?.lemus;
    const { container, getByRole } = render(<HardwareUIWrapper synthType="LemusTB303" parameters={{}} onParamChange={() => undefined} instrumentId={1} />);
    const canvas = container.querySelector('canvas') as HTMLCanvasElement;
    expect(canvas.getAttribute('aria-label')).toBe('TB-303 front panel');
    expect(container.querySelector('[data-lemus-rom="missing"]')?.textContent).toContain('plays in full without a ROM');
    expect(getByRole('button', { name: 'Load CPU ROM' })).toBeTruthy();
    await waitFor(() => expect(canvas.style.display).toBe('block'), { timeout: 30000 });
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: canvas.width, height: canvas.height }) as DOMRect;
    const scale = canvas.width / 1200;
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
    params[at('track')] = 3;
    useInstrumentStore.getState().updateInstrument(1, { lemus: { params } });
    await waitFor(() => expect(view._lemus_ui_get_param(at('track'))).toBe(3));

    // Without the ROM a note key is a note of the instrument, not a setting
    const [kx, ky] = place(view, `value:${at('key_a')}`).map((v) => v * scale);
    const press = (target: EventTarget, type: string, buttons: number) => target.dispatchEvent(new MouseEvent(type, { clientX: kx, clientY: ky, buttons, bubbles: true }));
    press(canvas, 'pointerdown', 1);
    await waitFor(() => expect(engine.on).toEqual(['A2']));
    press(document, 'pointerup', 0);
    await waitFor(() => expect(engine.off).toEqual(['A2']));
    expect(lemusOf()?.params[at('key_a')]).toBe(0);
  }, 60000);
});
