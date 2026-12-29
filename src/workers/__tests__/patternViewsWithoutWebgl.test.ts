// @vitest-environment node
/**
 * Chrome with graphics acceleration off gives no WebGL2: the DJ deck and other read-only pattern
 * views stayed blank. A context lost for good left both grids blank. Each now ends in the real
 * Canvas2D renderer, on a fresh canvas when the old one already held a WebGL2 context.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

let glBreaks = false;
vi.mock('@/engine/renderer/TrackerGLRenderer', () => ({
  TrackerGLRenderer: class {
    constructor(canvas: FakeCanvas) {
      if (!canvas.getContext('webgl2')) throw new Error('no WebGL2');
      if (glBreaks) throw new Error('shader');
    }
    resize() {}
    render() { return true; }
    refreshFont() {}
  },
}));

/** Keeps its first context type for life, as a real canvas does. */
class FakeCanvas extends EventTarget {
  width = 0; height = 0;
  texts: string[] = [];
  private kind: string | null = null;
  private readonly types: string[];
  constructor(types: string[]) { super(); this.types = types; }
  getContext(type: string): unknown {
    if (!this.types.includes(type) || (this.kind && this.kind !== type)) return null;
    this.kind = type;
    const own: Record<string, unknown> = { canvas: this };
    return new Proxy(own, {
      get: (o, k) => (k in o ? o[k as string]
        : k === 'fillText' ? (s: string) => { this.texts.push(s); }
        : k === 'measureText' ? () => ({ width: 10 }) : () => undefined),
      set: (o, k, v) => { o[k as string] = v; return true; },
    });
  }
}

const frames: FrameRequestCallback[] = [];
const replies: string[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  frames.length = 0; replies.length = 0; glBreaks = false;
  vi.resetModules();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  globalThis.self = globalThis as unknown as Window & typeof globalThis;
  globalThis.postMessage = ((m: { type: string }) => { replies.push(m.type); }) as never;
  globalThis.requestAnimationFrame = (cb) => { frames.push(cb); return frames.length; };
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const post = (data: unknown) => (self.onmessage as (e: { data: unknown }) => void)({ data });
const runFrames = () => { for (let i = 0; i < 40 && frames.length; i++) frames.shift()!(i * 16); };
const notes = (c: FakeCanvas) => c.texts.filter((s) => /^[A-G][-#]\d/.test(s)).length;

const layout = { offsets: [40], widths: [200], totalWidth: 200 };
const cell = { note: 49, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
const pattern = { id: 'p', length: 4, channels: [{ id: 'c', effectCols: 1, rows: [cell, cell, cell, cell] }] };
const theme = new Proxy({}, { get: (_o, k) => (k === 'font' || k === 'instrumentColors' ? undefined : '#000000') });

const views = [
  { name: 'read-only view', load: () => import('@/workers/readonly-pattern.worker'), size: { type: 'resize', w: 320, h: 240, dpr: 2, scale: 1 },
    init: { width: 300, height: 200, pattern, currentRow: 0, isPlaying: false, layout, showVolume: true } },
  { name: 'pattern editor', load: () => import('@/workers/tracker-render.worker'),
    size: { type: 'layout', w: 320, h: 240, referenceH: 240, dpr: 2, scale: 1, channelLayout: layout, uiState: { columnVisibility: {}, trackerVisualBg: false, rowHeight: 24, bookmarks: [] } },
    init: {
      width: 300, height: 200, uiState: { columnVisibility: {}, trackerVisualBg: false, rowHeight: 24, bookmarks: [] },
      patterns: [pattern], currentPatternIndex: 0, selection: null, channelLayout: layout, scale: 1,
      cursor: { rowIndex: 0, channelIndex: 0, columnType: 'note', digitIndex: 0 },
    } },
];

describe.each(views)('$name without WebGL2', ({ load, init, size }) => {
  const start = async (canvas: FakeCanvas) => {
    await load();
    post({ type: 'init', canvas, dpr: 1, theme, ...init });
    runFrames();
  };

  it('draws its notes when the browser gives no WebGL2, on the canvas it has', async () => {
    const canvas = new FakeCanvas(['2d']);
    await start(canvas);
    expect(notes(canvas)).toBe(4);
    expect(replies).toContain('ready');
    expect(replies).not.toContain('need-canvas');
    expect(frames).toHaveLength(0); // idle again
  });

  it('draws them at the current size on a fresh canvas when a lost context never comes back', async () => {
    const canvas = new FakeCanvas(['webgl2', '2d']);
    await start(canvas);
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    post(size);
    vi.advanceTimersByTime(10_000);
    expect(replies.filter((r) => r === 'need-canvas')).toHaveLength(1);
    const fresh = new FakeCanvas(['webgl2', '2d']);
    post({ type: 'canvas', canvas: fresh });
    runFrames();
    expect(notes(fresh)).toBe(4);
    expect([fresh.width, fresh.height]).toEqual([640, 480]);
    canvas.dispatchEvent(new Event('webglcontextrestored')); // too late: the old canvas is off the page
    fresh.texts.length = 0;
    post(size);
    runFrames();
    expect(notes(fresh)).toBe(4);
  });

  it('stays on WebGL when the context comes back in time', async () => {
    const canvas = new FakeCanvas(['webgl2', '2d']);
    await start(canvas);
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    vi.advanceTimersByTime(500);
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    vi.advanceTimersByTime(10_000);
    expect(replies).not.toContain('need-canvas');
  });

  it('asks for a fresh canvas when WebGL2 breaks after the context was made', async () => {
    glBreaks = true;
    await start(new FakeCanvas(['webgl2', '2d']));
    expect(replies).toContain('need-canvas');
    const fresh = new FakeCanvas(['webgl2', '2d']);
    post({ type: 'canvas', canvas: fresh });
    runFrames();
    expect(notes(fresh)).toBe(4);
  });
});

describe('pattern editor while a song plays', () => {
  const play = (row: number) => post({ type: 'playback', row, smoothOffset: 0, patternIndex: 0, isPlaying: true });
  const start = async (canvas: FakeCanvas) => {
    await views[1].load();
    post({ type: 'init', canvas, dpr: 1, theme, ...views[1].init });
    runFrames();
  };

  // Owner 2026-12-29, 150 % CPU while a song plays: without WebGL2 the worker rastered the whole grid on every
  // display frame (120 a second), whatever the page sent.
  it('without WebGL2 draws one frame per playback message and sleeps between them', async () => {
    const canvas = new FakeCanvas(['2d']);
    await start(canvas);
    play(1);
    runFrames();
    expect(frames).toHaveLength(0);
    canvas.texts.length = 0;
    play(2);
    runFrames();
    expect(notes(canvas)).toBeGreaterThan(0);
    expect(notes(canvas)).toBeLessThanOrEqual(4); // one frame of a four row pattern
    expect(frames).toHaveLength(0);
  });

  it('with WebGL2 keeps drawing every display frame', async () => {
    await start(new FakeCanvas(['webgl2', '2d']));
    play(1);
    runFrames();
    expect(frames).toHaveLength(1);
  });
});
