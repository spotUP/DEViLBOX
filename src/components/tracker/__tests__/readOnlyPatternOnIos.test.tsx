/**
 * On an iPhone or iPad a worker cannot draw the grid (WebGL2 hangs there without an error), so the read-only pattern
 * view (DJ deck, share review, remote view) draws it on the page itself. It was an empty box.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';

const started = vi.hoisted(() => ({ workers: 0 }));
vi.mock('@/workers/readonly-pattern.worker.ts?worker', () => ({
  default: class { onmessage = null; constructor() { started.workers++; } postMessage() {} terminate() {} },
}));

import '@stores';
import { ReadOnlyPatternCanvas } from '@/components/tracker/ReadOnlyPatternCanvas';
import type { Pattern } from '@/types';

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 60)); });
const cell = (note: number) => ({ note, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
const pattern = (note: number) => ({
  id: 'p', name: 'p', length: 4, channels: [{ id: 'c0', name: 'c0', rows: [0, 1, 2, 3].map((r) => cell(note + r)) }],
}) as unknown as Pattern;

describe('the read-only pattern view on iOS', () => {
  let texts: string[] = [];
  beforeEach(() => {
    texts = [];
    started.workers = 0;
    HTMLCanvasElement.prototype.transferControlToOffscreen = function () { return {}; } as never;
    globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as never;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      return new Proxy({ canvas: this } as Record<string, unknown>, {
        get: (o, k: string) => (k in o ? o[k] : k === 'fillText' ? (s: string) => { texts.push(s); } : () => undefined),
        set: (o, k: string, v) => { o[k] = v; return true; },
      });
    } as never);
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it.each([
    ['iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5],
    ['iPad that names itself a Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15', 5],
  ])('%s: shows the notes, follows a new pattern, and leaves nothing behind', async (_name, userAgent, touchPoints) => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
    Object.defineProperty(navigator, 'maxTouchPoints', { value: touchPoints, configurable: true });
    const { container, rerender, unmount } = render(<ReadOnlyPatternCanvas pattern={pattern(49)} currentRow={0} numChannels={1} />);
    await settle();
    expect(started.workers).toBe(0);
    expect(container.querySelectorAll('canvas')).toHaveLength(1);
    const notes = (list: string[]) => new Set(list.filter((t) => /^[A-G][-#]\d$/.test(t)));
    const first = notes(texts);
    expect(first.size).toBe(4);
    texts = [];
    rerender(<ReadOnlyPatternCanvas pattern={pattern(61)} currentRow={0} numChannels={1} />);
    await settle();
    expect(notes(texts).size).toBe(4);
    expect(notes(texts)).not.toEqual(first);
    const canvas = container.querySelector('canvas')!;
    unmount();
    expect(canvas.isConnected).toBe(false);
  });
});
