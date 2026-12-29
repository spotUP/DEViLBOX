/**
 * Lemus Minimoog: the shipped build of its own JUCE panel (public/lemus-ui/minimoog) has a place for every row of the table,
 * answers the pointer in table units, shows what the page sets without reporting it back, and leaves a held control alone;
 * the panel in the app writes instrument.lemus; the editor holds every row of the table.
 * Inventory: thoughts/shared/research/lemus-minimoog-parameter-audit-2026-12-29.md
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
import { MinimoogControls } from '../Controls';
import { MINIMOOG as MACHINE } from '../machine';

beforeAll(preloadPackagePanels, 120_000);

const at = (key: string): number => {
  const index = MACHINE.params.findIndex((p) => p.key === key);
  if (index < 0) throw new Error(`no ${key} in the Minimoog table`);
  return index;
};
const page = window as unknown as Record<string, unknown>;
const LEFT = 16;
/** Rows by the names the panel gives their controls: upstream's parameter IDs, and its two wheels */
const PART: Record<string, string> = {
  mod_mix: 'modMix', osc_mod: 'oscMod', osc3_control: 'osc3Control', vol_ext: 'volExt', on_ext: 'onExt', vol_noise: 'volNoise', on_noise: 'onNoise',
  filter_mod: 'filterMod', f_attack: 'fAttack', f_decay: 'fDecay', f_sustain: 'fSustain', l_attack: 'lAttack', l_decay: 'lDecay', l_sustain: 'lSustain',
  main_out: 'mainOut', phones_to_ext: 'phonesToExt', glide_on: 'glideOn', pitch_wheel: 'pitch_bend',
};

type View = Record<string, (...args: number[]) => number> & {
  HEAPU8: Uint8Array;
  ccall: (name: string, returns: string, types: string[], args: unknown[]) => number;
};
const load = async (): Promise<View> => {
  Object.assign(process, { type: 'renderer' }); // see pluginViewsRestWhenIdle.test.ts
  const create = new Function('process', `${readFileSync('public/lemus-ui/minimoog.js', 'utf8')}\nreturn createLemusMinimoogUI;`)() as (o: object) => Promise<View>;
  return create({ wasmBinary: readFileSync('public/lemus-ui/minimoog.wasm'), print: () => {}, printErr: () => {} });
};
const place = (m: View, part: string): [number, number] => {
  const [x, y] = new Float32Array(m.HEAPU8.buffer, m.ccall('lemus_ui_place', 'number', ['string'], [part]), 2);
  expect(x, `${part} is on the panel`).toBeGreaterThanOrEqual(0);
  return [x, y];
};

afterEach(() => { cleanup(); setVibeView('editor'); vi.restoreAllMocks(); vi.unstubAllGlobals(); delete page._lemusUIParamCallback; delete page._lemusUIMidiCallback; });

describe('the Minimoog panel build', () => {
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
      moved.length = 0;
      const [x, y] = place(m, PART[p.key] ?? p.key);
      if (p.continuous) {
        const away = p.def > (p.min + p.max) / 2 ? 30 : -30; // away from the end it rests at
        down(x, y); drag(x, y + away / 2); drag(x, y + away); up(x, y + away);
      } else {
        click(x, y);
      }
      expect(moved.map(([i]) => i), p.key).toContain(index);
      const last = moved.filter(([i]) => i === index).at(-1)?.[1] as number;
      expect(last, p.key).toBeGreaterThanOrEqual(p.min);
      expect(last, p.key).toBeLessThanOrEqual(p.max);
      expect(moved.every(([i]) => i === index), `${p.key} moves nothing else`).toBe(true);
    }
  }, 60000);

  it('draws a knob the page turns and the Overload lamp', async () => {
    const { m, settle } = await open();
    m._lemus_ui_set_param(at('cutoff'), -4);
    expect(m._lemus_ui_tick()).toBeGreaterThan(0);
    settle();
    expect(m._lemus_ui_tick(), 'at rest').toBe(0);
    m._lemus_ui_set_lamps(1);
    expect(m._lemus_ui_tick(), 'Overload').toBeGreaterThan(0);
  }, 60000);

  it('reports a dragged knob in table units, and keeps it while the page sets an older value', async () => {
    const { m, moved, down, drag, up } = await open();
    const index = at('cutoff');
    m._lemus_ui_set_param(index, 0);
    const [x, y] = place(m, 'cutoff');
    down(x, y); drag(x, y - 10); drag(x, y - 30);
    const [last, held] = moved.at(-1) ?? [];
    expect(last).toBe(index);
    expect(held).toBeCloseTo(1.2, 3); // 30 pixels at 0.4 % of the turn each, in units of the dial
    m._lemus_ui_set_param(index, 0);
    expect(m._lemus_ui_get_param(index)).toBeCloseTo(held as number, 4);
    up(x, y - 30);
    m._lemus_ui_set_param(index, 0);
    expect(m._lemus_ui_get_param(index)).toBeCloseTo(0, 4);
  }, 60000);

  it('plays its 44 keys from F2, and the wheels stay where they are left', async () => {
    const { m, moved, keys, down, drag, up, click } = await open();
    click(...place(m, 'key:0'));
    click(...place(m, 'key:43'));
    expect(keys).toEqual([['noteOn', 41], ['noteOff', 41], ['noteOn', 84], ['noteOff', 84]]);
    const [wx, wy] = place(m, 'pitch_bend');
    down(wx, wy); drag(wx, wy - 15); up(wx, wy - 15);
    const [index, value] = moved.at(-1) ?? [];
    expect(index).toBe(at('pitch_wheel'));
    expect(value).toBeGreaterThan(0);
    expect(m._lemus_ui_get_param(at('pitch_wheel'))).toBeCloseTo(value as number, 5);
  }, 60000);

  it('puts the feedback cable in and out at PHONES, at the bar and on the rear', async () => {
    const { m, moved, settle, click } = await open();
    const cable = at('phones_to_ext');
    click(...place(m, 'phonesToExt'));
    click(...place(m, 'ext'));
    click(...place(m, 'rear'));
    settle();
    click(...place(m, 'rear:ext_signal'));
    expect(moved).toEqual([[cable, 1], [cable, 0], [cable, 1]]);
  }, 60000);

  it('lets a held key go when the panel closes', async () => {
    const { m, keys, down } = await open();
    down(...place(m, 'key:12'));
    expect(keys).toEqual([['noteOn', 53]]);
    m._lemus_ui_shutdown();
    expect(keys.at(-1)).toEqual(['noteOff', 53]);
  }, 60000);
});

