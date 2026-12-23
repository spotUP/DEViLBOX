// @vitest-environment node
/** A frame the renderer turned down because the GPU was busy is drawn later, also when nothing else wakes the idle worker. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

let refuse = 0;
let asked = 0;
const translucent: unknown[] = [];
vi.mock('@/engine/renderer/TrackerGLRenderer', () => ({
  TrackerGLRenderer: class {
    constructor(_c: unknown, t: unknown) { translucent.push(t); }
    resize() {}
    render() { asked++; return refuse-- <= 0; }
    refreshFont() {}
  },
}));
vi.mock('@/engine/renderer/TrackerCanvas2DRenderer', () => ({ TrackerCanvas2DRenderer: class {} }));

const frames: FrameRequestCallback[] = [];
const replies: Array<{ type: string }> = [];
beforeEach(() => {
  frames.length = 0; replies.length = 0; translucent.length = 0; asked = 0; refuse = 3;
  vi.resetModules();
  globalThis.self = globalThis as unknown as Window & typeof globalThis;
  globalThis.postMessage = ((m: { type: string }) => { replies.push(m); }) as never;
  globalThis.requestAnimationFrame = (cb) => { frames.push(cb); return frames.length; };
});
const post = (data: unknown) => (self.onmessage as (e: { data: unknown }) => void)({ data });
const runFrames = () => { for (let i = 0; i < 40 && frames.length; i++) frames.shift()!(i * 16); };
const drawn = () => replies.filter((m) => m.type === 'drawn').length;
const layout = { offsets: [40], widths: [160], totalWidth: 160 };

const editor = (trackerVisualBg: boolean) => ({
  type: 'init', canvas: new EventTarget(), dpr: 1, width: 800, height: 600, theme: { bg: '#000000' },
  uiState: { columnVisibility: {}, trackerVisualBg, rowHeight: 24, bookmarks: [] },
  patterns: [], currentPatternIndex: 0, selection: null, channelLayout: layout, scale: 1,
  cursor: { rowIndex: 0, channelIndex: 0, columnType: 'note', digitIndex: 0 },
});

describe('grid workers on a busy GPU', () => {
  it('the pattern editor asks again until the frame is drawn, and only then reports it', async () => {
    await import('@/workers/tracker-render.worker');
    post(editor(false));
    for (let i = 0; i < 3; i++) { frames.shift()!(i); expect(drawn()).toBe(0); }
    runFrames();
    expect(asked).toBe(4);
    expect(drawn()).toBe(1);
    expect(frames).toHaveLength(0);
  });

  it('a read-only pattern view asks again until the frame is drawn', async () => {
    await import('@/workers/readonly-pattern.worker');
    post({ type: 'init', canvas: new EventTarget(), dpr: 1, width: 300, height: 200, theme: { bg: '#000000' }, pattern: null, currentRow: 0, isPlaying: false, layout, showVolume: true });
    runFrames();
    expect(asked).toBe(4);
    expect(frames).toHaveLength(0);
  });

  it('the pattern editor is translucent only with the visual background', async () => {
    await import('@/workers/tracker-render.worker');
    post(editor(false));
    post(editor(true));
    expect(translucent).toEqual([false, true]);
  });
});
