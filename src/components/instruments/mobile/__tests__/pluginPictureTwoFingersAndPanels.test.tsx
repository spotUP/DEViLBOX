/**
 * Owner 2027-01-01, on an iPhone, of Helm: "Maybe a button that pans/cycles between the panels and a way to
 * pan/zoom manually?" Two fingers zoom and move a plugin's picture without a mode, and a row steps through its panels.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => ({ isPhone: true, isCoarsePointer: true, width: 390, height: 660 }) }));

import { FaceplateTouchFrame } from '../FaceplateTouchFrame';
import { panelInView, panelView, pinchedPicture } from '../pluginPicture';
import { DX7_PICTURE, HELM_PICTURE, panelsOfPicture } from '../pluginPanels';
import { DEDICATED_UI_MAP, panelIsPluginWindow, pluginWindowPicture } from '../../hardware/HardwareUIWrapper';
import type { SynthType } from '@typedefs/instrument';
import { HOLD_MS, wirePicturePointers } from '../../hardware/picturePointers';

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('two fingers on the picture', () => {
  const from = { zoom: 1.3, left: 100, top: 50 };
  it('apart: the picture grows about the point between the fingers', () => {
    const at = pinchedPicture(from, { x: 195, y: 100, apart: 80 }, { x: 195, y: 100, apart: 160 }, 1, 8);
    expect(at.zoom).toBeCloseTo(2.6);
    // the point that was under the middle (100 + 195, 50 + 100 at 1.3) is under it still
    expect((at.left + 195) / at.zoom).toBeCloseTo((100 + 195) / 1.3);
    expect((at.top + 100) / at.zoom).toBeCloseTo((50 + 100) / 1.3);
  });
  it('both moved: the picture goes with them, and the scale stays', () => {
    const at = pinchedPicture(from, { x: 195, y: 100, apart: 80 }, { x: 135, y: 70, apart: 80 }, 1, 8);
    expect(at).toEqual({ zoom: 1.3, left: 160, top: 80 });
  });
  it('both at once, and never past the limits of the zoom buttons', () => {
    const at = pinchedPicture(from, { x: 195, y: 100, apart: 80 }, { x: 175, y: 120, apart: 120 }, 1, 8);
    expect(at.zoom).toBeCloseTo(1.95);
    expect((at.left + 175) / at.zoom).toBeCloseTo((100 + 195) / 1.3);
    expect(pinchedPicture(from, { x: 0, y: 0, apart: 80 }, { x: 0, y: 0, apart: 8 }, 1, 8).zoom).toBe(1);
    expect(pinchedPicture(from, { x: 0, y: 0, apart: 10 }, { x: 0, y: 0, apart: 900 }, 1, 8).zoom).toBe(8);
  });
});

describe('the panels of a picture', () => {
  const helm = HELM_PICTURE.panels;
  // Helm on a phone: 992 px of picture in a frame of 390 x 218, opened at 1.3 of its pixels
  const at = { nativeWidth: 992, frameWidth: 390, frameHeight: 218 };
  const open = (1.3 * 992) / 390;
  const most = (4 * 992) / 390;
  const px = (zoom: number) => (390 / 992) * zoom;

  it('are measured for the five windows, inside the picture and named once', () => {
    const windows = (Object.keys(DEDICATED_UI_MAP) as SynthType[]).filter(panelIsPluginWindow).sort();
    expect(windows).toEqual(['DX7', 'Helm', 'OBXf', 'Odin2', 'Surge']);
    expect(new Set(windows.map(pluginWindowPicture)).size).toBe(5);
    for (const key of windows) {
      const { size, panels } = pluginWindowPicture(key)!;
      expect(panels.length, key).toBeGreaterThan(9);
      expect(new Set(panels.map((p) => p.name)).size, key).toBe(panels.length);
      for (const p of panels) {
        expect(p.x >= 0 && p.y >= 0 && p.x + p.w <= size[0] && p.y + p.h <= size[1], `${key} ${p.name}`).toBe(true);
        expect(p.w >= 80 && p.h >= 40, `${key} ${p.name}`).toBe(true);
      }
    }
  });
  it('are left out when the picture has another size than the one measured', () => {
    expect(panelsOfPicture(HELM_PICTURE, 992, 734)).toBe(helm);
    expect(panelsOfPicture(HELM_PICTURE, 1200, 734)).toEqual([]);
    expect(panelsOfPicture(undefined, 992, 734)).toEqual([]);
  });
  it('a panel that is smaller than the frame is enlarged until it fits, and stands in the middle', () => {
    const stutter = helm.find((p) => p.name === 'Stutter')!; // 156 x 136
    const view = panelView(stutter, at, open, most);
    expect(px(view.zoom)).toBeCloseTo(218 / 136);
    expect(px(view.zoom)).toBeGreaterThan(1.3);
    // whole panel inside the frame
    const left = stutter.x * px(view.zoom) - view.left, top = stutter.y * px(view.zoom) - view.top;
    expect(left).toBeGreaterThanOrEqual(0);
    expect(left + stutter.w * px(view.zoom)).toBeLessThanOrEqual(390.01);
    expect(top).toBeCloseTo(0);
    expect(left).toBeCloseTo((390 - stutter.w * px(view.zoom)) / 2);
  });
  it('a panel larger than the frame keeps the scale its knobs need, and starts at its top left', () => {
    const lfos = helm.find((p) => p.name === 'LFOs')!; // 429 x 156
    const view = panelView(lfos, at, open, most);
    expect(px(view.zoom)).toBeCloseTo(1.3);
    expect(view.left).toBeCloseTo(lfos.x * 1.3);
    expect(view.top).toBeCloseTo(lfos.y * 1.3 - (218 - lfos.h * 1.3) / 2);
  });
  it('counts from where the canvas starts inside the frame (a line above it, DX7)', () => {
    const op4 = DX7_PICTURE.panels[3];
    const dx = { nativeWidth: 866, frameWidth: 374, frameHeight: 300, offsetX: 0, offsetY: 20 };
    const view = panelView(op4, dx, (1.7 * 866) / 374, 8);
    expect(view.top).toBeCloseTo(20 * view.zoom + op4.y * 1.7);
  });
  it('after a move by hand the name is that of the panel nearest the middle of the frame', () => {
    const filter = helm.findIndex((p) => p.name === 'Filter');
    const view = panelView(helm[filter], at, open, most);
    expect(panelInView(helm, at, view)).toBe(filter);
    // carried 330 px of picture to the right: the formant pad is under the middle
    expect(helm[panelInView(helm, at, { ...view, left: view.left + 330 * 1.3 })].name).toBe('Formant');
    expect(panelInView([], at, view)).toBe(-1);
  });
});

describe('the panel row of a plugin window', () => {
  const mount = () => {
    // jsdom lays nothing out: the frame is given the size of a phone's before it measures itself
    const isFrame = (el: HTMLElement) => el.hasAttribute('data-faceplate-frame');
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) { return isFrame(this) ? 390 : 0; });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return isFrame(this) ? 218 : 0; });
    const { container } = render(<FaceplateTouchFrame pluginWindow="Helm" openScale={1.3} picture={HELM_PICTURE}><canvas width={992} height={734} /></FaceplateTouchFrame>);
    const frame = container.querySelector<HTMLElement>('[data-faceplate-frame]')!;
    const canvas = container.querySelector('canvas')!;
    const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
    frame.getBoundingClientRect = () => box(0, 200, 390, 218);
    canvas.getBoundingClientRect = () => box(-frame.scrollLeft, 200 - frame.scrollTop, 390, 289);
    return { container, frame };
  };
  const name = (container: HTMLElement) => container.querySelector('[data-faceplate-panels]')?.children[1].textContent ?? '';

  it('stands before the zoom buttons: previous, the name of the panel, next; the five buttons stay as they were', () => {
    const { container } = mount();
    const marks = (el: Element) => [...el.children].map((child) => Object.keys((child as HTMLElement).dataset)[0]);
    expect(marks(container.querySelector('[data-faceplate-touch]')!).slice(0, 2)).toEqual(['faceplateRows', 'faceplateFrame']);
    const rows = container.querySelector('[data-faceplate-rows]')!;
    expect(marks(rows)).toEqual(['faceplatePanels', 'faceplateButtons']);
    // one row where both fit, two on an upright phone
    expect(rows.className).toContain('flex-wrap');
    expect(screen.getByRole('button', { name: 'Previous panel' }).className).toContain('min-h-[44px]');
    expect(screen.getByRole('button', { name: 'Next panel' }).className).toContain('min-w-[44px]');
    expect(name(container)).toContain('Patch and volume');
    expect([...container.querySelectorAll('[data-faceplate-buttons] button')].map((b) => b.textContent)).toEqual(['Zoom out', 'Zoom in', 'Fit width', 'Move', 'Keys']);
  });
  it('steps to the next panel and back, and goes round at both ends', () => {
    const { container, frame } = mount();
    const panels = HELM_PICTURE.panels;
    fireEvent.click(screen.getByRole('button', { name: 'Next panel' }));
    expect(name(container)).toContain(panels[1].name);
    // the Arpeggiator, 336 px wide at 1.3: larger than the frame, so at its left edge
    expect(frame.scrollLeft).toBeCloseTo(panels[1].x * 1.3, 0);
    fireEvent.click(screen.getByRole('button', { name: 'Previous panel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous panel' }));
    expect(name(container)).toContain(panels[panels.length - 1].name);
    fireEvent.click(screen.getByRole('button', { name: 'Next panel' }));
    expect(name(container)).toContain(panels[0].name);
  });
  it('is not there for a panel that is no plugin window, nor for a picture of a size nobody measured', () => {
    const { container } = render(<FaceplateTouchFrame><canvas width={992} height={734} /></FaceplateTouchFrame>);
    expect(container.querySelector('[data-faceplate-panels]')).toBeNull();
    cleanup();
    const other = render(<FaceplateTouchFrame pluginWindow="Helm" openScale={1.3} picture={HELM_PICTURE}><canvas width={500} height={300} /></FaceplateTouchFrame>);
    expect(other.container.querySelector('[data-faceplate-panels]')).toBeNull();
  });
});

describe('a second finger and the plugin under the first', () => {
  const setUp = () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div data-faceplate-frame><canvas></canvas><p>line</p></div><button id="out">x</button>';
    const canvas = document.querySelector('canvas')!;
    const heard: string[] = [];
    const say = (what: string) => (e: PointerEvent) => heard.push(`${what} ${e.clientX},${e.clientY}`);
    const off = wirePicturePointers(canvas, { down: say('down'), move: say('move'), up: say('up') });
    const send = (type: string, target: Element, id: number, x: number, y: number, pointerType = 'touch') => {
      const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
      Object.defineProperty(e, 'pointerId', { value: id });
      Object.defineProperty(e, 'pointerType', { value: pointerType });
      target.dispatchEvent(e);
    };
    return { canvas, heard, off, send };
  };

  it('one finger turns a knob: the press is handed on when the finger moves, at the place it pressed', () => {
    const { canvas, heard, off, send } = setUp();
    send('pointerdown', canvas, 1, 100, 100);
    expect(heard).toEqual([]);
    send('pointermove', document.body, 1, 101, 100);
    expect(heard, 'under 3 px: not yet a turn').toEqual([]);
    send('pointermove', document.body, 1, 100, 90);
    send('pointerup', document.body, 1, 100, 80);
    expect(heard).toEqual(['down 100,100', 'move 100,90', 'up 100,80']);
    off();
  });
  it('a tap is a press and a release; a finger that rests is pressed after a moment', () => {
    const { canvas, heard, off, send } = setUp();
    send('pointerdown', canvas, 1, 50, 60);
    send('pointerup', canvas, 1, 50, 60);
    expect(heard).toEqual(['down 50,60', 'up 50,60']);
    heard.length = 0;
    send('pointerdown', canvas, 2, 70, 70);
    vi.advanceTimersByTime(HOLD_MS - 1);
    expect(heard).toEqual([]);
    vi.advanceTimersByTime(2);
    expect(heard).toEqual(['down 70,70']);
    off();
  });
  it('a second finger that lands at once: the plugin never hears of the first, nor of anything until all are lifted', () => {
    const { canvas, heard, off, send } = setUp();
    send('pointerdown', canvas, 1, 100, 100);
    send('pointerdown', canvas, 2, 180, 120);
    vi.advanceTimersByTime(500);
    send('pointermove', document.body, 1, 60, 60);
    send('pointermove', document.body, 2, 220, 160);
    send('pointerup', document.body, 2, 220, 160);
    // one finger is still down: it does not begin to turn what is under it now
    send('pointermove', document.body, 1, 20, 20);
    send('pointerup', document.body, 1, 20, 20);
    expect(heard).toEqual([]);
    // a new finger after that turns again
    send('pointerdown', canvas, 3, 10, 10);
    send('pointerup', canvas, 3, 10, 10);
    expect(heard).toEqual(['down 10,10', 'up 10,10']);
    off();
  });
  it('a second finger that lands while the first turns a knob: the knob is put back where it was pressed and let go', () => {
    const { canvas, heard, off, send } = setUp();
    send('pointerdown', canvas, 1, 100, 100);
    send('pointermove', document.body, 1, 100, 70);
    send('pointerdown', document.querySelector('p')!, 2, 200, 130);
    expect(heard).toEqual(['down 100,100', 'move 100,70', 'move 100,100', 'up 100,100']);
    send('pointermove', document.body, 1, 100, 20);
    send('pointerup', document.body, 1, 100, 20);
    send('pointerup', document.body, 2, 200, 130);
    expect(heard.length).toBe(4);
    off();
  });
  it('a finger outside the picture is nobody\'s second finger', () => {
    const { canvas, heard, off, send } = setUp();
    send('pointerdown', document.getElementById('out')!, 1, 300, 300);
    send('pointerdown', canvas, 2, 100, 100);
    send('pointermove', document.body, 2, 100, 80);
    expect(heard).toEqual(['down 100,100', 'move 100,80']);
    off();
  });
  it('a mouse is handed on as before: the press on the canvas, every move, the release anywhere', () => {
    const { canvas, heard, off, send } = setUp();
    send('pointermove', document.body, 1, 5, 5, 'mouse');
    send('pointerdown', canvas, 1, 10, 10, 'mouse');
    send('pointermove', document.body, 1, 11, 10, 'mouse');
    send('pointerup', document.body, 1, 11, 10, 'mouse');
    send('pointerdown', document.getElementById('out')!, 1, 300, 300, 'mouse');
    expect(heard).toEqual(['move 5,5', 'down 10,10', 'move 11,10', 'up 11,10']);
    off();
    send('pointermove', document.body, 1, 5, 5, 'mouse');
    expect(heard.length).toBe(4);
  });
  it('is the pointer wiring of all five plugin views', async () => {
    const { readFileSync } = await import('node:fs');
    for (const view of ['Helm', 'OBXf', 'Surge', 'Dexed', 'Odin2']) {
      const src = readFileSync(`src/components/instruments/hardware/${view}HardwareUI.tsx`, 'utf8');
      expect(src, view).toContain('wirePicturePointers(canvas, { down: onPointerDown, move: onPointerMove, up: onPointerUp })');
      expect(src, view).not.toMatch(/document\.addEventListener\('pointermove'/);
    }
  });
});
