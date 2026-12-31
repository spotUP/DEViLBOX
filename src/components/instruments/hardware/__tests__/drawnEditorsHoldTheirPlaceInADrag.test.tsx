/**
 * A drag on a drawn editor goes on as the hand moves, also when the page moves the canvas meanwhile.
 *
 * Seen 2026-12-30 on a new Odin2: the first value a knob stored made the Modulators panel appear above the
 * editor, the canvas slid 55 px down in the middle of the drag, the knob read that as 55 px of hand movement and
 * leapt from 0.04 to 0.75 and on to its end.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, waitFor, act } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@engine/ToneEngine', () => {
  const fake = new Proxy({}, { get: () => () => undefined });
  return { getToneEngine: () => fake, ToneEngine: { getInstance: () => fake } };
});

import { heldCanvasCoords } from '../heldCanvasCoords';
import { Odin2HardwareUI } from '../Odin2HardwareUI';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig } from '@typedefs/instrument';

const win = window as unknown as Record<string, unknown>;
const rect = (top: number): DOMRect => ({ left: 0, top, width: 390, height: 300, right: 390, bottom: top + 300, x: 0, y: top, toJSON: () => ({}) });

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    createImageData: () => ({ data: new Uint8ClampedArray(16) }), putImageData: () => {},
  } as unknown as null);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); delete win.createOdin2UIModule; });

describe('pointer place on a drawn editor', () => {
  const canvas = (top: () => number) => ({ width: 1200, height: 924, getBoundingClientRect: () => rect(top()) }) as unknown as HTMLCanvasElement;

  it('maps CSS pixels to canvas pixels', () => {
    const pointer = heldCanvasCoords();
    expect(pointer.coords(canvas(() => 158), { clientX: 195, clientY: 158 + 150 })).toEqual([600, 462]);
  });

  it('keeps the place of the press while the canvas slides away under a held pointer', () => {
    let top = 158;
    const c = canvas(() => top);
    const pointer = heldCanvasCoords();
    pointer.hold(c);
    const pressed = pointer.coords(c, { clientX: 48, clientY: 283 });
    top = 213; // the page put a 55 px row above the editor
    expect(pointer.coords(c, { clientX: 48, clientY: 283 })).toEqual(pressed);
    expect(pointer.coords(c, { clientX: 48, clientY: 273 })[1]).toBe(pressed[1] - 31); // 10 px of hand, nothing else
    pointer.letGo();
    // The next press finds the canvas where it now stands.
    expect(pointer.coords(c, { clientX: 48, clientY: 283 })[1]).toBe(Math.floor((283 - 213) * (924 / 300)));
  });

  it('every drawn editor reads its pointer through it, held at the press and let go at the release', () => {
    for (const name of ['Amsynth', 'Dexed', 'Helm', 'Monique', 'OBXf', 'Odin2', 'Surge']) {
      const source = readFileSync(join(process.cwd(), 'src/components/instruments/hardware', `${name}HardwareUI.tsx`), 'utf-8');
      expect(source, name).toContain('const [pointer] = useState(heldCanvasCoords);');
      expect(source, name).not.toMatch(/canvas\.getBoundingClientRect\(\);\s*\n\s*const scaleX/);
      const down = source.slice(source.indexOf('const onPointerDown = '), source.indexOf('const onPointerUp = '));
      expect(down, name).toMatch(/pointer\.hold\(canvas\);\s*const \[cx, cy\] = canvasCoords\(canvas, e\);/);
      // Taking the keyboard focus scrolled a half-hidden editor 54 px at the press: the press then met another control.
      expect(down, name).toContain('canvas.focus({ preventScroll: true });');
      expect(source, name).not.toContain('canvas.focus();');
      const up = source.slice(source.indexOf('const onPointerUp = '), source.indexOf('const onPointerMove = '));
      expect(up, name).toMatch(/const \[cx, cy\] = canvasCoords\(canvas, e\);\s*pointer\.letGo\(\);/);
    }
  });
});

describe('Odin2 editor: a drag while the page moves the canvas', () => {
  it('hands the editor the hand movement only', async () => {
    useInstrumentStore.setState({
      instruments: [{ id: 7, name: 'x', type: 'synth', synthType: 'Odin2', effects: [], volume: 0, pan: 0 } as unknown as InstrumentConfig],
      currentInstrumentId: 7,
    });
    const seen: Array<[string, number, number]> = [];
    const own: Record<string, unknown> = {
      HEAPU8: new Uint8Array(64),
      _odin2_ui_get_width: () => 1200,
      _odin2_ui_get_height: () => 924,
      _odin2_ui_init_scaled: () => { win._odin2ParamIds = ['fil1_res']; win._odin2UISelectors = {}; },
      _odin2_ui_on_mouse_down: (x: number, y: number) => seen.push(['down', x, y]),
      _odin2_ui_on_mouse_move: (x: number, y: number) => seen.push(['move', x, y]),
      _odin2_ui_on_mouse_up: (x: number, y: number) => seen.push(['up', x, y]),
    };
    win.createOdin2UIModule = () => Promise.resolve(new Proxy(own, { get: (t, p) => (p === 'then' ? undefined : p in t ? t[p as string] : () => 0) }));
    render(<Odin2HardwareUI instrumentId={7} />);
    await waitFor(() => expect(win._odin2UIParamCallback).toBeTypeOf('function'));
    const canvas = document.querySelector('canvas')!;
    let top = 158;
    canvas.getBoundingClientRect = () => rect(top);
    const pointer = (type: string, target: EventTarget, clientY: number, buttons: number) =>
      act(() => { target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 48, clientY, buttons })); });

    const focus = vi.spyOn(canvas, 'focus');
    pointer('pointerdown', canvas, 283, 1);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    pointer('pointermove', document, 280, 1);
    top = 213; // the first stored value opened the Modulators panel above the editor
    pointer('pointermove', document, 277, 1);
    pointer('pointerup', document, 277, 0);

    const y = (clientY: number) => Math.floor((clientY - 158) * (924 / 300));
    expect(seen).toEqual([['down', 147, y(283)], ['move', 147, y(280)], ['move', 147, y(277)], ['up', 147, y(277)]]);

    // A new press reads the canvas where it stands now.
    seen.length = 0;
    pointer('pointerdown', canvas, 283 + 55, 1);
    expect(seen).toEqual([['down', 147, y(283)]]);
    pointer('pointerup', document, 283 + 55, 0);
  });
});
