/**
 * Two faults seen in the picture of the DX7 without its ROM (1 January 2027).
 * The frame of a plugin window is as high as the room from its top to the end of the editor's scrolling box. The
 * ROM line above it went away, the frame moved up and kept the old height: an empty strip under the picture. And on
 * a touch screen wide enough for two columns the frame sat in the first column, half the width black beside it.
 */
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => ({ isPhone: true, isCoarsePointer: true, width: 390, height: 660 }) }));

import { FaceplateTouchFrame } from '../FaceplateTouchFrame';

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** The editor's scrolling box ends at 600; the frame starts at `top`. */
function open(top: { at: number }, line: boolean) {
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.dataset.box !== undefined ? 500 : 0; });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const y = this.dataset.box !== undefined ? 100 : this.dataset.faceplateFrame !== undefined ? top.at : 0;
    return { top: y, bottom: this.dataset.box !== undefined ? 600 : y, left: 0, right: 0, width: 0, height: 0, x: 0, y, toJSON: () => ({}) };
  });
  const view = (withLine: boolean) => (
    <div data-box="" style={{ overflowY: 'auto' }}>
      {withLine && <div data-line="">The ROM is missing.</div>}
      <div data-around=""><FaceplateTouchFrame pluginWindow="test-room" openScale={1.7}><canvas width={866} height={674} /></FaceplateTouchFrame></div>
    </div>
  );
  const { container, rerender } = render(view(line));
  return { frame: container.querySelector<HTMLElement>('[data-faceplate-frame]')!, container, show: (withLine: boolean) => rerender(view(withLine)) };
}

describe('the frame of a plugin window', () => {
  it('takes the room again when a line above it goes away, and gives it back when one comes', async () => {
    const top = { at: 286 };
    const { frame, show } = open(top, true);
    expect(frame.style.maxHeight).toBe('314px');
    // The line leaves: the frame starts 86 px higher, and neither it nor the picture changed its size
    top.at = 200;
    await act(async () => { show(false); await Promise.resolve(); });
    expect(frame.style.maxHeight, 'no empty strip under the picture').toBe('400px');
    top.at = 286;
    await act(async () => { show(true); await Promise.resolve(); });
    expect(frame.style.maxHeight, 'the end of the picture is not pushed out of the box').toBe('314px');
  });

  it('is told when a box around it changes its size', () => {
    const watched: Element[] = [];
    vi.stubGlobal('ResizeObserver', class { observe(el: Element) { watched.push(el); } disconnect() {} });
    const { container } = open({ at: 286 }, true);
    expect(watched).toContain(container.querySelector('[data-around]'));
    expect(watched).toContain(container.querySelector('[data-box]'));
  });

  it('takes the whole width of an editor laid out in columns; another panel keeps its column', () => {
    const { container } = open({ at: 286 }, false);
    expect(container.querySelector('[data-faceplate-touch]')!.className).toContain('[column-span:all]');
    cleanup();
    const other = render(<FaceplateTouchFrame><div /></FaceplateTouchFrame>);
    expect(other.container.querySelector('[data-faceplate-touch]')!.className).not.toContain('column-span');
  });
});
