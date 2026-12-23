/**
 * Chrome's GPU process hung and was killed while a song played: the pattern grid queued a full
 * redraw on every refresh, moved or not, whatever the GPU still had to do, and as a translucent
 * canvas that the window compositor blended each time. Counts the GL calls of the real renderer.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../glyph-atlas', async (importOriginal) => {
  const real = await importOriginal<typeof import('../glyph-atlas')>();
  return {
    ...real,
    buildGlyphAtlas: (_gl: unknown, _f: string, _s: number, rowH: number, dpr: number) => ({
      texture: {}, glyphLogicalWidth: 8, advance: 8, glyphLogicalHeight: rowH, atlasPixelWidth: 1, atlasPixelHeight: 1, dpr,
      lookup: new Map([...'0123456789ABCDEFG#-.'].map((c, i) => [c, { u0: i, v0: 0, u1: i + 1, v1: 1, logicalWidth: 8, logicalHeight: rowH }])),
    }),
  };
});

import { TrackerGLRenderer } from '../TrackerGLRenderer';
import type { TrackerRenderInput } from '../worker-types';

const UNSIGNALED = 0x9118;
const SIGNALED = 0x9119;

function setup(translucent?: boolean) {
  const count = { draws: 0, uploads: 0, clears: 0, overflows: 0, fences: 0 };
  const gpu = { status: SIGNALED as number | null };
  const options: Array<Record<string, unknown>> = [];
  const canvas = { width: 0, height: 0, getContext: (_k: string, o: Record<string, unknown>) => { options.push(o); return gl; } };
  let bound: { bytes: number } = { bytes: 0 };
  const known: Record<string, unknown> = {
    canvas, UNSIGNALED, SIGNALED,
    getShaderParameter: () => true, getProgramParameter: () => true,
    createBuffer: () => ({ bytes: 0 }),
    bindBuffer: (_t: number, b: { bytes: number }) => { bound = b; },
    bufferData: (_t: number, d: number | Float32Array) => { bound.bytes = typeof d === 'number' ? d : d.byteLength; if (frames) count.uploads++; },
    bufferSubData: (_t: number, at: number, _d: Float32Array, _o: number, floats: number) => {
      count.uploads++;
      if (at + floats * 4 > bound.bytes) count.overflows++;
    },
    drawArraysInstanced: () => { count.draws++; },
    clear: () => { count.clears++; },
    fenceSync: () => { count.fences++; return {}; },
    getSyncParameter: () => gpu.status,
  };
  let frames = false;
  const gl: unknown = new Proxy(known, {
    get: (t, p: string) => (p in t ? t[p] : /^[A-Z0-9_]+$/.test(p) ? 1 : () => ({})),
  });
  const r = new TrackerGLRenderer(canvas as unknown as OffscreenCanvas, translucent);
  r.resize(800, 600, 1);
  frames = true;
  return { r, count, gpu, options, canvas };
}

function input(smoothOffset = 0, channels = 4, over: Partial<TrackerRenderInput> = {}): TrackerRenderInput {
  const cell = { note: 49, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
  const offsets = Array.from({ length: channels }, (_, i) => 40 + i * 160);
  return {
    patterns: [{ id: 'p0', length: 64, channels: offsets.map((_, i) => ({ id: `c${i}`, effectCols: 2, rows: Array.from({ length: 64 }, () => cell) })) }],
    currentPatternIndex: 0, scrollX: 0,
    cursor: { rowIndex: 32, channelIndex: 0, columnType: 'note', digitIndex: 0 },
    selection: null,
    playback: { row: 32, smoothOffset, patternIndex: 0, isPlaying: false },
    theme: {
      accent: '#ff0000', accentSecondary: '#00ff00', accentGlow: 'rgba(255,0,0,0.2)', rowCurrent: '#222222',
      bg: '#000000', rowNormal: '#101010', rowHighlight: '#181818', rowSecondaryHighlight: '#202020',
      border: '#333333', trackerBorder: '#333333', textNote: '#ffffff', textNoteActive: '#ffffff',
      textMuted: '#888888', textInstrument: '#ffffff', textVolume: '#ffffff', textEffect: '#ffffff',
      lineNumber: '#888888', lineNumberHighlight: '#ffffff', selection: 'rgba(0,0,255,0.3)', bookmark: '#f59e0b',
    },
    ui: {
      useHex: true, blankEmpty: false, showGhostPatterns: false,
      columnVisibility: { flag1: false, flag2: false, probability: false },
      trackerVisualBg: false, recordMode: false, rowHeight: 24,
      rowHighlightInterval: 4, rowSecondaryHighlightInterval: 16,
      showBeatLabels: false, noteDisplayOffset: 0, bookmarks: [],
    },
    layout: { offsets, widths: offsets.map(() => 160), totalWidth: channels * 160 },
    dragOver: null,
    ...over,
  };
}

describe('GPU work of the pattern grid', () => {
  it('sends a grid that did not move only once', () => {
    const { r, count } = setup();
    const frame = input();
    for (let i = 0; i < 120; i++) r.render(frame);
    expect(count.clears).toBe(1);
    expect(count.draws).toBe(2);
    expect(count.uploads).toBe(2);
  });

  it('draws every frame of a scroll, with one upload per buffer', () => {
    const { r, count } = setup();
    for (let i = 0; i < 120; i++) r.render(input(i * 0.2));
    expect(count.clears).toBe(120);
    expect(count.draws).toBe(240);
    expect(count.uploads).toBe(240);
  });

  it('uploads once per buffer while a fade covers the text', () => {
    const { r, count } = setup();
    r.render(input(0, 4, { fade: 0.5 }));
    expect(count.draws).toBe(3); // rects, glyphs, fade
    expect(count.uploads).toBe(2);
  });

  it('stops sending while the GPU is behind, and goes on when it has caught up', () => {
    const { r, count, gpu } = setup();
    gpu.status = UNSIGNALED;
    const sent = Array.from({ length: 120 }, (_, i) => r.render(input(i * 0.2)));
    expect(count.clears).toBe(3);
    expect(sent.slice(0, 4)).toEqual([true, true, true, false]);
    gpu.status = SIGNALED;
    expect(r.render(input(1))).toBe(true);
    expect(count.clears).toBe(4);
  });

  it('goes on after a lost context, whose fences answer null', () => {
    const { r, gpu } = setup();
    gpu.status = null;
    for (let i = 0; i < 10; i++) expect(r.render(input(i))).toBe(true);
  });

  it('keeps the picture of a busy GPU at its old size until the new one is drawn', () => {
    const { r, gpu, canvas } = setup();
    gpu.status = UNSIGNALED;
    for (let i = 0; i < 3; i++) r.render(input(i));
    r.resize(640, 480, 2);
    r.render(input(4));
    expect([canvas.width, canvas.height]).toEqual([800, 600]);
    gpu.status = SIGNALED;
    r.render(input(4));
    expect([canvas.width, canvas.height]).toEqual([1280, 960]);
  });

  it('draws an unchanged grid again after a resize or a loaded font', () => {
    const { r, count } = setup();
    const frame = input();
    r.render(frame);
    r.resize(640, 600, 1);
    r.render(frame);
    expect(count.clears).toBe(2);
    r.refreshFont();
    r.render(frame);
    expect(count.clears).toBe(3);
  });

  it('never writes past the end of a GPU buffer on a very wide song', () => {
    const { r, count } = setup();
    r.resize(200 * 160, 1200, 1);
    r.render(input(0, 200));
    r.render(input(1, 200));
    expect(count.overflows).toBe(0);
    expect(count.draws).toBe(4);
  });

  it('is an opaque canvas unless something shows through the grid', () => {
    expect(setup().options[0]).toMatchObject({ alpha: false });
    expect(setup().options[0].desynchronized).toBeUndefined();
    expect(setup(true).options[0]).toMatchObject({ alpha: true });
  });
});
