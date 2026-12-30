/** The shipped build of a lemus machine's own panel in node: it loads, answers the pointer and tells what moved. */
import { readFileSync } from 'node:fs';
import { expect } from 'vitest';
import type { LemusMachine } from '../machine';

export const page = window as unknown as Record<string, unknown>;
const LEFT = 16;

export type View = Record<string, (...args: number[]) => number> & {
  HEAPU8: Uint8Array;
  ccall: (name: string, returns: string, types: string[], args: unknown[]) => number;
};

export async function loadPanel(id: string, factory: string): Promise<View> {
  Object.assign(process, { type: 'renderer' }); // see pluginViewsRestWhenIdle.test.ts
  const create = new Function('process', `${readFileSync(`public/lemus-ui/${id}.js`, 'utf8')}\nreturn ${factory};`)() as (o: object) => Promise<View>;
  return create({ wasmBinary: readFileSync(`public/lemus-ui/${id}.wasm`), print: () => {}, printErr: () => {} });
}

/** Where a part is on the panel now; null: not shown in this view */
export function placeOf(m: View, part: string): [number, number] | null {
  const [x, y] = new Float32Array(m.HEAPU8.buffer, m.ccall('lemus_ui_place', 'number', ['string'], [part]), 2);
  return x < 0 ? null : [x, y];
}

export async function openPanel(machine: LemusMachine, factory: string) {
  const m = await loadPanel(machine.module ?? machine.id, factory);
  const moved: Array<[number, number]> = [];
  const notes: Array<[string, number]> = [];
  page._lemusUIParamCallback = (index: number, value: number) => moved.push([index, value]);
  page._lemusUIMidiCallback = (type: string, midi: number) => notes.push([type, midi]);
  m._lemus_ui_init();
  machine.params.forEach((p, i) => m._lemus_ui_set_param(i, p.def));
  const settle = () => { for (let i = 0; i < 20; i++) m._lemus_ui_tick(); };
  settle();
  const place = (part: string): [number, number] => {
    const at = placeOf(m, part);
    expect(at, `${part} is shown`).not.toBeNull();
    return at!;
  };
  const down = (x: number, y: number) => { m._lemus_ui_on_mouse_move(x, y, 0); m._lemus_ui_on_mouse_down(x, y, LEFT); };
  const drag = (x: number, y: number) => m._lemus_ui_on_mouse_move(x, y, LEFT);
  const up = (x: number, y: number) => m._lemus_ui_on_mouse_up(x, y, 0);
  const click = (x: number, y: number) => { down(x, y); up(x, y); };
  return { m, moved, notes, settle, place, down, drag, up, click };
}
export type OpenPanel = Awaited<ReturnType<typeof openPanel>>;

/** Takes every row of the table as it is and reports none of them back */
export function checkPanelTakesTable(machine: LemusMachine, { m, moved }: OpenPanel): void {
  expect(m._lemus_ui_get_param_count()).toBe(machine.params.length);
  expect(m._lemus_ui_unmapped_controls()).toBe(0);
  machine.params.forEach((p, i) => {
    for (const value of [p.min, p.max, p.def]) {
      m._lemus_ui_set_param(i, value);
      expect(m._lemus_ui_get_param(i), `${p.key} ${value}`).toBeCloseTo(value, 3);
    }
  });
  expect(moved).toEqual([]);
}

/** Every row moves from its own place, in the view that shows it. `along`: rows that others turn with them. */
export function checkEveryPlaceMoves(machine: LemusMachine, panel: OpenPanel, views: readonly string[], along: readonly string[] = []): void {
  const { m, moved, place, down, drag, up, click, settle } = panel;
  const left = new Set(machine.params.keys());
  for (const view of ['front', ...views]) {
    if (view !== 'front') { click(...place(view)); settle(); }
    for (const index of [...left]) {
      const p = machine.params[index], at = placeOf(m, `value:${index}`);
      if (!at) continue;
      left.delete(index);
      moved.length = 0;
      const [x, y] = at;
      const tries: Array<() => void> = [
        () => click(x, y),
        // A lever or slide goes to the side that is clicked
        () => click(x + 8, y),
        () => click(x - 8, y),
        () => { down(x, y); drag(x, y - 15); drag(x, y - 40); up(x, y - 40); },
        () => { down(x, y); drag(x, y + 15); drag(x, y + 40); up(x, y + 40); },
        () => { down(x, y); drag(x + 10, y); drag(x + 30, y); up(x + 30, y); },
        () => { down(x, y); drag(x - 10, y); drag(x - 30, y); up(x - 30, y); },
      ];
      for (const attempt of tries) { if (moved.some(([i]) => i === index)) break; attempt(); }
      expect(moved.map(([i]) => i), `${p.key} moves`).toContain(index);
      const others = moved.filter(([i]) => i !== index && !along.includes(machine.params[i].key)).map(([i]) => machine.params[i].key);
      expect(others, `${p.key} moves nothing else`).toEqual([]);
      for (const [i, value] of moved) {
        const q = machine.params[i];
        // The panel's numbers are floats: the end of a range is the float next to the table's
        expect(value, q.key).toBeGreaterThanOrEqual(Math.fround(q.min));
        expect(value, q.key).toBeLessThanOrEqual(Math.fround(q.max));
      }
      m._lemus_ui_set_param(index, p.def);
      settle();
    }
    if (view !== 'front') { click(...place(view)); settle(); }
  }
  expect([...left].map((i) => machine.params[i].key), 'shown nowhere').toEqual([]);
}