describe('the Minimoog in the app', () => {
  it('a knob dragged on the panel lands in instrument.lemus, and a stored value reaches the panel', async () => {
    let m: View | undefined;
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: () => {},
    } as unknown as null);
    page.createLemusMinimoogUI = async () => (m = await load());
    setVibeView('full');
    useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType: 'LemusMinimoog' } as InstrumentConfig] });
    const lemusOf = () => useInstrumentStore.getState().instruments.find((i) => i.id === 1)?.lemus;
    const { container } = render(<HardwareUIWrapper synthType="LemusMinimoog" parameters={{}} onParamChange={() => undefined} instrumentId={1} />);
    const canvas = container.querySelector('canvas') as HTMLCanvasElement;
    expect(canvas.getAttribute('aria-label')).toBe('Minimoog Model D front panel');
    await waitFor(() => expect(canvas.style.display).toBe('block'), { timeout: 30000 });
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: canvas.width, height: canvas.height }) as DOMRect;
    const scale = canvas.width / 1294;
    const view = m as View;

    const index = at('emphasis');
    const before = lemusValues(MACHINE, undefined)[index];
    const [x, y] = place(view, 'emphasis').map((v) => v * scale);
    const send = (target: EventTarget, type: string, dy: number, buttons: number) =>
      target.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y + dy, buttons, bubbles: true }));
    send(canvas, 'pointerdown', 0, 1); send(document, 'pointermove', -20, 1); send(document, 'pointermove', -40, 1); send(document, 'pointerup', -40, 0);
    await waitFor(() => expect(lemusOf()?.params[index]).not.toBe(before));
    expect(lemusOf()?.params.length).toBe(MACHINE.params.length);
    expect(lemusOf()?.params[index]).toBeCloseTo(view._lemus_ui_get_param(index), 4);

    const params = [...(lemusOf()?.params ?? [])];
    params[at('range1')] = 5;
    useInstrumentStore.getState().updateInstrument(1, { lemus: { params } });
    await waitFor(() => expect(view._lemus_ui_get_param(at('range1'))).toBe(5));
  }, 60000);

  it('the editor names every table row, plots five sections, links both sources and writes the whole config', () => {
    const changes: LemusConfig[] = [];
    const { container, getAllByText } = render(<MinimoogControls config={{}} onChange={(c) => changes.push(c)} />);
    for (const p of MACHINE.params) expect(getAllByText(p.name).length, p.key).toBeGreaterThan(0);
    expect(container.querySelectorAll('[data-lemus-plot]').length).toBe(5);
    expect(container.querySelector(`a[href="${LEMUS_SOURCE_URL}"]`)).not.toBeNull();
    expect(container.querySelector(`a[href="${DEVILBOX_SOURCE_URL}"]`)).not.toBeNull();
    expect(container.textContent).toContain('AGPL-3.0');
    expect(container.textContent).toContain('Not affiliated with Moog Music');
    const sync = at('filter_mod');
    fireEvent.click(container.querySelector(`[aria-label="${MACHINE.params[sync].name}"]`) as Element);
    expect(changes.at(-1)?.params.length).toBe(MACHINE.params.length);
    expect(changes.at(-1)?.params[sync]).toBe(1 - MACHINE.params[sync].def);
  });
});
