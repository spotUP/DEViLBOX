/** A grid worker that lost WebGL for good asks for a fresh canvas: the view swaps its element in place and hands it over. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';

const { workers, FakeWorker } = vi.hoisted(() => {
  const workers: Array<{ onmessage: ((e: { data: unknown }) => void) | null; got: Array<{ type: string; canvas?: unknown }> }> = [];
  class FakeWorker {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    got: Array<{ type: string; canvas?: unknown }> = [];
    constructor() { workers.push(this); }
    postMessage(m: { type: string }) { this.got.push(m); }
    terminate() {}
  }
  return { workers, FakeWorker };
});
vi.mock('@/workers/readonly-pattern.worker.ts?worker', () => ({ default: FakeWorker }));
vi.mock('@/workers/tracker-render.worker.ts?worker', () => ({ default: FakeWorker }));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => new Proxy({}, { get: () => () => Promise.resolve() }) }));
vi.mock('@/engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => new Proxy({}, { get: (_t, k) => (k === 'isPlaying' ? () => false : () => undefined) }),
  peekTrackerReplayer: () => null,
}));

import '@stores';
import { PatternEditorCanvas } from '@/components/tracker/PatternEditorCanvas';
import { ReadOnlyPatternCanvas } from '@/components/tracker/ReadOnlyPatternCanvas';

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 60)); });

describe('a view whose worker lost WebGL for good', () => {
  beforeEach(() => {
    HTMLCanvasElement.prototype.transferControlToOffscreen = function (this: HTMLCanvasElement) { return { of: this }; } as never;
    globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as never;
    workers.length = 0;
  });
  afterEach(cleanup);

  it.each([
    ['pattern editor', () => <PatternEditorCanvas />],
    ['read-only view', () => <ReadOnlyPatternCanvas pattern={null} currentRow={0} numChannels={4} />],
  ])('%s: one new canvas in the same place with the same look, removed on unmount', async (_name, view) => {
    const { container, unmount } = render(view());
    await settle();
    const worker = workers.find((w) => w.got.some((m) => m.type === 'init'))!;
    const old = (worker.got.find((m) => m.type === 'init')!.canvas as { of: HTMLCanvasElement }).of;
    const parent = old.parentElement!;
    const place = [...parent.children].indexOf(old);
    const count = container.querySelectorAll('canvas').length;
    await act(async () => { worker.onmessage!({ data: { type: 'need-canvas' } }); });
    const sent = worker.got.filter((m) => m.type === 'canvas');
    expect(sent).toHaveLength(1);
    const fresh = (sent[0].canvas as { of: HTMLCanvasElement }).of;
    expect(fresh).not.toBe(old);
    expect(old.isConnected).toBe(false);
    expect(parent.children[place]).toBe(fresh);
    expect(fresh.style.cssText).toBe(old.style.cssText);
    expect({ ...fresh.dataset }).toEqual({ ...old.dataset });
    expect(container.querySelectorAll('canvas')).toHaveLength(count);
    unmount();
    expect(fresh.isConnected).toBe(false);
  });
});
