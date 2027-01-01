/**
 * The pixel looks draw every control 24 px high (owner 2026-12-13); on a phone the finger needs 44 px.
 * Measured 2027-01-01 in the TFMX, FT2 and AHX looks at 390 x 660 and 660 x 390: the touch area of every such
 * control was its drawn box (25 px by elementFromPoint), a tap 10 px above or below hit the row, a heading, the
 * pattern canvas or the neighbour. Nothing in the stylesheets gave more.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installTouchArea, touchBoxAt, touchTargetAt } from '../touchArea';

const box = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height });

describe('which drawn box takes a tap', () => {
  it('a 24 px control alone takes 10 px above and below, and no more', () => {
    const b = [box(100, 100, 90, 24)];
    expect(touchBoxAt(140, 90, b)).toBe(0);
    expect(touchBoxAt(140, 134, b)).toBe(0);
    expect(touchBoxAt(140, 89, b)).toBe(-1);
    expect(touchBoxAt(140, 135, b)).toBe(-1);
    // 90 px wide: nothing to the sides
    expect(touchBoxAt(99, 112, b)).toBe(-1);
  });

  it('a control narrower than 44 px grows in width too', () => {
    const b = [box(100, 100, 24, 24)];
    expect(touchBoxAt(90, 112, b)).toBe(0);
    expect(touchBoxAt(134, 112, b)).toBe(0);
    expect(touchBoxAt(89, 112, b)).toBe(-1);
  });

  it('two rows 4 px apart share the gap in halves, and never reach into each other', () => {
    const rows = [box(0, 100, 120, 24), box(0, 128, 120, 24)];
    expect(touchBoxAt(60, 125, rows)).toBe(0);
    expect(touchBoxAt(60, 127, rows)).toBe(1);
    // 10 px above the lower row lies inside the upper one: that is the upper row's own tap, not ours to move
    expect(touchBoxAt(60, 118, rows)).toBe(0);
    expect(touchBoxAt(60, 95, rows)).toBe(0);
    expect(touchBoxAt(60, 160, rows)).toBe(1);
  });

  it('a control of full size has no area outside itself, and keeps a small neighbour out of its side of the gap', () => {
    const pair = [box(0, 0, 100, 44), box(0, 50, 100, 24)];
    expect(touchBoxAt(50, 46, pair)).toBe(-1);
    expect(touchBoxAt(50, 48, pair)).toBe(1);
  });
});

describe('a tap beside a small control on a phone in a pixel look', () => {
  let out: () => void;
  let button: HTMLButtonElement;
  let other: HTMLButtonElement;
  let canvas: HTMLCanvasElement;
  let row: HTMLDivElement;
  const seen: string[] = [];
  const rects = new Map<Element, ReturnType<typeof box>>();

  const place = (el: Element, b: ReturnType<typeof box>) => {
    rects.set(el, b);
    el.getBoundingClientRect = () => ({ ...b, x: b.left, y: b.top, width: b.right - b.left, height: b.bottom - b.top, toJSON: () => b }) as DOMRect;
  };
  /** A real finger: trusted events on whatever lies under the point, as the browser sends them. */
  const trusted = (type: string, target: Element, x: number, y: number) => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
    Object.defineProperty(e, 'isTrusted', { value: true });
    Object.defineProperty(e, 'pointerType', { value: 'touch' });
    Object.defineProperty(e, 'pointerId', { value: 7 });
    Object.defineProperty(e, 'isPrimary', { value: true });
    target.dispatchEvent(e);
    return e;
  };
  const tap = (x: number, y: number) => {
    const under = document.elementFromPoint(x, y)!;
    for (const type of ['pointerdown', 'touchstart', 'pointerup', 'touchend', 'mousedown', 'mouseup', 'click']) trusted(type, under, x, y);
  };

  beforeEach(() => {
    seen.length = 0;
    rects.clear();
    document.body.innerHTML = '<div id="row"><button id="a">Panels</button><button id="b">Edit</button></div><canvas id="grid"></canvas>';
    row = document.getElementById('row') as HTMLDivElement;
    button = document.getElementById('a') as HTMLButtonElement;
    other = document.getElementById('b') as HTMLButtonElement;
    canvas = document.getElementById('grid') as HTMLCanvasElement;
    place(row, box(0, 0, 390, 60));
    place(button, box(10, 18, 90, 24));
    place(other, box(104, 18, 30, 24));
    place(canvas, box(0, 60, 390, 300));
    // the topmost of the placed elements under the point, as a browser answers
    document.elementFromPoint = (x: number, y: number) => {
      for (const el of [button, other, canvas, row]) {
        const r = rects.get(el)!;
        if (x >= r.left && x < r.right && y >= r.top && y < r.bottom) return el;
      }
      return document.body;
    };
    for (const el of [button, other, canvas, row]) {
      for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click']) {
        el.addEventListener(type, (e) => seen.push(`${el.id || el.tagName}:${type}:${(e as MouseEvent).detail}`));
      }
    }
    document.documentElement.setAttribute('data-format-treatments', 'pixelFont pixelGrid');
    document.documentElement.setAttribute('data-phone', '');
    out = installTouchArea(window);
  });
  afterEach(() => {
    out();
    document.documentElement.removeAttribute('data-format-treatments');
    document.documentElement.removeAttribute('data-phone');
    vi.restoreAllMocks();
  });

  it('8 px above the button presses the button, and the row under the finger hears nothing', () => {
    tap(50, 10);
    expect(seen.filter((s) => s.startsWith('a:'))).toEqual(['a:pointerdown:0', 'a:pointerup:0', 'a:mousedown:0', 'a:mouseup:0', 'a:click:1']);
    // the row hears only what bubbles up from the button, never a press of its own
    expect(seen.filter((s) => s.startsWith('row:')).length).toBe(5);
    expect(seen.some((s) => s.startsWith('b:'))).toBe(false);
    expect(touchTargetAt(50, 10)).toBe(button);
  });

  it('the gap between two buttons goes to the nearer drawn box', () => {
    // 4 px gap. The left button is 90 px wide and needs no more width: its half of the gap stays nobody's,
    // and the narrow button does not reach across it.
    expect(touchTargetAt(101, 30)).toBe(row);
    expect(touchTargetAt(103, 30)).toBe(other);
    // and 6 px right of the narrow one is still the narrow one: it grows to 44 px in width
    expect(touchTargetAt(140, 30)).toBe(other);
    expect(touchTargetAt(142, 30)).toBe(row);
  });

  it('the pattern canvas keeps its own area, right up to the button', () => {
    tap(50, 61);
    expect(seen.some((s) => s.startsWith('a:'))).toBe(false);
    expect(seen).toContain('grid:click:0');
    expect(touchTargetAt(50, 61)).toBe(canvas);
  });

  it('a tap on the button itself is left alone', () => {
    tap(50, 30);
    expect(seen.filter((s) => s.startsWith('a:'))).toEqual(['a:pointerdown:0', 'a:pointerup:0', 'a:mousedown:0', 'a:mouseup:0', 'a:click:0']);
  });

  it('a finger that moves on is scrolling: the button is let go and not clicked', () => {
    trusted('pointerdown', row, 50, 10);
    const cancelled = vi.fn();
    button.addEventListener('pointercancel', cancelled);
    trusted('pointermove', row, 50, 40);
    trusted('pointerup', row, 50, 40);
    trusted('click', row, 50, 40);
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(seen.some((s) => s.startsWith('a:click'))).toBe(false);
  });

  it('a disabled button, and a button under something else, take nothing', () => {
    button.disabled = true;
    expect(touchTargetAt(50, 10)).toBe(row);
    button.disabled = false;
    const sheet = document.createElement('div');
    document.body.appendChild(sheet);
    const under = document.elementFromPoint;
    document.elementFromPoint = (x: number, y: number) => (y >= 15 ? sheet : under(x, y));
    expect(touchTargetAt(50, 10)).toBe(row);
  });

  it('only on a phone, and only in a pixel look', () => {
    document.documentElement.removeAttribute('data-phone');
    expect(touchTargetAt(50, 10)).toBe(row);
    document.documentElement.setAttribute('data-phone', '');
    document.documentElement.setAttribute('data-format-treatments', 'bevel');
    expect(touchTargetAt(50, 10)).toBe(row);
    tap(50, 10);
    expect(seen.some((s) => s.startsWith('a:'))).toBe(false);
  });

  it('the app installs it', () => {
    expect(readFileSync('src/components/layout/AppLayout.tsx', 'utf8')).toMatch(/useEffect\(\(\) => installTouchArea\(\), \[\]\)/);
  });
});
