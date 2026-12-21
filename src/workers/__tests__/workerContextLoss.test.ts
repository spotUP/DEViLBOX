// @vitest-environment node
/**
 * A lost WebGL context left the pattern editor blank for good, with only the
 * edge fade on top. Both grid workers must accept the loss, build a new
 * renderer at the current size and draw it, also while the loop is idle.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const made: Array<{ sizes: number[][]; draws: number }> = [];
vi.mock('@/engine/renderer/TrackerGLRenderer', () => ({
  TrackerGLRenderer: class {
    sizes: number[][] = [];
    draws = 0;
    constructor() { made.push(this); }
    resize(w: number, h: number, dpr: number) { this.sizes.push([w, h, dpr]); }
    render() { this.draws++; }
    refreshFont() {}
  },
}));
vi.mock('@/engine/renderer/TrackerCanvas2DRenderer', () => ({ TrackerCanvas2DRenderer: class {} }));

const frames: FrameRequestCallback[] = [];
beforeEach(() => {
  made.length = 0; frames.length = 0;
  vi.resetModules();
  globalThis.self = globalThis as unknown as Window & typeof globalThis;
  globalThis.postMessage = vi.fn() as never;
  globalThis.requestAnimationFrame = (cb) => { frames.push(cb); return frames.length; };
});
const post = (data: unknown) => (self.onmessage as (e: { data: unknown }) => void)({ data });
const runFrames = () => { for (let i = 0; i < 40 && frames.length; i++) frames.shift()!(i * 16); };

const layout = { offsets: [40], widths: [160], totalWidth: 160 };
const ui = {
  useHex: true, blankEmpty: false, showGhostPatterns: false,
  columnVisibility: { flag1: false, flag2: false, probability: false },
  trackerVisualBg: false, recordMode: false, rowHeight: 24,
  rowHighlightInterval: 4, rowSecondaryHighlightInterval: 16,
  showBeatLabels: false, noteDisplayOffset: 0, bookmarks: [],
};

function loseAndRestore(canvas: EventTarget): void {
  runFrames();
  expect(frames).toHaveLength(0); // idle: nothing but the restore can wake the loop
  const lost = new Event('webglcontextlost', { cancelable: true });
  canvas.dispatchEvent(lost);
  expect(lost.defaultPrevented).toBe(true);
  canvas.dispatchEvent(new Event('webglcontextrestored'));
  runFrames();
}

describe('grid workers after a lost WebGL context', () => {
  it('redraws the pattern editor at its current size', async () => {
    await import('@/workers/tracker-render.worker');
    const canvas = new EventTarget();
    post({
      type: 'init', canvas, dpr: 1, width: 800, height: 600, theme: { bg: '#000000' }, uiState: ui,
      patterns: [], currentPatternIndex: 0, selection: null, channelLayout: layout, scale: 1,
      cursor: { rowIndex: 0, channelIndex: 0, columnType: 'note', digitIndex: 0 },
    });
    post({ type: 'layout', w: 640, h: 480, referenceH: 480, dpr: 2, scale: 1, uiState: ui, channelLayout: layout });
    loseAndRestore(canvas);
    expect(made).toHaveLength(2);
    expect(made[1].sizes).toEqual([[640, 480, 2]]);
    expect(made[1].draws).toBeGreaterThan(0);
  });

  it('redraws a read-only pattern view at its current size', async () => {
    await import('@/workers/readonly-pattern.worker');
    const canvas = new EventTarget();
    post({
      type: 'init', canvas, dpr: 1, width: 300, height: 200, theme: { bg: '#000000' }, pattern: null,
      currentRow: 0, isPlaying: false, layout, showVolume: true,
    });
    post({ type: 'resize', w: 320, h: 240, dpr: 2 });
    loseAndRestore(canvas);
    expect(made).toHaveLength(2);
    expect(made[1].sizes).toEqual([[320, 240, 2]]);
    expect(made[1].draws).toBeGreaterThan(0);
  });
});
